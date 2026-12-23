# Closing one app, then opening another: paused

- **Task:** close the browser, then open Word and write a short essay
- **Date:** 23 December 2026, also seen on 22 December
- **System:** Windows 11 (10.0.26300)
- **Build:** main at about 77985fc
- **Provider:** DeepSeek through a custom gateway, and GPT-6.1 Terra. It does not depend on the model.

## What happened

The browser closed. The next step stopped with "Paused · Switch to the right window and try again." and Word never opened. A task that closed two Notepad windows ended the same way.

## Cause

When the window in front closes, Windows gives the focus to the next window in the stack. Scend's bar stays on top of every app, so the bar got it. Scend pauses when its own window is in front, because that normally means the person switched to it.

## The fix

Scend now tells the two apart (`app/hand-back.js`). If Windows moved the focus, the next app, or the desktop, comes to the front, and the model gets a new screenshot before any input. If the person clicked on Scend or opened it, nothing changes.

`scripts/check-focus-desktop.js` repeats it with real windows and a stand-in model.
