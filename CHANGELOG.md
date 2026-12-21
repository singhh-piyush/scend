# Changelog

## Unreleased

- Scend now finishes what it starts. For hosted chat models it writes a short done-contract before acting, and a finished task must pass a file check or a separate reviewer looking at a fresh screenshot before it shows Done. Otherwise it keeps working, then ends as "Not done" with what is unmet.
- Repeating the same action three times forces a new plan. Running out of steps ends as "Budget used up" (now 30 actions).
- "Continue" resumes the last unfinished task, even after restarting Scend. The task state stays on your computer and holds no typed text.
- Scend now recognizes buttons such as "Unsubscribe", "Cancel subscription", "Cancel booking" and "Close my account" as risky and asks before clicking them, depending on your approval level. A plain "Cancel" still doesn't ask.
- Auto mode asks much less. It moves into other apps, folders and windows by itself, and asks outside the task only before something that lasts: paying, deleting, sending, submitting, installing or allowing something, running a command, typing a password, closing a window you had open and didn't mention, or a shortcut such as Win+R or Win+L. Numbered clicks and saved workflows follow the same rule in Auto.
- Folders inside a folder you name no longer ask with **Ask for risky actions** either.
- After "continue", windows that Scend opened earlier in the same task no longer count as yours.

## 0.1.0

- Control Windows apps by voice or text. Built-in commands work without a model. Connect a hosted or local model for requests that need reasoning or vision.
- Use one command bar, on-screen narration, and an app window with results and settings.
- Choose an approval level. Moving the mouse or pressing a key during an action pauses the task. Press Esc again shortly after pausing with Esc to stop it.
- Connect a coding tool through the optional local MCP server. KDE Plasma Wayland support is in development.

### Known issues

- **Show Scend in recordings** does not fully work in OBS.
- Scend's windows can disappear while the agent drags.
