# Scend interface

## Command bar

The bar floats above the active app. It is hidden at idle. The registered shortcut and the tray's **Control computer** action open it. The non-interactive parts of the window let the pointer pass through. During a task the Tide mark, short status, and Stop button stay together. A short answer can appear below the bar. The app window holds the longer result and recent work.

See [bar markup](../../../app/bar.html), [bar state](../../../app/bar-state.js), and [hit regions](../../../app/bar-hit.js). [Tide](mockups/Tide.dc.html) records the mark's motion. [Cursor](mockups/Cursor.dc.html) documents the pointer study. Use the existing Tide paths and rendered app mark for visual assets.

## App window

Home is the place to review the current task, result, and recent activity. Settings contains connections, voice, permissions, approval levels, appearance, startup, and advanced controls. Setup uses the same window. The tray opens the app window or returns to setup. It also provides Stop while the bar is hidden.

The app window and bar use separate preloads. Keep microphone, command, and placement operations scoped to the bar, and settings operations scoped to the app window. See [the app window](../../../app/desktop-window.js) and [its markup](../../../app/desktop.html).

## Narration and overlays

Narration is passive while a task is running. It can show short text near a target without taking focus. Its lifetime is separate from labels, boxes, and numbered overlays. Use the existing [narration view](../../../app/narrate-view.js) and [overlay](../../../app/overlay.html).

## Approval and pause cards

Cards live in a separate sandboxed window. Review controls become usable only after the card has painted and its action and buttons are visible. The app verifies the origin of a decision and blocks agent input through the handoff. Preserve the trust, exposure, cancellation, and scope checks when changing geometry or animation. Keep the requested action, target, explanation, available preview, and decision buttons readable when Details is expanded. See [review implementation](../../../app/controls/review.js).

A user takeover interrupts queued work and opens the pause card. Resume uses a fresh observation and the current task context. Stop cancels pending actions. Keep Stop accessible from the tray even when other windows are hidden.

## Type, colour, and interaction

Use the bundled Geist font with a fallback for missing glyphs. Shared [tokens](../../../app/tokens.css) set both themes and default to dark. Keep text and controls legible at narrow widths and common display scales. Leave visible keyboard focus. Label icon-only controls and respect reduced motion. Route new visible strings through [translations](../../../app/i18n.js).

| Token | Dark | Light |
| --- | --- | --- |
| `--bg` | `#000000` | `#ffffff` |
| `--surface` | `#0e0e0e` | `#fafafa` |
| `--raised` | `#1a1a1a` | `#f0f0f0` |
| `--fg` | `#fafafa` | `#0a0a0a` |
| `--muted` | `#8f8f8f` | `#666666` |
| `--line` | `#262626` | `#e4e4e4` |
