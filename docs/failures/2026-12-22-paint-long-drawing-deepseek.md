# Paint: the long drawing with DeepSeek

- **Task:** "Open Paint and draw a house with a door, two windows and a chimney, a fence with 8 posts, a tree and a sun with 8 rays"
- **Date:** 22 December 2026, 11:39 to 11:48 UTC, one run
- **System:** Windows 11 (10.0.26300), two displays
- **Provider:** DeepSeek V4.1 Flash through Fireworks, automatic step limit
- **Build:** 7b411f4, with the check for thin lines
- **Result:** Not finished. The test script stopped it at its own cap of 3 million tokens, after 507 s and 54 counted steps. Scend's cap is 4 million. 2.7 million of the tokens were cached.

## What was drawn

- Drawn: a neat, coloured house with a door, two windows and a chimney. The chimney does not quite meet the roof.
- Missing: the fence, the tree and the sun.

Terra, the same day and without the thin line check, drew the house, the tree, the sun and 6 of 8 fence posts in 204 s, 30 steps and 711,000 tokens. Its lines were plainer and a stray rectangle ran across them.

## What went well

- None of the 19 separate strokes was marked "Unconfirmed". They were thick shapes, so the old check would probably have noticed them too. The new check did not run: "Show Scend in recordings" was on, which switched it off in this build.
- The check after 30 steps saw progress, and the task went on.

## What went wrong

- **Too much work on one part.** The whole budget went into the house: fills, window bars and corrections.
- **Many looks and long requests.** 22 of 78 replies only read the Paint window again. Each request carries the round so far and grew from about 10,000 to 70,000 tokens. Of the 507 s, about 460 s was waiting for the model.
