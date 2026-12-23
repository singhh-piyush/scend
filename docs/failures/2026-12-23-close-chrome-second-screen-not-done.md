# Close Chrome: done, but reported as "Not done"

- **Task:** "Close Chrome."
- **Date:** 23 December 2026, one run
- **System:** Windows 11 (10.0.26300), two screens (1920 by 1080, and 1920 by 1200 at 150%)
- **Build:** main at 39aec27
- **Provider:** GPT-6.1 Terra through Codex

## What happened

Chrome closed. The review of the result then said "Not done", because the picture did not show the second screen, so a Chrome window could still be there.

## Cause

With two screens, the review gets a picture of only the one that Scend worked on. It was not told so.

A second cause: the review did not accept that a window is gone as proof that it was closed.

## After the fix

With a request that needs the review, it was accepted the first time in 2 of 2 runs. Before, the first review turned it down in 3 of 3 runs.
