# Scend for MCP clients

This optional server lets a coding assistant request desktop actions through Scend. It uses the official MCP SDK over stdio. It opens no HTTP port. The client can forward approved observations to its own model. Only connect a client you trust.

## Start the server

Use Node.js 24 and a graphical desktop session. Quit any running Scend instance first, including its tray process. From the repository run `npm ci`, then configure a stdio client to launch `node` with the absolute path to `bin/scend.cjs` and the argument `mcp`. If linked locally as a command, use `scend mcp`. An idle terminal is expected until the client sends an MCP initialization request.

For example, clients that use an `mcpServers` object can use this configuration.

```json
{
  "mcpServers": {
    "scend": {
      "command": "node",
      "args": ["D:/DEV/scend/bin/scend.cjs", "mcp"]
    }
  }
}
```

For builds that include the launcher, point to `resources/bin/scend.cjs` beside the Windows executable or in the extracted Linux archive. For an AppImage use the source checkout or extract the archive first. Use the same [platform permissions](cua-driver.md) as the desktop app.

## Tool sequence

1. Call `session_status` to see whether the connection is paused. It reports up to ten recent MCP requests with action names, state and elapsed milliseconds. It excludes other sessions, prompts and arguments.
2. Call `desktop_observe`. After local approval the client receives one JPEG of the primary screen, the foreground app name when available, and a single-use observation ID. It expires after 30 seconds. A new observation invalidates the previous one.
3. Call `desktop_act` with the ID and one step. Review it in Scend. For example, `{"observation":"<returned UUID>","step":{"action":"click","x":500,"y":500}}` requests a center click. Coordinates range from 0 to 1000. Other step shapes are `{"action":"type","text":"Hello"}`, `{"action":"scroll","dy":300}` and `{"action":"launch","text":"Calculator"}`. Launch requires an installed application name. Inputs use the same Cua dispatch path as the bar.
4. Inspect the result with a fresh observation before deciding on another action. An unconfirmed action may have succeeded. Never replay it automatically.
5. Call `stop` to cancel pending work, or use Stop in the bar during a request. Call `resume` to request local permission to continue. Resuming never reuses a previous observation or repeats an action.

Automatic microphone startup is disabled in this mode. The server exposes no transcripts, raw scripts, filesystem access or arbitrary Cua commands. A client disconnect closes its Scend process. Run `npm run test:mcp` to check the real stdio connection, tool discovery and refusal after Stop in an isolated profile without capturing the desktop.
