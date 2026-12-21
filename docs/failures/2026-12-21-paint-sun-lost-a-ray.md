# Paint: the finished sun lost a ray

- **Task:** "Open Paint and draw a sun"
- **Date:** 21 December 2026, 20:05 UTC
- **System:** Windows 11 (10.0.26300), two displays
- **Connection:** OpenAI-compatible API, `deepseek-v4p1-flash-1214`
- **Result:** Finished in 140 s with 39 logged steps. All 12 rays were drawn, then one disappeared at the end.

## What the logs show

1. Two batches of six drags drew the rays.
2. One more key press followed, then a wait.
3. The model answered. The done-check ran once, after that key, and passed. Its evidence said "roughly 12" rays.

The done-check and its retry did not cause this: nothing was sent back and no step ran after the check.

## Likely cause

The key was probably Escape. In Paint a new line stays selected until you click elsewhere, and Escape then removes it. The log did not record which key it was, so this is an inference from the order of steps and the missing last shape.

## Changes

- Escape straight after a drag is held once, and the model is told why. The same key sent again goes through.
- The model is told to leave the work alone once every condition is met.
- The reviewer sees which keys that can remove work were pressed, and is told to look for missing parts.
- The local task state log now names these keys (Escape, Delete, Backspace, undo, cut), so the next case can be confirmed.

## Checked in Paint, 21 December 2026, 23:01 to 23:12 UTC

- **Escape:** one line drawn by hand with the Line tool, then Escape. The line disappeared. The rest of the picture stayed.
- **Same task again:** stopped at the 30-step limit after 184 s, with the circle and 6 rays drawn. The run never reached the done-check, so it does not show whether a finished sun keeps all its rays. Three batches of drags were cut short with "The drag target changed".
- **Many-part drawing with the step limit at 15:** stopped at 15 steps, with the ground and one sun ray drawn. "Continue" resumed the same task, and the done-check sent a wrong finish back with 5 parts unmet. Scend then asked for approval, because Paint was open before the resumed run. The test declines every approval, so it ended there.

- **Same task with the step limit at 60, 23:16 UTC:** finished in 151 s with 42 logged steps. All 12 rays stayed, and the last one was still selected in Paint. The done-check passed.

## Still to confirm

- "Continue" finishes the drawing once the approval is given.
- Two batches of drags were cut short with "The drag target changed". The model recovered, but this costs steps.
