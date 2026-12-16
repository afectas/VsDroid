# Fases de vsdroid

## Fase 0 — Andamiaje (completada, retirada)

- APK mínima con WebView, `Bridge` JS↔Kotlin, núcleo Rust/JNI (`version`, `listTree`, `readFile`, `writeFile`, `search`, `language`), icono y CI.
- UI propia en Preact (`frontend/`) y snapshot podado de VS Code (`upstream/vscode/`) como referencia.
- Ambos fueron retirados en la Fase 1: la UI propia se sustituye por el workbench real de VS Code y la referencia se descarga en CI desde el commit fijado.

## Fase 1 — Workbench real de VS Code (actual)

Objetivo: arrancar el workbench web oficial de VS Code (`microsoft/vscode` en commit fijado) dentro de la APK, con explorer, pestañas, editor Monaco, paleta de comandos, búsqueda y temas, guardando sobre el sistema de archivos Android.

Incluye:

- Overlay mínimo: `VsdroidFileSystemProvider` para el scheme `file` sobre el puente `AndroidBridge`; parche de registro en `web.main.ts`; branding de `product.json` sin marketplace.
- Pipeline CI: descarga del tarball, `pnpm install --ignore-scripts` (raíz y `build/`), bundle web oficial (`--target web --nls --minify`), ensamblado de `assets/vscode/` y APK debug.
- Host Android: `WebViewAssetLoader` bajo `https://appassets.androidplatform.net`, servido de `assets/vscode/`, bloqueo de red externa, `WorkspaceFs` con confinamiento por `canonicalPath` y escritura atómica.
- Extensiones integradas declarativas (temas, gramáticas, lenguajes, snippets) sin host de extensiones.

Criterio de salida: APK debug instalable que abre el workbench, muestra el árbol del workspace, abre/edita/guarda archivos y sobrevive a rotación/reinicio conservando el estado del workbench (IndexedDB/localStorage).

## Fase 2 — Integración Android más profunda (planificada)

- Selector de carpetas/archivos con Storage Access Framework (múltiples raíces confinadas).
- Watcher de cambios (nativo o polling) para reflejar cambios externos.
- Manejo de atrás/gestos y atajos de teclado físico; portapapeles; selector de archivos.
- Terminal local (xterm + shell) y/o extension host web si se decide habilitar extensiones.
- Búsqueda con `@vscode/ripgrep` nativo o implementación Rust.
- Firmas release y publicación de APK.
