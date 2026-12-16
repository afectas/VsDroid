# Arquitectura de vsdroid

## Capas

```
┌──────────────────────────────────────────────────────────────┐
│ WebView — frontend TypeScript/Preact (bundle propio, local)  │
│  app.tsx · FilesPane · EditorPane · SearchPane · Modal       │
│  api.ts → native.ts (AndroidBridge o mock de navegador)      │
├──────────────────────────────────────────────────────────────┤
│ Host Android (Kotlin)                                        │
│  MainActivity (WebView + CSP + assets/web)                   │
│  Bridge (@JavascriptInterface, hilo dedicado)                │
│  CoreBridge (despacho op → NativeCore)                       │
├──────────────────────────────────────────────────────────────┤
│ NativeCore (JNI) — com.vsdroid.core.NativeCore               │
│  todos los métodos devuelven {"ok":bool,"data"|"error"}      │
├──────────────────────────────────────────────────────────────┤
│ vsdroid-core (Rust)                                          │
│  buffer · fsio · workspace · search · language               │
└──────────────────────────────────────────────────────────────┘
```

La UI TypeScript nunca toca el sistema de archivos: todo el acceso a archivos, búsqueda y detección de lenguaje pasa por `api.ts` → `AndroidBridge` → Kotlin → JNI → Rust. Kotlin solo usa `java.io.File` para crear/verificar la carpeta raíz del workspace.

## Frontend TypeScript (`frontend/`)

- **Preact + esbuild** sin runtime pesado; el build produce `dist/index.html`, `dist/app.js` y `dist/app.css`, que se copian a `android/app/src/main/assets/web/` en el CI.
- **`native.ts`**: contrato con `Bridge.kt`. `invoke(op, argsJson)` devuelve un id; Kotlin responde luego llamando a `window.__vsdroidResolve(id, payloadJson)`. Sin `AndroidBridge` (navegador) delega en `mock.ts`.
- **`api.ts`**: API tipada sobre las operaciones `version`, `listTree`, `readFile`, `writeFile`, `search`, `language`. Desempaqueta el sobre JSON y lanza `CoreError`.
- **`text.ts`**: utilidades puras (basename, ruta relativa, conversión línea/columna ↔ offset UTF-16 con code points, dirty check), cubiertas por Vitest.
- **`mock.ts`**: backend en memoria con el mismo contrato JSON que Rust para desarrollar la UI con `npm run dev`.
- **`app.tsx`**: estado de la app (workspace, árbol, documentos, pestañas, búsqueda, jumps, modal de descarte) y callback `window.vsdroidBack` para el botón atrás de Android.
- **`style.css`**: tema oscuro, layout de una columna con topbar/pane/statusbar, safe areas.
- **CSP** en `index.html`: `default-src 'none'`, scripts/estilos solo locales (`'self' file:`), `connect-src` local; sin cargas remotas.
- En `EditorPane.tsx`, el editor es un `<textarea>` monocromo con tabs, Tab→2 espacios, Ctrl/Cmd+S, sincronización Ln/Col y salto a línea desde búsqueda.

## Núcleo Rust (`rust/crates/vsdroid-core`)

| Módulo | Responsabilidad |
|---|---|
| `buffer` | `GapBuffer` (índices por carácter, Unicode) + `TextBuffer` con operaciones de línea/columna + `EditorBuffer` con undo/redo por edición. |
| `fsio` | Lectura de texto UTF-8 con rechazo de binarios y límite de tamaño; escritura atómica (temporal en el mismo directorio + `rename`, preserva permisos). |
| `workspace` | Árbol de directorios ordenado (dirs primero), ignorados por defecto, sin seguir symlinks, límite de entradas por carpeta. |
| `search` | Búsqueda recursiva literal o regex, con case folding Unicode, skip de binarios/ignorados/archivos grandes, previews recortadas y límite de resultados. |
| `language` | Detección de lenguaje por nombre/extension para el modo del editor. |

Sin dependencias de Android: se testea y compila en Linux con `cargo test`.

## Puente JNI (`rust/crates/vsdroid-jni`)

- cdylib llamada `libvsdroid_core.so` (nombre de lib forzado a `vsdroid_core`).
- Métodos de instancia en el objeto Kotlin `com.vsdroid.core.NativeCore`: `nativeVersion`, `nativeListTree`, `nativeReadFile`, `nativeWriteFile`, `nativeSearch`, `nativeLanguage`.
- Cada llamada se envuelve en `catch_unwind`; un pánico se convierte en `{"ok":false,"error":"..."}` en vez de cruzar la frontera FFI.
- Los strings cruzan como JSON UTF-8; `NativeCore.kt` los envuelve en try/catch y devuelve un sobre de error si la `.so` no carga.

## App Android (`android/`)

- `minSdk 26`, `targetSdk 34`, Kotlin 2.0.21, AGP 8.5.2, Gradle 8.9, JDK 17. Sin dependencias de Compose.
- `MainActivity`: WebView con `javaScriptEnabled=true`, `allowFileAccess=false`, `allowContentAccess=false`, `LOAD_NO_CACHE`; bloquea navegaciones fuera de `file:///android_asset/`; botón atrás delega en la UI y cierra si la UI no consume el evento.
- `Bridge.kt`: expone `invoke`, `defaultWorkspace`, `getPref`, `setPref` vía `@JavascriptInterface`; ejecuta el despacho en un `ExecutorService` de un hilo y publica la respuesta al hilo principal con `Handler(Looper.getMainLooper())`.
- `CoreBridge.kt`: allowlist de operaciones y traducción JSON → llamadas a `NativeCore`.
- `Workspace.kt`: crea `getExternalFilesDir(null)/workspace` y siembra `welcome.md` y `src/main.rs` solo si está vacío.
- Las `.so` se generan con `scripts/build-rust-android.sh` (cargo-ndk) y se colocan en `android/app/src/main/jniLibs/<abi>/`; esa carpeta está en `.gitignore`.
- ABI compiladas: `arm64-v8a` (principal), `armeabi-v7a`, `x86_64` (emulador).
- `frontend/dist/` se empaqueta en `android/app/src/main/assets/web/` (ignorado en git; lo produce el CI o el build local).

## CI

`.github/workflows/android.yml`:

1. `rust-core`: `cargo test -p vsdroid-core` + `cargo check -p vsdroid-jni`.
2. `frontend`: `npm ci`, `npm run typecheck`, `npm test`, `npm run build`; publica artefacto `vsdroid-web` con `frontend/dist`.
3. `apk` (needs ambos): instala JDK 17, SDK Android (platform 34, build-tools 34.0.0, NDK 27.0.12077973), targets Rust y `cargo-ndk`; compila `.so`; descarga `vsdroid-web` en `android/app/src/main/assets/web`; `./gradlew --no-daemon assembleDebug`; publica `vsdroid-debug-apk`.

## Decisiones

- **Sin extensiones**: no hay cargador dinámico de extensiones, ni host de extensiones, ni marketplace. La UI TypeScript se empaqueta en la APK en tiempo de build (assets estáticos propios) y no carga código remoto ni de terceros.
- **WebView como capa de UI, no como mecanismo de plugins**: el WebView solo ejecuta el bundle propio con CSP restrictiva y sin permiso de INTERNET.
- **Base VS Code como referencia**: `upstream/vscode/` conserva las piezas de diseño/implementación útiles del editor y la plataforma, podadas. No se compila ni se distribuye en la APK.
- **Un solo proceso nativo**: la app no incrusta Node ni Electron.
