#!/usr/bin/env python3
"""Single source of truth for the built-in web extensions vsdroid packages.

These are the upstream extensions that ship compiled JS (esbuild.browser.mts et
al.) and are worth bundling in the APK for Phase 1: language services (TS, JSON,
CSS, HTML), markdown (preview, math, editor), emmet, references view and merge
conflict handling. Everything else that ships in the APK is declarative-only
(grammars, themes, snippets) and needs no build step.

Consumed by:
  - scripts/build-vscode-extensions.py  (compiles the esbuild scripts)
  - scripts/apply-vscode-overlay.py     (stages runtime files into .build/web/extensions)
  - scripts/assemble-vscode-web.py      (validates the final asset tree)
"""

from __future__ import annotations

# Extension folder name -> esbuild scripts to run, in order, with cwd=<ext>/.
# The scripts are plain Node-run TS files (Node 24 type stripping); they resolve
# esbuild from extensions/node_modules (pnpm workspace) and never raise on
# failure - they set process.exitCode instead, so callers must check the exit
# code.
WEB_EXTENSION_SCRIPTS: dict[str, tuple[str, ...]] = {
    "typescript-language-features": ("esbuild.browser.mts",),
    "json-language-features": ("esbuild.browser.mts",),
    "css-language-features": ("esbuild.browser.mts",),
    "html-language-features": ("esbuild.browser.mts",),
    "markdown-language-features": (
        "esbuild.browser.mts",
        "esbuild.webview.mts",
        "esbuild.notebook.mts",
        # Also rewrites package.json/package.nls.json (debounced write awaited
        # by beforeBuild) with the generated vscode.markdown.editor commands.
        "esbuild.markdownEditor.mts",
    ),
    "markdown-math": ("esbuild.browser.mts", "esbuild.notebook.mts"),
    "emmet": ("esbuild.browser.mts",),
    "references-view": ("esbuild.browser.mts",),
    "merge-conflict": ("esbuild.browser.mts",),
}

# Exact files that must exist inside extensions/<name>/ after the build.
WEB_EXTENSION_REQUIRED_FILES: dict[str, tuple[str, ...]] = {
    "typescript-language-features": (
        "dist/browser/extension.js",
        "dist/browser/typescript/tsserver.web.js",
        "dist/browser/typescript/typesMap.json",
    ),
    "json-language-features": (
        "client/dist/browser/jsonClientMain.js",
        "server/dist/browser/jsonServerMain.js",
    ),
    "css-language-features": (
        "client/dist/browser/cssClientMain.js",
        "server/dist/browser/cssServerMain.js",
    ),
    "html-language-features": (
        "client/dist/browser/htmlClientMain.js",
        "server/dist/browser/htmlServerMain.js",
    ),
    "markdown-language-features": (
        "dist/browser/extension.js",
        "dist/browser/serverWorkerMain.js",
        "media/index.js",
        "media/pre.js",
        "notebook-out/index.js",
        "markdown-editor-out/editor.js",
    ),
    "markdown-math": (
        "dist/browser/extension.js",
        "notebook-out/katex.js",
        "notebook-out/katex.min.css",
    ),
    "emmet": ("dist/browser/emmetBrowserMain.js",),
    "references-view": ("dist/browser/extension.js",),
    "merge-conflict": ("dist/browser/mergeConflictMain.js",),
}

# Glob patterns that must match at least one file after the build.
WEB_EXTENSION_REQUIRED_GLOBS: dict[str, tuple[str, ...]] = {
    "typescript-language-features": (
        "dist/browser/typescript/lib.*.d.ts",
        "dist/browser/typescript/*/diagnosticMessages.generated.json",
    ),
    "markdown-math": ("notebook-out/fonts/*.woff2",),
}

# Directories copied into the staged extension when it exists (relative paths).
WEB_EXTENSION_RUNTIME_DIRS: tuple[str, ...] = (
    "dist",
    "client/dist",
    "server/dist",
    "media",
    "icons",
    "images",
    "resources",
    "schemas",
    "syntaxes",
    "preview-styles",
    "notebook-out",
    "markdown-editor-out",
)

# Files copied into the staged extension when they exist.
WEB_EXTENSION_RUNTIME_FILES: tuple[str, ...] = (
    "package.json",
    "package.nls.json",
    "README.md",
    "icon.png",
)

# Applied to every copied directory/file.
WEB_EXTENSION_COPY_IGNORE: tuple[str, ...] = (
    "*.map",
    "*.tsbuildinfo",
    "node_modules",
)
