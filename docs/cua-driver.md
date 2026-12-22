# Cua Driver in Scend

Scend bundles [Cua Driver 0.82.1](https://github.com/trycua/cua/releases/tag/cua-driver-rs-v0.82.1) for standard desktop capture, app launches, and input. Scend owns the command bar, task scope, approval cards, and cancellation checks.

## Standard desktop actions

Built-in commands and model requests share the same input path. Opening a known folder uses the operating system. Windows passes a public HTTPS homepage to Cua Driver as a URL-only launch. Linux uses the system HTTPS handler. A named app launch resolves to an installed target. App delivery can take a moment, so check the resulting window before issuing input.

Before input, Scend verifies the target and relevant screen state. If a click changes the foreground app, the next action needs a fresh observation. A pre-input refusal can mean nothing was dispatched. A warning after dispatch can mean the action already happened. Check the target before retrying.

Native accessibility observations can help verify a control or editable field. On Windows, coordinates account for display scaling. Scend pauses on stale targets, unexpected focus changes, and user takeover. **Stop** cancels pending work. During a task, Esc pauses, and a second press within about 1.5 seconds stops the task.

## Advanced native tools

An enabled connection can request reviewed operations on a named window or app. A sequence displays its full list and target in the approval card. Scend verifies them again before delivery. An approved observation can return text from the app's accessibility tree. Read [Security](../SECURITY.md) before enabling these tools.

The app's **Advanced** view provides access to driver and task diagnostics. The task log records action names, status, and elapsed time. Keep real task logs out of public reports. Use [sample data](../CONTRIBUTING.md) if you need to report unexpected targeting or input delivery.

## Build and check

Run `npm ci` and `npm run driver` from the checkout. The driver script downloads the matching archive and checks its pinned SHA-256 digest. `npm run test:driver` checks the local driver, including its catalog, access, and cursor theme. The theme check can install the Scend theme in the driver's user theme store.

Scend is Windows only for now, Linux on hold. See the [Linux notes](linux.md). The [Cua reference](https://cua.ai/docs/cua-driver/reference) and [platform matrix](https://cua.ai/docs/cua-driver/concepts/platform-support) describe the driver itself.
