"""Build a camera-controlled Web export in a private copy, never in the release project."""
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

here = Path(__file__).resolve().parent
root = here.parents[2]
output = root / 'build/godot/probe'
with tempfile.TemporaryDirectory(prefix="nis-parity-") as tmp:
    project = Path(tmp) / 'godot'
    shutil.copytree(root / 'godot', project, ignore=shutil.ignore_patterns('build', '__pycache__'))
    boot = project / 'scripts/session/boot.gd'
    src = boot.read_text()
    marker = 'func _process(_dt: float) -> void:'
    assert src.count(marker) == 1
    src = src.replace(marker, marker + '\n\tif _probe_frame(): return')
    boot.write_text(src + '\n' + (here / 'camera.gd.in').read_text())
    subprocess.run([sys.executable, str(project / 'tools/build.py'),
                    '--toolchain', str(root / 'build/godot-engine'), *sys.argv[1:],
                    'export', 'web', '--output', str(output)], check=True)
