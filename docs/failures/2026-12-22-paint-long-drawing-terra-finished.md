# Paint: the long drawing with ChatGPT, finished but untidy

- **Task:** "Open Paint and draw a house with a door, two windows and a chimney, a fence with 8 posts, a tree and a sun with 8 rays"
- **Date:** 22 December 2026, 11:54 to 11:57 UTC, one run
- **System:** Windows 11 (10.0.26300), two displays, "Show Scend in recordings" on
- **Provider:** ChatGPT through Codex, GPT-6.1 Terra, automatic step limit
- **Build:** f6e2817
- **Result:** Finished in 127 s with 274,000 tokens (243,000 of them cached). It ended before a check between rounds was needed.

## What was drawn

- Everything that was asked for, with all 8 fence posts and all 8 rays.
- The roof and the windows do not line up with the walls.
- A large thick rectangle, meant as the first wall, runs across the house.

## What went wrong

- **The check for thin lines did not run.** It needs a picture without the agent cursor, and that picture was only taken with "Show Scend in recordings" off. 5 of 41 strokes, all thin, were marked "Unconfirmed" although they are in the drawing.
- **A new shape moves when the next one starts on it.** Paint keeps a new shape selected. In a separate test, drawing inside a new shape moved it 2 of 2 times. Clicking an empty spot, picking the shape tool again, or both kept it in place, 2 of 2 times each.
- The first "done" came while the house was still loose rectangles. The reviewer sent it back.
