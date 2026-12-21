# Scend UI v2

This is the implementation plan for `ui-v2`, based on the five boards in the supplied **Scend UI redesign.html** and the Tide reference. The export illustrates the interactions. Its fixed widths, sample data, animation timings and two-layer compact waves are sketches. Use the existing [Tide paths](../../../app/tide.js) and [thinking indicator](../../../app/bar.css) for the moving mark. The older [Tide study](mockups/Tide.dc.html) documents the artwork.

Scend waits in the tray. Ctrl+Space brings up one input at the top centre of the work area. Submit a task and that surface closes around Tide, the current state and Stop. If a decision is needed, the same shape opens into a card. When the task finishes the bar returns to its input and stays at the top until Esc. Home stays available for answers, setup and settings.

## Window and code map

Paths below are relative to `app/`. The baseline is `main` at `c0ccdf4`. The parked transitions branch is separate.

| Surface today | V2 plan |
|---|---|
| Bar in `main.js` (`windowFor`, `show`, `position`), `bar.html`, `bar.js`, `bar.css`, `bar-state.js` | Replace the fixed faces, permanent idle pill, step row and expanding reply panel with Board 1. Preserve command submission, stop, shortcuts, voice, capture and task controls. Keep the media owner alive when the window hides. |
| `bar-bounds.js`, `bar-hit.js`, `visibility.js`, `pillAnchor` | Keep the transparent host, bounded input regions, capture handling and anchor. Retire setup positioning. Centre on invocation and use the visible bar's current rectangle for review. |
| `overlay.html`, `overlay.js`, `main.js` (`mark`, `clearOverlay`) | Keep one non-focusable, click-through drawing window for lines, boxes, numbers and cursor labels. Add an independent Board 2 text layer with its own lifetime. An expired mark must never clear narration or hide a populated overlay. |
| `controls/review.js` and its preload, HTML and CSS | Restyle the isolated review window for Board 3. Keep its preload, decision channels, preview, Details, Stop and validation. No approval controls in the bar, Home or overlay. |
| `main.js` (`yieldTask`, `pauseTask`, `clearPaused`), `input-guard.js` | Keep input detection, cancellation and explicit resume. Render interruption in the review window. Replace intermediate idle and paused flashes with one direct transition. |
| `cua.js`, `main.js` (`cursorLabel`), `native.js` | Keep the driver cursor, its motion and appearance preferences, its separate process and short-lived labels. Never echo typed text. Keep the driver's process ID in the card order check. |
| Settings and setup embedded in `bar.html`, `setup.js`, `setup-flow.js`, `setup-guide.js`, `settings.css` | Move both into a new, normal taskbar window with a dedicated preload. Retire the embedded form, borrowed fields and five-screen flow. Reuse provider checks, saved preferences, permission tests and guides. Keep Studio separate. |
| `main.js` (`refreshTray`, shortcut, second instance, startup and quit), `preload.js` | Split opening Home from invoking the bar. Route Settings and Continue setup to the app window. Keep tray status, Stop, exit from Auto, updates, privacy, Quit and taskbar-aware tray artwork. |

## Shared visual rules

Use local Geist from `assets/geist.woff2` with system fallback for missing glyphs. Use tabular figures, 13 px secondary text, 15 px body, 18 px emphasis and 24–30 px titles. Use solid surfaces, a fine border, round controls and 16–28 px corners on cards. Keep keyboard focus visible, give icon buttons accessible names and provide at least 4.5:1 text contrast. Use `tokens.css` and `tokens.js`. Dark is the default. Reserve red for Quit on hover.

| Token | Dark | Light |
|---|---|---|
| `--bg` | `#000000` | `#ffffff` |
| `--surface` | `#0e0e0e` | `#fafafa` |
| `--raised` | `#1a1a1a` | `#f0f0f0` |
| `--fg` | `#fafafa` | `#0a0a0a` |
| `--muted` | `#8f8f8f` | `#666666` |
| `--line` | `#262626` | `#e4e4e4` |

