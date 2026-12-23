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
