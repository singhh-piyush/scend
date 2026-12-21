# Paint: a drawing with many parts stopped at a sun with two rays

- **Task:** a Paint drawing with many parts, then one "continue"
- **Date:** 21 December 2026, 23:33 to 23:40 UTC
- **System:** Windows 11 (10.0.26300), two displays
- **Build:** the branch with the speed changes (842686c), step limit 30
- **Result:** Not finished. 156 s and 0.96M tokens, then 209 s and 1.22M tokens after "continue". Only a sun with two rays was drawn.

## What the logs show

|                                  | First run | After "continue" |
| -------------------------------- | --------- | ---------------- |
| Drags refused as repeats         | 3         | 3                |
| Toolbar calls refused as repeats | 0         | 2                |
| Steps that ended in a new plan   | 3         | 5                |

## Causes

- **Refused repeats (confirmed):** after an interruption, Scend refuses any drag that starts near an earlier one, even when it ends somewhere else. Rays that start close together look like repeats. It also refuses the same click or key for the rest of the task.
- **New plans (reason logged, cause not confirmed):** just before each input, Scend compares the screen with the picture the model saw, and holds the input if the target area changed. That stopped 4 drags, 3 key presses and 1 click here, and 5 drags in the two sun runs. A likely cause is that the shape just drawn, or its selection handles, sits where the next drag starts or ends. The check has not been changed.
- **Step limit:** the task stops at 30 steps even when it is getting closer.

## Changes

- The task log now says which rule refused an action.
- The automatic step limit goes on while a reviewer sees progress.
- After this run, the repeat rules changed too: a drag is refused only when both ends match an earlier one, and clicks and keys can repeat once a later action has clearly worked. Not tried on screen yet.
