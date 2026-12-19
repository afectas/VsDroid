# Validación de cierre de Fase 1 (dispositivo)

Checklist para validar el APK debug en el teléfono antes de dar por cerrada la
Fase 1. El teléfono no compila: instala el APK que CI deja en
`/sdcard/Download/vsdroid-debug.apk`.

## Arranque

- [ ] Instalación limpia (o actualización sobre la anterior) y primer arranque.
- [ ] El workbench monta y desaparece el overlay «Cargando vsdroid…».
- [ ] No hay errores en pantalla ni pantalla en blanco.
- [ ] El workspace de ejemplo (`welcome.md`, `src/main.rs`) aparece en el explorador.

## Editor y archivos

- [ ] Abrir `welcome.md` y `src/main.rs`; se ven pestañas y contenido.
- [ ] Escribir texto con el teclado en pantalla; el cursor y la selección responden.
- [ ] Crear un archivo nuevo desde el explorador o la paleta (`File: New Text File`).
- [ ] Guardar (botón Guardar y `Ctrl+S`/autoguardado); el indicador de sucio desaparece.
- [ ] Cerrar y reabrir la app: el archivo guardado conserva el contenido.
- [ ] Crear carpeta, renombrar archivo/carpeta, borrar archivo/carpeta.
- [ ] Editar el mismo archivo desde otra app (o USB) y volver: el explorador se refresca.
- [ ] Rotar el teléfono: el editor y las pestañas no se pierden.
- [ ] Matar la app desde recientes y reabrir: se restauran pestañas y estado del workbench.

## Autocompletar y servicios de lenguaje

- [ ] Aislamiento cross-origin: en `chrome://inspect` (debug remoto de la WebView), `window.crossOriginIsolated === true` en la página. Si es `false`, el worker de TypeScript no tendrá SharedArrayBuffer.
- [ ] `src/main.ts` o `.ts`/`.tsx`: abrir y escribir `const x = `; aparecen sugerencias de TypeScript (primera carga del tsserver puede tardar unos segundos; en logcat `vsdroid-web` debe verse el worker arrancar sin errores de SAB).
- [ ] Diagnósticos TS: un error de tipo subraya en rojo y aparece en Problemas.
- [ ] `.json`: escribir dentro de un objeto; aparecen sugerencias y errores de sintaxis.
- [ ] `.css`: escribir una propiedad; aparecen sugerencias.
- [ ] `.html`: escribir dentro de `<body>`; aparecen sugerencias de etiquetas.
- [ ] `.md`: vista previa (botón del editor o paleta `Markdown: Open Preview`); probar también con fórmula `$$E=mc^2$$` (KaTeX).
- [ ] Emmet: en un `.html`, escribir `div.class` y expandir con la sugerencia.
- [ ] Los diagnósticos no bloquean la edición ni congelan la UI (los servidores corren en workers).

## UI móvil

- [ ] La barra superior muestra las acciones móviles (atrás, archivos, buscar, abrir, comandos, guardar) con iconos codicon visibles.
- [ ] El explorador se abre/cierra con el botón de archivos (panel lateral del workbench); al cerrarlo el editor vuelve a ancho completo.
- [ ] La búsqueda abre la vista de búsqueda en el panel lateral.
- [ ] La paleta de comandos y «Abrir rápido» se ven a ancho completo, bajo la barra superior, y son tocables.
- [ ] El panel de problemas (si se abre) cabe en pantalla.
- [ ] No aparece titlebar/activity bar/command center propios del workbench.
- [ ] No aparecen entradas de IA/Copilot/chat/agente en la UI.
- [ ] No aparecen extensiones/marketplace ni source control/depuración/terminal vacíos.

## Navegación y botón atrás

- [ ] Con la paleta o «Abrir rápido» abiertos, Atrás cierra el diálogo.
- [ ] Con el explorador abierto, Atrás cierra el panel.
- [ ] Sin diálogo ni explorador, Atrás sale de la app.
- [ ] Los gestos de navegación de Android se comportan igual que el botón Atrás.

## Red y offline

- [ ] La app funciona sin conexión.
- [ ] Ningún intento de red externo rompe el arranque ni el autocompletado.
- [ ] No hay telemetría ni peticiones a marketplace.
