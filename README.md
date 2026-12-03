# Antigravity Operator (`v1.2.1`)

Servidor **MCP (`stdio` JSON-RPC) 100% standalone en Node.js** para **Windows 10/11** que unifica automatización de **escritorio Windows / UI Automation / DirectX 3D**, operación silenciosa sobre tus sesiones reales de **Google Chrome** y **Mozilla Firefox** (vía Native Messaging), y un motor **Playwright headless privado** como respaldo aislado.

Funciona con **cualquier cliente MCP compatible con `stdio`** (**[PC-Operator-MCP](https://github.com/ViSchock66/PC-Operator-MCP)**, Claude Desktop, Claude Code, Cursor, VS Code, Gemini CLI o Google Antigravity) **sin requerir Antigravity IDE instalado ni abierto**.

> **¿Quieres conectarlo de forma remota desde Gemini Web, Claude Web o ChatGPT Web?**  
> Úsalo federado a través del proyecto hermano **[PC-Operator-MCP](https://github.com/ViSchock66/PC-Operator-MCP)**, que expone un servidor MCP remoto por Streamable HTTP + OAuth 2.1 + panel local con aislamiento de sesiones.

---

## Arquitectura

```text
Cualquier Cliente MCP (N × MCP stdio JSON-RPC)
  └─ server/index.mjs (19 herramientas MCP, sesión aislada clientId)
       ├─ Desktop / 3D ──► native/DesktopDriver.exe (auto-compilado desde DesktopDriver.cs, arranque lazy --daemon)
       │                     └─ DXGI Desktop Duplication / PrintWindow / GDI / UI Automation / SendInput + HUD Overlay
       ├─ Broker IPC ────► server/pipe-broker.mjs (\\.\pipe\antigravity-operator-broker, cola por tab y aislamiento ownedTabs)
       │                     ├─ Chrome  ──► \\.\pipe\antigravity-operator-chrome  ──► native-host.mjs ──► extension/ (MV3 + CDP)
       │                     └─ Firefox ──► \\.\pipe\antigravity-operator-firefox ──► native-host.mjs ──► firefox-extension/ (MV2)
       └─ Fallback Web ──► server/playwright-fallback.mjs (playwright-core sobre Chrome/Edge headless, descargas aisladas)
```

### Estructura del repositorio

| Ruta | Propósito |
| --- | --- |
| [plugin.json](plugin.json) | Metadatos y versión del paquete (`1.2.1`, también usable como plugin de Antigravity). |
| [mcp_config.example.json](mcp_config.example.json) | Plantilla `mcpServers` portable para conectar cualquier cliente MCP `stdio`. |
| [scripts/setup-windows.ps1](scripts/setup-windows.ps1) | Instalador en 1 paso para Windows 10/11 (dependencias npm, compilación C#, manifiestos y registro HKCU). |
| [shared/ultra-dom.mjs](shared/ultra-dom.mjs) | Serializador DOM semántico compartido (Shadow DOM abierto, poda de ocultos, headings/landmarks, masking de passwords, `viewport_only` y detección de `<canvas>`). |
| [server/index.mjs](server/index.mjs) | Servidor MCP `stdio` con las 19 herramientas, modo Ultra-Token dinámico, arranque lazy de `DesktopDriver.exe`, cliente del broker y enrutamiento `engine`. |
| [server/ultra-formatter.mjs](server/ultra-formatter.mjs) | Formateador Ultra-Token Markdown, escalamiento visual automático en páginas opacas y motor de `diff` por pestaña. |
| [server/pipe-broker.mjs](server/pipe-broker.mjs) | Broker compartido multi-agente que hospeda los named pipes de Chrome/Firefox, serializa acciones por pestaña y aísla `ownedTabs` por `clientId`. |
| [server/playwright-fallback.mjs](server/playwright-fallback.mjs) | Motor headless privado con `playwright-core` (`tabId >= 900000`), soporte multi-iframe/OOPIF (incluidos bordes/padding), uploads, diálogos y descargas aisladas por sesión. |
| [server/test/ultra-mode.test.mjs](server/test/ultra-mode.test.mjs) | Suite aislada (`node:test` + Chromium headless + MCP stdio) para serialización Ultra-Token, `diff` automático y compatibilidad `format="full"`. |
| [extension/](extension/manifest.json) | Extensión Chrome MV3 (`chrome.debugger` CDP + `chrome.scripting` para OOPIFs cross-origin, `chrome.tabGroups` silencioso y aislamiento por `client_id`). |
| [firefox-extension/](firefox-extension/manifest.json) | WebExtension Firefox MV2 (`tabs.executeScript` + same-origin iframes, `browser.tabGroups` silencioso en Firefox 140+ y aislamiento por `client_id`). |
| [chrome-host/](chrome-host/native-host.mjs) | Host de Native Messaging para Chrome/Firefox, plantillas `*.example.json` y empaquetador ZIP POSIX (`package-extensions.mjs`). |
| [native/DesktopDriver.cs](native/DesktopDriver.cs) | Driver nativo C# compilable con `csc.exe` integrado en Windows (DXGI, PrintWindow, UI Automation sin robo de foco, `SendInput` con scan codes y overlay con kill-switch). |
| [rules/AGENTS.md](rules/AGENTS.md) | Reglas de operación y convivencia multi-agente. |
| [skills/](skills/chrome-operator/SKILL.md) | Playbooks `chrome-operator`, `firefox-operator` y `desktop-operator`. |

---

## Instalación rápida en Windows 10/11

### Requisitos
- **Windows 10 / 11** (incluye `.NET Framework 4.x` con `csc.exe`; no requiere Visual Studio ni .NET SDK).
- **Node.js 20+** en `PATH`.
- **Google Chrome** y/o **Mozilla Firefox** (Microsoft Edge también sirve para el fallback headless de `playwright-core`).

### 1. Clonar y ejecutar el setup
```powershell
git clone https://github.com/ViSchock66/antigravity-operator.git
cd antigravity-operator
.\scripts\setup-windows.ps1
```

El script realiza automáticamente:
1. `npm ci --omit=dev` dentro de `server/`.
2. Compila `native/DesktopDriver.cs` → `native/DesktopDriver.exe` con `csc.exe` (además, `server/index.mjs` lo recompila automáticamente de forma lazy si falta o si modificas `DesktopDriver.cs`).
3. Genera los archivos locales ignorados por Git: `mcp_config.json`, `chrome-host/com.antigravity.operator.json` y `chrome-host/com.antigravity.operator.firefox.json`.
4. Registra las claves de Native Messaging en `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.antigravity.operator` y `HKCU\Software\Mozilla\NativeMessagingHosts\com.antigravity.operator`.

### 2. Cargar la extensión en Chrome (opcional, para sesiones reales)
1. Abre `chrome://extensions` y activa **Modo desarrollador**.
2. Pulsa **Cargar descomprimida** y selecciona la carpeta `extension/`.
3. Gracias a la clave pública fija en `extension/manifest.json`, Chrome asignará el ID determinista `mhngmnghfkmoanmmmcihaamfjcegkicj`, ya autorizado en el Native Messaging Host.
4. *(Al actualizar desde una versión anterior)* Pulsa el botón **Recargar** (↻) en `chrome://extensions` para aplicar nuevos permisos como `tabGroups`.

### 3. Instalar la extensión en Firefox (opcional, para sesiones reales)
1. Instala el complemento oficial firmado (**v1.2.1** con Modo Ultra-Token y `tabGroups` para Firefox 140+) desde **[Mozilla Add-ons (AMO) — Antigravity Operator MCP](https://addons.mozilla.org/firefox/addon/antigravity-operator-mcp/)** (`antigravity-operator@vischock66.github.io`) con 1 clic (instalación permanente).
2. Asegúrate de haber ejecutado `.\scripts\setup-windows.ps1` para que quede registrado el Native Messaging Host en Windows (`HKCU`).
3. *(Solo para desarrollo local)* Si modificas `firefox-extension/`, también puedes cargarla temporalmente desde `about:debugging#/runtime/this-firefox` → **Cargar complemento temporal…** → `firefox-extension/manifest.json`.

### 4. Conectar a tu cliente MCP (`stdio`)
Agrega el servidor en la configuración MCP de tu cliente (Claude Desktop, Cursor, VS Code, Claude Code, Gemini CLI, Antigravity o `PC-Operator-MCP`):

```json
{
  "mcpServers": {
    "operator": {
      "command": "node",
      "args": ["C:/ruta/a/antigravity-operator/server/index.mjs"]
    }
  }
}
```

---

## Inventario de Herramientas MCP (19)

### Escritorio Windows, UI Automation y DirectX (`7`)
- `operator_desktop_screenshot` — Captura GPU vía DXGI Desktop Duplication, `PrintWindow` por `hwnd` o GDI sin robar foco.
- `operator_desktop_list_windows` — Lista ventanas visibles con `hwnd`, título, proceso, PID, estado minimizado y bounds.
- `operator_desktop_focus_window` — Restaura/enfoca una ventana por `hwnd`.
- `operator_desktop_act` — Lotes *Act & See* (`focus`, `move`, `move_rel`, `click`, `double_click`, `right_click`, `drag`, `scroll`, `key` con `hold_ms`, `type`, `wait`) + captura JPEG final.
- `operator_desktop_ui_tree` — Inspección de controles nativos con UI Automation (`max_depth`, `max_items`).
- `operator_desktop_ui_action` — Interacción UIA sin mover el cursor (`click`, `invoke`, `toggle`, `select`, `set_value`, `type`, `focus`; `allow_mouse_fallback: false` por defecto).
- `operator_desktop_overlay` — Controla el HUD/cursor flotante (excluido de capturas vía `WDA_EXCLUDEFROMCAPTURE`) y el kill-switch global (`Ctrl+Shift+Backspace` o `Pause`).

### Chrome (`6`) y Firefox (`6`)
Para cada navegador (`chrome` / `firefox`):
- `operator_<nav>_status` — Estado del puente Native Messaging, versión de extensión, disponibilidad de `playwrightFallback`, pestañas abiertas (con `groupId`) y grupos nativos (`tabGroups`).
- `operator_<nav>_open` — Abre una URL (`active: false` en segundo plano por defecto; pasa `for_user: true` para forzar `engine: "extension"`, asegurar ventana visible con `ensure_window_visible` y hacer `detach` limpio al entregarla al usuario) y devuelve snapshot DOM + JPEG inline.
- `operator_<nav>_snapshot` — Lee elementos interactivos (incluyendo iframes/OOPIFs), texto y captura sin enfocar la pestaña.
- `operator_<nav>_act` — Lotes (`click`, `click_element`, `click_selector`, `click_text`, `type`, `upload_file`, `handle_dialog`, `set_download_dir`, `key`, `scroll`, `navigate`, `wait`, `eval`, `detach`, `handoff`, `reveal_tab`, `group_tabs`, `ungroup_tabs`) en un solo round-trip.
- `operator_<nav>_group_tabs` — Crea, nombra, colorea (`grey`, `blue`, `red`, `yellow`, `green`, `pink`, `purple`, `cyan`, `orange`), colapsa/expande, lista o desagrupa grupos nativos de pestañas 100 % en silencio (sin foco ni banner de depuración).
- `operator_<nav>_close_tab` — Cierra únicamente pestañas creadas por tu sesión del agente (`owned: true`; requiere `force: true` explícito para pestañas externas).

---

## Modos de ejecución (`engine`) y convivencia multi-agente

- **`engine: "auto"` (defecto):** intenta primero la extensión real del navegador; si no está conectada, recurre automáticamente a `playwright-core` headless privado (sin sesiones personales).
- **`engine: "extension"`:** exige la extensión real conectada; si Chrome/Firefox está cerrado, lo auto-lanza limpiamente (minimizado en trabajo interno, o visible cuando `for_user: true` / `ensure_window_visible: true`).
- **`engine: "playwright"`:** fuerza el motor headless privado aislado (`server/playwright-fallback.mjs`, con carpeta de descargas aislada por sesión).

### Modo Ultra-Token dinámico (`format: "auto" | "ultra" | "full"`) y `diff` automático
- **`format: "auto"` (defecto):** devuelve un mapa Markdown numerado (`[0]`, `[1]`... usables como `ref` o `index`, ~400–900 tokens, `viewport_only: true`, `max_chars: 3500`, `include_screenshot: false`). Si la página es opaca/visual (`<canvas>`, WebGL o sin DOM interactivo), auto-escala adjuntando captura JPEG (`AUTO-ESCALATED: visual_page`).
- **`diff` automático en `act`:** cuando sigues en la misma URL/vista en modo `auto`/`ultra`, `act` devuelve únicamente los cambios del DOM (`DIFF (+N / -M / ~K)` de ~35–150 tokens) junto con el resumen `ACTIONS:`; resetea a snapshot completo al navegar, hacer scroll >25% o fallar una acción.
- **`format: "full"`:** mantiene el JSON completo (`rect`, `cx`, `cy`, selectores) + captura JPEG por defecto para retrocompatibilidad e inspección visual/coordenadas exactas.

### Modo 1 (Trabajo interno) vs. Modo 2 (Entrega al usuario)
1. **Modo 1 — Trabajo silencioso del agente:** usa `engine: "playwright"` para sitios públicos sin login, o `engine: "extension"` con `active: false` y `for_user: false` para sesiones personales. El broker compartido (`server/pipe-broker.mjs`) permite múltiples clientes MCP en paralelo aislando `ownedTabs` por `clientId`.
2. **Modo 2 — Entrega / Handoff al usuario:** cuando el usuario pide abrir o dejar pestañas listas para revisar o interactuar, usa siempre `engine: "extension"` con `for_user: true` (o `{ type: "handoff", active: true }` en `act`). Las extensiones seleccionan la ventana principal visible, la restauran desde `"minimized"` si hace falta y desconectan el banner de depuración en Chrome (`detach: true`).
3. **Orígenes protegidos (`chrome://*`, `about:*`, `addons.mozilla.org`):** bloqueados por diseño en los navegadores; reporta la restricción al usuario en lugar de intentar evadirla por escritorio.
4. **Kill-switch de escritorio:** pulsa `Ctrl+Shift+Backspace` o `Pause` en cualquier momento para abortar un lote activo de `operator_desktop_act` y soltar teclas/botones.

---

## Empaquetado y validación rápida

Generar los `.zip` en `dist/` (con rutas POSIX `/`, compatibles con Mozilla AMO):

```powershell
node chrome-host/package-extensions.mjs
```

Verificar sintaxis y ejecutar la suite aislada de pruebas:

```powershell
Get-ChildItem -Recurse -File |
  Where-Object { $_.Extension -in '.js','.mjs' -and $_.FullName -notmatch 'node_modules|dist' } |
  ForEach-Object { node --check $_.FullName }

node --test server/test/ultra-mode.test.mjs
```

---

## Licencia

Distribuido bajo licencia **MIT**. Consulta [LICENSE](LICENSE).
