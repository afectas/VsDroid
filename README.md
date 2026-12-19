# vsdroid

Port real de **VS Code** a Android: el workbench web oficial de VS Code (explorer, pestañas, editor Monaco, paleta de comandos, temas, atajos, búsqueda, autocompletado) corriendo dentro de una `WebView` con un puente nativo en Kotlin hacia el sistema de archivos Android y un núcleo auxiliar en Rust.

- **Estado**: Fase 1 (cierre) — workbench real + servicios de lenguaje (TypeScript, JSON, CSS, HTML, markdown, Emmet) + UI móvil.
- **Base upstream**: `microsoft/vscode` commit `fd0fb9bd7bdfd69b087eeff6555ab739d558b7d5` (v1.152.0), fijado en CI.
- **Sin marketplace**: no hay instalación de extensiones; se empaquetan las integradas declarativas y 9 con código compilado (ver `docs/EXTENSIONS_POLICY.md`).
- **Sin IA integrada**: la maquinaria Copilot/Chat de upstream está retirada por configuración y archivada (`archive/ai-agent/README.md`).
- **Sin afiliación con Microsoft**. Ver `NOTICE.md` y `LICENSE.txt`.

## Estructura

```
vscode-overlay/            # Overlay mínimo sobre el código fuente de VS Code
  src/vs/vsdroid/          # VsdroidFileSystemProvider (scheme `file` vía puente Android, watcher por polling)
  web/index.html           # Shell HTML: barra superior móvil, contenedor del workbench, quick input táctil
  web/shell.js             # Bootstrap de create(), barra superior, botón atrás y puente JS↔Kotlin
scripts/
  vscode_web_targets.py    # Fuente única: scripts/outputs/recursos de las 9 extensiones web
  build-vscode-extensions.py # Compila las extensiones con código (esbuild de upstream) y valida salidas
  apply-vscode-overlay.py  # Copia overlay, parchea web.main.ts y product.json, stagea extensiones
  assemble-vscode-web.py   # Ensambla assets/vscode/ (out/, extensions/, node_modules/, shell)
  build-vscode-web.sh      # Orquesta extensiones + overlay + bundle web + ensamblado
  build-rust-android.sh    # Compila vsdroid-jni con cargo-ndk
android/                   # App Android (Kotlin)
  app/src/main/java/com/vsdroid/
    MainActivity.kt        # WebView + WebViewAssetLoader + COOP/COEP/CORP (origen https://appassets.androidplatform.net)
    Bridge.kt              # @JavascriptInterface: invoke(op, args) → window.__vsdroidResolve(id, payload)
    WorkspaceFs.kt         # Operaciones fs* confinadas al workspace (stat, readdir, snapshot, read/write, mkdir, copy, rename, delete)
    CoreBridge.kt          # Operaciones del núcleo Rust (JNI)
    Workspace.kt           # Prepara el workspace por defecto
rust/                      # Núcleo Rust (vsdroid-core + vsdroid-jni)
archive/ai-agent/          # Retirada de la IA integrada y guía de reimplantación
artwork/                   # Icono de la app
docs/                      # Arquitectura, porting, fases, política de extensiones, validación
.github/workflows/         # CI: tests Rust → extensiones + bundle web de VS Code → APK debug
```

## Compilación (solo GitHub Actions)

La compilación se hace siempre en CI; el teléfono no compila. El workflow `.github/workflows/android.yml` tiene tres jobs:

1. `rust-core`: `cargo test` de `vsdroid-core` y `cargo check` de `vsdroid-jni`.
2. `vscode-web`: descarga el tarball de VS Code en el commit fijado, instala dependencias de build con `pnpm --ignore-scripts`, compila las 9 extensiones web con código, aplica el overlay, ejecuta el bundle web oficial
   (`node build/next/index.ts bundle --target web --nls --minify --out out-vscode-web`) y ensambla el árbol de assets como artefacto `vsdroid-vscode-web`.
3. `apk`: compila el núcleo Rust para Android, descarga `vsdroid-vscode-web` en `android/app/src/main/assets/vscode/` y ejecuta `./gradlew assembleDebug`.

Artefacto resultante: `vsdroid-debug-apk` (APK debug).

Para lanzar el CI manualmente: `gh workflow run android.yml --repo nomention/vsdroid`.

## Cómo funciona

- La `WebView` carga `https://appassets.androidplatform.net/assets/vscode/index.html`; `WebViewAssetLoader` sirve los assets locales bajo ese origen HTTPS (con cabeceras COOP/COEP/CORP para el aislamiento cross-origin que exige el worker de TypeScript) y bloquea cualquier petición externa.
- El workbench de VS Code se inicializa con `create(#vsdroid-workbench, { workspaceProvider, … })` apuntando a la carpeta privada de la app (`getExternalFilesDir(null)/workspace`), bajo la barra superior móvil de vsdroid.
- `VsdroidFileSystemProvider` sustituye al proveedor `file` del navegador y traduce las operaciones del `FileService` de VS Code a operaciones `fs*` del puente `AndroidBridge`; su watcher hace polling con `fsSnapshot`.
- Kotlin (`WorkspaceFs`) canonicaliza cada ruta, la confina al workspace, y responde con el sobre JSON `{ok, value | code, message}` usando los códigos de error de VS Code.
- Los servidores de lenguaje (TypeScript/JSON/CSS/HTML) corren como web workers; los módulos runtime de VS Code (TextMate/Oniguruma, detección de lenguaje, `@vscode/diff`, `iconv-lite-umd`, `jschardet`, KaTeX, tas-client, 1DS) se cargan dinámicamente desde `assets/vscode/node_modules/`.

Más detalle en `docs/ARCHITECTURE.md`, `docs/PORTING.md`, `docs/PHASES.md` y `docs/EXTENSIONS_POLICY.md`.

## Limitaciones conocidas (Fase 1)

- Una sola carpeta de workspace; no se pueden abrir otras carpetas ni archivos externos.
- Sin terminal, sin depuración, sin red, sin git; de las extensiones con código solo se empaquetan las 9 de `docs/EXTENSIONS_POLICY.md`.
- El watcher del explorador es polling: los cambios externos aparecen con retardo.
- Sin IA integrada (retirada; ver `archive/ai-agent/README.md`).
- La compilación de la APK depende de que el artifact `vsdroid-vscode-web` esté presente (lo produce el job `vscode-web`).
