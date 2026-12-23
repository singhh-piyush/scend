# DeepSeek opens a terminal in small desktop tasks

- **Task:** the 20 core tasks of the desktop benchmark
- **Date:** 23 December 2026, one run
- **System:** Windows 11 (10.0.26300), two screens (1920 by 1080, and 1920 by 1200 at 150%)
- **Build:** main at 39aec27
- **Provider:** DeepSeek v4.1 Flash through Fireworks (the normal model, not ultrafast)

## What happened

17 of 20 tasks passed, and no task was wrongly called done. In 6 of 20 the model asked to run a terminal command:

- zip-folder, create-todo and find-file: it did so before the work was done. The benchmark turns that down, so these three failed.
- notepad-new-list, notepad-close and paint-line: it did so after the work was done, to check it.

## Why it matters

A person gets a question they do not need, and a task on Autopilot waits until they answer it.

## Not known yet

Runs from before terminal commands were allowed did not show this in the same tasks, so that change is a likely cause. It has not been tested.
