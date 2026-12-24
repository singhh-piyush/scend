<h1 align="center"><img src="assets/icon.png" width="36" height="36" alt=""> Scend</h1>

<p align="center">Open apps, click buttons and type across Windows by voice or text.</p>

<p align="center"><a href="https://apps.microsoft.com/detail/9NS3MW6CHMXF"><img src="https://get.microsoft.com/images/en-us%20dark.svg" width="180" alt="Download from the Microsoft Store"></a></p>

[![Scend at work: the command "Export overdue invoices as CSV" is typed in the bar, Scend clicks Overdue and Export CSV in an invoice app, narrates the $2,450 total and finishes with Done](docs/images/demo.gif)](docs/images/demo.mp4)
<p align="center"><a href="https://singhh-piyush.github.io/scend/">Website</a> · <a href="https://singhh-piyush.github.io/scend/privacy/">Privacy</a></p>

## Download

[![Scend is on the Microsoft Store, free for Windows on x64 PCs](docs/images/store.png)](https://apps.microsoft.com/detail/9NS3MW6CHMXF)

**[Get Scend from the Microsoft Store](https://apps.microsoft.com/detail/9NS3MW6CHMXF)**, where it is listed as **Scend Desktop**. Microsoft signs the Store version, so there is no checksum to verify. Microsoft reviews each update first, so the Store can be behind the latest release here.

### Download from GitHub

For the newest version or an Arm PC, use the [latest release](https://github.com/singhh-piyush/scend/releases/latest). Choose the file ending in `win-x64-Setup.exe` for most PCs or `win-arm64-Setup.exe` for Arm PCs. The same release has portable ZIPs. Download `SHA256SUMS` too. Windows only for now, Linux on hold.

The Windows installer on GitHub is **unsigned**. Check its SHA256 hash before opening it.

<details>
<summary>Verify the installer in PowerShell</summary>

Open PowerShell in the download folder. Replace the example filename with the exact name of your x64 or ARM64 installer.

```powershell
& {
    $file = 'Scend-0.2.0-win-x64-Setup.exe'
    $hash = (Get-FileHash -LiteralPath $file -Algorithm SHA256 -ErrorAction Stop).Hash
    $sums = Get-Content -LiteralPath .\SHA256SUMS -ErrorAction Stop
    if ($sums -notcontains "$hash  $file") { throw 'Checksum mismatch' }
    'Checksum matches'
}
```

Run the installer only if you see **Checksum matches**. If verification fails, check the version and architecture and download both files again.

</details>

### Build from source

Install Git, Node.js 24, npm and curl. Run these commands in a terminal.

```sh
git clone https://github.com/singhh-piyush/scend.git
cd scend
npm ci
npm run driver
npm start
```

Windows only for now, Linux on hold. The [Linux notes](docs/linux.md) say what works today, including on KDE Plasma.

## Quick start

1. Choose **Skip for now** and continue past **Voice**. Keep **Ask for risky actions**, then choose **Start** on the **Ready** screen.
2. In **Home**, choose **Launch Scend**. Type `open downloads` in the bar and press **Enter**. File Explorer opens your Downloads folder. This works without an account or a model.
3. Use the shortcut shown during setup (usually **Ctrl+Space**) to open the bar in another app. Try `scroll down` on a long page.
4. To ask about the screen, choose a connection in **Settings → Model**. To talk, also check **Settings → Voice**. Try asking “Where is the export button?”

**Esc** pauses an active task. Press **Esc** again within about 1.5 seconds to stop it. Moving the mouse or pressing a key can also pause work. **Stop** in the bar or tray ends the session.

## Features

- **Control apps.** Open Notepad, switch windows, press a shortcut or take a screenshot. [Built-in commands](docs/commands.md)
- **Point and draw.** Ask `where is the export button?`, `circle the export button` or `draw a rocket on my screen`. You can also ask for a flowchart or a mock-up. Drawings sit on top of your apps and never change your files. They stay until you close them with their X or ask Scend to clear them. Labels on an app go once Scend scrolls or works on your next request. The local connections can't draw yet.
- **Use all your screens.** Scend works on every screen, one at a time, and can look at another when the task needs it. A hosted model can receive pictures of any of them. To keep it to one, use **Settings → Control → More → Work area**.
- **Talk and listen.** Speech recognition can run on your computer with **Parakeet** (25 European languages) or **Whisper** (about 100). Both downloads need Windows x64. **Phonon** reads English answers in a natural voice, also on your computer. Download them in **Settings → Voice**. [Compare the speech models](docs/local.md#add-voice-with-whisper)
- **Pick a target.** Type `show numbers`, then `click 2`. Check the highlighted control before choosing **Allow once**. Autopilot clicks it without asking.
- **Choose when it asks.** In **Settings → Control**, choose **Ask for everything**, **Ask for risky actions** (default) or, on Windows, **Autopilot**. Terminal commands and requests from other apps over MCP ask at every level. Scend blocks agent input while an approval card is open. [Approval rules](SECURITY.md)
- **Autopilot.** Scend does the whole task without approval cards or questions. Before a step it recognizes as paying, sending, submitting a form, deleting, installing or allowing something, or turning the computer off, it counts down for 4 seconds. Esc, **Stop** or moving the mouse prevents the step. Otherwise it goes ahead. It can't recognize a button without a readable name, so use Autopilot only where a mistake would be acceptable.
- **Preview a task.** Turn on **Simulate actions** in **Settings → App → More** to see the first proposed steps before Scend acts.
- **Repeat a task.** Save a [workflow](docs/commands.md#save-and-replay-a-workflow) and supply new values when you run it again.
- **Connect a coding agent.** The local [MCP server](docs/mcp.md) asks before each screen observation and desktop action.

### Choose a model

| For | Connection |
| --- | --- |
| Exact typed commands | Built in, works offline |
| A ChatGPT plan with Codex access | ChatGPT through the Codex CLI |
| A live voice session | Gemini Live, OpenRouter Live or OpenAI Realtime |
| A choice of hosted models | OpenRouter, DeepSeek, TrustedRouter, Vercel AI Gateway or an OpenAI-compatible API |
| Local vision and speech | Ollama or MonstarX Studio, with Parakeet or Whisper |

[Local setup](docs/local.md) · [Provider costs](docs/costs.md)

<details>
<summary>Can I use Scend for free?</summary>

Yes. Scend and its built-in commands are free. Local models run on your hardware. Hosted providers may charge for requests, audio and screen updates.

</details>

<details>
<summary>Can I use the keyboard for voice input?</summary>

With the command bar focused, press **Ctrl+D** to start voice input or toggle the microphone.

</details>

<details>
<summary>How does Scend compare with a closed desktop agent?</summary>

| What to check | Scend | Closed desktop agents |
| --- | --- | --- |
| Source and review | Inspect the code and build it yourself | Source access depends on the vendor |
| Desktop support | Windows only for now, Linux on hold | Check supported systems and sessions |
| Offline use | Built-in commands and local models | Check which features require a service |
| Approvals | Inspect the rules and test them locally | Check the vendor's controls and defaults |
| Testing | [Run the Windows tasks](docs/benchmarks/desktop-bench.md) with `npm run bench:desktop` | Look for reproducible tests |

</details>

## Privacy

Exact built-in commands run locally. A hosted model can receive your request, screenshots, audio and action results. Simulation can still send data to a provider.

**Muting the mic can leave live screen sharing on.** Use **Stop** to end the session. Local settings, workflow templates and task summaries can contain plain text. [Privacy details](docs/privacy.md)

## Known issues

- **Show Scend in recordings** does not fully work in OBS.
- Long drawings in Paint can stop before they are finished. Detailed drawings can take minutes with some models.
- Explaining a whole page can take very long with some models.

The [known failures](docs/failures/) describe real tasks that went wrong, what caused them and what is still open.

[Report a bug](https://github.com/singhh-piyush/scend/issues/new/choose) · [Changelog](CHANGELOG.md)

## Contributing

Start with a [good first issue](https://github.com/singhh-piyush/scend/labels/good%20first%20issue) or read the [contributor guide](CONTRIBUTING.md). Bring questions and ideas to [Discussions](https://github.com/singhh-piyush/scend/discussions).

Windows only for now, Linux on hold. The current priorities are Windows bugs and better local models.

Much of the code is written with Claude and reviewed by the maintainer. [AI-assisted pull requests](CONTRIBUTING.md#ai-assisted-changes) are welcome if you tested and understand them.

## Credits

Scend is based on [OpenDive](https://github.com/elreco/opendive) by elreco, a fork of [Opensky](https://github.com/saadkamal/opensky) by Saad Kamal.

[MIT license](LICENSE) · [Credits and notices](docs/credits.md)

Copyright 2026 Saad Kamal and Opensky contributors.\
Copyright 2026 elreco and OpenDive contributors.\
Copyright 2026 Scend contributors.
