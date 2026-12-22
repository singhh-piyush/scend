# Paint: why the first stroke after a toolbar click is lost

- **Date:** 22 December 2026, 10:52 to 11:02 UTC
- **System:** Windows 11 (10.0.26300), Paint maximised at 1920 x 1080
- **How:** scripts with real mouse input in a new Paint window. No model was used.

## Cause

- Paint ignores how the mouse moves in the first stroke after a mouse click in its toolbar. At most a dot is left.
- 16 of 16 such strokes were lost, with the driver's input and with plain Windows mouse input. Waiting 1.5 s, moving slowly to the canvas or holding the button first didn't help. All 4 strokes without a click before them drew.

## Fix

- Before such a stroke, Scend clicks once on its path, 12 pixels from the start.
- A click exactly at the start works with the brush but not with the Line or Selection tool when the stroke follows at once. Paint probably takes the two for a double-click.
- With the click 12 pixels along, lines were drawn, and a selected area could still be moved after a toolbar click.
- Through Scend, 8 of 8 strokes drew, 5 of them right after a toolbar click.

## Limits

- A stroke of a few pixels may still be lost with those two tools, because the click can't be far enough from its start.
- Other tools, such as Curve and Text, were not tried.
