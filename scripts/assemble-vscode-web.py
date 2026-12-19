#!/usr/bin/env python3
"""Assemble the VS Code web workbench + vsdroid shell into a static asset tree.

Expected layout of the output directory (served by Android WebViewAssetLoader):
  index.html
  shell.js
  out/            bundled workbench (JS, CSS, workers, resources)
  extensions/     built-in extensions scanned by the workbench (declarative
                  plus the 9 compiled by build-vscode-extensions.py)
  node_modules/   runtime AMD modules loaded via importAMDNodeModule()
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from vscode_web_targets import (
    WEB_EXTENSION_REQUIRED_FILES,
    WEB_EXTENSION_REQUIRED_GLOBS,
    WEB_EXTENSION_SCRIPTS,
)

RUNTIME_PACKAGES = [
    ("vscode-oniguruma", "1.7.0"),
    ("vscode-textmate", "9.4.1"),
    ("@vscode/diff", "0.0.2-184"),
    ("@vscode/vscode-languagedetection", "1.0.23"),
    ("@vscode/iconv-lite-umd", "0.7.1"),
    ("jschardet", "3.1.4"),
    ("katex", "0.16.47"),
    ("tas-client", "0.4.6"),
    ("@microsoft/1ds-core-js", "3.2.13"),
    ("@microsoft/1ds-post-js", "3.2.13"),
]

REQUIRED_FILES = [
    "index.html",
    "shell.js",
    "out/vs/workbench/workbench.web.main.internal.js",
    "out/vs/workbench/workbench.web.main.internal.css",
    "out/nls.messages.js",
    "out/media/codicon.ttf",
    "out/vs/workbench/services/extensions/worker/webWorkerExtensionHostIframe.html",
    "extensions/theme-defaults/package.json",
    "extensions/theme-defaults/themes/2026-dark.json",
    "extensions/theme-defaults/themes/dark_modern.json",
    "extensions/theme-seti/package.json",
    "node_modules/vscode-oniguruma/release/main.js",
    "node_modules/vscode-oniguruma/release/onig.wasm",
    "node_modules/vscode-textmate/release/main.js",
    "node_modules/vscode-textmate/release/wasm/main.js",
    "node_modules/vscode-textmate/release/wasm/vscode-textmate.wasm",
    "node_modules/@vscode/diff/dist/index.js",
    "node_modules/@vscode/vscode-languagedetection/dist/lib/index.js",
    "node_modules/@vscode/vscode-languagedetection/model/model.json",
    "node_modules/@vscode/iconv-lite-umd/lib/iconv-lite-umd.js",
    "node_modules/jschardet/dist/jschardet.min.js",
]

# Exact outputs of the compiled web extensions (see vscode_web_targets.py).
REQUIRED_FILES.extend(
    f"extensions/{name}/{rel}"
    for name in sorted(WEB_EXTENSION_SCRIPTS)
    for rel in WEB_EXTENSION_REQUIRED_FILES.get(name, ())
)

# Glob patterns validated against the final tree (at least one match each).
REQUIRED_GLOBS = [
    f"extensions/{name}/{pattern}"
    for name in sorted(WEB_EXTENSION_SCRIPTS)
    for pattern in WEB_EXTENSION_REQUIRED_GLOBS.get(name, ())
]

# Static bare imports would fail in the browser (esbuild runs with packages: 'external').
STATIC_BARE_IMPORT = re.compile(
    r"""(?:^|\n)\s*(?:import|export)\s+(?:[^'";]*?\s+from\s+)?['"]([@A-Za-z0-9][^'"]*)['"]"""
)


def fail(message: str) -> None:
    sys.exit(f"assemble: {message}")


def copy_out_tree(source: Path, target: Path) -> int:
    count = 0
    for file in source.rglob("*"):
        if not file.is_file():
            continue
        relative = file.relative_to(source)
        if relative.suffix == ".map":
            continue
        if relative.name in ("nls.messages.json", "nls.keys.json", "nls.metadata.json"):
            continue
        destination = target / relative
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(file, destination)
        count += 1
    return count


def copy_shell(overlay_web: Path, target: Path) -> None:
    for name in ("index.html", "shell.js"):
        source = overlay_web / name
        if not source.is_file():
            fail(f"missing overlay file {source}")
        shutil.copy2(source, target / name)


