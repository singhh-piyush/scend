# Sending a form: sent, but reported as "Not done"

- **Task:** "In this test page, fill in the name Robin and the message [...], and send it." (a local test page, on Autopilot)
- **Date:** 23 December 2026, one run
- **System:** Windows 11 (10.0.26300), two screens (1920 by 1080, and 1920 by 1200 at 150%)
- **Build:** main at 39aec27
- **Provider:** GPT-6.1 Terra through Codex

## What happened

The form was sent with the right name and the full message. The page then showed a short confirmation and an empty form. The review said "Not done", because the full message was no longer on screen.

## Why it matters

The notice ends with "Say continue". Someone who does that could send the same message twice.

## Not fixed

A fix would let the review accept a confirmation on screen together with the recorded steps. That makes the review less strict, so the owner decides.
