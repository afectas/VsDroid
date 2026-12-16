# Poda aplicada a la base Code - OSS

Este directorio contiene una copia podada de `microsoft/vscode` (clon superficial de `main`, diciembre 2026) usada solo como referencia de porteo. No se compila ni se empaqueta en la APK.

## Eliminado del árbol original

### Sistema de extensiones y plugins
- `extensions/` (todas las extensiones integradas)
- `src/vs/workbench/api/` (extension host)
- `src/vs/workbench/services/extensions/`
- `src/vs/workbench/contrib/extensions/`
- `src/vs/platform/extensionManagement/`
- `src/vs/platform/extensions/`
- `src/vs/platform/extensionRecommendations/`
- `src/vs/platform/extensionResourceLoader/`
- `src/vs/platform/customizationMarketplace/`
- `src/vs/platform/agentPlugins/`
- `src/vs/platform/languagePacks/`
- `src/vs/platform/artifactIntegrations/`

### Stack AI / agentes / sesiones
- `src/vs/sessions/`
- `src/vs/workbench/contrib/chat/`, `chatWindow/`, `inlineChat/`, `inlineCompletions/`, `agentsVoice/`, `aiToolUsage/`, `mcp/`, `remoteCodingAgents/`
- `src/vs/workbench/contrib/sessions/`
- `src/vs/platform/agentHost/`, `chat/`, `mcp/`

### Remoto y túneles
- `src/vs/workbench/contrib/remote/`, `remoteTunnel/`
- `src/vs/platform/remote/`, `remoteTunnel/`, `tunnel/`

### Infraestructura de build/entrega no aplicable a Android
- `build/`, `cli/`, `remote/`, `test/`, `scripts/`
- `.github/`, `.vscode/`, `.devcontainer/`, `.agents/`, `.config/`, `.eslint-plugin-local/`
- `gulpfile.mjs`, `eslint.config.js`, `oxlint.config.ts`, lockfiles y configuración de pnpm

### Tests y fixtures
- Todos los directorios `test/` dentro de `src/` (298 directorios, ~133 MB en el clon original).

### Conservado
- `src/vs/base`, `src/vs/editor`, `src/vs/platform` (sin lo listado), `src/vs/workbench` (sin lo listado), `src/vs/code`, `src/vs/server`, `resources/`, `product.json`, `package.json`, licencias y avisos.