Use `cubic-bezier(.16, 1, .3, 1)` for shape, position and entry. Start with 360 ms for width, 180 ms for overlapping text fades and 480 ms for a card opening. Tune against 60 fps footage. Keep blur at or below 4 px on content, with no backdrop blur. Use transforms and opacity where possible. Never stretch text, the mark or buttons. On reduced motion, show the final geometry and full text immediately, stop loops and keep all decision checks.

Write short labels and name the action on each button. Avoid filler and exclamation marks. Update `ko`, `zh` and `zh-Hant` in `i18n.js` with every string change, including accessible names. Flag uncertain translations for review.

## Board 1 · One bar

**Input.** Hide the window and clear hit regions at idle. Ctrl+Space opens and focuses “Control computer” with a mic button and no logo. Start around 320 × 34 logical pixels, allowing room for translated text and font metrics. Enter submits after IME composition ends. Escape dismisses unused input. Preserve the existing shortcut fallback, active-task stop shortcut and Escape pause and stop behaviour. Display the actual registered shortcut in setup and Home.

**Task.** Use one persistent circle, a short live status and an accessible Stop button. Keep Auto visible throughout an Auto task, including decisions. Preserve visible recording, mute and scope cues where applicable. Put longer output, current steps, revisions and reply history in Home. Keep answers reachable after the bar leaves. Distinguish failed, stopped and unverified results from successful completion.

### Tide in motion

Draw the current 20 px mark inside a fine 22 px circle. Keep the centred `320 × 128` SVG crop (`xMidYMid slice`). Use `heroTide` from `tide.js` with the original uneven crests. Back, middle and front have 22%, 50% and 100% opacity. Their signed repeat distances are −160, +112 and +132 SVG units over 12, 6 and 4.4 seconds. Keep the six-second eased rise. Static app and tray artwork stays in `scripts/assets.js`.

Keep one animation timeline through state changes. Ease the waterline and playback rate from their current values. Preserve each layer's phase on interruption or reversal. Extend the filled area below the crop if the level changes. Transfer the same phase and level to the secure window using trusted timing data. The label always identifies the state.

| State | Motion proposal |
|---|---|
| Listening | Float near centre. A smoothed local mic level gently lifts the water. Decay quietly between words. |
| Thinking | Use today's three-layer drift and slow rise as the baseline. |
| Working | Lift the level slightly and ease into a faster, steady flow while actions run. |
| Drawing | Give the front wave a more pronounced sweep while marks are being drawn. |
| Paused | Lower the water and ease to stillness. Resume from the held phase. |
| Done | Rise once, settle, show a brief check beside the label, then hide. Omit Stop once execution has ended. |

Auto is a tag independent of the motion. When a card asks for approval, keep Tide visible in the header with a quiet drift. A paused card uses the still mark.

### Width and continuity

1. Derive one view from the latest task, voice, review and completion events before each paint. Cancel stale timers by task and transition generation. Never delay cancellation or input protection for visual continuity.
2. Measure each row at its natural width outside the shell’s sizing flow. Keep the inactive row inert and invisible. Measure after fonts load and again on text, locale, zoom, display or font changes. Observe natural content with `ResizeObserver` outside the animated container.
3. Clamp to the work area and shadow allowance. Prefer natural width. Keep Stop and Auto intact, allow extra height for large text and wrap at narrow widths. Scroll long input internally. Keep the full label accessible.
4. Animate the inner surface from its painted rectangle to the measured target around a fixed top centre. Retarget from the current frame if interrupted. Crossfade labels in place. Keep native bounds stable during the animation. Refit the host only for a real layout or display change.
5. Send the painted rectangle and radius to `BarHit` and `pillAnchor` together, at most once per animation frame and once at rest. Convert renderer coordinates to window device-independent pixels (DIPs) with zoom accounted for once. Round at the native boundary. Keep transparent margins click-through and exclude outgoing controls from input.

