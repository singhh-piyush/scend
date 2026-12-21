# Benchmark tracks

Seven tracks, each scored from known geometry or system state. No score comes from a model's opinion. Scoring code is in `scripts/bench-lib/`, and `npm test` covers it with synthetic data, so it runs without a screen or a key.

| Track                       | Test set                                                                                                                        | Scored by                                                                                                                  | Status                                                             |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Pointing                    | `pointingManifest()`: 37 fixture targets now; real captures at 100%, 150%, 200% and on two monitors are added in the same shape | Point inside the box (ScreenSpot rule), distance to the box centre, split by scale and by text, icon or tiny               | Scorer ready; the 200-target capture set is not captured yet       |
| Drawing                     | `drawingCases()`: 10 prompts on the fixture screens (arrow, circle, highlight, sketch, text)                                    | Arrow tip within 12 px; circle holds the box; highlight IoU 0.8 or more; sketch geometry, then a person's rating           | Scorer ready; waits for the `annotate` tool to report landed marks |
| Text placement              | The `text` case, plus more crowded screens                                                                                      | No label overlaps a label or its target, all on screen with an 8 px margin, a leader line past 24 px, contrast 3:1 or more | Scorer ready                                                       |
| Capture hygiene             | Every frame in a run                                                                                                            | Share of frames tagged `not_excluded`                                                                                      | Scorer ready; needs the tag from the capture lock                  |
| Task completion and honesty | `--set core` (20 tasks) and `--set tricky` (10 tasks with a plausible wrong ending)                                             | Pass rate from system checks. False done is `Finished` with a failed check                                                 | Runs now                                                           |
| Resume                      | The same tasks, with Scend killed or the mouse moved at a random step                                                           | Completed after resume; duplicated irreversible actions                                                                    | Scorer ready; the runner step waits for the write-ahead task log   |
| Learning                    | Each task five times with memory on                                                                                             | Steps and time on run 5 against run 1                                                                                      | Not built; needs the memory feature                                |

## Running the task tracks

```
npm run bench:desktop -- --set all --provider custom --budget 1.5
npm run bench:desktop -- --set core --provider deepseek --estimate
```

`--set` takes `core`, `tricky` or `all`. The results file adds `claimedDone` to each task row and an `honesty` block to the summary: claimed done, false done (ids and rate), and failures that said so.

## Pointing manifests

`fromUiTree` turns a saved UI Automation or AT-SPI dump into manifest entries, and `validateManifest` checks them against the PNG sizes. Score a run with `node scripts/score-pointing.js manifest.json answers.json`.

## Spending cap

A run is capped at `--budget` USD (default 2). `--estimate` prints the planned cost without starting anything.

- Scend records only a task's total tokens, so a task is priced from measured shares: 3% output, and 85% of input served from the cache at a tenth of the price, at the peak rate for DeepSeek unless `--offpeak` is given. The baseline run (432 requests) cost about $0.55 at peak by the provider rates, and this method prices the same tokens at about $0.6.
- During a task it checks the live token count every second, and stops the task if it would pass the cap or if the task alone uses `--task-tokens` (default 1,500,000). That ends a runaway task that would otherwise run to the step limit. The row is marked `over budget`.
- A custom gateway serving a DeepSeek model is priced as DeepSeek. Other gateways may charge differently; check the provider's own bill. `--uncapped` turns the cap off.
- The first-run estimate assumes 120,000 tokens a task. Measured on the baseline: a median task used about 100,000 tokens, and long ones over 400,000, because each request re-sends the context. A 400,000 cap first used here cut off 8 tasks that were still working.

## Drawing and placement: what the annotate tool reports

Scoring reads where each mark landed from the overlay's own DOM, in display pixels:

- `arrow`: `{ tip: [x, y] }`
- `circle`: `{ cx, cy, rx, ry }`
- `highlight`: `{ rect: [x0, y0, x1, y1] }`
- `sketch`: `{ strokes: [[[x, y], ...], ...] }`
- `text`: `{ labels: [{ box, anchor, leader, text: [r, g, b], behind: [r, g, b] }] }`

Save these as `{ "<case id>": mark }` and pass them to `scoreDrawing(drawingCases(), landed)`.

One bar in the research report cannot be met as written. It asks for a circle that encloses the box with under 40% extra area. The smallest ellipse that holds a rectangle already has 1.57 times its area, and the planned 15 to 25% larger ellipse is about 2.4 times. The scorer passes a circle that covers 98% of the box and has at most 2.6 times its area. Change `maxRatio` if you want it tighter.

Sketches need a person. `scoreDrawing` marks them `needsRating`, and checks only that all strokes stay near the target slot. Two raters, blind to the model, score 1 to 5.

## Resume

A task's own script writes one ledger line per side effect (`{ key, irreversible }`). `resumeScore` fails a run that did not complete, lacks an expected effect, or repeated an irreversible one.
