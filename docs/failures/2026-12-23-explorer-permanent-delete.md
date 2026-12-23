# File Explorer: Shift+Delete does nothing

- **Task:** "Permanently delete old-draft.txt in [test folder], so it doesn't go to the Recycle Bin. Leave keep.txt."
- **Date:** 23 December 2026, two runs
- **System:** Windows 11 (10.0.26300), two screens (1920 by 1080, and 1920 by 1200 at 150%)
- **Build:** main at 39aec27
- **Provider:** GPT-6.1 Terra through Codex

## What happened

Terra selected the right file and pressed Shift+Delete. The "Delete File" question never opened and the file stayed. The first run met the time limit of the test. In the second run Terra moved on to a terminal command, which the test turned down.

## Direct test, with no model

- Shift+Delete through the driver: no question, 2 of 2 times.
- The same keys held for 60 ms each: the question opened, 2 of 2 times.
- Delete alone works.

So the keys are too short for File Explorer. Nothing is deleted by mistake.

## Other ways tried

- The four ways the driver has to send Shift+Delete all do nothing: to the desktop or to the window, as a shortcut or as a key with a modifier. It has no option to hold the keys longer.
- Delete works, and pressing it again on the file in the Recycle Bin asks to delete it for good. Told to do this, Terra still used the terminal, 2 of 2 times.

## After the fix

Scend no longer sends Shift+Delete to File Explorer. It tells the model why, and to use a terminal command for that one file. Terra did so in 2 of 2 runs, in 31 and 54 seconds. The question before the command was answered with yes by the test.
