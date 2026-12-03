---
name: chrome-operator
description: Silenciosa automatización de Google Chrome personal vía Chrome DevTools Protocol nativo (`operator_chrome_*` v1.1) con iframes, uploads, auto-detach y fallback privado `playwright-core` sin usar `@playwright/mcp` global.
---

# Chrome Operator (`operator_chrome_*` v1.1)

Usa estas herramientas del servidor MCP `antigravity-operator` para operar la sesión real de Chrome del usuario (Gmail, LinkedIn, portales) en segundo plano, entregarle pestañas listas para interactuar, o usar el fallback headless privado:

- `operator_chrome_status`: Verifica la extensión MV3 **Antigravity Operator**, lista las pestañas abiertas (con `groupId`), los grupos nativos (`tabGroups`) y el estado del fallback `playwright-core` privado.
- `operator_chrome_open`: Abre una URL en Chrome.
  - **Modo 1 (Trabajo interno del agente):** `active: false` y `for_user: false`. Con `engine: "auto"` usa la extensión real primero y cae a `playwright` headless si Chrome no está conectado; `engine: "extension"` auto-lanza Chrome minimizado si está cerrado; `engine: "playwright"` fuerza headless aislado.
  - **Modo 2 (Entrega / Handoff al usuario):** pasa `for_user: true` (fuerza `engine: "extension"`, **nunca `playwright`**), enruta a la ventana principal visible (restaurándola desde minimizado si hace falta con `ensure_window_visible: true`), y hace `detach: true` automáticamente para quitar el banner amarillo.
- `operator_chrome_snapshot`: Lee elementos interactivos (incluyendo **iframes**), texto, diálogos recientes y captura JPEG inline de una pestaña (`tab_id`) sin robar foco.
- `operator_chrome_act`: Ejecuta lotes de acciones (`click`, `click_element`, `click_selector`, `click_text`, `type`, `upload_file`, `handle_dialog`, `set_download_dir`, `key`, `scroll`, `navigate`, `wait`, `eval`, `detach`, `handoff`, `reveal_tab`, `group_tabs`, `ungroup_tabs`) en un solo round-trip. Soporta `for_user: true`, `ensure_window_visible: true` y `active: true` para el paso final de entrega.
- `operator_chrome_group_tabs`: Crea, nombra, colorea (`grey`, `blue`, `red`, `yellow`, `green`, `pink`, `purple`, `cyan`, `orange`), colapsa/expande, lista o desagrupa grupos nativos de pestañas en Chrome **100 % en silencio** (sin tocar el mouse, sin robar foco y sin adjuntar el debugger).
- `operator_chrome_close_tab`: Cierra únicamente pestañas creadas por tu sesión del agente o por el fallback Playwright (`tab_id >= 900000`). Requiere `force: true` para pestañas del usuario (prohibido salvo orden explícita).

## Modos de operación y buenas prácticas

1. **Modo 1 — Trabajo interno del agente** (solo investigar/leer para responder, sin dejar pestañas al usuario):
   - Para sitios públicos sin login o scraping paralelo, usa `engine: "playwright"` (aislado por sesión, incluida la carpeta de descargas).
   - Para sesiones reales en silencio, usa `engine: "extension"` con `active: false` y `for_user: false`. Si Chrome está cerrado (`connected: false`), `operator_chrome_open` con `engine: "extension"` lo auto-arranca minimizado de forma limpia (nunca lances `--new-window about:blank` manualmente).
2. **Modo 2 — Entrega / Handoff al usuario** ("ábreme Chrome", "déjame las pestañas listas", "para yo interactuar"):
   - **Prohibido `engine: "playwright"`** (incluso para páginas públicas): usa siempre `engine: "extension"` y `for_user: true`.
   - Si realizas varios pasos previos (filtrar, rellenar formularios), mantén `active: false` en los pasos intermedios y en el último paso pasa `for_user: true` (o incluye `{ type: "handoff", active: true }`) para dejar la ventana principal en estado `"normal"` (visible) y sin banner de depuración.
3. El broker compartido (`pipe-broker.mjs`) aísla `ownedTabs` por sesión MCP (`clientId`); guarda y pasa tu propio `tab_id` y nunca uses `force: true` en `close_tab` salvo petición explícita.
4. Para subir archivos (ej. documentos en `<input type="file">`) usa `{ type: "upload_file", files: "C:\\ruta\\archivo.pdf" }` vía Chrome CDP o Playwright fallback.
5. **Modo Ultra-Token (`format: "auto"` por defecto):** devuelve Markdown numerado (`[0]`, `[1]`... usables como `ref` o `index`), `viewport_only: true`, sin screenshot innecesario y con `diff` automático en `act` cuando no cambia la vista. Escala solo a captura visual en páginas `<canvas>`/opacas; pasa `format: "full"` o `include_screenshot: true` cuando necesites JSON crudo, coordenadas exactas o inspección visual.
