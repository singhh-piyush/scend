# Security and privacy

[Report a vulnerability privately on GitHub](https://github.com/singhh-piyush/scend/security/advisories/new). Include the version, your desktop setup, steps to reproduce the problem with sample data and the likely impact. Keep keys, recordings, personal screenshots and exploit details out of public issues. Security fixes target the main branch.

## Before you let Scend act

Scend can click and type in apps with your desktop permissions. A model can misread a request, pick the wrong window or follow malicious instructions on a page. Scend runs local approval checks for model actions. The app can’t determine every consequence of a shortcut or click. Keep private windows closed, watch each action and use a separate desktop with sample data when testing.

**Press Stop in the bar or tray to end the session.** You can use the tray even when the bar is hidden. Stop cancels pending work. It can’t undo a click or keystroke that already reached an app.

## What leaves your computer?

| Connection | What gets sent and where |
| --- | --- |
| Built-in commands | No model call. Screenshots replace the clipboard contents. Recordings go to local files. Clipboard managers and sync services may keep copies. Stop any live session first if you want to end sharing. |
| Ollama or MonstarX Studio | Text and screenshots go to the selected local vision server. For speech, Whisper receives command audio on this computer. An exact built-in transcript runs locally without a vision call. Whisper can mishear commands. |
| MiniCPM Live | While listening, one second of audio and a screen image at a time go to Studio’s local MiniCPM server. The server returns text, which Scend can read aloud. The server writes temporary media on disk. A crash or forced exit may leave files behind. |
| ChatGPT via Codex | By default, prompts, selected screenshots and voice clips go to ChatGPT through a local Codex process. With [local Whisper](docs/local.md#using-whisper-with-a-chatgpt-subscription) enabled, microphone audio stays on this computer. Exact navigation shortcuts can run locally. Other spoken requests send the transcript and a screenshot to ChatGPT. If Whisper fails, voice stops. Scend uses a temporary thread with a desktop tool. An unchanged screenshot usually sends only a note with action results and any enabled control hints. The first wait after a screen transition can resend the settled image once. Codex manages sign-in and may keep local logs or apply its own policies. |
| OpenAI Realtime | OpenAI receives microphone audio while Scend is listening, plus prompts and selected screen images. |
| [OpenAI-compatible API](#custom-gateways) | The server you choose receives your prompt or transcript, custom instructions, recent conversation, tool results and current screenshots. Whisper processes microphone audio locally. Exact built-in commands bypass the server. |
| Vercel AI Gateway | The model list comes from Vercel’s public catalog without credentials. Whisper transcribes speech on this computer. For model requests, Vercel and the selected upstream provider receive your text, recent conversation, tool results and a current screenshot. Exact built-in commands bypass the gateway. |
| DeepSeek API | Whisper transcribes speech on this computer. For model requests, DeepSeek receives your text, recent conversation, tool results and a current screenshot. Your key is used to list models. Exact built-in commands bypass DeepSeek. |
| OpenRouter API | OpenRouter and the providers it routes to receive text and screenshots. Models marked **Voice input** receive voice clips. Other models receive text transcribed by local Whisper when voice is enabled. Scend uses OpenRouter’s public catalog to list models. |
| TrustedRouter API | Scend uses TrustedRouter’s public model catalog without credentials. For model requests, TrustedRouter and the model provider receive your prompt or transcript, custom instructions, recent conversation, tool results and current screenshots. Whisper transcribes microphone audio on this computer. Exact built-in commands bypass the gateway. |
| Gemini Live · Google AI Studio | Google receives your microphone audio and updates from your primary screen throughout a listening session. |
| Gemini Live · OpenRouter | OpenRouter and Google receive the same kinds of audio and screen updates. |

### Custom gateways

Only connect to a server you trust to see your screen and suggest desktop actions. Use HTTPS for remote servers. HTTP works on `localhost`, `127.0.0.1` and `[::1]`. Scend rejects redirects, credentials in the URL, query strings and fragments. The URL is stored in plain text, so keep secrets out of the path too.

Enter an optional bearer key in **Settings → Connection** or set both `SCEND_CUSTOM_BASE_URL` and `SCEND_CUSTOM_API_KEY` before starting Scend. The environment key takes precedence only at the matching API root. Scend never borrows a key from another provider. Changing the host, port, scheme or path clears the previous saved key and turns off automatic listening. A trailing slash makes no difference.

### Local connections

Use [trusted local servers](docs/local.md). Disable Ollama cloud features and Studio network sharing for offline use. Scend restricts these requests to IPv4 loopback, rejects redirects and checks model metadata. The checks can catch a wrong server or model. They can’t authenticate another program running under your account. Keep other users and untrusted software away from the ports. The initial model and server downloads require internet access.

### While Gemini Live is listening

**Sharing continues through silence.** A private notification or someone talking nearby can become part of the session. Scend samples your primary screen at up to one frame per second and sends extra images with typed commands and the results of actions. In text-only mode, it sends images on demand.

### Active window controls

In source builds, [saved workflows](docs/commands.md#save-and-replay-a-workflow) store names and command templates in plain text in the app data directory. Only save templates you trust. Enter private values at replay time, and stop any live audio or video sharing first. Scend keeps recognized workflow requests from the bar and local Whisper out of model conversations. Sensitive steps still require approval at every approval level, Auto mode included.

Scend can read names, roles, locations and local identifiers for supported controls in the foreground window. These checks use Windows UI Automation or Linux AT-SPI on X11. The control map excludes editable values and password fields. To identify a Windows button, Scend may also request a local Cua accessibility snapshot without a screenshot. This snapshot can contain additional window data, including text values. The automatic lookup uses it locally and does not send the tree, process ID, window handle or element token to a model. These checks run during requests. Scend drops the map when you stop or finish a task. Screenshots still cover the primary display.

For [numbered navigation](docs/commands.md#choose-a-control-by-number), Scend holds the selected window's control references locally between commands for up to 20 seconds. The overlay receives only badge positions. A numbered click requires local review, including a screen preview, and consumes the list. Stop clears the list. Number commands recognized from typed input or local Whisper do not send the selection or preview to a model.

**Settings → Access → Share control names with the model** is off by default. Turning it on adds up to 48 control names, roles and center points to supported model requests. Screen readers may see labels you can’t see in the app, including private text. Filtering can miss sensitive names. Treat the active connection and any upstream model provider as recipients. Changing the connection resets this option. On Windows, this switch also controls [folder hints](docs/privacy.md) and foreground title sharing. Only explicitly requested entries and changes during a task are included in folder hints. The switch does not control text already visible in screenshots, audio, or previous requests.

In standard mode, [Cua Driver](docs/cua-driver.md) is the only engine for app launches and mouse and keyboard input. Local commands and model requests share this engine. Scend performs its own target checks and approvals. Cua Driver runs under your user permissions. Scend requests a standard session and sets DO_NOT_TRACK for the MCP process. Stop if the wrong app receives focus or a target moves.

**Apps & tools → Advanced tools** lets you run individual driver tools after inspecting their arguments. They may execute scripts, read private data or modify files. Manual tool results are displayed locally. A model-requested tool call that only reads (for example `get_window_state` or `list_windows`) never asks. Other model-requested tool calls ask under **Ask for everything**, ask under **Ask for risky actions** when the target or effect is uncertain, and don't ask in Auto mode. Their text result may be sent to the model. Scripts, executable paths and some configuration operations are reserved for manual use. Native tool calls have their own semantics and may operate on an entire window or app. Only approve calls you understand.

A reviewed `run_steps` call can send up to 64 actions to one named target or window ID. The approval covers the full list. Confirm every step and the intended window. Scend requests background delivery. A failed check can follow a successful action, and stopping cannot undo earlier steps. A final accessibility observation can include private text, even with automatic control sharing off. Approving a native request allows its text result to go to the model.

**Speak replies** is on by default. Gemini Live, OpenRouter Live and OpenAI Realtime provide native audio. Other connections use an installed local voice by default. Selecting an optional cloud reader sends up to 3,000 characters of each final reply to Google or OpenAI for speech synthesis, even with a local model. This may include private screen content quoted in the reply. The reader receives no separate screenshot or microphone recording. Muting the microphone keeps the session open. Live screen updates and provider charges can continue until Stop. An explicit off setting is preserved. Anyone nearby can hear responses, including answers to typed requests. Disable playback in **Settings → Connection** before working with private information. Check your provider’s audio rates. The microphone meter uses the existing local audio stream.

The website action accepts HTTPS homepages. It rejects credentials, explicit ports, paths, query strings and fragments. Model-inferred destinations require approval under **Ask for everything** and **Ask for risky actions**, but not in Auto mode. Check the destination before allowing it. The browser can still follow redirects and use existing signed-in sessions. Cua Driver handles the Windows URL request. The system HTTPS handler opens links on Linux.

On Windows, the command bar is excluded from supported screen captures by default. In **Settings → Preferences**, you can show it in the taskbar and Alt + Tab independently. Enabling **Allow screenshots of the bar** can expose prompts, replies and settings in recordings, remote support and screen sharing. Turn it off again before working with private content. Approval panels keep their own capture protection.

The optional [MCP launcher](docs/mcp.md) starts a separate stdio session. Only use it with a trusted client. Each approved observation sends a full primary screen image and, when available, the current app name to that client. It may send them to a remote model. Each click, scroll, text entry or launch requires approval at every approval level, Auto mode included. Review the intended destination before accepting. A Stop cannot undo a dispatched action.

Session activity keeps short stop categories in memory. Raw provider messages, website addresses and transcripts are excluded from this history. Scend stores only the latest keyboard check event in `keyboard-check.json` in the application data directory. It contains a timestamp and reason code. It excludes field values, screenshots, app names and typed text.

Replies support Markdown. Raw HTML is displayed as text, remote images are never loaded, and HTTP or HTTPS links require confirmation before they open in the default browser. Check the destination in the dialog.

By default, Scend asks for approval when a model proposes a risky action: a payment, sending, deleting, a screen recording, copying a screen region, or an action whose target it can't name. **Allow once** authorizes one input. Cancel if the target, text or effect looks wrong. A trusted-looking label can be deceptive. Explicit built-in commands can run without a prompt. This review can’t guarantee that an app will handle an action safely.

**Settings → Access → Approvals** offers three levels on Windows and two on Linux. Reading the screen or a window's state never asks.

- **Ask for everything** reviews every click, text entry, recording, screen copy, most key combinations, app launch, model-chosen website and Cua tool call that changes something. Use it for sensitive work.
- **Ask for risky actions** is the default. It asks about detected payments, sending, deleting, running commands, recording, copying a screen region and any action whose target Scend can't name, including model-chosen websites. It uses local control labels, shortcuts, application identity where available and any declared effect. It can miss harmful actions, especially in unfamiliar applications and languages. Routine clicks on named controls, plain typing and app launches run without a prompt.
- **Don't ask (Auto mode)** is available on Windows only. It lets the model click, type, use shortcuts, record the screen, replace your clipboard, open apps and websites and run tool calls without asking. A misread request or a malicious page could trigger an action you didn’t intend, including a payment or a message. Scend's target and focus checks still run, and Stop stays available in the bar, its right-click menu, the tray and the global shortcut. The bar shows an **Auto** tag while it is on, and the tray menu can turn it off.

At every level, numbered selections, saved workflow replays and MCP client requests still ask. A new provider or custom API root turns Auto mode off. On Linux, saved Auto and **Never ask** become **Ask for risky actions** until task scope checks are available. Older all-action and all-click settings become **Ask for everything**. **Voice approval** is off by default. Local Whisper can accept a short affirmative reply for some routine prompts during a voice session. Other voices, speakers or transcription errors could approve an action. Use buttons or keyboard shortcuts in shared spaces. Native tool requests and numbered selections require manual confirmation.

Scend still checks for target changes, user input, repeated actions and cancellation in every mode. Changing providers or the custom API root restores **Ask for sensitive actions**. Model replies and tool results can’t change this setting.

For a request such as “point to the pause button”, Scend can check for an exact English text match in a frame it has already shared. The text reader runs locally with bundled files. A match can reposition a visual label. It cannot trigger a click. Treat the marker as a suggestion, especially on a changing screen.

Opening Settings or pressing **Stop** ends sharing. The Google connection keeps its session resumption handle in memory. Read [Google’s data-use terms](https://ai.google.dev/gemini-api/terms) before sharing sensitive content, especially on the free tier.

### When Scend starts

**Listen when Scend opens** is optional. If you turn it on, the microphone starts when Scend opens. With Gemini Live or MiniCPM Live, screen sharing starts too. Turn it off under **Settings → Connection** to prevent this on the next launch. Switching providers clears the option by default.

**Start Scend at login** is also optional. It registers an XDG autostart entry on Linux or a Run entry on Windows, depending on your system. Scend then starts in the tray without showing the bar. A login start never turns on the microphone or screen sharing, even when **Listen when Scend opens** is enabled; voice only starts after you open the bar and ask. Scend records no separate copy of this setting, so **Quit Scend** leaves the OS entry in place until you turn the option off.

## Dependency checks

Run `npm ci` and `npm run audit:deps` from a clean checkout. [CI](.github/workflows/ci.yml) runs the same checks on Windows and Linux for pull requests and pushes to `main`. It checks the package registry and SHA-512 integrity fields in the lockfile, inspects installed dependencies, runs [npm audit](https://docs.npmjs.com/cli/v11/commands/npm-audit/) including build tools and verifies registry signatures and available attestations. A moderate or higher advisory fails the check. Use `npm audit --omit=dev` to see production packages separately. Electron itself is a development dependency, so check both.

Scend uses NSIS and ZIP for Windows. The packaging tool also declares a peer for Squirrel.Windows, which brings in an older copy of [glob](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g). The project [npm configuration](.npmrc) disables automatic peer installation. `npm ls --all` reports that missing Squirrel peer. The [dependency check](scripts/check-dependencies.js) allows that specific omission and fails on other dependency problems. The [packaging check](scripts/verify-package.js) also rejects build tools such as `glob` in the desktop app.

These checks cover known npm advisories and package integrity. They cannot establish that all code is safe. They do not audit external model servers, downloaded weights or services you connect to Scend.

## Update checks

The Microsoft Store edition uses Microsoft Store updates exclusively. Its optional Windows Game Bar widget can show the app or request Stop. Showing Scend can start listening if you enabled automatic listening. See [Privacy and reporting](docs/privacy.md).

### Direct downloads

**Check for Updates** asks GitHub for public releases. The request contains no commands, settings, API keys, screenshots or audio. GitHub receives your IP address. If you opt into daily checks, Scend also checks shortly after launch and every 24 hours while running.

Scend asks before downloading a package and before restarting. The updater checks the file against the SHA-512 digest in the release metadata. The Linux AppImage and its digest come from the same GitHub release, so this check alone cannot protect against a compromised release account.

## Where keys and settings live

- Scend ships without provider keys. It encrypts saved keys with Electron’s `safeStorage`. On Linux, it won’t save a key if the only available backend is `basic_text`. You can also use [environment variables](README.md#choose-a-connection).
- On startup, Scend keeps its provider credentials in the main process and removes variables ending in `_API_KEY` from the environment it passes to other apps. This leaves your shell unchanged. If an app needs its own key, launch it separately.
- Both OpenRouter connections use the same key. Removing it affects both. TrustedRouter, Vercel AI Gateway, DeepSeek, Google and OpenAI each have their own key.
- Scend stores custom instructions and connection preferences in plain text in Electron’s user data directory. Keep secrets out of custom instructions.

## Linux permissions

Linux input and screen sharing depend on session permissions. Keep sensitive windows closed, use an isolated test session, and never run Scend as root or disable the Chromium sandbox. See [Linux status](docs/linux.md).

See the [MIT license](LICENSE) for warranty terms.

## Window targeting and personal notes

The background picker displays window titles locally. A model receives the process and window IDs and can receive accessibility text after approval. Window mode withholds desktop pixels and restricts calls to window state, verification and background sequences. Check the target after a window or document changes. An app may open another window as a consequence of an action.

Optional personal notes are plain text stored in local preferences and sent with requests to the selected provider. They carry no approval authority. Disable the option and save to erase a note. Never include credentials. Session diagnostics use action names, counts, states and timings. Scend can include a short account of an interrupted action in the next voice observation for up to 30 seconds. The separate local task log keeps up to 500 requests with action states and timings in plain text. Requests can contain private information. Clear task history in Settings before sharing a profile.
