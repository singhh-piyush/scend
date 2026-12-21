# Changelog

## Unreleased

- Scend can draw on your screen: circles, arrows, highlights, a spotlight, coloured text and simple pictures. Ask "where is the export button?" or "draw a rocket". Marks land on the control or words they are about, follow that window, and go when Scend acts or the window changes. Text never covers other text or what it points at.
- Ask for a drawing and Scend draws it over whatever is open. It uses Paint or another app only when you name it. It can also lay out flowcharts and mock-ups of a screen.
- Scend now finishes what it starts. It writes a short done-contract before acting, and a finished task must pass a file check or a separate reviewer looking at a fresh screenshot before it shows Done. Otherwise it keeps working, then ends as "Not done" with what is unmet.
- Repeating the same action three times forces a new plan. Running out of steps ends as "Budget used up" (30 actions by default).
- "Continue" resumes the last unfinished task, even after restarting Scend. The task state stays on your computer and holds no typed text.
- On Windows, opening an app no longer waits for the driver to report back, which took more than four seconds. Scend goes on when the new window is in front.
- On Windows, "open Notepad and type hello" can run in one go. Scend types into a window it just opened only if that window has an empty text field in focus. Otherwise it looks first, as before.
- On Windows, the check of the control or text field before a click or typing is faster. Its PowerShell helper stays open instead of starting again for each check.
- The finish check now also covers Gemini Live, ChatGPT and OpenAI Realtime. Single actions skip it, so short voice commands stay quick.
- If the reviewer can't be reached, Scend shows "Check result" and leaves the work alone. It used to send the model back to change it.
- Pressing Escape right after a drag is held once, because it can delete the shape just drawn in Paint.
- Settings > Advanced has a step limit and a context window size.
- Scend now recognizes buttons such as "Unsubscribe", "Cancel subscription", "Cancel booking" and "Close my account" as risky and asks before clicking them, depending on your approval level. A plain "Cancel" still doesn't ask.

## 0.1.0

- Control Windows apps by voice or text. Built-in commands work without a model. Connect a hosted or local model for requests that need reasoning or vision.
- Use one command bar, on-screen narration, and an app window with results and settings.
- Choose an approval level. Moving the mouse or pressing a key during an action pauses the task. Press Esc again shortly after pausing with Esc to stop it.
- Connect a coding tool through the optional local MCP server. KDE Plasma Wayland support is in development.

### Known issues

- **Show Scend in recordings** does not fully work in OBS.
- Scend's windows can disappear while the agent drags.
