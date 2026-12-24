# Contributing to Scend

Help us reproduce a Windows bug, improve a translation or make Scend easier to use with a keyboard. Windows only for now, Linux on hold. Start with a [good first issue](https://github.com/singhh-piyush/scend/labels/good%20first%20issue) or bring a question or idea to [Discussions](https://github.com/singhh-piyush/scend/discussions).

Use [Issues](https://github.com/singhh-piyush/scend/issues/new/choose) for reproducible bugs, including model or provider failures, and specific feature requests. Use sample data. Report [security problems privately](SECURITY.md) and follow our [code of conduct](CODE_OF_CONDUCT.md).

## Run Scend locally

Install Git, Node.js 24, npm and curl. Fork the repo, clone your fork and open the project folder in PowerShell. Start from an up-to-date `main` and run as your regular user.

```sh
git switch -c my-change main
npm ci
npm run driver
npm start
```

Use an x64 or ARM64 Windows desktop. You can skip model setup and type `open Notepad` to try a built-in command. Linux is on hold, but the automated tests still run there. See the [Linux notes](docs/linux.md).

## Find your way around

| File | What it does |
| --- | --- |
| [app/main.js](app/main.js) | Starts the app, opens its windows and runs each step on the desktop |
| [app/bar.js](app/bar.js) | The command bar |
| [app/desktop.html](app/desktop.html) and [app/setup.js](app/setup.js) | The app window and its settings |
| [app/commands.js](app/commands.js) and [app/shortcuts.js](app/shortcuts.js) | Built-in typed commands, and the actions a model may ask for |
| [app/chat-completions.js](app/chat-completions.js) | The task loop for DeepSeek, OpenRouter and other chat APIs |
| [app/cua-actions.js](app/cua-actions.js) | Prepares app launches and native tool calls for the [bundled driver](docs/cua-driver.md) |
| [app/controls/windows.js](app/controls/windows.js) | Reads buttons and text fields through Windows UI Automation |
| [app/approvals.js](app/approvals.js) and [app/controls/cost.js](app/controls/cost.js) | Decide which actions ask first |
| [app/persistence.js](app/persistence.js) | Checks finished work and lets "continue" resume a task |
| [app/drawing.js](app/drawing.js) and [app/annotate.js](app/annotate.js) | Drawing and pointing on the screen |
| [app/i18n.js](app/i18n.js) | Translations |

Tests are in [test](test) and usually share a name with the file they cover.

## Check your change

Close Scend first. Use a disposable desktop with sample files for Electron tests.

| Command | What it checks |
| --- | --- |
| `npm run check` | Formatting and automated tests |
| `npm run smoke` | Real Electron windows, including approval cards, with a temporary profile |
| `npm run bench` and `npm run bench:stress` | Isolated task fixtures with no model required |
| `npm run test:voice` | Recorded speech played into the microphone, from the bar to the request |
| `npm run test:driver` | The [bundled driver](docs/cua-driver.md) |

To look into a drawing that came out wrong, start Scend with `SCEND_DRAWINGS` set to a local file. Every drawing is then kept there as the model sent it, including its words, one JSON line each.

For a virtual X11 display on Linux, prefix each Electron command with `xvfb-run -a`.

The [Windows desktop benchmark](docs/benchmarks/desktop-bench.md) controls real apps through your saved connection and may incur charges. Preview tasks with `npm run bench:desktop -- --list`. Run `npm run bench:desktop` only in an isolated session. Keep raw logs and screenshots local. Add `/captures/`, `/docs/benchmarks/*.json`, `/docs/benchmarks/*.jsonl` and `/demo/results/` to `.git/info/exclude` before collecting results.

The [known failures](docs/failures/) are public write-ups of tasks that went wrong. To add one, copy the layout of an existing file: the task, date, system and build, then what happened and what is still unknown. Leave out keys, personal details, raw logs and screenshots of real work.

`npm run results` summarizes local scoring logs in `docs/benchmarks/`. For optional speech checks, point `SCEND_TEST_CLIPS` at synthetic 16 kHz mono PCM16 files named `up.pcm`, `down.pcm` and `circle.pcm`. See [the local checks](scripts/check-local.js) for the prompts.

## App text and translations

Use short, plain sentences. Name the action and say what happens next. Skip hype and exclamation marks.

Scend uses the system language for its interface. English text is the lookup key in [app/i18n.js](app/i18n.js). Change it in the UI and all three dictionaries together. Korean uses `ko`, Simplified Chinese uses `zh-Hans` (including `zh`) and Traditional Chinese uses `zh-Hant`. Preserve placeholders such as `{provider}` and check accessible labels too.

To add a language, register its dictionary in `translations`, map its locales in `language()` and test regional variants and English fallback in [test/i18n.test.js](test/i18n.test.js). Run `node --test test/i18n.test.js` and check the text in the app.

## Open a pull request

Keep commits small and target `main`. Link the issue, explain the result and list the checks you ran. Add a regression test for a bug and update the [changelog](CHANGELOG.md) for user-visible changes. Keep copyright notices intact.

For desktop input, use the [shared action path](app/cua-actions.js). Test a changed target, Stop during approval and partial failure. Never retry an action whose outcome is uncertain. Document changes to permissions or data sharing in [Privacy](docs/privacy.md) and [Security](SECURITY.md).

## AI-assisted changes

Much of the code is written with Claude and reviewed by the maintainer. AI-assisted pull requests are welcome if you tested the change and understand it. Say what you ran, and be ready to explain the code in review.

## How decisions are made

[Piyush Singh (@singhh-piyush)](https://github.com/singhh-piyush) is the sole maintainer. For a larger change, start a [Discussion](https://github.com/singhh-piyush/scend/discussions) with the problem, a concrete example and the tradeoffs. Once the scope is clear, link the discussion from a bug or feature request. Piyush reviews proposals and merges accepted pull requests with a merge commit after Windows and Linux CI pass.

<details>
<summary>Desktop download checks for maintainers</summary>

Run [Build desktop downloads](.github/workflows/desktop-downloads.yml) on the release commit. Put the artifacts in separate `win-x64`, `win-arm64`, `linux-x64` and `linux-arm64` folders under a clean directory. Run `node scripts/prepare-downloads.js <directory>` to check Linux manifests and generate `SHA256SUMS`.

Match the tag to the package version and verify the eight packages and both Linux manifests against the checksums. Windows downloads are unsigned. Omit automatic Windows update metadata. For a Windows-only release, build `win-x64` and `win-arm64` on main, then run `scripts/publish-windows.ps1` from an up-to-date checkout. Add `-Check` to try it without publishing. To sign the files first, add `-Thumbprint` with the thumbprint of a code signing certificate that Windows lists for your account, and update the texts that call the installer unsigned. Never put a key, certificate file or password in the repository. See [Store packaging](packaging/store/README.md) for the separate Store build.

</details>
