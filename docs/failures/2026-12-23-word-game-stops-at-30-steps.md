# Word game: stopped at step 30 of 40 with "No progress"

- **Task:** "Play the word game in this Chrome window. Do all 40 rounds." (a test page with one button press for each round)
- **Date:** 23 December 2026, one run
- **System:** Windows 11 (10.0.26300), two screens (1920 by 1080, and 1920 by 1200 at 150%)
- **Build:** main at 39aec27
- **Provider:** GPT-6.1 Terra through Codex

## What happened

Terra got 30 of 30 rounds right. At the check after 30 steps, Scend stopped the task with "No progress".

## Cause

The check looks for conditions that are met. This task has one condition, "all 40 rounds", which stays unmet until the end. The round number on the page had moved on, but the check was not told that this counts as progress.

## After the fix

The same task ran all 40 rounds, in one run of 144 seconds.
