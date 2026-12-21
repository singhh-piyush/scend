# Contributing to Scend

Use [sample data in a bug report](https://github.com/singhh-piyush/scend/issues/new?template=bug.yml). Include the app version, platform, display scale, connection and exact steps. Remove private details. Send security issues through [private reporting](SECURITY.md).

## Development

Use Node.js 24 and npm. Windows and KDE Plasma Wayland are the targets. Check [Linux status](docs/linux.md) before testing desktop control.

```sh
npm ci
npm run driver
npm run check
npm start
```

Run `npm run smoke` in an isolated graphical session. It opens real windows with a temporary profile and synthetic frames. Use an isolated nested KWin session for screenshots. Run `npm run test:driver` to check the [bundled driver](docs/cua-driver.md). Use disposable test data and keep the desktop clear.

Keep model and local input on the [shared action path](app/cua-actions.js). Test target changes, Stop during an approval, cancellation during dispatch and partial failures. Never retry input with an uncertain outcome. For privacy changes, document what the model receives and when in [Privacy](docs/privacy.md) and [Security](SECURITY.md).

Use synthetic fixtures for timing and scoring tests. Keep local logs and captures outside version control. Add `/captures/`, `/docs/failures/`, `/docs/benchmarks/*.json`, `/docs/benchmarks/*.jsonl` and `/demo/results/` to your clone’s `.git/info/exclude` before running benchmarks.

`npm run results` summarizes the available local logs in `docs/benchmarks/`. The optional speech checks read synthetic 16 kHz mono PCM16 clips in `SCEND_TEST_CLIPS`. Use `up.pcm` and `down.pcm` for the two scroll directions, and `circle.pcm` for the color question in `scripts/check-local.js`.

## Pull requests

Read the [community guidelines](CODE_OF_CONDUCT.md). Work in small commits on a topic branch from `main`. Include regression tests, explain security implications, update the [changelog](CHANGELOG.md) and wait for Windows and Linux CI. Use a merge commit. Keep the license and copyright notices intact.

## Desktop downloads

Run [Build desktop downloads](.github/workflows/desktop-downloads.yml) on the release commit. Download the four artifacts into separate `win-x64`, `win-arm64`, `linux-x64` and `linux-arm64` directories under one clean directory. Run `node scripts/prepare-downloads.js <directory>` to check the Linux manifests and write `SHA256SUMS`.

Check the tag against the package version and compare the uploaded files with the checksums. A desktop release contains eight packages, both Linux manifests and the checksum file. Windows downloads are unsigned. Keep automatic Windows update metadata out of unsigned releases. [Store packaging](packaging/store/README.md) is separate.
