# KDE Plasma on Wayland

KDE Plasma Wayland is Scend’s Linux target. Desktop control is still in development. A visible bar or a passing X11 test does not establish that Scend can control native Wayland windows.

For development, follow [Build from source](../README.md#build-from-source). Run `npm run doctor` to inspect the session. Scend can use XWayland for its window. Screen sharing and input depend on session permissions. If the permission checks fail, stop there. Never run Scend as root or disable Chromium’s sandbox.

Auto mode is unavailable until Linux can enforce the task scope. Existing Auto settings move to **Ask for risky actions**. Choose **Ask for everything** for closer supervision. Use **Stop** in the bar or tray to end a task. [Review data sharing](privacy.md) before connecting a model.
