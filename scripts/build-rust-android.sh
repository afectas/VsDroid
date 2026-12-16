#!/usr/bin/env bash
# Compila vsdroid-jni para Android y copia las .so a android/app/src/main/jniLibs.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="$ROOT/android/app/src/main/jniLibs"

if ! command -v cargo-ndk >/dev/null 2>&1; then
    echo "falta cargo-ndk: cargo install cargo-ndk --locked" >&2
    exit 1
fi

if [ -z "${ANDROID_NDK_HOME:-${ANDROID_NDK_ROOT:-${NDK_HOME:-}}}" ]; then
    echo "define ANDROID_NDK_HOME (o ANDROID_NDK_ROOT) apuntando al NDK" >&2
    exit 1
fi

mkdir -p "$OUT"
cd "$ROOT/rust"
cargo ndk \
    -t arm64-v8a \
    -t armeabi-v7a \
    -t x86_64 \
    --platform 26 \
    -o "$OUT" \
    build --release -p vsdroid-jni

ls -lh "$OUT"/*/libvsdroid_core.so
