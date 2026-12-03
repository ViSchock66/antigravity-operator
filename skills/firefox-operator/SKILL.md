---
name: firefox-operator
description: Silenciosa automatización de Mozilla Firefox personal vía WebExtension + Native Messaging (`operator_firefox_*`) con soporte same-origin iframes y fallback privado `playwright-core`.
---

# Firefox Operator (`operator_firefox_*`)

Usa estas herramientas del servidor MCP `antigravity-operator` para operar la sesión real de Firefox del usuario en segundo plano o entregarle pestañas listas para interactuar:

- `operator_firefox_status`: Verifica la extensión **Antigravity Operator** de Firefox (`com.antigravity.operator`), lista las pestañas abiertas (con `groupId`), los grupos nativos (`tabGroups`) y el estado del fallback `playwright-core`.
- `operator_firefox_open`: Abre una URL en Firefox.
  - **Modo 1 (Trabajo interno del agente):** `active: false`, `for_user: false`. Usa `engine: "auto"` o `"playwright"` para sitios públicos sin login y `engine: "extension"` para sesión real (auto-lanza Firefox minimizado si estaba cerrado).
  - **Modo 2 (Entrega / Handoff al usuario):** pasa `for_user: true` (fuerza `engine: "extension"`, **nunca `playwright`**), abre en la ventana principal visible (restaurándola si estaba minimizada con `ensure_window_visible: true`) para que el usuario pueda interactuar directamente.
- `operator_firefox_snapshot`: Lee elementos interactivos (incluidos iframes same-origin), texto y captura JPEG de una pestaña sin robar foco.
- `operator_firefox_act`: Ejecuta lotes de acciones (`click`, `click_element`, `click_selector`, `click_text`, `type`, `key`, `scroll`, `navigate`, `wait`, `eval`, `handoff`, `reveal_tab`, `group_tabs`, `ungroup_tabs`) y devuelve snapshot actualizado. Soporta `for_user: true`, `ensure_window_visible: true` y `active: true` para la entrega final. Nota: `upload_file` local requiere Chrome CDP o `engine: "playwright"`.
- `operator_firefox_group_tabs`: Crea, nombra, colorea (`grey`, `blue`, `red`, `yellow`, `green`, `pink`, `purple`, `cyan`, `orange`), colapsa/expande, lista o desagrupa grupos nativos de pestañas en Firefox 140+ **100 % en silencio** (sin tocar el mouse ni robar foco).
- `operator_firefox_close_tab`: Cierra únicamente pestañas creadas por tu sesión del agente (el broker compartido aísla `ownedTabs` por sesión; prohibido pasar `force: true` salvo orden explícita).

## Modos de operación

1. **Modo 1 (solo agente):** Para sitios públicos sin login donde el usuario no pidió ver la página, usa `engine: "playwright"` para no añadir pestañas visibles a Firefox.
2. **Modo 2 (entrega al usuario):** Si el usuario pidió abrir o dejar pestañas abiertas en Firefox, **prohibido usar `engine: "playwright"`**: usa siempre `engine: "extension"` con `for_user: true` (o termina con `{ type: "handoff", active: true }` en `act`) para asegurar que queden en su ventana visible de Firefox.
3. **Modo Ultra-Token (`format: "auto"` por defecto):** devuelve Markdown numerado (`[N]` usable como `ref`/`index`), `viewport_only: true`, sin screenshot por defecto y con `diff` automático en `act`. Escala solo a captura visual en páginas `<canvas>`/opacas; pasa `format: "full"` o `include_screenshot: true` si necesitas JSON crudo o inspección visual.