## Board 2 · Narration

Place a short, solid text block near the item being described. The model supplies text and placement. Scend owns appearance, timing, visibility and input. The following limits and distances are proposed starting values for testing.

### Model tools

| Call | Effect |
|---|---|
| `narration_add(id, text, x, y, width)` | Create one block near a point on the shared display. Reject duplicate IDs. |
| `narration_update(id, text)` | Replace text and remeasure at the current width. |
| `narration_move(id, x, y)` | Change the anchor and find a safe position. |
| `narration_resize(id, width)` | Reflow to a new width. Height follows the text. |
| `narration_remove(id)` | Cancel animation and remove immediately. Repeated removal is harmless. |

- Use strict schemas with required fields only. IDs are 1–32 ASCII letters, digits, hyphens or underscores. Text is 1–240 Unicode code points after trimming. Reject control characters other than line breaks. Coordinates are integers from 0 to 1000 relative to the last full shared frame. Width is 1–1000 in the same horizontal units. Convert through the matching display bounds, including its origin. Fit within 160–360 DIPs and the available work area. Limit to four measured lines. Return a size error if text cannot fit.
- Register local UI functions alongside the tools assembled through `agent.js` and `driver-tools.js`. Handle these names before the generic native-tool conversion in `requested`. Use the same validated handler for supported text and voice adapters. Keep them out of the native driver, replay, external control and mixed desktop action batches. Advertise only where a mapped, protected display is available.
- Keep an in-memory map in the main process keyed by task generation and ID. Check active task, generation, display, schema, capacity and measured placement before committing each mutation. Serialize updates, count pending additions and cap at three. Reject unknown IDs on edits. Return only the ID and success or a short error code such as `limit`, `no_space` or `unavailable`. Never expose pixels or window geometry through the result.
- Send bounded text and geometry to a dedicated, receive-only overlay bridge. Use `textContent`. No markup, Markdown, links, fields, buttons, arbitrary styling, focus or pointer events. Route model-authored legacy `label` actions through the same cap and placement checks so they cannot bypass the rules. Preserve local commands, numbers and cursor labels separately.
- Try above, below and beside the anchor. Avoid the bar, other blocks, the target and screen edges. Reserve the union of the bar and the entire opening, settled and closing card bounds, expanded by 32 DIPs. Include Details changes. Clear narration before showing a decision, reject writes through closing and recheck placement on all geometry changes. If no safe path exists, remove the block immediately.
- Blocks stay on screen after the task, until the model removes them (remove or clear), the person closes one (a close button on hover while no task runs), or they age out: a block left untouched through two requests goes when the next starts. A short task's answer shows as a "reply" block under the bar; new narration makes an earlier reply go. Each block's tone follows the screen behind it: task frames, and while idle a tiny in-memory look at the screen every few seconds. Each result lists the ids showing, since the model cannot see them. Blocks leave with a short fade. Drop stale callbacks.

### Contrast and the leading dot

Sample a small grid from the **existing** full frame at the final block footprint. Use the frame canvas in `bar.js` or the corresponding image in `main.js` before encoding. Keep only a coarse luminance grid keyed by task, display and frame. Never consume a guard observation or request a screenshot for styling. Ignore crops and mismatched frames.

Use median linear-light relative luminance. Start with a black box and white type above 0.5, a white box and black type below it. Keep the previous choice between 0.42 and 0.58 on later samples to avoid flicker. Recheck on moves and new frames. If the matching frame is unavailable, defer placement until the next normal frame or return `unavailable`.

Measure real wrapped line rectangles after font fallback with DOM ranges. Drive one dot and a per-line reveal mask from the same progress value. Reveal glyphs just behind the dot, then carry it in a continuous curve to the next line's start without exposing the line early. Close the dot after the final glyph. On resize, resume at the last revealed grapheme. On replacement, cancel old work and start the new text. Removal is immediate even mid-line. Reduced motion shows the complete block without a dot.

## Board 3 · Decisions

