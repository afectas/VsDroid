# Política de extensiones

vsdroid no incluye marketplace ni instalación de extensiones. Solo se empaquetan
extensiones **integradas** del árbol de VS Code, stageadas en
`.build/web/extensions` durante el build.

## Extensiones con código compilado (9)

Compiladas por `scripts/build-vscode-extensions.py` (los esbuild scripts de
upstream, ejecutados con Node 24) y stageadas por
`scripts/apply-vscode-overlay.py` con `sanitize` idéntico al de upstream
(`fromLocal()` en `build/lib/extensions.ts`: se borran `scripts`,
`dependencies` y `devDependencies` del manifest; `main` se reescribe
`/out/` → `/dist/`):

| Extensión | Qué aporta | Salidas clave |
|---|---|---|
| `typescript-language-features` | IntelliSense, diagnósticos, quick fix para JS/TS | `dist/browser/extension.js`, `dist/browser/typescript/tsserver.web.js` + librerías `.d.ts` |
| `json-language-features` | Esquemas, validación, autocompletado JSON | `client/dist/browser/jsonClientMain.js`, `server/dist/browser/jsonServerMain.js` |
| `css-language-features` | Autocompletado y validación CSS/SCSS/LESS | `client/dist/browser/cssClientMain.js`, `server/dist/browser/cssServerMain.js` |
| `html-language-features` | Autocompletado y validación HTML | `client/dist/browser/htmlClientMain.js`, `server/dist/browser/htmlServerMain.js` |
| `markdown-language-features` | Preview, editor de markdown, renderer de notebook | `dist/browser/extension.js`, `dist/browser/serverWorkerMain.js`, `media/index.js`+`pre.js`, `notebook-out/index.js`, `markdown-editor-out/editor.js` |
| `markdown-math` | Fórmulas KaTeX en markdown | `dist/browser/extension.js`, `notebook-out/katex.js`+css+fonts |
| `emmet` | Expansión Emmet en HTML/CSS | `dist/browser/emmetBrowserMain.js` |
| `references-view` | Panel de referencias/implmentaciones | `dist/browser/extension.js` |
| `merge-conflict` | Decoraciones y comandos de conflictos | `dist/browser/mergeConflictMain.js` |

Los servidores de lenguaje corren como **web workers** dentro de la WebView
(patrón LSP de vscode.dev). El worker de TypeScript necesita
`crossOriginIsolated` (SharedArrayBuffer): `MainActivity.kt` añade
COOP/COEP/CORP a todas las respuestas del origen local.

## Extensiones declarativas (resto)

Todas las que no tienen `main` ni `browser` y no contribuyen `debuggers`,
`terminal` ni `typescriptServerPlugins` (espejo exacto de `isWebExtension()`
de upstream, restricción aparte de "sin código"): temas, gramáticas TextMate,
configuración de lenguajes, snippets. Se copian tal cual al staging.

## Excluidas deliberadamente

Del total de extensiones upstream con `browser`, estas 11 **no** se empaquetan
en la Fase 1 (necesitan red, git, terminal, notebooks o IA):

`configuration-editing`, `extension-editing`, `git-base`,
`github-authentication`, `ipynb`, `mermaid-markdown-features`, `npm`,
`pdf-preview`, `search-result`, `simple-browser`, `vscode-test-resolver`.

Las que solo tienen `main` (Node/Electron) tampoco se empaquetan: no corren en
web.

## Qué no se incluye

- `extensionsGallery` en `product.json` (no hay instalación desde marketplace).
- Extensiones con `main` (Node) o cualquiera de las 11 excluidas de arriba.
- Red: las peticiones externas del WebView se bloquean; la app es offline por
  diseño en la Fase 1.
- La maquinaria de IA integrada (Copilot/Chat/agent host): retirada por
  configuración, archivada en `archive/ai-agent/README.md`.

## Consecuencias

- Autocompletado/diagnósticos reales en TS/JS, JSON, CSS y HTML vía servidores
  de lenguaje web; el resto de lenguajes usan el tokenizador TextMate.
- Los contributions de las 11 excluidas (git, github auth, notebooks,
  simple-browser, npm…) no funcionan; sus comandos quedan vacíos o fallan.
- Habilitar más extensiones con código exige ampliar
  `scripts/vscode_web_targets.py` (scripts + outputs + runtime), revisar sus
  dependencias runtime (`node_modules/` del asset tree) y sus workers.
