# Local desktop commands

Type a command into Scend's bar and press Enter. These examples use the English command grammar:

```text
open downloads
open calculator
scroll down
press the left arrow key
type Hello
label Look here
screenshot
```

An exact match runs locally. `label the parts of this page` asks the model for labels, as does any other `label` followed by a word such as the, this, my, it or each. With a connection configured, other phrases can go to the model. To try built-ins offline, use **Skip for now** during setup and leave the connection unset. End any live sharing session first.

## Open and navigate

| Task                  | Example                                                                                   |
| --------------------- | ----------------------------------------------------------------------------------------- |
| Open a known folder   | `open downloads` or `open my pictures folder`. Desktop, Documents, and Videos also work.  |
| Open an installed app | `open notepad` or `open firefox`. App matching depends on the installed apps.             |
| Open a website        | `visit example.com` or `visit https://example.com`. Use the site's public HTTPS homepage. |
| Scroll                | `scroll down`, `scroll up`, or `a little more` after a successful scroll.                 |
| Use keys              | `press space`, `press primary+a`, `page up`, or `switch apps`.                            |
| Use the browser       | `new tab`, `go back`, `go forward`, `zoom in`, or `close tab`.                            |

Check the active window before sending shortcuts or typing. A command can take effect immediately. During an active task, Esc pauses and a second press within about 1.5 seconds stops it. Mouse movement or a keystroke can also pause work. Use **Stop** in the bar or tray to end the session.

## Voice and local matching

With [local Whisper](local.md#add-voice-with-whisper), Scend can test the transcript before asking a model. The supported local matches depend on the connection. ChatGPT with local Whisper can handle exact navigation commands such as scrolling, opening a known app or folder, or moving between browser tabs. Other requests may include a transcript and a screenshot. Native audio connections process speech at the selected service.

## Pointing and numbered selection

Try `point to the Search button` in an app with a visible Search control. Scend can mark a locally verified match. A model can help locate a control when local matching fails and a connection is active.

Try `show numbers`, then `click 2`. Check the name and preview on the approval card. **Allow once** applies to that action. Numbered selections work from a verified map, expire quickly, and ask before input, except in **Autopilot**. The list clears on Stop or a change of target.

## How Scend checks a target

Windows uses UI Automation. Linux uses AT-SPI on supported X11 sessions at normal scaling. Read [Linux status](linux.md) before testing. A window switch or a change near the intended target can pause the task. When Scend cannot confirm that input succeeded, check in the target app before repeating it.

**Settings → Control → Approvals** controls when the review card opens. It shows the proposed action, any available preview, and **Details**. Agent input stays blocked while the card is active. Windows offers **Ask for everything**, **Ask for risky actions**, and **Autopilot**. **Autopilot** asks only for terminal commands. Before it pays, sends or deletes, the pill counts down for 4 seconds, and Esc prevents the step. See [Security](../SECURITY.md).

## When Scend asks what you mean

When a request can mean two things, Scend can ask before it goes on. Pick one of two answers, or type your own. With [local Whisper](local.md#add-voice-with-whisper) running you can also say it: press the mic on the question, or just speak if voice is already on. With **Hold to talk** on, holding the shortcut answers it too. The task sends nothing while it waits. After a minute the question folds into the bar, which says **Waiting for you**. Click it to open the question again, or press **Stop** to end the task.

**Settings → Control → Follow-up questions** has **Never ask**, **Ask when a wrong guess matters** (default), and **Ask whenever it's unclear**. Scend asks at most three questions per request, and none in **Autopilot**. An answer never approves an action: approvals follow their own setting. The Ollama, MonstarX Studio and MiniCPM connections don't ask this way yet.

## Save and replay a workflow

Use the bar to save a workflow of repeatable steps, list workflows, or delete one. Use letters, numbers, and hyphens in a name, starting with a letter. Names can be up to 48 characters. Replace a saved workflow by deleting it first and saving it again.

Run a workflow by name and supply any requested values at replay. Use placeholders for private text. Scend saves names and step templates locally in `workflows.json`. Recognized typed or local Whisper workflow commands stay on your computer. Clicks, typing, most shortcuts, recording, and copying screen regions require review, except in **Autopilot**. If a check fails, remaining steps are skipped. Completed steps remain in effect.

## Screen and pointer

Use `screenshot` to put an image on the clipboard. Existing clipboard contents may be replaced. A recording saves locally. Review the target area and close private windows first. The agent pointer shows where an action is headed. Use **Stop** if the pointer moves toward the wrong target.

Turn on **Simulate actions** to inspect the first proposed batch without sending input. Use **Change request** to revise an active text or transcribed request. **Home** lists your recent tasks. Open the newest one to read a long result in full.
