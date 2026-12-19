# Arquitectura de vsdroid

## Capas

```
┌──────────────────────────────────────────────────────────────────────┐
│ WebView (origen https://appassets.androidplatform.net)               │
│  assets/vscode/index.html + shell.js                                 │
│  └─ workbench web de VS Code (build oficial target web, minify+nls)  │
│      └─ VsdroidFileSystemProvider (scheme `file`)                     │
│          window.vsdroidNative.call(op, args) → JSON envelope          │
├──────────────────────────────────────────────────────────────────────┤
│ Host Android (Kotlin)                                                │
│  MainActivity — WebView + WebViewAssetLoader + WebViewClient          │
│  Bridge — @JavascriptInterface invoke(op,argsJson) → resolve(id,json) │
│  WorkspaceFs — fs* confinado al workspace                             │
│  CoreBridge — ops del núcleo Rust                                     │
├──────────────────────────────────────────────────────────────────────┤
│ NativeCore (JNI) — com.vsdroid.core.NativeCore                       │
├──────────────────────────────────────────────────────────────────────┤
│ vsdroid-core (Rust) — fsio, workspace, search, language               │
└──────────────────────────────────────────────────────────────────────┘
```

## Assets servidos (`assets/vscode/`)

Generado por `scripts/assemble-vscode-web.py` en CI:

```
index.html                 Shell propio (meta viewport, barra superior móvil, CSS del
                           workbench, quick input táctil, NLS, shell.js)
shell.js                   Define window.vsdroidNative/window.vsdroidBack y llama a create()
                           sobre #vsdroid-workbench con defaults móviles
out/                       Bundle esbuild: workbench.web.main.internal.js/.css,
                           workers, webview/iframe pre scripts, NLS, media/, recursos
extensions/                Extensiones integradas: declarativas + las 9 compiladas
                           (servicios de lenguaje, markdown, emmet; ver docs/EXTENSIONS_POLICY.md)
node_modules/              Paquetes runtime cargados vía importAMDNodeModule()/resolveAmdNodeModulePath()
  vscode-oniguruma/        release/main.js + release/onig.wasm
  vscode-textmate/         release/main.js + release/wasm/*
  @vscode/diff/            dist/index.js + wasm
  @vscode/vscode-languagedetection/  dist/lib/index.js + model/
  @vscode/iconv-lite-umd/  lib/iconv-lite-umd.js
  jschardet/               dist/jschardet.min.js
  katex/                   dist/katex.min.js + css/fuentes
  tas-client/              dist/tas-client.min.js
  @microsoft/1ds-core-js/  bundle/ms.core.min.js
  @microsoft/1ds-post-js/  bundle/ms.post.min.js
```

`_VSCODE_FILE_ROOT` se define como `new URL('./out/', document.baseURI)`. VS Code resuelve `node_modulesPath = 'vs/../../node_modules'` contra esa raíz → `assets/vscode/node_modules/`.

## Puente JS ↔ Kotlin

Interfaz `AndroidBridge` expuesta por `Bridge.kt`:

- `invoke(op: String, argsJson: String): String` — encola la operación en un executor de un solo hilo y devuelve un id de petición. Al terminar, publica el resultado en el hilo principal con `window.__vsdroidResolve(id, payloadJson)`.
- `defaultWorkspace(): String` — ruta absoluta del workspace.
- `getPref(key) / setPref(key, value)` — preferencias simples.

`window.vsdroidNative.call(op, args)` en `shell.js` envuelve `invoke` en una `Promise< string >` y resuelve por id.

### Operaciones `fs*` (`WorkspaceFs.kt`)

Todas reciben `path` absoluto, lo canonicalizan con `File.canonicalFile` y rechazan cualquier ruta fuera de la raíz del workspace (`NoPermissions`).

