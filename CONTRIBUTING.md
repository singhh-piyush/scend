# Contributing to Scend

Help us reproduce a Windows bug, test KDE Plasma on Wayland, improve a translation or make Scend easier to use with a keyboard. Start with a [good first issue](https://github.com/singhh-piyush/scend/labels/good%20first%20issue) or bring a question or idea to [Discussions](https://github.com/singhh-piyush/scend/discussions).

Use [Issues](https://github.com/singhh-piyush/scend/issues/new/choose) for reproducible bugs, including model or provider failures, and specific feature requests. Use sample data. Report [security problems privately](SECURITY.md) and follow our [code of conduct](CODE_OF_CONDUCT.md).

## Run Scend locally

Install Git, Node.js 24, npm and curl. Fork the repo, clone your fork and open the project folder in PowerShell or a Linux terminal. Start from an up-to-date `main` and run as your regular user.

```sh
git switch -c my-change main
npm ci
npm run driver
npm start
```

- **Windows** — Use an x64 or ARM64 desktop. You can skip model setup and type `open Notepad` to try a built-in command.
- **Linux** — Run `npm run doctor` in your graphical session. [KDE Plasma Wayland support](docs/linux.md) is in development. Stop desktop testing if access checks fail. Keep the Chromium sandbox enabled.

## Check your change

Close Scend first. Use a disposable desktop with sample files for Electron tests.

| Command | What it checks |
| --- | --- |
| `npm run check` | Formatting and automated tests |
| `npm run smoke` | Real Electron windows, including approval cards, with a temporary profile |
| `npm run bench` and `npm run bench:stress` | Isolated task fixtures with no model required |
| `npm run test:voice` | Recorded speech played into the microphone, from the bar to the request |
| `npm run test:driver` | The [bundled driver](docs/cua-driver.md) |

For a virtual X11 display on Linux, prefix each Electron command with `xvfb-run -a`. Test native Wayland behavior separately.

The [Windows desktop benchmark](docs/benchmarks/desktop-bench.md) controls real apps through your saved connection and may incur charges. Preview tasks with `npm run bench:desktop -- --list`. Run `npm run bench:desktop` only in an isolated session. Keep logs and screenshots local. Add `/captures/`, `/docs/failures/`, `/docs/benchmarks/*.json`, `/docs/benchmarks/*.jsonl` and `/demo/results/` to `.git/info/exclude` before collecting results.

`npm run results` summarizes local scoring logs in `docs/benchmarks/`. For optional speech checks, point `SCEND_TEST_CLIPS` at synthetic 16 kHz mono PCM16 files named `up.pcm`, `down.pcm` and `circle.pcm`. See [the local checks](scripts/check-local.js) for the prompts.

## App text and translations

Use short, plain sentences. Name the action and say what happens next. Skip hype and exclamation marks.

Scend uses the system language for its interface. English text is the lookup key in [app/i18n.js](app/i18n.js). Change it in the UI and all three dictionaries together. Korean uses `ko`, Simplified Chinese uses `zh-Hans` (including `zh`) and Traditional Chinese uses `zh-Hant`. Preserve placeholders such as `{provider}` and check accessible labels too.

To add a language, register its dictionary in `translations`, map its locales in `language()` and test regional variants and English fallback in [test/i18n.test.js](test/i18n.test.js). Run `node --test test/i18n.test.js` and check the text in the app.

## Open a pull request

Keep commits small and target `main`. Link the issue, explain the result and list the checks you ran. Add a regression test for a bug and update the [changelog](CHANGELOG.md) for user-visible changes. Keep copyright notices intact.

For desktop input, use the [shared action path](app/cua-actions.js). Test a changed target, Stop during approval and partial failure. Never retry an action whose outcome is uncertain. Document changes to permissions or data sharing in [Privacy](docs/privacy.md) and [Security](SECURITY.md).

## How decisions are made

[Piyush Singh (@singhh-piyush)](https://github.com/singhh-piyush) is the sole maintainer. For a larger change, start a [Discussion](https://github.com/singhh-piyush/scend/discussions) with the problem, a concrete example and the tradeoffs. Once the scope is clear, link the discussion from a bug or feature request. Piyush reviews proposals and merges accepted pull requests with a merge commit after Windows and Linux CI pass.

<details>
<summary>Desktop download checks for maintainers</summary>

Run [Build desktop downloads](.github/workflows/desktop-downloads.yml) on the release commit. Put the artifacts in separate `win-x64`, `win-arm64`, `linux-x64` and `linux-arm64` folders under a clean directory. Run `node scripts/prepare-downloads.js <directory>` to check Linux manifests and generate `SHA256SUMS`.

Match the tag to the package version and verify the eight packages and both Linux manifests against the checksums. Windows downloads are unsigned. Omit automatic Windows update metadata. See [Store packaging](packaging/store/README.md) for the separate Store build.

</details>
