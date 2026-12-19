# Fases de vsdroid

## Fase 0 — Andamiaje (completada, retirada)

- APK mínima con WebView, `Bridge` JS↔Kotlin, núcleo Rust/JNI (`version`, `listTree`, `readFile`, `writeFile`, `search`, `language`), icono y CI.
- UI propia en Preact (`frontend/`) y snapshot podado de VS Code (`upstream/vscode/`) como referencia.
- Ambos fueron retirados en la Fase 1: la UI propia se sustituye por el workbench real de VS Code y la referencia se descarga en CI desde el commit fijado.

## Fase 1 — Workbench real de VS Code (cierre actual)

Objetivo: arrancar el workbench web oficial de VS Code (`microsoft/vscode` en commit fijado) dentro de la APK, con explorer, pestañas, editor Monaco, paleta de comandos, búsqueda y temas, guardando sobre el sistema de archivos Android; y cerrar con autocompletado real (servicios de lenguaje), UI móvil y la maquinaria de IA integrada retirada.

Incluye:

- Overlay mínimo: `VsdroidFileSystemProvider` para el scheme `file` sobre el puente `AndroidBridge` (con watcher por polling vía `fsSnapshot`); parche de registro en `web.main.ts`; branding de `product.json` sin marketplace y **sin claves del agente de IA** (`archive/ai-agent/README.md`).
- **Extensiones integradas con código compilado** (servicios de lenguaje reales): `typescript-language-features` (IntelliSense + tsserver web en worker con COOP/COEP), `json/css/html-language-features`, `markdown-language-features` (preview, editor de markdown, notebook), `markdown-math`, `emmet`, `references-view`, `merge-conflict`. Ver `docs/EXTENSIONS_POLICY.md`.
- Extensiones integradas declarativas (temas, gramáticas, lenguajes, snippets).
- **UI móvil**: barra superior propia de vsdroid (codicons + comandos oficiales del workbench), workbench montado en contenedor propio bajo la barra, quick input a ancho completo táctil, botón atrás hardware/gesto con `window.vsdroidBack` (cierra quick input → panel lateral → panel → auxiliar → sale), titlebar/activitybar/commandCenter del workbench apagados por settings.
- Pipeline CI: descarga del tarball, `pnpm install --ignore-scripts`, compilación de las 9 extensiones web (`scripts/build-vscode-extensions.py`), bundle web oficial (`--target web --nls --minify`), ensamblado de `assets/vscode/` con validación de outputs y APK debug.
- Host Android: `WebViewAssetLoader` bajo `https://appassets.androidplatform.net`, servido de `assets/vscode/`, bloqueo de red externa, cabeceras **COOP/COEP/CORP** (aislamiento cross-origin para el SharedArrayBuffer del worker de tsserver), `WorkspaceFs` con confinamiento por `canonicalPath`, escritura atómica y `fsSnapshot`.

Criterio de salida: APK debug instalable que abre el workbench, muestra el árbol del workspace, abre/edita/guarda archivos, da autocompletado/diagnósticos en TS/JS/JSON/CSS/HTML y preview de markdown, y sobrevive a rotación/reinicio conservando el estado del workbench (IndexedDB/localStorage). La validación en dispositivo es la checklist de `docs/PHASE1_VALIDATION.md`.

## Fase 2 — Integración Android más profunda (planificada)

- Selector de carpetas/archivos con Storage Access Framework (múltiples raíces confinadas).
- Watcher de cambios (nativo o polling) para reflejar cambios externos.
- Manejo de atrás/gestos y atajos de teclado físico; portapapeles; selector de archivos.
- Terminal local (xterm + shell) y/o extension host web si se decide habilitar extensiones.
- Búsqueda con `@vscode/ripgrep` nativo o implementación Rust.
- Firmas release y publicación de APK.
