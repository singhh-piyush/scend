# Video folder: the task ended with "Invalid position"

- **Task:** "point me to the latest created video in my videos folder"
- **Date:** 22 December 2026, 10:05 UTC, one run
- **System:** Windows 11 (10.0.26300), two displays
- **Provider:** ChatGPT through Codex, GPT-6.1 Terra
- **Build:** 0.1.0 (development build)

## What happened

- Two clicks and opening an app ran. The next call had a position that Scend refuses, and the whole task ended after 21 seconds.
- Gemini Live ended the same way on 21 December, after two pieces of text on the screen.

## Why it ended

- A step with a missing or out-of-range position is refused before anything runs. The ChatGPT, Gemini Live and OpenAI Realtime connections then ended the task instead of telling the model.

## Not known

- What the model sent. The logs don't keep it. Five short requests with a made-up picture of a folder, without using the screen, had no refused position.
