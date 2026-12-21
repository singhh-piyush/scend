// Scend doctor: checks this computer's setup and says what to fix.
//
//   npm run doctor            local checks only
//   npm run doctor -- --online   also times two requests to your provider
//
// Reads your saved preferences (never prints keys), starts the Cua Driver,
// takes one screen capture to time it (not saved), and asks a local Ollama
// server for its models if one runs. Nothing is sent anywhere unless you
// pass --online, which sends two model-list requests to your own provider.
const {
  app,
  desktopCapturer,
  safeStorage,
  screen,
  session,
  systemPreferences,
} = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Cua } = require("../app/cua");
const { permissions } = require("../app/permissions");
const {
  availableKey,
  modelSettings,
  readKey,
  takeProviderEnvironment,
} = require("../app/providers");
const { isGnomeWayland, isKdeWayland } = require("../app/linux-startup");
const { normalizeBaseUrl } = require("../app/gateway-url");
const { modelFetch } = require("../app/model-fetch");

app.setName("Scend");
app.setPath("userData", path.join(app.getPath("appData"), "Scend"));
const online = process.argv.includes("--online");
const env = takeProviderEnvironment({ ...process.env });
const rows = [];
const row = (level, name, text, fix) => {
  rows.push(level);
  console.log(
    level.padEnd(5) +
      name.padEnd(14) +
      text +
      (fix ? "\n" + " ".repeat(19) + "→ " + fix : ""),
  );
};
const ms = (t) => Math.round(performance.now() - t) + " ms";

function desktop() {
  if (process.platform === "win32") return "Windows " + os.release();
  if (isKdeWayland(process.env)) return "KDE Plasma (Wayland)";
  if (isGnomeWayland(process.env)) return "GNOME (Wayland)";
  if (process.env.HYPRLAND_INSTANCE_SIGNATURE) return "Hyprland";
  if (process.env.WAYLAND_DISPLAY)
    return "Wayland (" + (process.env.XDG_CURRENT_DESKTOP || "unknown") + ")";
  return "X11 (" + (process.env.XDG_CURRENT_DESKTOP || "unknown") + ")";
}

