# "Label the three fields" put those words on the screen

- **Task:** "Label the three fields and the button on this page."
- **Date:** 23 December 2026, one run
- **System:** Windows 11 (10.0.26300), two screens (1920 by 1080, and 1920 by 1200 at 150%)
- **Build:** main at 39aec27, with the review fixes of the same day
- **Provider:** none. Scend answered by itself.

## What happened

One label with the text "the three fields and the button on this page." appeared in the middle of the screen, and the task ended as done.

## Cause

Scend has a small command of its own, `label Look here`, which takes everything after "label" as the text.

## After the fix

The same request put four labels on the right places with GPT-6.1 Terra, in 13 seconds (one run).
