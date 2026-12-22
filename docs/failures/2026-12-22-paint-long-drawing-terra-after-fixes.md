# Paint: the long drawing with ChatGPT, after the three fixes

- **Task:** "Open Paint and draw a house with a door, two windows and a chimney, a fence with 8 posts, a tree and a sun with 8 rays"
- **Date:** 22 December 2026, 11:27 to 11:31 UTC, one run
- **System:** Windows 11 (10.0.26300), two displays
- **Provider:** ChatGPT through Codex, GPT-6.1 Terra
- **Build:** main at a24477f
- **Result:** Not finished. "Stopped · Step limit" after 204 s, 30 counted steps and 711,000 tokens (667,000 of them cached).

## What was drawn

- Drawn: the house with a door, two windows and a chimney, the tree, the sun with all 8 rays, and the fence with 6 of 8 posts.
- Extra: a thick rectangle across the house and fence.

The run before the fixes ended after 66 s with seven lines.

## The three fixes

- **First stroke after a toolbar click:** the extra click was sent 5 times, and all 5 strokes drew.
- **Early "done":** the model claimed it once, with both conditions unmet, and was sent back and went on. The old limit would have allowed that too, so the new count was not put to the test.
- **Refused steps:** no "Invalid position". One call with 12 steps was refused and corrected. Scend already allowed that once before.

## What went wrong

- **Thin lines are not noticed.** 23 of 43 drags were marked "Unconfirmed", although the thin lines are in the final picture. Scend compares a small area around the start and the end of a stroke and ignores up to 78 changed pixels in each. A fence post changes fewer. Each time, the rest of the call was skipped and the model sent it again, so most of the last 18 calls ran one or two strokes and used up a step.
- **A new shape moves when the next stroke starts on it.** Paint keeps a new shape selected. The door started inside the house outline, so it moved the outline instead of drawing. The position and size of the thick rectangle match that. The first roof line was changed by the next stroke in the same way.
- Two clicks were skipped as repeats when the model tried to pick the ellipse tool again.
