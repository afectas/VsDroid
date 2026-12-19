# Agente de IA — retirado en la Fase 1, archivado para el futuro

## Qué se retiró

vsdroid no incluye la maquinaria de IA integrada de VS Code (Copilot/Chat/agent
host). La Fase 1 es un editor offline: sin cuentas, sin red y sin proveedores
de modelos. El código del agente **no era propio** — es el que trae upstream
`microsoft/vscode` — así que la retirada se hizo por configuración, no borrando
fuente, para que reaparecerla sea barato.

## Cambios aplicados

1. **`product.json`** (script `scripts/apply-vscode-overlay.py`, constante
   `AI_AGENT_PRODUCT_KEYS`). Claves eliminadas del producto empaquetado:

   | Clave | Papel upstream |
   |---|---|
   | `defaultChatAgent` | Registra el agente de chat por defecto; alimenta `EXTENSION_UNIFICATION_EXTENSION_IDS` y el punto de entrada del agente |
   | `agentsTelemetryAppName` | Nombre de app para telemetría del agente |
   | `voiceWsUrl` | Endpoint WebSocket de voz |
   | `sessionsWindowAllowedExtensions` | Ventanas "sessions" con agentes |

   Quitarlas es seguro en el árbol fijado (`fd0fb9bd` / v1.152.0): los
   consumidores usan guardas — `abstractExtensionManagementService.ts:1001` y
   `configurationRegistry.ts:1267` acceden vía ternario sobre
   `product.defaultChatAgent`, y `workspacesHistoryMainService.ts:400` /
   `codexAccountService.ts:66` comprueban `getValue(...) !== true` pero solo
   montan el agente si existe `agentHost` (web sin las claves de producto no lo
   construye).

2. **`configurationDefaults`** en `vscode-overlay/web/shell.js`:
   `'chat.disableAIFeatures': true`. La setting vive en
   `src/vs/platform/chat/common/chatSettings.ts`
   (`ChatAIDisabledSettingId`) y desactiva la superficie de chat/IA en todo el
   workbench (consumidores con optional chaining).

3. **Marketplace ya deshabilitado** (`extensionsGallery` fuera de
   product.json), de modo que ninguna extensión de agente externa puede
   instalarse.

## Cómo reimplementarlo (fase futura)

1. **Producto**: reintroducir las claves de la tabla en
   `scripts/apply-vscode-overlay.py` — quitarlas de `AI_AGENT_PRODUCT_KEYS` y
   añadir los valores que correspondan al proveedor elegido.
2. **Shell**: eliminar `'chat.disableAIFeatures': true` de `MOBILE_DEFAULTS`
   en `vscode-overlay/web/shell.js`.
3. **Backend del agente**: decidir entre
   - un `agentHost` propio servido desde el núcleo Rust/JNI (el agente habla
     con el workspace vía el bridge `window.vsdroidNative`), o
   - una extensión web de agente empaquetada como las otras 9 (ver
     `docs/EXTENSIONS_POLICY.md`) con un provider de modelos propio.
4. **UI**: la parte chat del workbench (part `CHAT_PART`) se registra en el
   grid junto al editor; en móvil conviene presentarla como el panel
   auxiliar/overlay igual que el explorador. Revisar
   `src/vs/workbench/contrib/chat/` en el commit fijado para los puntos de
   entrada (`ChatAgentHost`, `defaultChatAgent` en `configurationRegistry`).
5. **Red**: `MainActivity.kt` bloquea todo http/https salvo el origen
   `appassets.androidplatform.net`; un agente necesita abrir una excepción
   explícita (dominio del proveedor) en `shouldInterceptRequest` y en
   `shouldOverrideUrlLoading`, o un canal propio vía `AndroidBridge`.

## Estado

- Fase 1: retirado (config, no código).
- Nada de este archivo vuelve a activarse sin decisión explícita de diseño.
