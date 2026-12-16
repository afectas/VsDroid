# Mapa de porteo VS Code → vsdroid

VS Code es TypeScript/Electron. vsdroid es un host Android Kotlin + frontend TypeScript/Preact en WebView + núcleo Rust. No existe conversión automática: cada componente se reescribe o se descarta por etapas. `upstream/vscode/` es la referencia de diseño y algoritmos.

## Componentes

| VS Code (referencia) | vsdroid | Estado |
|---|---|---|
| Modelo de texto (`src/vs/editor/common/model`) | `vsdroid-core::buffer` (gap buffer, líneas, undo/redo) | Núcleo implementado; faltan piezas (edits por rangos múltiples, EOL normalizado, decoraciones) |
| Sistema de archivos y workspace (`src/vs/platform/files`, `src/vs/platform/workspace`) | `vsdroid-core::fsio`, `vsdroid-core::workspace` | Implementado (árbol, read/write atómico, ignorados) |
| Búsqueda (`src/vs/workbench/contrib/search`) | `vsdroid-core::search` + `frontend/src/ui/SearchPane.tsx` | Implementado literal/regex; faltan replace global, include/exclude |
| Detección de lenguaje (`src/vs/workbench/contrib/languageDetection`) | `vsdroid-core::language` | Implementado por extensión/nombre |
| Editor visual (Monaco) | `frontend/src/ui/EditorPane.tsx` (`<textarea>` + utilidades `text.ts`) | MVP; faltan resaltado, números de línea, plegado, selección múltiple |
| Explorador lateral (`src/vs/workbench/contrib/files`) | `frontend/src/ui/FilesPane.tsx` | MVP |
| Estado de la ventana / workbench (`src/vs/workbench/browser`) | `frontend/src/app.tsx` (estado de paneles, pestañas, búsqueda) | MVP |
| Comandos / keybindings (`src/vs/platform/commands`, `keybinding`) | — | Pendiente (etapa 3) |
| Configuración (`src/vs/platform/configuration`) | `Bridge.getPref/setPref` (solo workspace root) | Parcial; pendiente etapa 3 |
| Terminal / debug / SCM / notebooks | — | Fuera de alcance MVP; referencia parcial retenida o eliminada |
| Extension host, API de extensiones, marketplace | Eliminado | Política: sin extensiones |
| Electron main/renderer, remote server, CLI, build Node | Eliminado | No aplica a Android |
| Chat / agentes / sesiones / MCP | Eliminado | Fuera de alcance |

## Etapas

- **Etapa 0 — Base y esqueleto (completada)**: clon depurado, licencias, arquitectura, núcleo Rust con tests, puente JNI, frontend TypeScript con mock y tests, host Android WebView + bridge, workflow de CI (Rust, frontend y APK).
- **Etapa 1 — Editor utilizable**: números de línea, resaltado de sintaxis (tokenizador Rust), deshacer/rehacer conectado a `EditorBuffer` por JNI, búsqueda con reemplazo, renombrar/crear/borrar archivos, abrir workspace vía SAF o ruta.
- **Etapa 2 — Núcleo de edición avanzado**: ediciones incrementales por rangos, multi-cursor, plegado, indentación automática, portar piezas de `src/vs/editor/common/model` a Rust con tests.
- **Etapa 3 — Workbench**: comandos, atajos, configuración persistente, layout de paneles, paleta de comandos.
- **Etapa 4 — Herramientas**: terminal (PTY nativo en Rust), tareas, búsqueda en archivos con filtros, historial local.
- **Etapa 5 — Distribución**: build release firmada, optimización de tamaño (LTO, `strip`), pruebas en dispositivo.

## Reglas de porteo

1. La lógica de edición, archivos, búsqueda y lenguaje se porta a Rust con tests; el frontend TypeScript solo maneja estado de presentación y llamadas a la API del núcleo.
2. Cada cambio de comportamiento se anota en este mapa.
3. Nada de `upstream/vscode/` se compila en la APK.
4. Los avisos de licencia de VS Code se mantienen mientras exista código derivado o de referencia en el repo.