| op | args | value |
|---|---|---|
| `fsStat` | `path` | `{kind: "file"|"directory", mtime, ctime, size}` |
| `fsReaddir` | `path` | `[{name, kind}]` ordenado por nombre |
| `fsSnapshot` | `path`, `maxEntries` | snapshot recursivo `{entries: [{path, kind, mtime, size}]}` para el watcher |
| `fsMkdir` | `path` | — |
| `fsDelete` | `path`, `recursive` | — |
| `fsRename` | `path`, `target`, `overwrite` | — |
| `fsCopy` | `path`, `target`, `overwrite` | — |
| `fsReadFile` | `path` | base64 (`NO_WRAP`), límite 64 MiB → `EntryTooLarge` |
| `fsWriteFile` | `path`, `data` (base64), `create`, `overwrite` | `{created}` |

Sobre de respuesta: `{"ok":true,"value":…}` o `{"ok":false,"code":"<FileSystemProviderErrorCode>","message":"…"}`. Códigos usados: `EntryNotFound`, `EntryExists`, `EntryNotADirectory`, `EntryIsADirectory`, `EntryTooLarge`, `EntryExceedsStorageQuota`, `NoPermissions`, `Unavailable`, `Unknown`.

Detalles de implementación:

- `writeFile` escribe en un temporal en el mismo directorio, hace `fsync` y renombra (atómico con fallback).
- `delete`/`rename`/`copy` recursivos usan `Files.walkFileTree`; `rename` intenta `ATOMIC_MOVE`, luego `Files.move` y por último copy+delete (FUSE de Android puede rechazar `rename`).
- `useTrash` no está soportado por el provider (`Unavailable`), coherente con la ausencia de la capability `Trash`.
- El provider no declara `PathCaseSensitive` (el almacenamiento Android varía entre dispositivos).

### Operaciones del núcleo Rust (`CoreBridge.kt`)

`version`, `listTree`, `readFile`, `writeFile`, `search`, `language` (envelope legado `{ok, data|error}`). Se mantienen compiladas en la APK; el workbench de la Fase 1 usa el puente `fs*`.

## Host Android

- **MainActivity**: `WebViewAssetLoader` con `AssetsPathHandler` en `/assets/`; `shouldInterceptRequest` solo sirve `https://appassets.androidplatform.net/assets/vscode/…` y responde 403 al resto de HTTP(S) (los esquemas `blob:`, `data:`, `about:` los resuelve la WebView). Toda respuesta del origen local lleva **COOP `same-origin`, COEP `require-corp` y CORP `same-origin`**: sin ese aislamiento el worker de `tsserver.web.js` no puede usar `SharedArrayBuffer` (`@vscode/sync-api-service`). `shouldOverrideUrlLoading` bloquea navegaciones fuera del origen local. Consola JS a logcat con tag `vsdroid-web`. `setWebContentsDebuggingEnabled(true)` en builds debug. Botón atrás: si `window.vsdroidBack()` devuelve `true` se consume; si no, sale de la actividad.
- **Manifest**: permiso `INTERNET` (necesario para el origen HTTPS interceptado), `usesCleartextTraffic="false"`, `minSdk 26`, `targetSdk 34`.
- **Workspace**: `getExternalFilesDir(null)/workspace`, con `welcome.md` y `src/main.rs` de ejemplo en el primer arranque.

## Build (CI)

`.github/workflows/android.yml`:

1. `rust-core`: tests de `vsdroid-core` y check de `vsdroid-jni`.
2. `vscode-web`: Node 24, pnpm 12.26.0, tarball de VS Code en commit fijado, `pnpm install --frozen-lockfile --ignore-scripts` (raíz y `build/`; el workspace pnpm raíz ya cubre `extensions/`), `scripts/build-vscode-web.sh` — que compila primero las 9 extensiones web (`scripts/build-vscode-extensions.py`), aplica el overlay y ensambla — y subida del artefacto `vsdroid-vscode-web`.
3. `apk`: Rust Android (`cargo ndk`), descarga del artefacto a `android/app/src/main/assets/vscode/`, `./gradlew assembleDebug`, subida de `vsdroid-debug-apk`.

La UI Preact propia de la etapa 0 (`frontend/`) y el árbol de referencia `upstream/vscode/` fueron retirados.
