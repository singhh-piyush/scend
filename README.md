# Scend · AI desktop control by voice or text

Scend is a free, open-source desktop agent. Ask it to work across the apps you already use. It can read a window, click a control, move between apps and type a reply. Simple commands run locally. For longer tasks, connect ChatGPT through Codex, talk to Gemini Live, or run a local vision model with Whisper.

[Quick start](#quick-start) · [Changelog](CHANGELOG.md) · [Privacy](docs/privacy.md) · [Security](SECURITY.md)

## Status

Scend is developed independently. There are no Scend releases yet. Build it from source for now.

| Desktop | State |
| --- | --- |
| Windows | Target platform. x64 and ARM64. |
| Linux, KDE Plasma (Wayland) | Target platform. Support is in progress and not usable yet. |

## Quick start

**Already use ChatGPT?** Connect your account in **Settings → Connection → ChatGPT subscription · Codex**. You need [Codex CLI](https://developers.openai.com/codex/cli/) and a plan with Codex access. No API key is required. Your plan’s Codex usage limits apply.

1. **Try the bar.** Choose **Skip for now**, enter `label Hello` and press Enter. Try `open downloads`. Both work without an account.
2. **Choose a connection** for a request like “Where is the export button?” Open **Settings → Connection**, select a model and check **Settings → Access** before speaking.
3. **Preview an action.** Turn on **Settings → Preferences → Simulate actions** and ask for a change. Scend shows the first group of proposed actions without executing them. Turn simulation off to run a task.

## Choose a connection

In **Settings → Connection**, start with the suggested models. You can save a separate preference note for each provider in **Settings → Preferences**. **Voice input** means the model can receive speech. It does not imply continuous video or spoken replies.

| Goal | Start here |
| --- | --- |
| Talk while the screen changes | Gemini Live, OpenRouter Live or OpenAI Realtime for native audio. Check the screen indicator for the active sharing mode. |
| Use Claude | A compatible Claude model with an OpenRouter, Vercel AI Gateway or TrustedRouter key. Use local Whisper to speak. Gateway charges apply. |
| Ask about a screenshot | ChatGPT via Codex, or a vision model through OpenRouter API, OpenAI API, Vercel AI Gateway or a compatible endpoint. |
| Keep processing on this computer | A local vision model with Whisper for speech recognition. |

For a compatible endpoint you can also set `SCEND_CUSTOM_BASE_URL` and `SCEND_CUSTOM_API_KEY` before starting Scend. **Live screen** can keep sending images when the microphone is muted. **Snapshots** sends images with requests and actions. Use **Stop** to end a session. Simulation can still send data to a provider.

## Local commands

Try `open Firefox`, `scroll down` or `press space`. Built-in commands can act immediately without calling a model. Both command and model paths use [Cua Driver](https://github.com/trycua/cua) for standard app launches and desktop input.

See [command examples](docs/commands.md), [local models and Whisper](docs/local.md) and the [KDE Plasma status](docs/linux.md). Linux uses **Ask for risky actions** by default. Auto mode requires a task scope check and is currently Windows only.

## Connect a coding agent

Scend includes a local MCP server for stdio clients. Each screen image and desktop action requires a separate approval in Scend. Quit any running Scend instance first, then point the client at the launcher:

```json
{
  "mcpServers": {
    "scend": {
      "command": "node",
      "args": ["/absolute/path/to/scend/bin/scend.cjs", "mcp"]
    }
  }
}
```

Run `npm run test:mcp` to check the connection.

## Frequently asked questions

**Is it free?** The app and built-in commands are free. Hosted models, voice services and subscriptions may cost money.

**Can I interrupt it?** Use **Stop** in the bar or tray. To approve a reviewed action, check the target and choose **Allow once**.

**Can I use the keyboard?** Type directly in the bar. While it has focus, press **Ctrl+D** to start voice input or toggle the microphone.

## Build from source

Use Node.js 24 and npm.

```sh
git clone https://github.com/singhh-piyush/scend.git
cd scend
npm ci
npm run driver
npm start
```

Run `npm run check` for the project checks and `npm run smoke` for the Electron smoke test.

[Contribute](CONTRIBUTING.md) · [Report a bug](https://github.com/singhh-piyush/scend/issues/new?template=bug.yml)

## Credits

Based on [OpenDive](https://github.com/elreco/opendive) by elreco, itself a fork of [Opensky](https://github.com/saadkamal/opensky) by Saad Kamal.

[Translated guide notices](docs/credits.md)

## License

[MIT](LICENSE). Third-party software, model weights, media and hosted services have their own terms.

Copyright 2026 Saad Kamal and Opensky contributors.\
Copyright 2026 elreco and OpenDive contributors.\
Copyright 2026 Scend contributors.
