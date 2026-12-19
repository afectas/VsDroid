#!/usr/bin/env python3
"""Build the built-in web extensions that ship compiled code in vsdroid.

Runs each extension's esbuild scripts (see vscode_web_targets.py) with
cwd=extensions/<name>, then validates the exact outputs. Must run BEFORE
apply-vscode-overlay.py stages the extensions into .build/web/extensions.

Usage: scripts/build-vscode-extensions.py --vscode <vscode-source-dir> [--only name1,name2]
"""

from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from vscode_web_targets import (
    WEB_EXTENSION_REQUIRED_FILES,
    WEB_EXTENSION_REQUIRED_GLOBS,
    WEB_EXTENSION_SCRIPTS,
)


def validate_outputs(ext_dir: Path, name: str) -> list[str]:
    missing: list[str] = []
    for rel in WEB_EXTENSION_REQUIRED_FILES.get(name, ()):
        if not (ext_dir / rel).is_file():
            missing.append(rel)
    for pattern in WEB_EXTENSION_REQUIRED_GLOBS.get(name, ()):
        if not any(ext_dir.glob(pattern)):
            missing.append(f"glob {pattern} (sin coincidencias)")
    return missing


def build_extension(vscode_root: Path, name: str) -> list[str]:
    ext_dir = vscode_root / "extensions" / name
    if not ext_dir.is_dir():
        return [f"no existe {ext_dir}"]
    for script in WEB_EXTENSION_SCRIPTS[name]:
        print(f"[ext-build] {name}: node {script}")
        result = subprocess.run(["node", script], cwd=ext_dir)
        # The esbuild scripts catch their own errors and set process.exitCode
        # instead of raising; a non-zero exit is the only failure signal.
        if result.returncode != 0:
            return [f"node {script} terminó con código {result.returncode}"]
    return validate_outputs(ext_dir, name)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--vscode", required=True, help="Path to the microsoft/vscode source tree")
    parser.add_argument("--only", default=None, help="Comma-separated subset of extensions to build")
    args = parser.parse_args()

    vscode_root = Path(args.vscode).resolve()
    if not (vscode_root / "extensions").is_dir():
        sys.exit(f"build-vscode-extensions: no extensions/ in {vscode_root}")

    selected = sorted(WEB_EXTENSION_SCRIPTS)
    if args.only:
        selected = [name.strip() for name in args.only.split(",") if name.strip()]
        for name in selected:
            if name not in WEB_EXTENSION_SCRIPTS:
                sys.exit(f"build-vscode-extensions: unknown extension '{name}' (known: {', '.join(sorted(WEB_EXTENSION_SCRIPTS))})")

    failures: list[str] = []
    for name in selected:
        errors = build_extension(vscode_root, name)
        if errors:
            failures.extend(f"{name}: {error}" for error in errors)
        else:
            print(f"[ext-build] OK {name}")

    if failures:
        sys.exit(
            "build-vscode-extensions: fallos (¿se ejecutó 'pnpm install' en la raíz del árbol de VS Code?):\n  "
            + "\n  ".join(failures)
        )
    print(f"[ext-build] {len(selected)} extensión(es) web compiladas correctamente")


if __name__ == "__main__":
    main()
