#!/usr/bin/env python3
"""Apply the vsdroid overlay onto a VS Code (microsoft/vscode) source tree.

The overlay is intentionally small:
  1. Copies vscode-overlay/src/** into <vscode>/src/**.
  2. Patches the web main entry to register VsdroidFileSystemProvider for `file`.
  3. Patches product.json branding, disables the extension marketplace and
     strips the built-in AI agent keys (archived in archive/ai-agent/).
  4. Stages built-in extensions into <vscode>/.build/web/extensions so the web
     bundle embeds them: the 9 extensions with compiled JS (built beforehand by
     build-vscode-extensions.py) plus every declarative-only extension.
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from vscode_web_targets import (
    WEB_EXTENSION_COPY_IGNORE,
    WEB_EXTENSION_REQUIRED_FILES,
    WEB_EXTENSION_REQUIRED_GLOBS,
    WEB_EXTENSION_RUNTIME_DIRS,
    WEB_EXTENSION_RUNTIME_FILES,
    WEB_EXTENSION_SCRIPTS,
)

# product.json keys of the built-in AI agent (Copilot/Chat machinery).
# defaultChatAgent must remain as an empty string ("") because onboardingVariationA.ts:87
# does assertDefined(product.defaultChatAgent) and throws if missing.
# The other three are removed; see archive/ai-agent/README.md for how to bring them back.
AI_AGENT_PRODUCT_KEYS_REMOVE = (
    "agentsTelemetryAppName",
    "voiceWsUrl",
    "sessionsWindowAllowedExtensions",
)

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
    # Offline build: no marketplace, no telemetry.
    product.pop("extensionsGallery", None)
    # defaultChatAgent must be a complete IDefaultChatAgent object because:
    # - onboardingVariationA.ts:87 does assertDefined(product.defaultChatAgent)
    # - onboardingVariationA.ts accesses: provider.default.name, termsStatementUrl,
    #   privacyStatementUrl, providerUriSetting, provider.enterprise.id/name,
    #   publicCodeMatchesUrl, provider.google/apple
    # - many other files use optional chaining but we provide full object for safety
    product["defaultChatAgent"] = {
        "extensionId": "",
        "chatExtensionId": "",
        "chatExtensionOutputId": "",
        "chatExtensionOutputExtensionStateCommand": "",
        "documentationUrl": "",
        "skusDocumentationUrl": "",
        "optimizeUsageDocumentationUrl": "",
        "publicCodeMatchesUrl": "",
        "managePlanUrl": "",
        "upgradePlanUrl": "",
        "signUpUrl": "",
        "termsStatementUrl": "",
        "privacyStatementUrl": "",
        "provider": {
            "default": {"id": "", "name": ""},
            "enterprise": {"id": "", "name": ""},
            "google": {"id": "", "name": ""},
            "apple": {"id": "", "name": ""},
            "microsoft": {"id": "", "name": ""},
        },
        "providerExtensionId": "",
        "providerUriSetting": "",
        "providerScopes": [],
        "entitlementUrl": "",
        "entitlementSignupLimitedUrl": "",
        "tokenEntitlementUrl": "",
        "mcpRegistryDataUrl": "",
        "mcpConnectorsUrl": "",
        "managedSettingsUrl": "",
        "chatQuotaExceededContext": "",
        "completionsQuotaExceededContext": "",
        "walkthroughCommand": "",
        "completionsMenuCommand": "",
        "chatRefreshTokenCommand": "",
        "generateCommitMessageCommand": "",
        "resolveMergeConflictsCommand": "",
        "completionsAdvancedSetting": "",
        "completionsEnablementSetting": "",
        "nextEditSuggestionsSetting": "",
    }
    for key in AI_AGENT_PRODUCT_KEYS_REMOVE:
        product.pop(key, None)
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


def stage_web_extension(source: Path, target: Path) -> None:
    """Stage one of the WEB_EXTENSION_SCRIPTS extensions (compiled JS shipped).

    Validates the build outputs, copies only the runtime files/dirs and
    sanitizes package.json the same way upstream's fromLocal() does for
    esbuild-bundled extensions.
    """
    name = source.name
    missing: list[str] = []
    for rel in WEB_EXTENSION_REQUIRED_FILES.get(name, ()):
        if not (source / rel).is_file():
            missing.append(rel)
    for pattern in WEB_EXTENSION_REQUIRED_GLOBS.get(name, ()):
        if not any(source.glob(pattern)):
            missing.append(f"glob {pattern} (sin coincidencias)")
    if missing:
        sys.exit(
            f"overlay: la extensión '{name}' no está compilada (faltan: {', '.join(missing)}).\n"
            f"        Ejecuta scripts/build-vscode-extensions.py antes del overlay."
        )

    ignore = shutil.ignore_patterns(*WEB_EXTENSION_COPY_IGNORE)
    target.mkdir(parents=True, exist_ok=True)
    for rel in WEB_EXTENSION_RUNTIME_FILES:
        if (source / rel).is_file():
            shutil.copy2(source / rel, target / rel)
    for rel in WEB_EXTENSION_RUNTIME_DIRS:
        src_dir = source / rel
        if not src_dir.is_dir():
            continue
        dst_dir = target / rel
        dst_dir.parent.mkdir(parents=True, exist_ok=True)
        shutil.copytree(src_dir, dst_dir, ignore=ignore, dirs_exist_ok=True)

    manifest = json.loads((target / "package.json").read_text(encoding="utf-8"))
    manifest.pop("scripts", None)
    manifest.pop("dependencies", None)
    manifest.pop("devDependencies", None)
    if manifest.get("main"):
        manifest["main"] = manifest["main"].replace("/out/", "/dist/")
    (target / "package.json").write_text(
        json.dumps(manifest, indent="\t", ensure_ascii=False) + "\n", encoding="utf-8"
    )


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
        if folder.name in WEB_EXTENSION_SCRIPTS:
            stage_web_extension(folder, extensions_dst / folder.name)
        elif is_declarative_web_extension(manifest):
            shutil.copytree(
                folder,
                extensions_dst / folder.name,
                ignore=shutil.ignore_patterns("node_modules", ".git", "out", "test", "tests"),
            )
        else:
            continue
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
    staged_code = [n for n in names if n in WEB_EXTENSION_SCRIPTS]
    print(f"[overlay] staged {count} built-in extension(s) "
          f"({len(staged_code)} con código: {', '.join(staged_code)})")


if __name__ == "__main__":
    main()
