# Antigravity Operator Rules

When automating Windows applications, desktop UI, or 3D/DirectX games with `operator_desktop_*`:

1. **Lazy & non-intrusive by default:** `DesktopDriver.exe` starts lazily only on `operator_desktop_*` calls. Read-only inspection (`list_windows`, `ui_tree`, `screenshot(hwnd, mode: "window")`) and pattern-based UIA (`click`, `invoke`, `toggle`, `select`, `set_value` with `allow_mouse_fallback: false`) do not steal focus or move the physical cursor.
2. **Ask before taking physical input if the user is active:** `operator_desktop_act`, `operator_desktop_focus_window`, or `allow_mouse_fallback: true` move the real cursor / change foreground focus; use them only when the task explicitly calls for physical UI/3D interaction or the user gives the go-ahead.
3. **Use `operator_desktop_act` ("Act & See")** for visual workflows, multi-step sequences, and DirectX/Vulkan games so you batch actions and receive the updated inline JPEG frame in a single round-trip.
4. **Coordinate spaces:** By default `coord_space` is `"image"` (matching the pixel dimensions of the latest `operator_desktop_screenshot` / `operator_desktop_act` JPEG). Pass `coord_space: "screen"` only when using raw coordinates from `operator_desktop_list_windows` or `operator_desktop_ui_tree`.
5. **Games & 3D input:** Use `mode: "dxgi"` (or `"auto"`), `hold_ms` for sustained movement keys, and `move_rel` (`dx`, `dy`) for 3D camera rotation.
6. **Respect the user kill-switch:** If an action returns `status: "aborted"`, stop immediately and report to the user instead of calling `clear_abort` without asking.
7. **Preserve window states:** During silent background desktop work, do not restore minimized windows (`restore: true` or `focus_window`) unless needed for the requested task or when completing a **Mode 2 (User Handoff)** browser request (`for_user: true` / `handoff`).

When automating Google Chrome or Mozilla Firefox with `operator_chrome_*` / `operator_firefox_*`, distinguish clearly between the **two operating modes**:

1. **Mode 1 — Silent Agent Research (internal reading/automation, user did NOT ask to view/interact with the tabs):**
   - For public/stateless browsing or scraping, use `engine: "playwright"` so nothing appears in the user's personal browser tabs (each MCP session gets an isolated download folder).
   - When the user's logged-in sessions (Gmail, LinkedIn, job portals) are needed silently, use `engine: "extension"` (or `"auto"`) with `active: false` and `for_user: false`. If the browser is closed, calling `operator_chrome_open` / `operator_firefox_open` with `engine: "extension"` and `active: false` auto-launches the real browser minimized cleanly (never spawn `--new-window about:blank` manually).
2. **Mode 2 — User Handoff / Leaving Tabs Open for the User (user asks "open Chrome/Firefox", "leave tabs ready for me", "prepare X for me to review/interact"):**
   - **Always use `engine: "extension"` with `for_user: true`** on the user's real Chrome/Firefox session. **NEVER use `engine: "playwright"`** (even for public URLs), because Playwright headless tabs have no window and the user cannot view or interact with them.
   - During multi-step preparation (filtering, filling forms), keep `active: false` so you don't steal focus on intermediate steps; on the final step, pass `for_user: true` (or `{ type: "handoff" }` in `act`) so the extension targets the user's main non-minimized window, restores it from `"minimized"` to `"normal"` if needed, and detaches the debugger banner cleanly (`detach: true`).
3. **Multi-agent isolation & tab hygiene:** The shared `pipe-broker.mjs` isolates `ownedTabs` per MCP session (`clientId`). Track and pass your own `tab_id`, and never close tabs belonging to the user or another agent (`force: true` is forbidden unless explicitly requested by the user).
4. **Restricted browser origins:** Never try to bypass `chrome://*`, `about:*`, or `addons.mozilla.org` host blocks by switching to `operator_desktop_act`; report the restriction to the user instead.
5. **Batch actions, tab groups & auto-detach:** Combine `click_element`/`click_text`, `type`, `upload_file`, `handle_dialog`, `set_download_dir`, `scroll`, `wait`, or `group_tabs`/`ungroup_tabs` in one round-trip, use `operator_chrome_group_tabs` / `operator_firefox_group_tabs` to organize native browser tab groups silently (no focus stealing or debugger banner), and pass `detach: true` (or `for_user: true` / `{ type: "handoff" }`) when leaving a Chrome tab open for the user so the debugging banner clears cleanly.
