# Changelog

All notable changes to Scend are listed here. Versions follow [Semantic Versioning](https://semver.org/).

## 0.1.0 (unreleased)

Scend starts from OpenDive 1.8.0.

### Changed

- Renamed the app to Scend: window titles, tray, menus, settings, installer names and the MCP server.
- New app identity: app ID `app.scend.desktop`, executable `scend`. Settings, saved keys and the Linux autostart entry are kept apart from any OpenDive install.
- Environment variables use the `SCEND_` prefix: `SCEND_CUSTOM_API_KEY`, `SCEND_CUSTOM_BASE_URL`, `SCEND_MODEL`, and `SCEND_<SERVICE>_PORT`. The `OPENDIVE_` names are no longer read.
- The spoken prefix is now “Hey Scend”.
- Update checks and downloads use this project’s GitHub releases only.
- On Linux, Auto mode is unavailable until task scope checks exist. Saved Auto choices now ask for risky actions.
- Windows folder hints require control sharing and include only requested names and subsequent changes.
- Desktop builds target Windows and Linux. KDE Plasma Wayland support is in progress.
