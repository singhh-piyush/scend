# Security

[Report security problems privately through GitHub](https://github.com/singhh-piyush/scend/security/advisories/new). Include the affected version, desktop setup, expected result, actual result, and a way to reproduce it with sample data. Keep credentials, private screenshots, and vulnerability details out of public issues.

## Desktop access

Scend acts with the permissions of the account running it. Start with **Ask for risky actions** in **Settings → Control**. **Ask for everything** reviews more actions. Windows also offers **Ask when it matters** (called Auto mode before) and **Autopilot**. **Ask when it matters** clicks, types, sends, pays and deletes within its task scope without individual confirmation, except commands in a terminal, and asks before it leaves that scope. Before Scend presses Enter, pastes, right-clicks or types a line break in a terminal, it asks at every level. The same goes for Enter, Space, a click or a typed line break in the Windows Run box and in File Explorer's other dialog boxes. Code editors count as terminals, because they have one built in. Linux uses **Ask for risky actions** when a saved configuration requests either.

**Autopilot** opens a card only for terminal commands and for requests from other apps over MCP. It also skips follow-up questions. In place of cards:

- Before a step that Scend recognizes as paying, sending, submitting a form, deleting, installing or allowing something, or turning the computer off, the pill counts down for 4 seconds. Esc, **Stop** or moving the mouse prevents the step. Without an answer it goes ahead, so nothing holds it back while you are away.
- The model is told to take such steps only when the request needs them, and to stop before one if it can't tell who, what or how much.
- The first step into a window that was open before the task and that the request doesn't name is held once. The model looks again and may then go on.

Scend recognizes these steps by the button's name, the key and the app, and by what the model says about the step. A button without a readable name, such as an icon, gets no countdown. Opening a script or an installer is not a terminal command and does not ask. Use Autopilot only for tasks where a mistake would be acceptable.

Review the target and preview before allowing an action. The approval card runs in a separate window. It checks that the card is visible and the decision comes from its own trusted interface. Agent input is blocked while a decision is pending and during the handoff. Approval applies to the action shown. MCP actions always require review. Numbered clicks and sensitive steps in saved workflows do too, except in Autopilot. A reviewed native sequence can include multiple actions and return accessibility text to the connected model.

A follow-up question from the model is not an approval. The answer is passed on as text and cannot allow an action. The model writes the question and its two answers, so read them as you would any text from it, and never type a password there.

Moving the pointer or pressing a key can pause work. During an active task, Esc pauses and a second press within about 1.5 seconds stops it. **Stop** in the bar or tray ends the session, cancels pending work, and cannot undo an action already delivered. Check the result in the target app before retrying an action that may have succeeded.

## What is sent

[Privacy](docs/privacy.md) covers storage, optional control hints, and reporting. The following applies while the connection is active:

| Connection | Data destination |
| --- | --- |
| Built-in typed commands | Run locally when the entire phrase matches. Captures go to the clipboard or local files. |
| Ollama, MonstarX Studio, MiniCPM Live | Send inputs to local services. MiniCPM Live processes audio and screen frames during the session. Its server can leave temporary files after a crash. |
| ChatGPT through Codex | Requests, selected screenshots, tool results, and voice clips go through the local Codex process. With [Whisper](docs/local.md#using-whisper-with-a-chatgpt-subscription), speech recognition stays local and model requests can include the transcript and a screenshot. Codex manages its own sign-in and logs. |
| Gemini Live and OpenRouter Live | The selected service receives microphone audio and screen updates during a live session. OpenRouter may route data to the upstream provider. |
| OpenAI Realtime | Audio and selected screenshots go to OpenAI. Screenshots are sent with requests and desktop observations. |
| Standard APIs and gateways | Requests, recent context, tool results, and screenshots can go to the configured provider and its upstream model. When a connection uses local Whisper, the transcript is sent instead of microphone audio. Some models on OpenRouter take voice clips directly. |

Muting the mic can leave a live screen stream running. Simulation can still send requests and observations to a provider. **Speak replies** can play responses aloud. If you choose cloud speech synthesis, the service can receive up to 3,000 characters of each final reply, including text quoted from your screen.

The **Share control names with the model** switch is off by default and resets when the connection changes. Turning it on can share labels, window titles, and [Windows folder hints](docs/privacy.md). The model can still see names and content visible in screenshots or explicitly included in a prompt or reviewed result.

### Custom gateways

Use an endpoint you trust to receive your screen and requests. Remote URLs require HTTPS. HTTP is accepted for loopback addresses. Custom URLs reject credentials, query strings, fragments, and redirects. Keep secrets out of the URL path because settings can store it in plain text. Keep API keys in the key field or a local environment variable.

### Local data and tools

System encryption protects stored API keys where available. Settings, preferences, workflow templates, and task summaries can contain plain text. Clear history and remove credentials before sharing an app profile. Configure saved workflows with placeholders for private values. The MCP server uses stdio and asks for each observation and action on the desktop. An MCP client can forward approved data to its own model.

## Dependencies and updates

From a clean clone, run `npm ci` and `npm run audit:deps`. CI checks the locked registry and integrity fields, the installed tree, npm advisories, and package signatures. The audit includes development dependencies such as Electron. The build uses NSIS and ZIP. [npm configuration](.npmrc) skips the unused Squirrel.Windows peer, and [the dependency check](scripts/check-dependencies.js) handles that specific missing peer.

Use the Scend GitHub release for desktop downloads. The Windows installer is unsigned. Verify the downloaded file against the release's `SHA256SUMS`. The unsigned Windows release does not include automatic Windows update metadata. Update checks notify before a user decides whether to proceed.

Windows only for now, Linux on hold. If you run Scend from source on Linux, it uses the permissions of your desktop session. See the [Linux notes](docs/linux.md) for limitations. Run Scend as your regular user with the Chromium sandbox enabled.
