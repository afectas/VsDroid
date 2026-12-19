#!/usr/bin/env bash
# Builds the VS Code web workbench with the vsdroid overlay and assembles the
# static asset tree consumed by Android (assets/vscode/).
#
# Usage: scripts/build-vscode-web.sh <vscode-source-dir> <out-dir>
# The source tree must already have its root/build dependencies installed.
# Set VSCODE_COMMIT to embed the commit hash in product configuration.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [ "$#" -ne 2 ]; then
    echo "usage: $0 <vscode-source-dir> <out-dir>" >&2
    exit 2
fi

VSCODE_SRC="$(realpath "$1")"
OUT_DIR="$(realpath -m "$2")"

if [ ! -f "$VSCODE_SRC/package.json" ] || [ ! -d "$VSCODE_SRC/src/vs" ]; then
    echo "not a VS Code source tree: $VSCODE_SRC" >&2
    exit 1
fi

echo "==> Building built-in web extensions (language services, markdown, emmet)"
python3 "$ROOT/scripts/build-vscode-extensions.py" --vscode "$VSCODE_SRC"

echo "==> Applying vsdroid overlay"
python3 "$ROOT/scripts/apply-vscode-overlay.py" --vscode "$VSCODE_SRC"

echo "==> Copying codicon font"
CODICON_SRC="$VSCODE_SRC/node_modules/@vscode/codicons/dist/codicon.ttf"
CODICON_DST="$VSCODE_SRC/src/vs/base/browser/ui/codicons/codicon/codicon.ttf"
if [ ! -f "$CODICON_SRC" ]; then
    echo "missing $CODICON_SRC (run pnpm install in the VS Code tree)" >&2
    exit 1
fi
mkdir -p "$(dirname "$CODICON_DST")"
cp "$CODICON_SRC" "$CODICON_DST"

echo "==> Bundling web workbench (target web, nls, minify)"
(
    cd "$VSCODE_SRC"
    if [ -n "${VSCODE_COMMIT:-}" ]; then
        export BUILD_SOURCEVERSION="$VSCODE_COMMIT"
    fi
    node build/next/index.ts bundle --target web --nls --minify --out out-vscode-web
)

echo "==> Assembling vsdroid asset tree"
python3 "$ROOT/scripts/assemble-vscode-web.py" --vscode "$VSCODE_SRC" --out "$OUT_DIR"
