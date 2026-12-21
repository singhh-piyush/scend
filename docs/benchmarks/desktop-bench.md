# Desktop bench (Windows)

Twenty real tasks on a real Windows desktop, run through the real app with your saved connection. Each result is checked from the system, never by a model.

```
npm run bench:desktop -- [--provider id] [--model id] [--only a,b] [--timeout 240] [--out file] [--list]
```

Before a run, quit Scend and close Calculator, Notepad and Paint. Don't touch the mouse or keyboard while it runs. Touching pauses the task, and the bench counts it as interrupted.

## What it does

- Works in a fresh `%USERPROFILE%\scend-bench` folder. The bench creates it for each task and removes it at the end. It only removes a folder that holds its marker file, `.scend-bench`.
- Uses Auto mode for the run. Cards about a window you already had open (`window`) or an app outside the request (`outside`) are approved at once, as a person would. Every card is counted and its reason saved; `approved` lists the ones the bench accepted, and `--approve none` denies all of them. Closes and system shortcuts are denied unless the task allows them, so a run never waits on a person. Provider and model options apply in memory only and are never saved.
- Closes only what started during the run: the processes (Calculator, Notepad, Paint, the new File Explorer app, Settings), File Explorer windows, and after each task any other window the run didn't start with (a Properties dialog, Open with, a browser). Scend is left alone. It puts back the text that was on the clipboard.
- Counts a folder shown in the new File Explorer app (`FileExplorer.exe`) by its window title, since Windows doesn't list that app's windows.
- Closes the Notepad tabs a task left, with "Don't save", so they don't come back in later runs. It closes a tab only if its text is empty, matches a bench file, or holds only words from the request or that file. Your own notes stay.
- Saves one JSONL file to `captures/bench/`: a row per task and a summary row.

## Thinking level

`--reasoning none|low|high|max` sets how much the model thinks before each step. It works with a custom gateway that takes `reasoning_effort`, such as Fireworks. Leave it out for the model's default. The final review always keeps the default, so a shorter answer is still checked the same way. A gateway that doesn't support the level refuses the request, and the task counts as a provider failure.

Compare levels on the same commit and at about the same hour, and run each task several times:

```
npm run bench:desktop -- --provider custom --only calc-multiply,notepad-replace,tricky-count-lines --set all --budget 0.3
npm run bench:desktop -- --provider custom --only calc-multiply,notepad-replace,tricky-count-lines --set all --budget 0.3 --reasoning none
```

## Checks

| Task                                                              | Passes when                                                                          |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| calc-multiply, calc-sqrt                                          | Calculator's display, read through UI Automation, shows 6,096 or 42                  |
| calc-close, notepad-close                                         | The window is gone                                                                   |
| notepad-type-save, notepad-new-list, notepad-replace, create-todo | The file on disk has the expected text                                               |
| read-code, find-file                                              | The final reply contains a fixed code or folder name that is only in the bench files |
| copy-clipboard                                                    | The clipboard holds the file's text                                                  |
| explorer-open, explorer-downloads, explorer-close                 | A File Explorer window shows, or no longer shows, that folder                        |
| new-folder, rename-file, rename-folder, move-file, zip-folder     | The folder holds the expected files and folders                                      |
| paint-line                                                        | line.png exists and has more than one colour                                         |

## Reading the results

The summary gives the pass rate, the median time and steps over all tasks and over passed tasks, the number of cards, and failures by class:

- **approval**: a card was denied and the task did not recover.
- **not allowed, invalid calls, app not found, no progress, step limit, no answer**: recovery stops (see `FAILURES` in `app/tasks.js`).
- **input check**: Scend stopped input because the window or target was not the expected one.
- **provider**: the model request failed.
- **unverified**: the task ended on "Check result".
- **interrupted**: someone touched the mouse or keyboard.
- **wrong result**: the task finished, but the check failed.

Each task also leaves a local task log (Settings > Advanced > Task logs) with its actions, states and stop reason.

## Doctor

```
npm run doctor [-- --online]
```

Checks displays and scaling, preferences, the key store, the saved connection, desktop access, the Cua Driver, one timed screen capture, local Ollama models and the task log folder, and says what to fix. It never prints keys. `--online` also times two model-list requests to your provider; without it, nothing is sent anywhere.
