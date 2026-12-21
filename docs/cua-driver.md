# Control your desktop with Cua Driver

Scend includes [Cua Driver 0.76.3](https://github.com/trycua/cua/releases/tag/cua-driver-rs-v0.76.3). The desktop packages include the driver, its notices and the Scend cursor. You can use the command bar without opening any advanced tools.

## Try it locally

1. Choose **Skip for now** or stop any live voice session.
2. Type `open Firefox` if installed, or try `open browser`. On Windows the latter uses your HTTPS default. French commands such as `ouvre Firefox` also work.
3. If an app name is ambiguous, **Settings → Preferences → Apps & tools → Applications** lets you find it manually. The overview checks the driver connection and loads no installed app list.
4. Type `scroll down` with the pointer over a long page. Use **Stop** in the bar or tray to interrupt an action. Completed actions stay in effect.

## Websites and installed apps

A connected model decides whether a name refers to a website or an installed app. When no exact installed application is found and no input was sent, Scend can return that observation to the model so it can reconsider. On Windows, Cua Driver 0.76.3 accepts a URL-only `launch_app` call through its `urls` field. On Linux the system HTTPS handler opens web links. Native launches and input stay with Cua Driver.

A browser may reuse its current window. Scend treats a website request as a screen change even if the window ID stays the same. Remaining actions based on the previous tab are skipped. The model receives a fresh image and should wait if loading is incomplete. An accepted launch alone does not establish that a website loaded.

## Editing in an application

The model can use a native `drag` for direct manipulation. Scend checks the start and end against the observed screen and maps both to display pixels. The driver performs the gesture. The model still needs to check whether the visible change matches the request. Labels, lines and boxes drawn by Scend are temporary overlays.

## How requests reach the desktop

```mermaid
flowchart TD
    bar[Scend command bar] --> local[Recognized local command]
    bar --> model[Model request]
    local --> checks[Scend checks and approvals]
    model --> checks
    checks --> driver[Cua Driver]
    driver --> windows[Windows]
    driver --> linux[Linux]
```

Typed built-ins can skip the model. A request such as “find the next meeting in this calendar” may need a model to interpret the screen. An active Live session can transmit audio and screen updates even during a simple command. See [what leaves your computer](../SECURITY.md).

**Cua Driver is the only execution engine for launching apps and sending mouse and keyboard input in standard mode.** Both routes share it. If an action fails, Scend surfaces the error instead of retrying through another input engine.

| Request | What runs |
| --- | --- |
| `open Firefox` | Scend resolves the installed app through Cua Driver and asks it to launch the app. |
| `scroll down`, `click` or `press Enter` | Scend checks the request. Cua Driver sends the input. |
| `open downloads` | Scend opens a known folder through the operating system. |
| `label Hello` | Scend draws a temporary annotation. The agent cursor itself is rendered by Cua Driver where supported. |

Scend manages voice, providers, screen sharing, recording, window focus checks and action approvals.

See the [command dispatcher](../app/main.js), [Cua action mapping](../app/cua-actions.js) and [driver connection](../app/cua.js).

## How does Scend keep track of unfinished work?

After an action, Scend returns the result and an updated view to the model. When the current request is available as text and fits in 2,048 characters, Scend can include it again with this feedback. This reminder belongs to the current request. It does not grant approval or restart a stopped task.

If two tool requests overlap, Scend can tell the model which call it skipped and ask it to work from a new observation. Predictable steps in one validated batch can still run together. An empty model reply after an action leaves the result unconfirmed. Check **Settings → Preferences → Session activity** and the destination app before asking again. MiniCPM Live is read-only.

## What happens when a click changes windows?

On Windows, Scend can use a [Cua element token](https://cua.ai/docs/cua-driver/reference/mcp-tools/click-and-type) for a single click at the center of an identified button. A local Cua window snapshot must match the reviewed process, window, role, name and physical bounds. The element must support invocation. The driver receives its token and tree revision with background delivery. Scend rechecks the approved target before dispatch.

Other standard clicks, including right-clicks and double-clicks, use desktop coordinates. The [Windows driver checks foreground before and after sending input](https://github.com/trycua/cua/blob/cua-driver-rs-v0.76.3/libs/cua-driver/rust/crates/platform-windows/src/input/mouse.rs#L676-L825). A refusal before input means no click was sent. A warning after dispatch means the click may already have taken effect. Check the destination window before trying again, especially for payments and messages.

When a standard model click changes the foreground window, Scend drops queued actions and the previous screenshot. The model must inspect a new screen before acting again. A local command reports the transition. A saved workflow stops at the transition. Scend never retries a failed background click as a desktop click.

## If a target changes before input

Scend starts the screen capture and local accessibility read together. If the foreground window changes during capture, Scend tries once more and pauses if it changes again. A cached image is only reused in the same foreground window.

For a reviewed `get_window_state` request without screenshots, Scend can compare against the previous complete snapshot for the same process, window, options and task. It uses an explicit snapshot ID when the driver supports `since`. Pre-click checks still read fresh controls. A smaller reply does not authorize an action.

A temporary foreground change can occur while an approval closes. Scend waits briefly for the original window without bringing another app forward. If an animation changes pixels near a verified button, the Windows check compares the button itself, its border and identity again. A new button at the old coordinates is not enough.

For a stale model action detected **before dispatch**, Scend discards the rest of the batch and can ask the model to observe again, up to twice. The new proposal goes through the normal approval checks. If the driver may have sent a click, Scend does not automatically retry it. Check the destination before repeating a request. Cancellation or a real takeover stops recovery.

[Recovery tests](../test/tasks.test.js) · [Windows foreground transitions](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-getforegroundwindow)

## Why can typing pause?

For standard Windows typing and sensitive shortcuts, Scend can compare a focused edit field, button or combo box before and after review. It checks a local identifier, position and nearby pixels. This check reads no field value. The shared screen image can still contain text. A different target stops input. A brief repaint can settle during two more checks after 130 and 380 ms. If the same field still looks different, Scend can show one fresh preview for approval before dispatch. It never resends input to resolve a repaint. If Windows cannot identify a supported field at the start, the broader screen comparison still applies.

## Cursor and voice

While a Live model is working, four consecutive loud 20 ms microphone blocks can cancel pending work locally before the server reports new speech. This is a sound level threshold. Background noise can trigger it. Use Stop for a deliberate cancellation. A dispatched action may still finish.

With local Whisper, interrupt an active request or correct the last one while listening in the same session with “Actually, use the second one” or “Non, plutôt le deuxième”. An explicit correction can reuse the current goal and action names once, for up to 30 seconds. Only the final transcript can revise a task. Review the new proposal before sending it. This shortcut is available when Scend knows the original instruction and is listening outside an approval. Stop clears the context. A new request never inherits approval.

**Adaptive** is the default pointer tolerance. Moving more than 16 logical pixels from the starting point pauses the task, including while the model is deciding and before background input. Smaller movements do not accumulate a new starting point. Other modes keep their movement limits. Resume starts a fresh turn. Stop ends the task.

Scend uses the bundled Cua Driver for its desktop pointer. Use **Stop** if the pointer moves toward the wrong target.

**Speak replies** plays the audio returned by Gemini Live, OpenRouter Live or the OpenAI Realtime API. It is on by default. Change it in **Settings → Connection**. A previous explicit off setting is preserved. Choose a voice below the model for direct Gemini Live or OpenAI Realtime. OpenRouter Live chooses its own default voice. Built-in commands stay silent. Other connections read final answers with an installed voice. You can opt into an API reader under **Reply engine**. This sends reply text to the selected service. Use headphones to limit microphone echo. Stop interrupts playback. Provider audio charges may apply. See [Gemini Live](https://ai.google.dev/gemini-api/docs/live-guide) and [OpenAI Realtime conversations](https://developers.openai.com/api/docs/guides/realtime-conversations).

## Advanced tools

In **Apps & tools → Advanced tools**, the list comes from the running driver's MCP catalog. Select a tool to inspect its schema. Try `check_permissions` with `{}` and review the request before running it. Results in this window stay separate from the model conversation. Tools can change files and applications. Avoid commands you do not understand.

The model can discover tools and request an individual call. Scend applies the [approval rules](../SECURITY.md) and can return text from the result to the provider. Scripts, raw executable launches, configuration changes and some other operations are reserved for manual use. A model can request an installed app by display name. OS permission checks still apply to every route.

## Action checks and timing

When the OS exposes a discrete state, Scend checks the identity and state of the same checkbox, switch, radio button or tab after a click. A changed screenshot alone cannot confirm that operation. With no discrete state at the start, visual checks still apply. The adapter does not read editable field contents. Stop cancels pending observations.

A pre-dispatch target change can trigger a new observation after three stable samples at 40 ms intervals. Movement or a focus transition during sampling requires six quiet samples at 125 ms intervals. These are minimum waits before re-observation. An input still requires a fresh target and review.

Activity shows time to first dispatch, individual step durations including review time and native batch counts when available. Verified means that the control changed state or every native step passed its requested checks. It does not certify the full user goal. Activity stays in memory.

## Native sequences

When the installed driver advertises them, supported model connections can call `list_windows`, `get_window_state`, `verify_state` and `run_steps` directly. Gemini Live connections load the standalone `verify_state` schema on demand through the desktop function to keep the live catalog small. Other tools remain discoverable through the desktop function. The desktop function also handles normalized coordinates and local shortcuts.

At startup, Scend reads the installed driver's tools before cursor initialization finishes. ChatGPT and Gemini receive declarations at setup. Realtime can receive a late catalog through a session update. Chat Completions uses the latest catalog at each new request. No input runs before session initialization finishes.

For predictable work in one window, the model can request up to 64 background steps. Use either the exact PID and window ID or a named target. A window title in the application field can cause Cua to reject the target. Sequence clicks require a control name or element token. Use the desktop action for normalized coordinates and drags. Inspect the target, input and checks before approving the whole list. Cua can wait for a named control and check the result after each change. Scend requests a final accessibility observation, preserves partial failures and waits for a new screen before further actions. A postcondition can fail after a click. Check the actual result before asking for another attempt.

See [Cua's batch reference](https://cua.ai/docs/cua-driver/reference/mcp-tools/batch-recording-and-settings). To exercise a successful sequence and a failed check on Windows, run `npm run driver` and then `node scripts/start.js scripts/check-native-batch.js --force-renderer-accessibility --disable-gpu`. The test targets only its own window.

## Platform notes

- **Windows** runs with your normal desktop permissions. Elevated apps and some background interactions may be unavailable.
- **Linux** uses the direct driver on X11. Wayland behavior depends on the compositor and available helpers. Check the [Linux setup guide](linux.md) before relying on screen capture or input.

See the [Cua reference](https://cua.ai/docs/cua-driver/reference), [platform matrix](https://cua.ai/docs/cua-driver/concepts/platform-support), [embedding guide](https://github.com/trycua/cua/blob/cua-driver-rs-v0.76.3/libs/cua-driver/rust/Skills/cua-driver/EMBEDDING.md) and [cursor theme format](https://github.com/trycua/cua/blob/cua-driver-rs-v0.76.3/libs/cua-driver/docs/cursor-themes.md).

## Run from source

```sh
npm ci
npm run driver
npm run test:driver
npm start
```

The staging script downloads the official archive for the target platform and verifies its pinned SHA-256 digest. The driver check starts a local session, inspects the catalog and permissions, and checks theme selection. It can install the bundled theme in Cua’s user theme store. No model key is required.

The Windows packaging workflow also runs `node scripts/start.js scripts/check-windows-focus.js`. Run it on an isolated interactive Windows desktop. It sends real clicks to a test button in a separate process and checks that the destination takes focus and the button receives exactly one click per case. The test uses simulated approval and screen frames. It does not exercise a live model or an elevated application.

If GitHub's hosted Windows ARM64 session cannot bring the test window forward, the workflow reports a warning. In that case it checks refusal before desktop dispatch and requires exactly one background click on the test process. A successful background check leaves foreground transfer unverified on that runner.

## Background windows

Open Settings → Preferences → Find background windows. Choose one open, visible window. Use **Exit background** to return to the main display. The selection lasts until changed or the app quits. A refresh lists windows locally and adds display labels on multi-monitor setups. Coordinates for the regular desktop still refer to the primary display. Wayland compositor sessions, Ollama, LM Studio and MiniCPM do not offer this mode.

A connection with native tools receives the selected process and window IDs. The image channel carries a fixed icon. A reviewed accessibility read can include private text in the selected window. The user can work in a different window while Scend requests a control tree, verifies a result or executes a [background sequence](https://cua.ai/docs/cua-driver/reference/mcp-tools/batch-recording-and-settings). Each review includes the exact arguments. Scend rechecks the IDs and app after approval and refuses other targets, scripts, desktop gestures and foreground fallbacks. Apps can still open windows themselves. Escape and Stop cancel pending work. They cannot undo dispatched actions.

In standard mode Scend also offers [native browser tools](https://cua.ai/docs/cua-driver/guides/browsers) when advertised by the installed driver. Bind an already connected window, read an exact tab and use fresh refs for trusted background clicks, text and selection. Navigation uses public HTTPS homepages. Browser setup is separate and requires consent. The desktop drivers and individual browsers can differ in support.
