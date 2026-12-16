# Política de extensiones

vsdroid no tiene sistema de extensiones. Esa decisión es estructural, no una preferencia de UI.

## Prohibido en la arquitectura

- Cargar código de terceros en tiempo de ejecución (JS, wasm, dex dinámico, `.so` descargados).
- Mantener un proceso host de extensiones o un protocolo de activación de contribuciones.
- Marketplace, catálogo de extensiones, instalación o recomendaciones.
- Webviews cargando código remoto o de terceros para aportar funcionalidad tipo extensión. (La UI propia empaquetada en `assets/web` como asset estático de la app no es un mecanismo de extensión.)
- Extensiones integradas empaquetadas como complementos desacoplables.

## Consecuencias

- Toda capacidad (lenguajes, búsqueda, edición, herramientas) se compila dentro de la APK.
- El frontend TypeScript es código propio del proyecto, empaquetado con esbuild en tiempo de build y servido desde `file:///android_asset/web/` con CSP restrictiva; no se actualiza ni se descarga en tiempo de ejecución.
- Añadir un lenguaje o una función implica código en `vsdroid-core`/Kotlin/TS y una build nueva.
- No hay superficie de ataque de extensiones maliciosas ni actualizaciones silenciosas de plugins.
- Los archivos de configuración de VS Code orientados a extensiones no se interpretan.

## Qué se eliminó de la base VS Code

- `extensions/` — extensiones integradas (97 MB en el clon original).
- `src/vs/workbench/api/` — implementación del extension host y API de extensiones.
- `src/vs/workbench/services/extensions/` — servicio de gestión de extensiones en el workbench.
- `src/vs/workbench/contrib/extensions/` — UI del marketplace y gestor de extensiones.
- `src/vs/platform/extensionManagement/`, `extensions/`, `extensionRecommendations/`, `extensionResourceLoader/`, `customizationMarketplace/`, `agentPlugins/` — plataforma de instalación, carga y recomendación.
- `src/vs/platform/languagePacks/` — packs de idioma descargables (modelo de complemento).
- `product.json` conserva `builtInExtensions` como referencia histórica, pero nada en vsdroid lo consume.

Lista completa de poda: `upstream/vscode/REMOVED.md`.
