# Porting de VS Code web a Android

vsdroid no reescribe la UI: usa el código fuente real de VS Code (`microsoft/vscode`) y lo adapta con un overlay mínimo, un empaquetado de assets y un host Android nativo.

## Versión fijada

- Repositorio: `microsoft/vscode`
- Commit: `fd0fb9bd7bdfd69b087eeff6555ab739d558b7d5` (v1.152.0)
- Se descarga como tarball en CI (`codeload.github.com`), sin `.git`.
- `BUILD_SOURCEVERSION=<commit>` se exporta antes del bundle para que `getVersion()` incruste el commit en `product.json`/producto.

Para actualizar: cambiar `VSCODE_COMMIT` en `.github/workflows/android.yml` y revisar el punto de parcheo de `web.main.ts` en `scripts/apply-vscode-overlay.py` (las cadenas deben coincidir exactamente una vez). Los offsets de runtime no dependen de esta versión.

## Overlay (`vscode-overlay/`)

`scripts/apply-vscode-overlay.py --vscode <árbol>`:

1. Copia `vscode-overlay/src/**` dentro de `<árbol>/src/**`.
2. Parchea `src/vs/workbench/browser/web.main.ts`:
   - Elimina el import de `HTMLFileSystemProvider` y el de `WebFileSystemAccess`.
   - Sustituye el registro condicional de `HTMLFileSystemProvider` para `Schemas.file` por
     `fileService.registerProvider(Schemas.file, new VsdroidFileSystemProvider(logService));`.
3. Parchea `product.json`: branding (`vsdroid`, `.vsdroid`, `urlProtocol: vsdroid`), sin `extensionsGallery`, `enableTelemetry: false` y **sin las claves del agente de IA** (`defaultChatAgent`, `agentsTelemetryAppName`, `voiceWsUrl`, `sessionsWindowAllowedExtensions` — ver `archive/ai-agent/README.md`).
4. Stagea en `.build/web/extensions` las extensiones integradas:
   - Las 9 con código (`scripts/vscode_web_targets.py` es la fuente única): valida que los outputs de `build-vscode-extensions.py` existan, copia solo archivos/directorios runtime (`dist`, `client/dist`, `server/dist`, `media`, `notebook-out`, `schemas`, …) sin `.map`/`node_modules`, y sanitiza el manifest como upstream.
   - El resto de declarativas: sin `main`/`browser` y sin `contributes` de `debuggers`, `terminal` o `typescriptServerPlugins`.
   El bundle embebe esa lista como extensiones integradas del workbench (`scanBuiltinExtensions` sobre `.build/web/extensions`).

`VsdroidFileSystemProvider` implementa `file` sobre el puente `window.vsdroidNative` (ver `docs/ARCHITECTURE.md`). Implementa `IFileSystemProviderWithFileReadWriteCapability` e `IFileSystemProviderWithFileFolderCopyCapability`, sin `Trash`. El watcher hace polling: snapshot recursivo nativo (`fsSnapshot`, límite de entradas) diffado en cliente, con eventos `onDidChangeFile`.

## Compilación de extensiones web

`scripts/build-vscode-extensions.py --vscode <árbol>` ejecuta, por cada una de
las 9 extensiones de `scripts/vscode_web_targets.py`, sus scripts esbuild con
`cwd=extensions/<ext>` (Node 24 ejecuta los `.mts` directamente; esbuild resuelve
desde `extensions/node_modules`, cubierto por el `pnpm install` raíz) y valida
las salidas exactas. Los scripts de esbuild no lanzan excepciones: fijan
`process.exitCode`, así que el fallo se detecta por código de salida. Debe
ejecutarse ANTES del overlay (el staging valida sus outputs).

## Bundle web

En el árbol parcheado:

```bash
mkdir -p src/vs/base/browser/ui/codicons/codicon
cp node_modules/@vscode/codicons/dist/codicon.ttf src/vs/base/browser/ui/codicons/codicon/codicon.ttf
BUILD_SOURCEVERSION=<commit> node build/next/index.ts bundle --target web --nls --minify --out out-vscode-web
```

- Node 24 ejecuta los `.ts` del build directamente (como los scripts oficiales del repo).
- Dependencias: `pnpm install --frozen-lockfile --ignore-scripts` en la raíz y en `build/` (no se ejecutan scripts nativos; no hace falta Electron ni compilar módulos nativos).
- El target `web` genera JS ESM con `packages: 'external'`, CSS sidecar para los mains, workers, recursos copiados (iframe del extension host, webview pre, medios), NLS (`out/nls.messages.js` con `globalThis._VSCODE_NLS_MESSAGES`) y los bundles auxiliares de dev-tunnels y agent-host crypto.
- `packages: 'external'`: todo import bare que quede en el bundle fallaría en el navegador. `assemble-vscode-web.py` comprueba que el bundle principal no contenga imports estáticos bare.

## Ensamblado de assets

`scripts/assemble-vscode-web.py` produce el árbol servido por la WebView:

