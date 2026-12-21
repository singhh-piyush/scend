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

## Still to confirm

Repeat the task in Paint and check that all rays remain. Then draw one line, press Escape, and see whether Paint removes it.