**Approval.** Show the proposed action, reason, relevant preview, Details, Deny, Allow once and Stop. Keep the existing action classification, scope checks, confirmation exceptions and target revalidation. The mockup's example copy cannot define policy.

**Pause.** Cancel queued work, release input and stop the cursor immediately when the person intervenes. Keep the last painted task face until the secure window is ready. Open directly into the reason, Paused, Stop and Resume. Keep pause untimed. Resume starts a fresh request from the saved goal and completed context. It grants no permission to replay queued input. Preserve explicit continue for a manual pause. If the card fails, remain paused with Stop and a way to request resume.

**Handoff.** Measure the localized card and preview in its hidden window. Fit the display and keep decision buttons visible when Details scrolls. Size the window for its final rectangle. Match the live anchor, radius and Tide on the first painted frame. Hold the bar underneath until covered. Grow down from the same top centre, with the existing edge fallback for a moved bar. Reverse into the current measured destination. Restore the bar before destroying the panel. A cancelled handoff must restore the correct face exactly once. Use a trusted completion signal plus main-process checks. A timer can cancel a stuck transition but must never grant approval.

### Safety checks

| Risk | Required behaviour and reason |
|---|---|
| Card covered by another window or cursor | Preserve `c0ccdf4`. Use `keepAboveApps` with Windows `pop-up-menu`, `raiseReview` without activation, `aboveOverlays` including the cursor PID and `reviewExposed`. Check throughout handoff and again at acceptance. A covered card cannot authorize. Verify the native sample points still cover the action, preview and both buttons after layout changes. |
| Agent input reaches a decision | Block agent dispatch while review is pending and through the closing handoff. Keep the separate sandboxed, isolated, non-focusable review window. Check trusted events, sender, main frame, current panel, cancellation, readiness and exposure. Preserve the existing gated approval shortcut and optional spoken approval only for eligible proposals. Neither can resume a pause card. Keep the 24-second approval timeout and deny on loss of the window. |
| Captures include Scend | Protect the card before showing it, independent of the bar recording preference. Keep `reviewSettled`, `Visibility` and frame invalidation across review. Where exclusion is unavailable, block capture until the card is gone. Show narration only when the overlay is excluded on the active capture path, including streams and native screenshots. Otherwise suppress it. Never rely on CSS opacity. |
| Focus returns to Scend | Only explicit input and the app window take focus. Show status and overlays inactive. Exclude all Scend windows when remembering the previous foreground target. Release focus before input and keep the existing target checks. Pause if the target cannot be verified. |
| Invisible click targets | Keep the overlay mouse-transparent. The narration window takes no mouse input during a task; while idle it only takes the mouse over a hovered block, for its close button. Keep review click-through during the morph and disable decision input until the card fills its window and passes exposure checks. Disable underlying bar controls during transfer. Restore live hit regions on cancellation, resize and return.                                   |

## Board 4 · App window and tray

