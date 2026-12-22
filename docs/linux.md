# Scend on Linux

Windows only for now, Linux on hold. There are no Linux downloads, and desktop control on KDE Plasma with Wayland isn't finished. These notes describe what the code does today. Treat X11 and XWayland results as evidence for those sessions only.

To try it, start with [Build from source](../README.md#build-from-source), then run `npm run doctor` from the desktop session you want to test. The bar may run under XWayland. Access to capture and input depends on the compositor and the session permissions. Use your regular account and leave the Chromium sandbox enabled. Stop if the desktop permission checks fail.

Linux offers **Ask for everything** and **Ask for risky actions**. A saved **Ask when it matters** or **Autopilot** setting falls back to **Ask for risky actions**. During an active task, Esc pauses where a global shortcut is available. A second press shortly after stops it. **Stop** in the tray ends the session even when the bar is hidden. Review [data sharing](privacy.md) before connecting a model.