async function main() {
  await app.whenReady();
  const version = require("../package.json").version;
  row(
    "INFO",
    "Scend",
    version + " · Electron " + process.versions.electron + " · " + desktop(),
  );

  const displays = screen.getAllDisplays();
  const scales = [...new Set(displays.map((d) => d.scaleFactor))];
  row(
    "OK",
    "Displays",
    displays
      .map((d) => `${d.size.width}×${d.size.height} @${d.scaleFactor}`)
      .join(", "),
  );
  if (process.platform === "linux" && scales.some((s) => s % 1))
    row(
      "WARN",
      "Scaling",
      "Fractional scaling under XWayland",
      "Set Legacy Applications (X11) to “Apply scaling themselves” for sharp text.",
    );

  const configPath = path.join(app.getPath("userData"), "preferences.json");
  let config = {};
  if (!fs.existsSync(configPath)) {
    row("FAIL", "Preferences", "None yet", "Open Scend and finish setup.");
  } else {
    try {
      config = JSON.parse(fs.readFileSync(configPath, "utf8")) || {};
      const setup = !config.onboarded || Number.isInteger(config.setupStep);
      row(
        setup ? "WARN" : "OK",
        "Preferences",
        setup ? "Setup not finished" : "Read",
        setup ? "Open Scend and finish setup." : "",
      );
    } catch {
      row(
        "FAIL",
        "Preferences",
        "Unreadable",
        "Fix or remove " + configPath + ".",
      );
    }
  }

  const encryption = safeStorage.isEncryptionAvailable();
  row(
    encryption ? "OK" : "FAIL",
    "Key store",
    encryption ? "Available" : "Unavailable",
    encryption
      ? ""
      : "Unlock your system key store, or set the provider's API key variable.",
  );

  const provider = config.provider || availableKey(config, env);
  const model = provider ? modelSettings(config, env)[provider] : null;
  let key = "";
  if (!provider)
    row("FAIL", "Connection", "No provider", "Open Settings > Model.");
  else {
    try {
      key = readKey(provider, config, safeStorage, env) || "";
    } catch {
      key = "";
    }
    const local = ["ollama", "studio", "minicpm", "chatgpt"].includes(provider);
    const where =
      provider === "custom" && config.customBaseUrl
        ? " · " + new URL(normalizeBaseUrl(config.customBaseUrl)).host
        : "";
    row(
      key || local ? "OK" : "FAIL",
      "Connection",
      provider +
        where +
        " · " +
        (model || "default model") +
        (local ? "" : key ? " · key saved" : " · no key"),
      key || local ? "" : "Add the API key in Settings > Model.",
    );
  }

  const access = permissions(
    process.platform,
    systemPreferences,
    !!process.env.HYPRLAND_INSTANCE_SIGNATURE,
    process.env,
    undefined,
    isGnomeWayland(process.env),
  );
  const blocked = access.input === "help" || access.screen === "help";
  row(
    blocked ? "FAIL" : "OK",
    "Access",
    "input " +
      access.input +
      " · screen " +
      access.screen +
      (!blocked && access.detail ? " · " + access.detail : ""),
    blocked ? access.detail : "",
  );

  const root = path.join(
    __dirname,
    "../vendor",
    process.platform + "-" + process.arch,
  );
  const cua = new Cua(
    root,
    path.join(__dirname, "../packaging/cua/scend.cua-theme"),
  );
  if (!cua.available)
    row("FAIL", "Cua Driver", "Not found in vendor/", "Run npm run driver.");
  else {
    const t = performance.now();
    try {
      const tools = await cua.connect();
      row(
        "OK",
        "Cua Driver",
        (tools?.size ?? tools?.length ?? "?") + " tools · started in " + ms(t),
      );
    } catch (error) {
      row(
        "FAIL",
        "Cua Driver",
        "Didn’t start: " + error.message.slice(0, 120),
        "Run npm run driver, then try again.",
      );
    } finally {
      await cua.close();
    }
  }

  {
    const t = performance.now();
    try {
      const [first] = await desktopCapturer.getSources({
        types: ["screen"],
        thumbnailSize: { width: 1280, height: 800 },
      });
      const size = first?.thumbnail.getSize();
      row(
        first && !first.thumbnail.isEmpty() ? "OK" : "FAIL",
        "Capture",
        first
          ? `${size.width}×${size.height} in ${ms(t)} (not saved)`
          : "No screen",
        first ? "" : "Allow screen capture for Scend.",
      );
    } catch (error) {
      row(
        "FAIL",
        "Capture",
        error.message.slice(0, 120),
        "Allow screen capture for Scend.",
      );
    }
  }

  try {
    const res = await fetch("http://127.0.0.1:11434/api/tags", {
      signal: AbortSignal.timeout(1500),
    });
    const { models = [] } = await res.json();
    const vision = models
      .map((m) => m.name)
      .filter((n) => /vl|vision|llava|minicpm/i.test(n));
    row(
      "INFO",
      "Ollama",
      models.length +
        " models" +
        (vision.length ? " · vision: " + vision.join(", ") : ""),
    );
  } catch {
    row("INFO", "Ollama", "Not running");
  }

  const logs = path.join(app.getPath("userData"), "task-logs");
  const count = fs.existsSync(logs)
    ? fs.readdirSync(logs).filter((n) => n.endsWith(".jsonl")).length
    : 0;
  row("INFO", "Task logs", count + " in " + logs);

  if (online && provider === "custom" && key && config.customBaseUrl) {
    const request = modelFetch(session.fromPartition("scend-doctor"));
    const url = normalizeBaseUrl(config.customBaseUrl) + "/models";
    const times = [];
    try {
      for (let i = 0; i < 2; i++) {
        const t = performance.now();
        const res = await request(url, {
          headers: { authorization: "Bearer " + key },
          signal: AbortSignal.timeout(15000),
        });
        await res.arrayBuffer();
        times.push(ms(t));
        if (!res.ok) throw Error("HTTP " + res.status);
      }
      row(
        "OK",
        "Network",
        "Model list: first " + times[0] + ", then " + times[1],
      );
    } catch (error) {
      row(
        "FAIL",
        "Network",
        error.message.slice(0, 120),
        "Check the base URL, the key and your network.",
      );
    }
  } else if (online)
    row("INFO", "Network", "Only checked for custom gateways for now");

  const fails = rows.filter((r) => r === "FAIL").length;
  const warns = rows.filter((r) => r === "WARN").length;
  console.log(
    "\n" +
      (fails ? fails + " to fix" : "Ready") +
      (warns ? " · " + warns + " to check" : ""),
  );
  process.exitCode = fails ? 1 : 0;
}

main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => app.exit(process.exitCode || 0));
