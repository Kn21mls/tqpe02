#!/usr/bin/env python3
"""Prepare, import, test, run, and export the NIS Files Godot project."""

import argparse
import hashlib
import json
from pathlib import Path
import platform
import plistlib
import re
import struct
import shutil
import subprocess
import sys
import tarfile
import tempfile
import zipfile

from install_engine import DEFAULT_TOOLCHAIN, check_editor, godot_env

PROJECT = Path(__file__).resolve().parents[1]
ROOT = PROJECT.parent
DEFAULT_OUTPUT = ROOT / "build" / "godot"
TARGETS = {
    "web": ("Web (split)", "index.html"),
    "linux": ("Linux", "NIS-Files.x86_64"),
    "windows": ("Windows", "NIS-Files.exe"),
    "macos": ("macOS", "NIS-Files-macos.zip"),
}
GODOT_ERROR = re.compile(r"^(?:\x1b\[[0-9;]*m)*(?:SCRIPT ERROR|SHADER ERROR|ERROR):", re.MULTILINE)
TEST_SCRIPTS = ("modes_hunt.gd", "free_interactions.gd", "modes_rooms.gd",
                "modes_patrol.gd", "boot_smoke.gd", "render_budget.gd", "touch_input.gd",
                "camera_response.gd", "free_pace.gd", "spawn_readiness.gd", "classroom_power.gd",
                "classroom_rc07.gd", "school_audio.gd", "footstep_surfaces.gd", "free_items.gd", "free_item_view.gd",
                "free_ball_activities.gd", "free_basketball.gd", "free_bin.gd", "free_chalk_board.gd", "locker_play.gd", "touch_inventory_boot.gd",
                "ui_feedback.gd", "experience_prefs.gd", "solo_furniture.gd", "operators_review_audio.gd", "free_local_progress.gd", "player_shove.gd")


def prepare_assets():
    npm = "npm.cmd" if platform.system() == "Windows" else "npm"
    for args in (
        [npm, "run", "build"],
        ["node", "godot/tools/world.mjs"],
        ["node", "godot/tools/actors.mjs"],
        [sys.executable, "godot/tools/school_audio.py"],
    ):
        subprocess.run(args, cwd=ROOT, check=True)
    verify_generated_assets()


def verify_generated_assets():
    world = PROJECT / "assets" / "world" / "generated"
    index = json.loads((world / "index.json").read_text(encoding="utf-8"))
    hashes = index["hashes"]
    required = {"field.bin", "evening.bin"}
    for profile in (index, index["solo"]):
        for prop in profile.get("furniture", []):
            required.add(prop["file"])
        if not profile["tiles"]:
            raise RuntimeError("School asset manifest has an empty world profile")
        required.add(profile["doors"]["file"])
        for zone in profile["tiles"]:
            required.add(zone["file"])
            required.add(zone["collision"]["file"])
    if not required.issubset(hashes):
        raise RuntimeError("School asset manifest is missing a required world pack")
    for filename, expected in hashes.items():
        if not re.fullmatch(r"[\w.-]+", filename) or filename in (".", ".."):
            raise RuntimeError(f"Invalid generated asset name: {filename!r}")
        with (world / filename).open("rb") as file:
            actual = hashlib.file_digest(file, "sha256").hexdigest()
        if actual != expected:
            raise RuntimeError(f"School asset hash mismatch: {filename}. Run import again.")

    actors = PROJECT / "assets" / "generated"
    shots = json.loads((actors / "views.json").read_text(encoding="utf-8"))
    if len(shots) != 5:
        raise RuntimeError("Expected all five Living School menu sets")
    for number in range(len(shots)):
        require_file(actors / f"view{number}.bin")
    for name in ("student-v3.glb", "unknown-student-noir-v1.glb", "hall-monitor-v1.glb"):
        require_file(actors / name, b"glTF")
    for name in ("nis.svg", "foley.mp3", "after-hours-air-109c39ab.mp3"):
        require_file(actors / name)
    require_file(actors / "school-foley.bin", b"NFA1")


def run_checked(command, env, timeout=900):
    completed = subprocess.run(
        command, env=env, timeout=timeout, text=True,
        encoding="utf-8", errors="replace", stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
    )
    print(completed.stdout, end="", flush=True)
    completed.check_returncode()
    if GODOT_ERROR.search(completed.stdout):
        raise RuntimeError(f"Godot logged errors while running {command[0]}")


def require_file(path, magic=b""):
    with path.open("rb") as exported:
        header = exported.read(max(1, len(magic)))
    if not header:
        raise RuntimeError(f"Empty export file: {path}")
    if magic and header != magic:
        raise RuntimeError(f"Invalid export signature: {path}")


