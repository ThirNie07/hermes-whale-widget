#!/usr/bin/env python3
"""Install the whale widget into a local Hermes home.

    python install.py [--home <hermes home>]

Steps: copy this package into <hermes home>/plugins/whale-widget, build the
desktop plugin file (assets inlined as data URLs) into
<hermes home>/desktop-plugins/whale-widget/plugin.js, then ask Hermes to
enable the plugin (`hermes plugins enable whale-widget`).
"""
from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent
NAME = "whale-widget"
SKIP = {".git", "__pycache__", ".DS_Store"}


def hermes_home(explicit: str | None) -> Path:
    if explicit:
        return Path(explicit).expanduser().resolve()
    env = os.environ.get("HERMES_HOME")
    if env:
        return Path(env).expanduser()
    if os.name == "nt":
        local = os.environ.get("LOCALAPPDATA")
        if local and (Path(local) / "hermes").is_dir():
            return Path(local) / "hermes"
    return Path.home() / ".hermes"


def copy_package(dest: Path) -> None:
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True)

    def ignore(_dir: str, names: list[str]) -> set[str]:
        return {n for n in names if n in SKIP or n.endswith(".pyc")}

    shutil.copytree(REPO, dest, dirs_exist_ok=True, ignore=ignore)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--home", help="Hermes home (default: $HERMES_HOME / %%LOCALAPPDATA%%\\hermes / ~/.hermes)")
    args = parser.parse_args()

    home = hermes_home(args.home)
    if not home.is_dir():
        print(f"Hermes home not found: {home}", file=sys.stderr)
        return 1
    print(f"Hermes home: {home}")

    pkg = home / "plugins" / NAME
    copy_package(pkg)
    print(f"copied package -> {pkg}")

    build = subprocess.run([sys.executable, str(pkg / "desktop-src" / "build.py")])
    if build.returncode != 0:
        print("build failed", file=sys.stderr)
        return build.returncode

    hermes = shutil.which("hermes") or shutil.which("hermes.cmd")
    if hermes:
        res = subprocess.run([hermes, "plugins", "enable", NAME])
        if res.returncode != 0:
            print("could not enable automatically; run: hermes plugins enable whale-widget", file=sys.stderr)
    else:
        print("`hermes` not found on PATH — enable the plugin manually:")
        print("    hermes plugins enable whale-widget")
    print("Done. If the whale is not visible, run ⌘K -> Reload desktop plugins (or restart Hermes Desktop).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
