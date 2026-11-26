---
name: desktop-operator
description: >-
  High-speed Windows desktop, UI Automation, and DirectX/3D game operator using the persistent antigravity-operator MCP daemon with inline vision and live cursor overlay.
---

# Desktop Operator (`antigravity-operator`)

Use the `operator_desktop_*` tools when operating Windows desktop windows, native UI controls, or DirectX/Vulkan games.

## Fast Workflow

1. **Discover windows:** Call `operator_desktop_list_windows` to find target `hwnd`, bounds, and whether the window is minimized. (`DesktopDriver.exe` starts lazily on the first `operator_desktop_*` call.)
2. **Standard desktop apps (pixel-free & non-intrusive first):**
   - Call `operator_desktop_ui_tree` on the target `hwnd` (pass higher `max_depth`/`max_items` for deep apps; `ui_action` defaults to `12`/`400` and remembers the last `ui_tree` limits for that `hwnd`).
   - Use `operator_desktop_ui_action` (`click`, `invoke`, `toggle`, `select`, `set_value`, `type`) with default `allow_mouse_fallback: false` so controls are operated via UIA patterns without stealing focus or moving the user's cursor. Pass `allow_mouse_fallback: true` only when physical mouse/keyboard fallback is explicitly acceptable.
3. **Visual UI, custom canvases, and 3D games:**
   - Call `operator_desktop_screenshot` (`mode: "auto"` or `"dxgi"` for full-screen/borderless DirectX games) to get an inline JPEG image and `image_width` x `image_height`.
   - Execute batched actions with `operator_desktop_act` (`actions: [...]`, `capture_after: true`) using `coord_space: "image"` coordinates directly from the screenshot you see.
   - For 3D game cameras, use `move_rel` (`dx`, `dy`, `steps`). For game keys, `key` uses layout-aware hardware scan codes with configurable `hold_ms`.
4. **Overlay & Kill-Switch:**
   - The overlay pill and cursor halo automatically appear during actions (excluded from screenshots via `WDA_EXCLUDEFROMCAPTURE`).
   - Pressing `Ctrl+Shift+Backspace` or `Pause` aborts the active batch and releases any held keys/buttons. Ask the user before resuming with `operator_desktop_overlay(clear_abort: true)`.