def verify_macos(archive):
    with zipfile.ZipFile(archive) as package:
        plists = [name for name in package.namelist() if name.endswith(".app/Contents/Info.plist")]
        if len(plists) != 1:
            raise RuntimeError(f"Expected one app bundle in {archive}")
        info_path = plists[0]
        contents = info_path.removesuffix("Info.plist")
        info = plistlib.loads(package.read(info_path))
        binary = package.getinfo(f"{contents}MacOS/{info['CFBundleExecutable']}")
        with package.open(binary) as executable:
            magic, count = struct.unpack(">II", executable.read(8))
            entry_size = {0xCAFEBABE: 20, 0xCAFEBABF: 32}.get(magic)
            if entry_size is None or count != 2:
                raise RuntimeError(f"Expected a universal macOS binary in {archive}")
            architectures = {
                struct.unpack_from(">I", executable.read(entry_size))[0]
                for _ in range(count)
            }
            if architectures != {0x01000007, 0x0100000C}:
                raise RuntimeError(f"Expected x86_64 and arm64 in {archive}")
        with package.open(f"{contents}Resources/{info['CFBundleExecutable']}.pck") as pack:
            if pack.read(4) != b"GDPC":
                raise RuntimeError(f"Invalid macOS game pack in {archive}")


def verify_export(target, path):
    require_file(path)
    match target:
        case "web":
            require_file(path.with_suffix(".wasm"), b"\0asm\x01\0\0\0")
            require_file(path.with_suffix(".pck"), b"GDPC")
            require_file(path.with_suffix(".js"))
            if "index.js" not in path.read_text(encoding="utf-8"):
                raise RuntimeError(f"Web entry page does not reference index.js: {path}")
        case "linux":
            require_file(path, b"\x7fELF\x02\x01")
            require_file(path.with_suffix(".pck"), b"GDPC")
            with path.open("rb") as executable:
                executable.seek(18)  # ELF e_machine
                if executable.read(2) != b"\x3e\x00":
                    raise RuntimeError(f"Expected Linux x86_64: {path}")
            if platform.system() != "Windows" and not path.stat().st_mode & 0o111:
                raise RuntimeError(f"Linux export is not executable: {path}")
        case "windows":
            require_file(path, b"MZ")
            require_file(path.with_suffix(".pck"), b"GDPC")
            with path.open("rb") as executable:
                executable.seek(0x3C)  # MS-DOS e_lfanew
                pe_header_offset = int.from_bytes(executable.read(4), "little")
                executable.seek(pe_header_offset)
                if executable.read(6) != b"PE\x00\x00\x64\x86":
                    raise RuntimeError(f"Expected Windows x86_64: {path}")
        case "macos":
            verify_macos(path)


def pack_native(target, path, destination):
    files = sorted(path.parent.iterdir())
    if target == "linux":
        archive = destination / "NIS-Files-linux-x86_64.tar.gz"
        with tarfile.open(archive, "w:gz", compresslevel=3) as package:
            for member in files:
                if member == path:
                    executable = package.gettarinfo(member, arcname=member.name)
                    executable.mode |= 0o111
                    with member.open("rb") as file:
                        package.addfile(executable, file)
                else:
                    package.add(member, arcname=member.name)
    else:
        archive = destination / "NIS-Files-windows-x86_64.zip"
        with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED, compresslevel=3) as package:
            for member in files:
                package.write(member, arcname=member.name)


def write_checksums(directory):
    lines = []
    for path in sorted(directory.iterdir()):
        with path.open("rb") as file:
            digest = hashlib.file_digest(file, "sha256").hexdigest()
        lines.append(f"{digest}  {path.name}\n")
    (directory / "SHA256SUMS").write_text("".join(lines), encoding="utf-8", newline="\n")


def export_web(godot, env, preset, path, world_release=None):
    """Bind this release to immutable shared/solo PCKs, never a mutable URL."""
    if world_release is None:
        run_checked([*godot, "--script", "res://tools/web_packs.gd", "--", str(path.parent)], env)
    manifest = {"version": 1}
    for kind in ("shared", "solo"):
        if world_release is not None:
            choices = sorted(world_release.glob(f"rc07-{kind}-*.pck"))
            if len(choices) != 1:
                raise RuntimeError(f"Expected exactly one verified {kind} PCK in {world_release}")
            raw = choices[0]
        else:
            raw = path.parent / f"{kind}.pck"
        require_file(raw, b"GDPC")
        with raw.open("rb") as file:
            sha = hashlib.file_digest(file, "sha256").hexdigest()
        manifest[kind] = {"sha256": sha, "size": raw.stat().st_size}
        filename = f"rc07-{kind}-{sha}.pck"
        if world_release is not None:
            if raw.name != filename:
                raise RuntimeError(f"PCK name does not match digest: {raw.name}")
            shutil.copyfile(raw, path.parent / filename)
        else:
            raw.rename(path.parent / filename)

    # The temporary descriptor travels inside the main Web PCK only. Exclusive
    # creation guards against concurrent exporters or a user-owned file.
    descriptor = PROJECT / "assets" / "generated" / "web_world.json"
    stream = descriptor.open("x", encoding="utf-8")
    try:
        with stream:
            json.dump(manifest, stream, separators=(",", ":"))
        run_checked([*godot, "--export-release", preset, str(path)], env)
    finally:
        descriptor.unlink()

    run_checked(["node", str(PROJECT / "tools" / "foyer" / "build.mjs"), str(path)], env)
    shutil.copyfile(PROJECT / "assets" / "ui_archive" / "PLEX-OFL.txt", path.parent / "PLEX-OFL.txt")

    # Isolate res:// in the export directory; otherwise FileAccess could fall
    # through to source-tree assets and hide an incomplete release.
    run_checked([godot[0], "--headless", "--path", str(path.parent),
                 "--main-pack", str(path.with_suffix(".pck")),
                 "--script", str(PROJECT / "tests" / "verify_web_packs.gd"),
                 "--", str(path.parent)], env)
    print("Web PCK bytes: menu={}, shared={}, solo={}".format(
        path.with_suffix(".pck").stat().st_size, manifest["shared"]["size"],
        manifest["solo"]["size"]), flush=True)


