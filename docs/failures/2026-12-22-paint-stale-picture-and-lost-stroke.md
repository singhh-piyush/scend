# Paint: outdated pictures after a stroke, and lost first strokes

- **Task:** a scripted test with a stand-in for the model: lines, colour clicks and undo in a new Paint window
- **Date:** 22 December 2026, 06:31 to 06:36 UTC, two runs
- **System:** Windows 11 (10.0.26300), two displays
- **Build:** main at eaa4d1c. No model was used.

## What happened

1. **Outdated picture.** One key press was held with "The target changed on screen". The picture given to the model had a blank strip where the top of Paint's window should be, and Paint's taskbar icon was missing. The picture at the moment of the hold was complete, and it did not change again. So the first picture was wrong, not the screen.
2. In the second run nothing was held, but Paint's taskbar icon was missing from most pictures taken right after a drag, and present in those taken after a click.
3. **Lost stroke.** The first drag after a toolbar click by coordinates drew nothing, 8 out of 8 times. Scend noticed each time and marked it "Unconfirmed". Drags after another drag drew normally.

## What this rules out

- Scend's own cursor arrow and Paint's selection handles did not cause this hold.
- The arrow does not fade during a task.

## Not known yet

- Why the picture is incomplete after a drag. It may be taken before Windows has finished updating the screen.
- Why the first stroke is lost.
- Whether either one explains the 11 drags held in the long drawing of 22 December. No drag was held in these runs. In that drawing the toolbar was mostly used through `run_steps`, and strokes after those calls did draw.