Create one resizable, ordinary taskbar `BrowserWindow` outside the always-on-top `windowFor` helper. On Windows use [Electron's native controls](https://www.electronjs.org/docs/latest/tutorial/custom-title-bar) with `titleBarStyle: 'hidden'` and `titleBarOverlay`. Draw the rounded header around the reserved caption area. Keep controls out of drag regions. Collapse the sidebar at narrow widths and check [Windows Snap layouts](https://learn.microsoft.com/en-us/windows/apps/desktop/modernize/ui/apply-snap-layout-menu) by hovering Maximize and snapping into narrow zones. Keep the existing Linux paths working. Defer KDE-specific styling.

- **Home** has a large request field, mic, active model and approval level, plus this session's tasks with outcomes and durations. Submit through the same main-process path as the bar. Keep the active target outside Scend. Show real results, errors and any long reply here without forcing focus. Retain existing link confirmation and safe reply rendering.
- **Session data** comes from `tasks.js` and `journal.onEnd`. Use the journal's bounded metadata and short local action summaries. Avoid copying prompts, typed values, window identifiers or screenshots into the journal. Keep current output in session memory and existing task logs independent.
- **Settings** carries forward all existing options, including model connections, voice, approvals, access and control sharing, shortcuts, language, appearance, startup, updates, cursor and driver, capture preferences, logs and advanced tools. Preserve existing validation, credential storage and consent resets. Keep bar taskbar visibility separate from the normal app window.
- **Navigation** puts Home and Settings at the top and Quit Scend at the bottom. Tray click and a normal second launch reopen the app or unfinished setup. Login launch stays in the tray. A registered shortcut opens the bar. Retain a tray route to input if registration fails.
- **Lifecycle** paints before showing, eases content in and out, cancels a pending hide on reopen and respects reduced motion. Close hides to tray without ending a task. Minimise uses Windows. Explicit Quit, updates and system shutdown bypass hide, stop work, release media and shortcuts and exit. Preserve background and MCP startup modes.
- **IPC** gives the app a dedicated sandboxed, isolated preload with only required operations. Validate sender and main frame per window for settings and commands. Keep bar media and geometry, app settings, passive overlay and secure review channels separate. This prevents a renderer gaining decision privileges when the form moves.

## Board 5 · Setup in the app window

Show one question at a time with four progress marks, Back and a clear next action. Keep the window in place, retain choices when going back and restore the last incomplete screen after closing. Migrate old progress by meaning, mapping welcome and connection to Model, access to the relevant permission checks, talk to Voice and completion to Ready. Preserve completed installations and their approval level.

1. **Model.** Offer ChatGPT, Cloud and Local with inline connection fields and existing validation. “Skip for now” proceeds without creating a provider or opening a login. Save onboarding progress separately from `providers.js`'s provider-required `saveConfig`. Keep `configured()` independent of `onboarded`. Built-ins such as “open Notepad” must reach `LocalCommands` before the model gate. A model-only request can open connection settings with the draft preserved.
2. **Voice.** Offer available speech options, the real local download size and progress, and typing only. Check permissions when needed. Preserve microphone and sharing consent. Describe where speech is processed for the selected route.
3. **Approvals.** Show the real `everything`, `risky` and `auto` choices from `approvals.js` where available. Default new users to risky. Explain existing mandatory reviews accurately. Keep Auto explicit and scoped to a connection. Skipping a model cannot silently grant Auto to a future connection.
4. **Ready.** Show the registered shortcut or tray fallback. Start completes onboarding and opens Home. The floating bar stays hidden until invoked.

## Verification by step

- **2 · App and setup.** Test first run, skip without keys, built-in commands, returning installations, Back, save, close and reopen, taskbar, tray, Quit, Snap, focus and setting persistence. Run provider, localization, window lifecycle and smoke tests. Check real Windows behaviour.
- **3 · Bar.** Replace the legacy size assertion with measured-content tests. Exercise all states, Auto, rapid changes, real tasks, long translations, IME, both themes, reduced motion, 100–200% scaling and mixed-DPI monitors. Check margins, focus, Stop and the return to the input after a task.
- **4 · Cards.** Test approval, denial, Stop, explicit resume, timeout, cancellation during each phase, Details, covered cards, cursor order, capture exclusion and rejection of stale decisions. Check the actual native window order and focus on Windows.
- **5 · Narration.** Test invalid tools, concurrent additions, legacy labels, three-block cap, collisions, edits, task replacement, stale frames, light and dark apps, mixed backgrounds and absence from Scend captures. Verify clearing before review and on every exit.
- **Motion review for 3–5.** Inspect 60 fps recordings frame by frame for a fixed centre, continuous waves, readable controls, no blank or double surfaces and one continuous dot across line breaks. Use a separate camera for protected surfaces when necessary. Keep capture protection enabled.
- **6 · Test build.** After the earlier checkpoints, run CI and the Windows installer workflow on `ui-v2` without a release or tag. Include checksums and retest notes.
