# vsdroid

Editor de código Android nativo, derivado de Code - OSS (VS Code) como base de referencia, con núcleo en Rust, interfaz en TypeScript empaquetada dentro de la APK y sin sistema de extensiones.

> Proyecto independiente. No está afiliado ni respaldado por Microsoft. No es una build oficial de VS Code.

## Estado

Etapa 0 completada: base depurada, arquitectura inicial, núcleo Rust funcional, frontend TypeScript y host Android mínimo con CI para compilar la APK.

| Pieza | Ruta | Estado |
|---|---|---|
| Base VS Code de referencia (sin extensiones ni stack AI/remote) | `upstream/vscode/` | Depurada, solo referencia |
| Núcleo Rust (buffer con gap buffer + undo, árbol de archivos, búsqueda, E/S de texto, lenguaje) | `rust/crates/vsdroid-core/` | Implementado con tests |
| Puente JNI para Android | `rust/crates/vsdroid-jni/` | Implementado |
| Frontend TypeScript (Preact + esbuild, tests con Vitest) | `frontend/` | Implementado con mock para navegador |
| Host Android (Kotlin + WebView + puente JS→JNI) | `android/` | MVP: explorador, editor, búsqueda, guardado |
| CI (Rust, frontend y APK debug) | `.github/workflows/android.yml` | Configurado |
| Sistema de extensiones / plugins | — | Eliminado |

Detalle de arquitectura: `docs/ARCHITECTURE.md`.
Mapa de porteo VS Code → vsdroid: `docs/PORTING.md`.
Política de extensiones: `docs/EXTENSIONS_POLICY.md`.

## Estructura

```
vsdroid/
├── frontend/                # UI TypeScript/Preact → bundle estático en assets/web
│   ├── src/                 # app.tsx, ui/, api.ts, native.ts, mock.ts, text.ts
│   └── scripts/build.mjs    # esbuild → dist/app.js + dist/app.css
├── android/                 # Proyecto Gradle (Kotlin: WebView + JNI bridge)
├── rust/
│   ├── Cargo.toml           # Workspace
│   └── crates/
│       ├── vsdroid-core/    # Núcleo nativo, sin dependencias de Android
│       └── vsdroid-jni/     # cdylib que expone NativeCore por JNI
├── scripts/
│   └── build-rust-android.sh
├── docs/
├── upstream/vscode/         # Base Code - OSS depurada (referencia)
└── .github/workflows/android.yml
```

## Compilar

### Tests del núcleo Rust

```bash
cargo test --manifest-path rust/Cargo.toml -p vsdroid-core
cargo check --manifest-path rust/Cargo.toml -p vsdroid-jni
```

### Frontend TypeScript

```bash
cd frontend
npm ci
npm run typecheck
npm test
npm run build        # genera frontend/dist/{index.html,app.js,app.css}
npm run dev          # opcional: servidor local con backend simulado (mock)
```

En navegador (`npm run dev`) la UI usa `frontend/src/mock.ts`, que implementa el mismo contrato JSON que el núcleo Rust. En la APK usa `window.AndroidBridge`.

### APK local

Requisitos: Node 20+, Rust con targets Android, `cargo-ndk`, Android SDK (platform 34, build-tools 34.0.0), NDK 27.0.12077973, JDK 17+.

```bash
# 1. Frontend → assets de la app
(cd frontend && npm ci && npm run build)
mkdir -p android/app/src/main/assets/web
cp -r frontend/dist/. android/app/src/main/assets/web/

# 2. Núcleo Rust → jniLibs
export ANDROID_HOME="$HOME/Android/Sdk"
export ANDROID_NDK_HOME="$ANDROID_HOME/ndk/27.0.12077973"
rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android
cargo install cargo-ndk --locked
bash scripts/build-rust-android.sh

# 3. APK
cd android && ./gradlew assembleDebug
# APK: android/app/build/outputs/apk/debug/app-debug.apk
```

### GitHub Actions

El workflow `.github/workflows/android.yml` corre en cada push a `main`, en pull requests y manualmente (`workflow_dispatch`):

1. `rust-core`: tests de `vsdroid-core` y `cargo check` de `vsdroid-jni`.
2. `frontend`: `npm ci`, typecheck, tests, bundle y artefacto `vsdroid-web`.
3. `apk`: instala JDK 17, SDK/NDK, targets Rust y `cargo-ndk`; compila `libvsdroid_core.so` para `arm64-v8a`, `armeabi-v7a`, `x86_64`; descarga `vsdroid-web` en `android/app/src/main/assets/web`; ejecuta `./gradlew assembleDebug`; publica la APK en `vsdroid-debug-apk`.

## App

- Al abrirse crea un workspace de ejemplo en el almacenamiento privado de la app (`Android/data/com.vsdroid/files/workspace`) con `welcome.md` y `src/main.rs`.
- La UI es un bundle TypeScript/Preact propio cargado desde `file:///android_asset/web/index.html` en un WebView sin permiso de INTERNET ni acceso a archivos del dispositivo; CSP bloquea cargas externas.
- **Files**: árbol de archivos del workspace (ignora `.git`, `node_modules`, `target`, `build`, `.gradle`, etc.). Permite cambiar de carpeta escribiendo una ruta accesible.
- **Search**: búsqueda literal o regex, con opción sensible a mayúsculas. Tocar un resultado abre el archivo y salta a la línea/columna.
- **Editor**: pestañas, edición, indicador de cambios sin guardar, guardar atómico, lenguaje detectado y posición Ln/Col.
- Flujo de una operación: TypeScript `api.*` → `window.AndroidBridge.invoke(op, argsJson)` → `Bridge.kt` (hilo dedicado) → `CoreBridge.kt` → `NativeCore` (JNI) → `vsdroid-core` (Rust) → callback `window.__vsdroidResolve(id, payload)`.
- Si la librería nativa no está presente, la UI lo informa y sigue funcionando en modo degradado en vez de cerrarse.

## Licencia

MIT. Ver `LICENSE.txt` y `NOTICE.md`.
