# Scend privacy and AI reporting

Scend can control your desktop with your permissions. Close private windows before starting. **Stop** ends sharing and cancels pending work. Muting the microphone alone leaves the screen session running. Automatic listening can start a session when Scend opens.

## What the model receives

Your selected provider or local server can receive requests, screenshots, conversation context, tool results, transcripts and audio. A live connection can share updates during silence. Optional cloud speech sends up to 3,000 characters per reply to the selected speech provider.

**Share control names with the model** is off by default. Turning it on allows accessibility labels and window titles that may include private text. On Windows it also enables folder hints for desktop tasks. Scend can compare the top level of up to three folders identified by drive paths in your request, including the parents of named files. The initial hint includes only explicitly named entries. Subsequent hints can include names added, removed, renamed or resized during the task, even by other apps. Scend can say whether Explorer hides extensions. Folder hints omit unchanged neighbours, full paths, sizes and file contents. Large or unreadable folders are skipped.

This switch only governs automatic hints. Your own request, images of open windows and tool results may already contain filenames, paths or other personal information. See [Security and privacy](../SECURITY.md) for details by connection.

## Local storage and reporting

Saved API keys use system encryption. Local settings, task history, instructions and workflow templates can contain plain text. Clear history and remove saved keys before sharing a profile. Your provider controls retention of data it receives.

[Report AI output](https://github.com/singhh-piyush/scend/issues/new) with a redacted example, version and model only. Treat issues as public. Use the [private security channel](https://github.com/singhh-piyush/scend/security/advisories/new) for privacy or security incidents. Never post credentials or private screenshots.