def export_projects(godot, env, targets, output, world_release=None):
    output.mkdir(parents=True, exist_ok=True)
    for target in targets:
        if (output / target).exists():
            raise RuntimeError(f"Choose a fresh output directory for {target}: {output / target}")

    with tempfile.TemporaryDirectory(prefix=".export-", dir=output) as temporary:
        staging = Path(temporary)
        for target in targets:
            preset, filename = TARGETS[target]
            packed = target in ("linux", "windows")
            destination = staging / target
            destination.mkdir()
            working = staging / f"{target}-raw" if packed else destination
            working.mkdir(exist_ok=True)
            path = working / filename
            if target == "web":
                export_web(godot, env, preset, path, world_release)
            else:
                run_checked([*godot, "--export-release", preset, str(path)], env)
            verify_export(target, path)
            if target == "linux" and platform.system() == "Linux" and platform.machine() == "x86_64":
                smoke_env = godot_env(staging / "smoke-profile")
                run_checked([str(path), "--headless", "--quit-after", "120"], smoke_env, timeout=120)
            if packed:
                pack_native(target, path, destination)
            write_checksums(destination)

        for target in targets:
            destination = output / target
            (staging / target).rename(destination)
            print(f"Exported {target} to {destination}", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--toolchain", type=Path, default=DEFAULT_TOOLCHAIN)
    parser.add_argument("--godot", type=Path, help="path to the pinned editor executable")
    commands = parser.add_subparsers(dest="action", required=True)
    commands.add_parser("import", help="prepare checked-out assets and import the Godot project")
    test = commands.add_parser("test", help="run deterministic mode and Boot tests after import")
    test.add_argument("--suite", choices=TEST_SCRIPTS,
                      help="run only one check instead of the complete headless suite")
    commands.add_parser("run", help="launch the imported Godot project with a display")
    export = commands.add_parser("export", help="build and check release exports after import")
    export.add_argument("target", choices=["all", *TARGETS])
    export.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    export.add_argument("--world-release", type=Path,
                        help="reuse both hash-verified RC07 PCKs from one existing Web release")
    args = parser.parse_args()

    toolchain = args.toolchain.resolve()
    env = godot_env(toolchain)
    binary = args.godot.resolve() if args.godot else toolchain / "godot"
    launch = [str(binary), "--path", str(PROJECT)]
    headless = [*launch, "--headless"]
    try:
        check_editor(binary, env)
        match args.action:
            case "import":
                prepare_assets()
                run_checked([*headless, "--editor", "--import"], env)
            case "test":
                verify_generated_assets()
                for script in (args.suite,) if args.suite else TEST_SCRIPTS:
                    print(f"Testing {script}", flush=True)
                    with tempfile.TemporaryDirectory(prefix="nis-files-test-") as temporary:
                        test_env = godot_env(Path(temporary))
                        # Advance the patrol over 2k physics ticks without wall-clock pacing.
                        clock = ["--fixed-fps", "60"] if script == "modes_patrol.gd" else []
                        run_checked([*headless, *clock, "--script", f"res://tests/{script}"],
                                    test_env, timeout=300)
            case "run":
                subprocess.run(launch, env=env, check=True)
            case "export":
                verify_generated_assets()
                targets = TARGETS if args.target == "all" else (args.target,)
                export_projects(headless, env, targets, args.output.resolve(), args.world_release)
    except subprocess.TimeoutExpired as error:
        if error.output:
            print(error.output.decode("utf-8", errors="replace"), end="", flush=True)
        parser.exit(1, f"{error}\n")
    except (
        OSError, KeyError, ValueError, RuntimeError, struct.error,
        subprocess.SubprocessError, zipfile.BadZipFile,
    ) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
