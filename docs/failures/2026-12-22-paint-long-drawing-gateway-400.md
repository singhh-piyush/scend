# Paint: the long drawing stopped on a gateway error

- **Task:** "Open Paint and draw a house with a door, two windows and a chimney, a fence with 8 posts, a tree and a sun with 8 rays"
- **Date:** 22 December 2026, 07:42 to 07:51 UTC, one run
- **System:** Windows 11 (10.0.26300), two displays
- **Provider:** custom gateway, DeepSeek V4.1 Flash
- **Build:** main at eaa4d1c plus an uncommitted change that waits for a settled picture after the last stroke of a call

## What happened

- After 78 actions and 9 minutes the gateway answered one request with 400, 61 seconds after it was sent. Scend ended the task with "Custom gateway returned 400. Check model availability." The 74 requests before it had worked. The gateway's own explanation is not in the log.
- Drawn by then: house, door, two windows, chimney, roof, ground, sun with 7 of 8 rays, 1 fence post of 8. No tree.
- No input was held, against 21 in the last run without the change. This is one run of each, so it is not proof.
- 3 strokes drew nothing. 4 more were refused as "The same drag was already sent" when the model tried a stroke again.

## Open

- A single 400 late in a long task ends it. Why the gateway sent it is unknown.
- After a stroke that drew nothing, the same stroke cannot be tried again.
