const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const { ease } = require("../app/ease");

test("the window curve rises steadily to the exact target", () => {
  assert.equal(ease(0), 0);
  assert.equal(ease(1), 1);
  for (let i = 1; i <= 60; i++) assert(ease(i / 60) >= ease((i - 1) / 60));
});

// The fade only runs on Windows with animations on, so a Linux run of the
// app never reaches it.
test("the app window fades in on Windows when animations are on", async (t) => {
  const opacities = [];
  let win;
  // Any window method the app calls and the test doesn't care about.
  const loose = (own) =>
    new Proxy(own, {
      get: (target, key) => (key in target ? target[key] : () => {}),
    });
  class BrowserWindow {
    constructor() {
      let visible = false;
      win = Object.assign(new EventEmitter(), {
        webContents: loose(new EventEmitter()),
        isVisible: () => visible,
        isMinimized: () => false,
        isDestroyed: () => false,
        show: () => (visible = true),
        hide: () => (visible = false),
        setOpacity: (value) => opacities.push(value),
        loadFile: async () => {},
      });
      return loose(win);
    }
  }
  const electron = {
    app: loose(new EventEmitter()),
    BrowserWindow,
    screen: {
      getPrimaryDisplay: () => ({ workArea: { width: 1920, height: 1040 } }),
    },
    systemPreferences: {
      getAnimationSettings: () => ({
        prefersReducedMotion: false,
        shouldRenderRichAnimation: true,
      }),
    },
  };
  const load = Module._load;
  const file = require.resolve("../app/desktop-window");
  const platform = Object.getOwnPropertyDescriptor(process, "platform");
  t.after(() => {
    Module._load = load;
    Object.defineProperty(process, "platform", platform);
    delete require.cache[file];
  });
  Module._load = function (name, ...rest) {
    return name === "electron" ? electron : load.call(this, name, ...rest);
  };
  Object.defineProperty(process, "platform", { ...platform, value: "win32" });
  delete require.cache[file];
  const failures = [];
  const interval = globalThis.setInterval;
  t.after(() => (globalThis.setInterval = interval));
  globalThis.setInterval = (fn, ms) => {
    const timer = interval(() => {
      try {
        fn();
      } catch (error) {
        failures.push(error);
        clearInterval(timer);
      }
    }, ms);
    return timer;
  };
  const { desktopWindow } = require(file);
  const desktop = desktopWindow(() => "dark");
  desktop.open("home");
  desktop.loaded();
  await new Promise((resolve) => setTimeout(resolve, 320));
  assert.deepEqual(failures, []);
  assert.equal(opacities[0], 0);
  assert.equal(opacities.at(-1), 1);
  assert(opacities.some((value) => value > 0 && value < 1));
});

// A name taken from another of our files must still be there.
test("every name a file imports is exported by the file it names", () => {
  const app = path.join(__dirname, "..", "app");
  const files = fs
    .readdirSync(app, { recursive: true })
    .filter((f) => f.endsWith(".js"));
  let checked = 0;
  for (const file of files) {
    const source = fs.readFileSync(path.join(app, file), "utf8");
    for (const [, names, from] of source.matchAll(
      /const \{([^{}]*)\}\s*=\s*require\("(\.[^"]+)"\)/g,
    )) {
      const target = require.resolve(path.join(app, path.dirname(file), from));
      if (!target.endsWith(".js")) continue;
      const exported = fs
        .readFileSync(target, "utf8")
        .match(/module\.exports = \{([\s\S]*?)\n?\};/)?.[1];
      if (!exported) continue;
      const words = new Set(exported.match(/[\w$]+/g));
      for (const part of names.split(",")) {
        const name = part.split(/[:=]/)[0].trim();
        if (!name || name.startsWith("...") || name.startsWith("//")) continue;
        checked++;
        assert(words.has(name), `${file} takes ${name} from ${from}`);
      }
    }
  }
  assert(checked > 100, String(checked));
});
