# Paint: the long drawing ended after a minute with ChatGPT

- **Task:** "Open Paint and draw a house with a door, two windows and a chimney, a fence with 8 posts, a tree and a sun with 8 rays"
- **Date:** 22 December 2026, 09:01 to 09:02 UTC, one run
- **System:** Windows 11 (10.0.26300), two displays
- **Provider:** ChatGPT through Codex, GPT-6.1 Terra
- **Build:** f41ab5f (PR 54)

## What happened

- The task ended after 66 seconds and 15 actions with "No visible change. Check the result."
- Drawn by then: seven black lines that look like parts of a fence and a door. No house, tree or sun.
- Two toolbar clicks by position were each followed by a stroke that drew nothing. Two other strokes also changed nothing.
- No input was held.

## Why it ended

- The model said it was finished three times: after opening Paint, after 11 actions and after 15. Each time the done check found both conditions unmet. Scend sends the model back twice in a whole task, so the third time ended it.
- The first stroke after a toolbar click by position is lost. The same happened every time in the scripted Paint tests of the same day. The cause is still unknown.
- The message shown was "No visible change. Check the result." It replaced the answer from the done check, which knew what was missing.