1. Copia `out-vscode-web/` → `out/` (sin `.map` ni `nls.*.json` auxiliares).
2. Copia `.build/web/extensions/*` → `extensions/` (declarativas + las 9 compiladas).
3. Copia `vscode-overlay/web/index.html` y `shell.js` a la raíz.
4. Empaqueta con `npm pack` las dependencias runtime (versiones fijadas) y extrae el contenido en `node_modules/`:
   - `vscode-oniguruma@1.7.0`, `vscode-textmate@9.4.1`
   - `@vscode/diff@0.0.2-184`, `@vscode/vscode-languagedetection@1.0.23`
   - `@vscode/iconv-lite-umd@0.7.1`, `jschardet@3.1.4`, `katex@0.16.47`
   - `tas-client@0.4.6`, `@microsoft/1ds-core-js@3.2.13`, `@microsoft/1ds-post-js@3.2.13`
5. Valida archivos requeridos (incluidos los outputs de las 9 extensiones, generados desde `vscode_web_targets.py`), globs requeridos (`.d.ts` de TypeScript, packs de idioma, fuentes KaTeX) y ausencia de bare imports estáticos en el bundle principal.

Notas:

- `vscode-regexp-languagedetection` está referenciado por el código de detección de lenguaje pero no existe en npm ni en `remote/web/package.json` de este commit; su carga falla silenciosamente y se usa la detección neuronal (`@vscode/vscode-languagedetection`).
- `vsda` (firma del marketplace) no se empaqueta: sin marketplace no se usa.
- `@xterm/*` y `@vscode/tree-sitter-wasm` no se empaquetan en la Fase 1 (terminal/árbol sintáctico deshabilitados); añadirlos a `RUNTIME_PACKAGES` si se habilitan.

## Shell web (`vscode-overlay/web/`)

- `index.html`: viewport móvil sin zoom (`viewport-fit=cover`), fondo `#1f1f1f`, overlay de carga/error, `_VSCODE_FILE_ROOT = new URL('./out/', document.baseURI)`, CSS del workbench, barra superior propia (`#vsdroid-topbar`, 48 px + `safe-area-inset-top`, botones táctiles 44×44 con codicons), contenedor `#vsdroid-workbench`, CSS del quick input a ancho completo (`!important` sobre los estilos inline de `updateLayout`), `out/nls.messages.js` y `shell.js` como módulos.
- `shell.js`: importa `commands`, `create` y `URI` de `out/vs/workbench/workbench.web.main.internal.js`; implementa `window.__vsdroidResolve` y `window.vsdroidNative`; construye `workspaceProvider` con `folderUri = URI.file(androidBridge.defaultWorkspace())` y llama `create(#vsdroid-workbench, …)`:

```js
create(document.getElementById('vsdroid-workbench'), {
  workspaceProvider,
  enableWorkspaceTrust: false,
  configurationDefaults: {
    'chat.disableAIFeatures': true,
    'window.menuBarVisibility': 'hidden',
    'window.commandCenter': false,
    'workbench.activityBar.location': 'hidden',
    'workbench.layoutControl.enabled': false,
    'workbench.startupEditor': 'none',
    'telemetry.telemetryLevel': 'off',
    'extensions.autoCheckUpdates': false,
    'extensions.autoUpdate': false
  }
});
```

Con esas settings `shouldShowCustomTitleBar()` da `false` y el workbench no pinta titlebar ni activity bar: la barra superior es la de vsdroid. `getClientArea(#vsdroid-workbench)` usa `clientWidth/Height` del div, así que el grid queda exactamente bajo la barra.

- **Barra superior**: botones que ejecutan comandos oficiales del workbench — atrás (`window.vsdroidBack`), explorador (`workbench.view.explorer` / `workbench.action.closeSidebar`), búsqueda (`search.action.openEditor`), abrir rápido (`workbench.action.quickOpen`), comandos (`workbench.action.showCommands`), guardar (`workbench.action.files.save`). Los glifos codicon se inyecta en runtime por el registro de iconos del workbench.
- **`window.vsdroidBack()`** (botón atrás hardware/gesto, invocado desde `MainActivity`): cierra en orden quick input (Escape sintético + `workbench.action.closeQuickOpen`) → panel lateral → panel → barra auxiliar; si nada estaba abierto devuelve `false` y la app sale.

No se pasan `urlCallbackProvider`, `secretStorageProvider` ni `webviewEndpoint`: son opcionales en esta versión; sin ellos no hay callbacks OAuth ni webviews de extensiones.

## Restricciones y pendientes

- El proveedor `file` solo sirve la carpeta del workspace; `URI.file` de rutas externas se rechaza con `NoPermissions`.
- El watcher es polling (intervalo fijo + límite de entradas): cambios externos aparecen con retardo, no instantáneos.
- Sin red: las peticiones HTTP(S) que no sean `appassets.androidplatform.net/assets/vscode/…` se bloquean (403).
- El explorador usa el split nativo del grid (tamaño recordado por el workbench); un overlay flotante que no recorte el editor exigiría tocar el modelo del grid (`setSize` no está expuesto por `commands`).
- Posibles mejoras Fase 2: gestor de varias carpetas/archivos abiertos vía SAF, watcher nativo (`FileObserver`), terminal local, extension host web con más extensiones, atajos configurables para teclado físico.
