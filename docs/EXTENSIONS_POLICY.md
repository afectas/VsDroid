# Política de extensiones

vsdroid no incluye marketplace ni sistema de extensiones ejecutables.

## Qué se incluye

Solo extensiones integradas **declarativas** del árbol de VS Code, stageadas en `.build/web/extensions` durante el build:

- `sin main` y `sin browser` (no tienen código ejecutable);
- sin contribuciones `debuggers`, `terminal` ni `typescriptServerPlugins`.

En la práctica: temas (`theme-defaults`, `theme-seti`, temas de iconos), gramáticas TextMate, configuración de lenguajes, snippets y otros aportes puramente declarativos. La lista exacta la determina `scripts/apply-vscode-overlay.py` en cada build y queda embebida en el bundle como `builtinExtensions`.

## Qué no se incluye

- `extensionsGallery` en `product.json` (no hay instalación desde marketplace).
- Extensiones con `main` o `browser` (requieren extension host y código JS que no se empaqueta).
- Extensiones de depuración, terminal o servidores de lenguaje TypeScript.
- Red: las peticiones externas del WebView se bloquean; la app es offline por diseño en la Fase 1.

## Consecuencias

- Sin resaltado semántico ni autocompletado de servidores de lenguaje: el editor usa el tokenizador TextMate y las gramáticas integradas.
- Las vistas que dependen de extensiones con código (chat, Copilot, git, terminal, depuración, notebooks) no funcionan; los comandos que intenten cargarlas fallarán o quedarán vacíos.
- Cualquier cambio futuro para habilitar extensiones con código exige empaquetar el extension host web (`extensionHostWorkerMain` ya se genera en el bundle), servir módulos de extensión y decidir una fuente de instalación; hoy está fuera de alcance.
