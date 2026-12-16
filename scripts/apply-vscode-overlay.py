#!/usr/bin/env python3
"""Apply the vsdroid overlay onto a VS Code (microsoft/vscode) source tree.

The overlay is intentionally small:
  1. Copies vscode-overlay/src/** into <vscode>/src/**.
  2. Patches the web main entry to register VsdroidFileSystemProvider for `file`.
  3. Patches product.json branding and disables the extension marketplace.
  4. Stages declarative built-in extensions (themes, grammars, languages, snippets)
     into <vscode>/.build/web/extensions so the web bundle embeds them.
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
from pathlib import Path

BRANDING = {
    "nameShort": "vsdroid",
    "nameLong": "vsdroid",
    "applicationName": "vsdroid",
    "dataFolderName": ".vsdroid",
    "urlProtocol": "vsdroid",
}

# Exact strings in microsoft/vscode at the pinned commit.
IMPORT_OLD = "import { HTMLFileSystemProvider } from '../../platform/files/browser/htmlFileSystemProvider.js';\n"
IMPORT_NEW = "import { VsdroidFileSystemProvider } from '../../vsdroid/browser/vsdroidFileSystemProvider.js';\n"
WEB_FS_ACCESS_IMPORT = "import { WebFileSystemAccess } from '../../platform/files/browser/webFileSystemAccess.js';\n"
PROVIDER_BLOCK_OLD = (
    "\t\t// Local file access (if supported by browser)\n"
    "\t\tif (WebFileSystemAccess.supported(mainWindow)) {\n"
    "\t\t\tfileService.registerProvider(Schemas.file, new HTMLFileSystemProvider(indexedDB, handlesStore, logService));\n"
    "\t\t}\n"
)
PROVIDER_BLOCK_NEW = (
    "\t\t// vsdroid: local file access backed by the Android bridge\n"
    "\t\tfileService.registerProvider(Schemas.file, new VsdroidFileSystemProvider(logService));\n"
)


def replace_once(path: Path, old: str, new: str) -> None:
    text = path.read_text(encoding="utf-8")
    count = text.count(old)
    if count != 1:
        sys.exit(f"overlay: expected exactly 1 match in {path} for:\n{old!r}\nfound {count}")
    path.write_text(text.replace(old, new, 1), encoding="utf-8")


def copy_overlay_src(overlay_src: Path, vscode_src: Path) -> int:
    copied = 0
    for file in sorted(overlay_src.rglob("*")):
        if not file.is_file():
            continue
        relative = file.relative_to(overlay_src)
        target = vscode_src / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(file, target)
        copied += 1
    return copied


def patch_web_main(vscode_root: Path) -> None:
    web_main = vscode_root / "src/vs/workbench/browser/web.main.ts"
    if not web_main.is_file():
        sys.exit(f"overlay: missing {web_main}")
    replace_once(web_main, IMPORT_OLD, IMPORT_NEW)
    replace_once(web_main, WEB_FS_ACCESS_IMPORT, "")
    replace_once(web_main, PROVIDER_BLOCK_OLD, PROVIDER_BLOCK_NEW)


def patch_product_json(vscode_root: Path) -> None:
    product_path = vscode_root / "product.json"
    product = json.loads(product_path.read_text(encoding="utf-8"))
    product.update(BRANDING)
    # Offline build: no marketplace and no telemetry.
    product.pop("extensionsGallery", None)
    product["enableTelemetry"] = False
    product_path.write_text(json.dumps(product, indent="\t", ensure_ascii=False) + "\n", encoding="utf-8")


def is_declarative_web_extension(manifest: dict) -> bool:
    """Mirror of isWebExtension() restricted to extensions without JS code."""
    if manifest.get("browser") or manifest.get("main"):
        return False
    contributes = manifest.get("contributes") or {}
    for blocked in ("debuggers", "terminal", "typescriptServerPlugins"):
        if blocked in contributes:
            return False
    return True


def prepare_extensions(vscode_root: Path) -> tuple[int, list[str]]:
    extensions_src = vscode_root / "extensions"
    extensions_dst = vscode_root / ".build/web/extensions"
    if extensions_dst.exists():
        shutil.rmtree(extensions_dst)
    extensions_dst.mkdir(parents=True, exist_ok=True)

    names: list[str] = []
    for folder in sorted(extensions_src.iterdir()):
        if not folder.is_dir():
            continue
        package_json = folder / "package.json"
        if not package_json.is_file():
            continue
        try:
            manifest = json.loads(package_json.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            continue
        if not is_declarative_web_extension(manifest):
            continue
        shutil.copytree(
            folder,
            extensions_dst / folder.name,
            ignore=shutil.ignore_patterns("node_modules", ".git", "out", "test", "tests"),
        )
        names.append(folder.name)
    return len(names), names


def main() -> None:
    repo_root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--vscode", required=True, help="Path to the microsoft/vscode source tree")
    parser.add_argument("--overlay", default=str(repo_root / "vscode-overlay"), help="Path to vscode-overlay/")
    args = parser.parse_args()

    vscode_root = Path(args.vscode).resolve()
    overlay_root = Path(args.overlay).resolve()
    overlay_src = overlay_root / "src"
    if not overlay_src.is_dir():
        sys.exit(f"overlay: missing {overlay_src}")

    copied = copy_overlay_src(overlay_src, vscode_root / "src")
    print(f"[overlay] copied {copied} source file(s) into {vscode_root / 'src'}")

    patch_web_main(vscode_root)
    print("[overlay] patched src/vs/workbench/browser/web.main.ts (file provider -> vsdroid bridge)")

    patch_product_json(vscode_root)
    print(f"[overlay] patched product.json branding: {BRANDING}")

    count, names = prepare_extensions(vscode_root)
    print(f"[overlay] staged {count} declarative built-in extension(s): {', '.join(names)}")


if __name__ == "__main__":
    main()
