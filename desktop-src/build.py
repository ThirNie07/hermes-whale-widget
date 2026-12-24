"""Build the Hermes desktop plugin file.

Inlines assets (character image, sounds, gif) as data URLs into
`<hermes home>/desktop-plugins/whale-widget/plugin.js`.
"""
from __future__ import annotations

import base64
import json
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
PKG = HERE.parent                      # .../plugins/whale-widget
HERMES_HOME = PKG.parent.parent        # .../hermes
OUT_DIR = HERMES_HOME / "desktop-plugins" / "whale-widget"
ASSETS = PKG / "assets"
SRC = HERE / "widget.src.js"
OUT = OUT_DIR / "plugin.js"

# placeholder -> (asset file, mime)
INLINE = {
    "__WHALE_SRC__": ("DSniang1.png", "image/png"),
    "__YA1__": ("Ya1.mp3", "audio/mpeg"),
    "__YA2__": ("Ya2.mp3", "audio/mpeg"),
    "__D1__": ("D1.mp3", "audio/mpeg"),
    "__D2__": ("D2.mp3", "audio/mpeg"),
    "__ORB__": ("minecraft-exp-orb.wav", "audio/wav"),
    "__TASK_A__": ("task-end-a.wav", "audio/wav"),
    "__RUA__": ("rua.gif", "image/gif"),
}


def data_url(path: Path, mime: str) -> str:
    return f"data:{mime};base64," + base64.b64encode(path.read_bytes()).decode("ascii")


def main() -> int:
    code = SRC.read_text(encoding="utf-8")
    missing = []
    for placeholder, (name, mime) in INLINE.items():
        path = ASSETS / name
        if not path.is_file():
            missing.append(str(path))
            continue
        token = f"'{placeholder}'"
        if token not in code:
            print(f"warning: placeholder {token} not found in source", file=sys.stderr)
            continue
        code = code.replace(token, json.dumps(data_url(path, mime)))
    if missing:
        print("missing assets:\n  " + "\n  ".join(missing), file=sys.stderr)
        return 1

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    OUT.write_text(code, encoding="utf-8")
    print(f"wrote {OUT} ({OUT.stat().st_size} bytes)")

    node = shutil.which("node")
    if node:
        tmp = OUT.with_suffix(".check.mjs")
        tmp.write_text(code, encoding="utf-8")
        res = subprocess.run([node, "--check", str(tmp)], capture_output=True, text=True)
        tmp.unlink(missing_ok=True)
        if res.returncode != 0:
            print("syntax check FAILED:\n" + res.stderr, file=sys.stderr)
            return 2
        print("node --check ok")
    else:
        print("node not found, skipped syntax check")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
