#!/usr/bin/env python3
"""Install the verified Godot release into a project-local Linux toolchain."""

import argparse
import hashlib
import os
from pathlib import Path
import platform
import shutil
import subprocess
import tempfile
import zipfile

RELEASE = "4.8-stable"
VERSION = "4.8.stable"
BUILD = "4.8.stable.official.6b1d9928d"
RELEASE_URL = f"https://github.com/godotengine/godot-builds/releases/download/{RELEASE}"
EDITOR_MEMBER = f"Godot_v{RELEASE}_linux.x86_64"
EDITOR_ARCHIVE = f"{EDITOR_MEMBER}.zip"
EDITOR_SHA256 = "df6cc1aa1dab73ae61bfe9607a4cbcd8e9d8312f1c2792bc7234c2c3bb3b8893"
TEMPLATE_ARCHIVE = f"Godot_v{RELEASE}_export_templates.tpz"
TEMPLATE_SHA256 = "b8469c093e25fab3b78c8e3e12474cd962550116ba363eac7bb83adc9c730c78"
DEFAULT_TOOLCHAIN = Path(__file__).resolve().parents[2] / "build" / "godot-engine"


def godot_env(toolchain):
    env = os.environ.copy()
    if platform.system() == "Linux":
        env.update(
            XDG_DATA_HOME=str(toolchain / "data"),
            XDG_CONFIG_HOME=str(toolchain / "config"),
            XDG_CACHE_HOME=str(toolchain / "cache"),
        )
    return env


def check_editor(binary, env):
    version = subprocess.check_output(
        [str(binary), "--version"], env=env, text=True, timeout=30
    ).strip()
    if version != BUILD:
        raise ValueError(f"Expected Godot {BUILD}, got {version!r} from {binary}")
    print(f"Godot {version} at {binary}", flush=True)


def verify_digest(path, digest):
    with path.open("rb") as archive:
        actual = hashlib.file_digest(archive, "sha256").hexdigest()
    if actual != digest:
        raise ValueError(f"SHA256 mismatch for {path}: expected {digest}, got {actual}")


def verified_archive(directory, name, digest):
    archive = directory / name
    if archive.is_file():
        verify_digest(archive, digest)
        return archive

    print(f"Downloading {name} from the Godot release", flush=True)
    directory.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".download-", dir=directory) as temporary:
        pending = Path(temporary) / name
        subprocess.run(
            [
                "curl", "--fail", "--location", "--silent", "--show-error",
                "--retry", "3", "--connect-timeout", "30",
                "--output", str(pending), f"{RELEASE_URL}/{name}",
            ],
            check=True,
        )
        verify_digest(pending, digest)
        pending.replace(archive)
    return archive


def install_editor(toolchain):
    archive = verified_archive(toolchain / "downloads", EDITOR_ARCHIVE, EDITOR_SHA256)
    binary = toolchain / "godot"
    with tempfile.TemporaryDirectory(prefix=".editor-", dir=toolchain) as temporary:
        pending = Path(temporary) / binary.name
        with zipfile.ZipFile(archive) as bundle:
            with bundle.open(EDITOR_MEMBER) as source, pending.open("wb") as target:
                shutil.copyfileobj(source, target)
        pending.chmod(0o755)
        check_editor(pending, godot_env(toolchain))
        pending.replace(binary)
    print(f"Editor installed at {binary}", flush=True)


def install_templates(toolchain):
    archive = verified_archive(toolchain / "downloads", TEMPLATE_ARCHIVE, TEMPLATE_SHA256)
    root = toolchain / "data" / "godot" / "export_templates"
    root.mkdir(parents=True, exist_ok=True)
    destination = root / VERSION
    with zipfile.ZipFile(archive) as bundle:
        version = bundle.read("templates/version.txt").decode("utf-8").strip()
        if version != VERSION:
            raise ValueError(f"Unexpected template version in {archive}: {version}")
        with tempfile.TemporaryDirectory(prefix=".templates-", dir=root) as temporary:
            staging = Path(temporary) / "templates"
            bundle.extractall(temporary)
            if destination.exists():
                # Every archive member has already passed CRC verification in staging.
                for template in staging.iterdir():
                    template.replace(destination / template.name)
            else:
                staging.rename(destination)
    print(f"Templates installed at {destination}", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--toolchain", type=Path, default=DEFAULT_TOOLCHAIN)
    parser.add_argument("--editor-only", action="store_true")
    args = parser.parse_args()
    if platform.system() != "Linux" or platform.machine().lower() != "x86_64":
        parser.error("the pinned installer uses the official Linux x86_64 editor")
    toolchain = args.toolchain.resolve()
    try:
        install_editor(toolchain)
        if not args.editor_only:
            install_templates(toolchain)
    except (OSError, ValueError, subprocess.SubprocessError, zipfile.BadZipFile) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
