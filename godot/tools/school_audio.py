#!/usr/bin/env python3
"""Decode the pinned CC0 Web foley sprite into one compact Godot PCM bank."""
import hashlib
import shutil
import subprocess
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "dist" / "audio" / "foley.mp3"
TARGET = ROOT / "godot" / "assets" / "generated" / "school-foley.bin"
PIN = "b3a9f39d7d6b635cc53e006626c13de7ec453f6afbcc73b6d693af92c0aa67fb"
EXPECTED = 32 * 17280 * 2  # 32 original 720 ms slots, mono s16le / 24 kHz.


def build():
    if hashlib.sha256(SOURCE.read_bytes()).hexdigest() != PIN:
        raise RuntimeError("Unexpected RC07 sound bank; review the authored slot layout before updating the pin.")
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise RuntimeError("Install FFmpeg and put it on PATH to import the pinned school foley sprite.")
    decoded = subprocess.run(
        [ffmpeg, "-v", "error", "-nostdin", "-i", str(SOURCE), "-map", "0:a:0",
         "-ac", "1", "-ar", "24000", "-f", "s16le", "-"],
        check=True, capture_output=True,
    ).stdout
    if len(decoded) != EXPECTED:
        raise RuntimeError(f"Unexpected RC07 sound bank length: {len(decoded)} (expected {EXPECTED}).")
    encoded = b"NFA1" + zlib.compress(decoded, level=9)
    TARGET.parent.mkdir(parents=True, exist_ok=True)
    if not TARGET.is_file() or TARGET.read_bytes() != encoded:
        staging = TARGET.with_suffix(".tmp")
        staging.write_bytes(encoded)
        staging.replace(TARGET)
    print(f"School audio: original 32 slots, {len(encoded):,} packed bytes")


if __name__ == "__main__":
    build()