def is_staged_extension_folder(folder: Path) -> bool:
    """True for the extensions vsdroid ships: the 9 with compiled code (staged
    by apply-vscode-overlay.py) plus every declarative-only extension."""
    package_json = folder / "package.json"
    if not package_json.is_file():
        return False
    if folder.name in WEB_EXTENSION_SCRIPTS:
        return True
    try:
        manifest = json.loads(package_json.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        return False
    if manifest.get("browser") or manifest.get("main"):
        return False
    contributes = manifest.get("contributes") or {}
    return not any(key in contributes for key in ("debuggers", "terminal", "typescriptServerPlugins"))


def copy_extensions(vscode_root: Path, target: Path) -> int:
    source_root = vscode_root / ".build/web/extensions"
    if not source_root.is_dir():
        fail(f"missing staged extensions at {source_root} (run apply-vscode-overlay.py first)")
    count = 0
    target.mkdir(parents=True, exist_ok=True)
    for folder in sorted(source_root.iterdir()):
        if folder.is_dir() and is_staged_extension_folder(folder):
            shutil.copytree(folder, target / folder.name)
            count += 1
    return count


def npm_pack(spec: str, pack_dir: Path) -> Path:
    result = subprocess.run(
        ["npm", "pack", "--silent", "--pack-destination", str(pack_dir), spec],
        check=True,
        capture_output=True,
        text=True,
    )
    filename = result.stdout.strip().splitlines()[-1].strip()
    tarball = pack_dir / filename
    if not tarball.is_file():
        fail(f"npm pack did not produce {tarball} for {spec}")
    return tarball


def extract_package(tarball: Path, destination: Path) -> int:
    destination.mkdir(parents=True, exist_ok=True)
    count = 0
    with tarfile.open(tarball, "r:gz") as archive:
        for member in archive.getmembers():
            if not member.isfile():
                continue
            parts = Path(member.name).parts
            if len(parts) < 2 or parts[0] != "package":
                continue
            relative = Path(*parts[1:])
            target = destination / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            extracted = archive.extractfile(member)
            if extracted is None:
                continue
            target.write_bytes(extracted.read())
            count += 1
    return count


def copy_runtime_modules(target_root: Path, pack_dir: Path) -> None:
    for name, version in RUNTIME_PACKAGES:
        spec = f"{name}@{version}"
        tarball = npm_pack(spec, pack_dir)
        files = extract_package(tarball, target_root / "node_modules" / name)
        if files == 0:
            fail(f"empty package extracted for {spec}")
        print(f"[assemble] packed {spec} ({files} files)")


def find_bare_imports(bundle: Path) -> list[str]:
    text = bundle.read_text(encoding="utf-8", errors="replace")
    found: list[str] = []
    for match in STATIC_BARE_IMPORT.finditer(text):
        specifier = match.group(1)
        # Relative paths, data/URLs and absolute paths are fine.
        if specifier.startswith((".", "/", "http:", "https:", "data:")):
            continue
        found.append(specifier)
    return found


def main() -> None:
    repo_root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--vscode", required=True, help="Path to the patched microsoft/vscode tree")
    parser.add_argument("--out", required=True, help="Output directory for the web asset tree")
    parser.add_argument("--overlay", default=str(repo_root / "vscode-overlay"), help="Path to vscode-overlay/")
    args = parser.parse_args()

    vscode_root = Path(args.vscode).resolve()
    out_root = Path(args.out).resolve()
    overlay_web = Path(args.overlay).resolve() / "web"

    bundle_out = vscode_root / "out-vscode-web"
    if not bundle_out.is_dir():
        fail(f"missing bundle output at {bundle_out} (run bundle --target web first)")

    if out_root.exists():
        shutil.rmtree(out_root)
    out_root.mkdir(parents=True)

    out_files = copy_out_tree(bundle_out, out_root / "out")
    print(f"[assemble] copied {out_files} bundled file(s) into {out_root / 'out'}")

    extension_count = copy_extensions(vscode_root, out_root / "extensions")
    print(f"[assemble] copied {extension_count} built-in extension(s)")

    copy_shell(overlay_web, out_root)
    print(f"[assemble] copied shell (index.html, shell.js)")

    with tempfile.TemporaryDirectory(prefix="vsdroid-npm-packs-") as temp_dir:
        copy_runtime_modules(out_root, Path(temp_dir))

    missing = [rel for rel in REQUIRED_FILES if not (out_root / rel).is_file()]
    if missing:
        fail("missing required files:\n  " + "\n  ".join(missing))

    missing_globs = [
        pattern for pattern in REQUIRED_GLOBS if not any(out_root.glob(pattern))
    ]
    if missing_globs:
        fail("missing required glob(s):\n  " + "\n  ".join(missing_globs))

    main_bundle = out_root / "out/vs/workbench/workbench.web.main.internal.js"
    bare = sorted(set(find_bare_imports(main_bundle)))
    if bare:
        fail("bare static import(s) left in the main bundle: " + ", ".join(bare))

    total_bytes = sum(file.stat().st_size for file in out_root.rglob("*") if file.is_file())
    print(f"[assemble] OK: {out_root} ({total_bytes / (1024 * 1024):.1f} MiB)")


if __name__ == "__main__":
    main()
