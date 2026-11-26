---
name: firefox-operator
description: Silenciosa automatización de Mozilla Firefox personal vía WebExtension + Native Messaging (`operator_firefox_*`) con soporte same-origin iframes y fallback privado `playwright-core`.
---

# Firefox Operator (`operator_firefox_*`)

Usa estas herramientas del servidor MCP `antigravity-operator` para operar la sesión real de Firefox del usuario en segundo plano o entregarle pestañas listas para interactuar:

- `operator_firefox_status`: Verifica la extensión **Antigravity Operator** de Firefox (`com.antigravity.operator`), lista las pestañas abiertas y muestra el estado del fallback `playwright-core`.
- `operator_firefox_open`: Abre una URL en Firefox.
  - **Modo 1 (Trabajo interno del agente):** `active: false`, `for_user: false`. Usa `engine: "auto"` o `"playwright"` para sitios públicos sin login y `engine: "extension"` para sesión real (auto-lanza Firefox minimizado si estaba cerrado).
  - **Modo 2 (Entrega / Handoff al usuario):** pasa `for_user: true` (fuerza `engine: "extension"`, **nunca `playwright`**), abre en la ventana principal visible (restaurándola si estaba minimizada con `ensure_window_visible: true`) para que el usuario pueda interactuar directamente.
- `operator_firefox_snapshot`: Lee elementos interactivos (incluidos iframes same-origin), texto y captura JPEG de una pestaña sin robar foco.
- `operator_firefox_act`: Ejecuta lotes de acciones DOM (`click`, `click_element`, `click_selector`, `click_text`, `type`, `key`, `scroll`, `navigate`, `wait`, `eval`, `handoff`, `reveal_tab`) y devuelve snapshot actualizado. Soporta `for_user: true`, `ensure_window_visible: true` y `active: true` para la entrega final. Nota: `upload_file` local requiere Chrome CDP o `engine: "playwright"`.
- `operator_firefox_close_tab`: Cierra únicamente pestañas creadas por tu sesión del agente (el broker compartido aísla `ownedTabs` por sesión; prohibido pasar `force: true` salvo orden explícita).

## Modos de operación

1. **Modo 1 (solo agente):** Para sitios públicos sin login donde el usuario no pidió ver la página, usa `engine: "playwright"` para no añadir pestañas visibles a Firefox.
2. **Modo 2 (entrega al usuario):** Si el usuario pidió abrir o dejar pestañas abiertas en Firefox, **prohibido usar `engine: "playwright"`**: usa siempre `engine: "extension"` con `for_user: true` (o termina con `{ type: "handoff", active: true }` en `act`) para asegurar que queden en su ventana visible de Firefox.

## Permanencia en Firefox

Firefox Release estándar descarga los complementos cargados vía `about:debugging#/runtime/this-firefox` al cerrar completamente el navegador. Para hacerlo permanente en Firefox Release:
- Ejecuta `node chrome-host/package-extensions.mjs` desde la raíz del repositorio para generar `dist/antigravity-operator-firefox.zip`, súbelo como complemento **no listado (unlisted / auto-distribución)** gratis en `addons.mozilla.org` e instala el `.xpi` firmado; o usa **Firefox Developer Edition** (`xpinstall.signatures.required = false`).
