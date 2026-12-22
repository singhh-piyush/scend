# Scend interface

## Command bar

The bar floats above the active app. It is hidden at idle. The registered shortcut and the tray's **Control computer** action open it. The non-interactive parts of the window let the pointer pass through. During a task the Tide mark, short status, and Stop button stay together. The bar is as wide as its content, from 190 to 440 px while typing, and then adds lines. Its size moves on a spring ([bar motion](../../../app/bar-motion.js)). Hovering shows a close button on the top right corner, only while no task runs or is paused. The mark shows Tide while Scend thinks or works, a pen that writes while it draws, a microphone while it listens, a circle and tick when done, and a dot when paused. A bright band runs through the word of a running task. While Scend hears you, a row of lines that follows your voice takes the word's place. A short answer can appear below the bar. The app window holds the longer result and recent work.

See [bar markup](../../../app/bar.html), [bar state](../../../app/bar-state.js), and [hit regions](../../../app/bar-hit.js). [Tide](mockups/Tide.dc.html) records the mark's motion. [Cursor](mockups/Cursor.dc.html) documents the pointer study. Use the existing Tide paths and rendered app mark for visual assets.

## App window

A sidebar sits on a slightly lighter ground, and one inset panel holds the screen. The sidebar has Home, a search for any setting, six sections (Model, Voice, Control, Look, Instructions, App), Apps and tools, and Quit. Narrow windows keep only its icons. Setup uses the same window, with its steps in the sidebar. The tray opens the app window or returns to setup. It also provides Stop while the bar is hidden.

Home launches Scend; requests go in the bar. Its title stays in place while the list scrolls. It lists the last 30 tasks from the local log above slow water in black and white, with **Launch Scend** floating in it. A task opens in place to show its steps, time and cost, and the newest one also holds its answer until Scend quits. **Launch Scend** reads **Show Scend** while a task runs. The water is on Home only.

A section is a card of rows, with rarely used ones behind More. A row starts with a line icon. Its hint shows as a tooltip on its name, and stays open after a click. Hints that say what is shared or risked always show. Settings apply as they change. A new provider, key, address or typed model waits for **Use this connection**, because it decides who receives screenshots. Leaving Model drops it. Auto mode carries a red risk mark in the sidebar, on Home, beside Approvals and in setup. An arrow marks what opens elsewhere.

Computer access lists each check with its result, its own button, and what to do if it failed. Green marks what passed or finished, amber what needs the person, and red a failure, the two levels that act without asking, and Quit. Everything else stays black, white and grey. Icons are in [icons.js](../../../app/icons.js) and tooltips in [tips.js](../../../app/tips.js).

Screens fade out as the next one rises in, and one highlight slides between sidebar entries. A task sent from Home closes the window the normal way. The pill then pops up and a light runs once round its edge.

The app window and bar use separate preloads. Keep microphone, command, and placement operations scoped to the bar, and settings operations scoped to the app window. See [the app window](../../../app/desktop-window.js) and [its markup](../../../app/desktop.html).

## Narration and overlays

Narration is passive while a task is running. It can show short text near a target without taking focus. Text arrives as a ball of its background colour that stretches into the box while the words rise, and the box is only as wide as its longest line ([drop](../../../app/drop.js)). An answer hangs under the bar. One of more than about three lines that would cover something steps aside once, before its first word shows, if there is an empty spot close to the bar ([quiet](../../../app/quiet.js)). It never goes far, so people know where to look. An answer that covers something goes by itself after there was time to read it. Its lifetime is separate from labels, boxes, and numbered overlays. Use the existing [narration view](../../../app/narrate-view.js) and [overlay](../../../app/overlay.html). Simple Markdown in the model's text shows as bold, italic and code words and as list items, always set as text and never as HTML ([markdown](../../../app/markdown.js)).

## Approval and pause cards

Cards live in a separate sandboxed window. The bar's words fade first. The empty pill then widens and unrolls downwards, with the card's lines coming one by one, and closing is the reverse. Review controls become usable only after the card has painted and its action and buttons are visible. The app verifies the origin of a decision and blocks agent input through the handoff. Preserve the trust, exposure, cancellation, and scope checks when changing geometry or animation. Keep the requested action, target, explanation, available preview, and decision buttons readable when Details is expanded. See [review implementation](../../../app/controls/review.js).

A follow-up question uses the same card with two answers and a field in place of the buttons. It takes the keyboard only when the field is clicked, folds into the bar after a minute, and never returns an approval ([question](../../../app/question.js)).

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
