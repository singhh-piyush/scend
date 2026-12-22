# Paint: outdated pictures after a stroke, and lost first strokes

- **Task:** a scripted test with a stand-in for the model: lines, colour clicks and undo in a new Paint window
- **Date:** 22 December 2026, 06:31 to 06:40 UTC, three runs
- **System:** Windows 11 (10.0.26300), two displays
- **Build:** main at eaa4d1c. No model was used.

## What happened

1. **Outdated picture.** One key press was held with "The target changed on screen". The picture given to the model had a blank strip where the top of Paint's window should be, and Paint's taskbar icon was missing. The picture at the moment of the hold was complete, and it did not change again. So the first picture was wrong, not the screen.
2. In the second run nothing was held, but Paint's taskbar icon was missing from most pictures taken right after a drag, and present in those taken after a click.
3. **Lost stroke.** The first drag after a toolbar click by coordinates drew nothing, 8 out of 8 times. Scend noticed each time and marked it "Unconfirmed". Drags after another drag drew normally.

## What this rules out

- Scend's own cursor arrow and Paint's selection handles did not cause this hold.
- The arrow does not fade during a task.

## Third run

- Pictures were taken 0, 60, 150, 300 and 600 ms after each of 8 strokes. In all 8 the first picture still differed from the last one, by about 290 pixels. The difference was Paint's taskbar icon coming back. So Scend's picture right after a stroke is too early.
- The first stroke after a plain toolbar click by position was lost every time: with the pointer moved to the canvas first, with a stroke of 1.5 seconds instead of 0.5, and after a tool as well as a colour. A second, different stroke after the lost one drew.

## Not known yet

- Why the first stroke is lost. In the long drawing the toolbar was mostly used through `run_steps`, and strokes after those calls did draw.
- Whether early pictures explain the 11 drags held in the long drawing of 22 December. No drag was held in these three runs. Pictures taken before a shape has finished drawing are the likely cause, but this has not been reproduced.
