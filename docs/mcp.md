# Use Scend over MCP

A coding tool can connect to Scend through a local stdio server. Each desktop observation and action requires approval in Scend. A client can pass approved results to its own model.

## Connect a client

Use Node.js 24 and a graphical desktop. Quit any running Scend process, including the tray app. In a source checkout, run `npm ci` and `npm run driver`. Configure the client to start Node with the absolute path to `bin/scend.cjs` and the argument `mcp`.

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

For a packaged Windows or extracted Linux build, use the launcher at `resources/bin/scend.cjs`. AppImage users can use the source launcher or extract the image first.

## Review each step

1. `session_status` shows recent operations for this client.
2. `desktop_observe` opens a local review. After approval, it returns a primary-screen JPEG and a one-use observation ID, valid for 30 seconds. A new observation replaces the old one.
3. `desktop_act` takes that ID and one desktop action. Review the target and action in Scend. Observe again to check the result before deciding what to do next.
4. Use `stop` or the app's **Stop** control to cancel work. `resume` asks for local consent and starts with no reusable observation.

The server does not listen on an HTTP port or start the microphone automatically. Disconnecting the client exits its Scend process. Run `npm run test:mcp` for a local handshake and Stop check. See [Security](../SECURITY.md) for the data available to clients.
