const path = require("node:path");
const { keepAboveApps } = require("../visibility");
const { review, reviewBounds, reviewHeight, inside } = require("../bar-bounds");
const { describeStep } = require("../approvals");
const {
  BrowserWindow,
  ipcMain,
  globalShortcut,
  screen,
  nativeImage,
} = require("electron");

// Compare the same patch of the proposed and current view. This catches a
// moving target even when the app offers no usable accessibility metadata.
function region(frame, step, marker, compare = false) {
  const image =
    typeof frame === "string" ? nativeImage.createFromDataURL(frame) : frame;
  const { width, height } = image.getSize();
  if (!width || !height) throw Error("Cannot check the current screen.");
  if (!step.action.includes("click")) return image;
  // Capture caps the long edge at 1440. On a 32:9 desktop a fixed patch
  // would cover twice as much in each direction as on a 16:9 desktop.
  // Keep the full preview for the user and scale only the comparison.
  const scale = compare
    ? Math.max(0.5, Math.min(1, (height * 16) / (width * 9)))
    : 1;
  const w = Math.min(Math.round(240 * scale), width),
    h = Math.min(Math.round(108 * scale), height);
  const x = Math.min(
    width - w,
    Math.max(0, Math.round((step.x * width) / 1000 - w / 2)),
  );
  const y = Math.min(
    height - h,
    Math.max(0, Math.round((step.y * height) / 1000 - h / 2)),
  );
  if (marker) {
    marker.x = Math.min(width - 1, Math.round((step.x * width) / 1000)) - x;
    marker.y = Math.min(height - 1, Math.round((step.y * height) / 1000)) - y;
  }
  return image.crop({ x, y, width: w, height: h });
}
function fieldPatch(image, field) {
  const size = image.getSize();
  if (!size.width || !size.height)
    throw Error("Cannot check the current screen.");
  const x = Math.max(0, Math.floor(field.x * size.width) - 6);
  const y = Math.max(0, Math.floor(field.y * size.height) - 6);
  return image.crop({
    x,
    y,
    width:
      Math.min(
        size.width,
        Math.ceil((field.x + field.width) * size.width) + 6,
      ) - x,
    height:
      Math.min(
        size.height,
        Math.ceil((field.y + field.height) * size.height) + 6,
      ) - y,
  });
}
function patchMatches(old, current, step, field) {
  if (!old || !current) return false;
  if (old === current) return !nativeImage.createFromDataURL(old).isEmpty();
  if (step.action === "drag")
    return (
      patchMatches(old, current, { action: "click", x: step.x, y: step.y }) &&
      patchMatches(old, current, { action: "click", x: step.toX, y: step.toY })
    );
  const previous = nativeImage.createFromDataURL(old);
  const next = nativeImage.createFromDataURL(current);
  const size = previous.getSize(),
    other = next.getSize();
  if (size.width !== other.width || size.height !== other.height) return false;
  const sample = (image) =>
    field ? fieldPatch(image, field) : region(image, step, null, true);
  const a = sample(previous),
    b = sample(next);
  const first = a.toBitmap(),
    second = b.toBitmap();
  if (!first.length || first.length !== second.length) return false;
  // Ignore small JPEG fluctuations and a blinking caret, not a new button.
  let different = 0;
  const limit = Math.min(320, Math.ceil((first.length / 4) * 0.003));
  for (let i = 0; i < first.length; i += 4) {
    if (
      Math.abs(first[i] - second[i]) +
        Math.abs(first[i + 1] - second[i + 1]) +
        Math.abs(first[i + 2] - second[i + 2]) >
        84 &&
      ++different > limit
    )
      return false;
  }
  return true;
}

// One approval at a time. `closing` is the previous card while it morphs
// back into the pill.
let pending,
  closing = null,
  counter = 0;
const shortcut = "CommandOrControl+Shift+Enter";
// Motion, in step with the bar (DESIGN.md). The card takes input only once
// it has finished opening and fills its window. `present`: Windows draws a
// newly shown transparent window several frames late, so the card holds the
// pill's exact shape that long before it morphs. Otherwise the first frame
// anyone sees is the card at nearly full size.
const timing = {
  prepare: 140,
  present: process.platform === "win32" ? 150 : 34,
  open: 720,
  close: 500,
  handover: 50,
};
function reducedMotion() {
  try {
    return require("electron").systemPreferences.getAnimationSettings?.()
      .prefersReducedMotion;
  } catch {
    return false;
  }
}
// Captures on systems that can't exclude the card wait until it is gone.
function settled() {
  const c = closing;
  if (!c || c.panel.isDestroyed() || c.panel.isContentProtected())
    return Promise.resolve();
  return c.done;
}
function approve(
  {
    step,
    item,
    frame,
    signal,
    area,
    kind,
    reason: why,
    changed = false,
    label,
  },
  tr,
  {
    locale = "en",
    display,
    anchor,
    cursorPid,
    globalKeys = true,
    onShortcut,
    listen,
    onVisible,
    onPrepare,
    onStop,
    onTimeout,
  } = {},
) {
  if (signal.aborted || pending) return Promise.resolve(false);
  // A new question takes over from a card that is still closing.
  closing?.end();
  const pause = step.action === "pause";
  const click = step.action.includes("click");
  const details =
    step.action === "drag"
      ? [step.x, step.y].map((n) => Math.round(n / 10) + "%").join(", ") +
        " → " +
        [step.toX, step.toY].map((n) => Math.round(n / 10) + "%").join(", ")
      : click
        ? (item?.number ? "#" + item.number + " · " : "") +
          Math.round(step.x / 10) +
          "%, " +
          Math.round(step.y / 10) +
          "%"
        : step.action === "record"
          ? step.seconds + " s"
          : step.action === "copy_region"
            ? tr("Replace the clipboard with a screenshot")
            : step.text;
  // Plain words first. Tool names, coordinates and arguments stay behind
  // Details. A target's name comes from the other app, so it is quoted,
  // kept on one line and shortened (approvals.js).
  // A pause card says who paused it (label) above "Scend is paused".
  const action = pause
    ? tr("Scend is paused")
    : typeof label === "string" && label
      ? label
      : describeStep(step, { item, kind }, tr);
  // Why this step asks: what the target looks like it does.
  const reason = pause
    ? tr("Nothing runs until you choose.")
    : why
      ? why
      : kind
        ? tr(
            {
              pay: "Looks like a payment",
              delete: "Looks like it deletes something",
              run: "Runs a command",
              secret: "Types a password or code",
              send: "Looks like it sends something",
              submit: "Looks like it sends a form",
              record: "Records the screen",
              move: "Moves or renames something",
              agree: "Looks like it agrees to something",
              unknown: "Scend can’t tell what this does",
            }[kind] || "",
          )
        : "";
  const marker = click ? {} : null;
  let picture = click ? region(frame, step, marker).toDataURL() : null;
  if (area)
    picture = fieldPatch(
      nativeImage.createFromDataURL(frame),
      area,
    ).toDataURL();
  if (step.action === "copy_region") {
    const image = region(frame, step),
      { width, height } = image.getSize();
    picture = image
      .crop({
        x: Math.floor((width * step.x) / 1000),
        y: Math.floor((height * step.y) / 1000),
        width: Math.max(1, Math.floor((width * step.w) / 1000)),
        height: Math.max(1, Math.floor((height * step.h) / 1000)),
      })
      .resize(
        width * step.w > height * step.h ? { width: 320 } : { height: 180 },
      )
      .toDataURL();
  }
  return new Promise((resolve) => {
    // The card's height comes from its content, measured before it shows.
    let height = reviewHeight();
    const pillBounds = () =>
      anchor && !anchor.isDestroyed() && anchor.isVisible()
        ? anchor.getBounds()
        : null;
    const placement = () => {
      const bounds = pillBounds();
      const monitor = bounds
        ? screen.getDisplayMatching(bounds)
        : (!anchor && display) ||
          screen.getAllDisplays().find((d) => d.id === display?.id) ||
          screen.getPrimaryDisplay();
      return reviewBounds(
        monitor.workArea,
        bounds,
        height,
        anchor?.isUp?.() === true,
      );
    };
    const rect = ({ x, y, width, height }) => ({ x, y, width, height });
    const panel = new BrowserWindow({
      focusable: false,
      frame: false,
      resizable: false,
      show: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      ...rect(placement()),
      // Transparent so the card can start as the pill; at rest it is opaque
      // and fills the window.
      transparent: true,
      hasShadow: false,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        // The hidden panel must decode the preview before it can be shown.
        backgroundThrottling: false,
        preload: path.join(__dirname, "review-preload.js"),
      },
    });
    const windows = process.platform === "win32" ? require("../native") : null;
    const handle = windows && panel.getNativeWindowHandle().readBigUInt64LE();
    const raise = () => {
      if (!windows?.raiseReview(handle)) panel.moveTop();
    };
    const reposition = () => {
      if (pending !== panel || panel.isDestroyed()) return;
      const bounds = panel.getBounds();
      const next = rect(placement());
      if (Object.keys(next).some((key) => bounds[key] !== next[key])) {
        // X11 ignores a new size for a window that isn't resizable.
        const resize =
          next.width !== bounds.width || next.height !== bounds.height;
        if (resize) panel.setResizable(true);
        panel.setBounds(next);
        if (resize) panel.setResizable(false);
        if (panel.isVisible()) raise();
      }
    };
    const visible = () =>
      !panel.isDestroyed() && panel.isVisible() && !panel.isMinimized();
    const above = () =>
      !windows || windows.aboveOverlays(handle, cursorPid?.());
    const exposed = () =>
      visible() && above() && (!windows || windows.reviewExposed(handle));
    // While the card morphs it doesn't fill its window: clicks pass through
    // to the apps underneath, and none reach the card.
    const passThrough = (value) => {
      if (!panel.isDestroyed())
        value
          ? panel.setIgnoreMouseEvents(true, { forward: false })
          : panel.setIgnoreMouseEvents(false);
    };
    let orderWatch,
      watch,
      listener,
      timers = [];
    const later = (fn, ms) => timers.push(setTimeout(fn, ms));
    const trusted = (event) =>
      !panel.isDestroyed() &&
      event.sender === panel.webContents &&
      event.senderFrame === panel.webContents.mainFrame;
    const respond = (event, answer) => {
      if (!trusted(event) || pending !== panel) return;
      // Stop works at any moment; it ends the whole task.
      if (answer === "stop") {
        finish(false);
        onStop?.();
        return;
      }
      if (answer === true) {
        // Allow counts only on a settled, fully visible card.
        if (!ready) return;
        if (!exposed()) return raise();
        return finish(true);
      }
      finish(false);
    };
    // Details opened or closed: the card's new height.
    const resized = (event, measured) => {
      if (!trusted(event) || pending !== panel || !shown) return;
      const next = reviewHeight(measured);
      if (next === height) return;
      height = next;
      reposition();
    };
    const painted = (event, measured) => {
      if (!trusted(event) || shown || pending !== panel) return;
      height = reviewHeight(measured);
      reposition();
      const place = placement();
      // The pill's own radius, so the first frame matches it exactly.
      const radius = Number(anchor?.radius?.()) || review.radius;
      const fromPill = !!pillBounds();
      if (fromPill) onPrepare?.();
      later(
        () => {
          if (pending !== panel || panel.isDestroyed()) return;
          panel.webContents.send("open", {
            from: place.from,
            radius,
            up: place.up,
            instant: reducedMotion(),
          });
        },
        fromPill ? timing.prepare : 0,
      );
    };
    // The renderer has drawn the card in the pill's shape: show it there.
    const opened = (event) => {
      if (!trusted(event) || shown || pending !== panel) return;
      shown = true;
      passThrough(true);
      panel.showInactive();
      if (windows && !visible()) return cancel();
      raise();
      // Keep the card ahead of Scend even during the opening and closing
      // animations. Only repair our own ordering, without taking focus.
      if (windows)
        orderWatch = setInterval(() => {
          if (visible() && !above()) raise();
        }, 16);
      // The bar's pill hides once the card covers it, never before. Input
      // waits for the morph to finish, timed from its start.
      later(() => {
        if (pending !== panel) return;
        announced = true;
        onVisible?.(true);
        panel.webContents.send("morph");
        later(settle, reducedMotion() ? 40 : timing.open);
      }, timing.present);
    };
    const settle = () => {
      if (pending !== panel || panel.isDestroyed()) return;
      passThrough(false);
      if (windows) {
        // Repair a late z-order change without stealing focus. Do not
        // continuously fight another app that insists on being topmost.
        let covered = false;
        watch = setInterval(() => {
          if (!visible()) return cancel();
          if (exposed()) covered = false;
          else if (!covered) {
            covered = true;
            raise();
          }
        }, 350);
      }
      ready = true;
      panel.webContents.send("settled");
      if (!pause && listen) {
        listener = listen((allow) => {
          if (pending !== panel || signal.aborted || !ready) return;
          if (allow && !exposed()) return raise();
          finish(allow);
        });
        panel.webContents.send(
          "voiceHint",
          tr("Or say “{yes}” or “{no}”", listener.words),
        );
      }
      registered =
        !pause &&
        globalKeys &&
        globalShortcut.register(shortcut, () => {
          if (pending !== panel || signal.aborted || !visible()) return;
          if (!exposed()) return raise();
          onShortcut?.();
          finish(true);
        });
      if (registered) panel.webContents.send("binding", "Ctrl Shift Enter");
    };
    let announced = false,
      registered = false,
      shown = false,
      ready = false;
    const finish = (answer = false) => {
      if (pending !== panel) return;
      const approved = answer && ready && !signal.aborted && visible();
      pending = null;
      ready = false;
      anchor?.off("move", reposition);
      anchor?.off("resize", reposition);
      screen.off("display-removed", reposition);
      screen.off("display-metrics-changed", reposition);
      listener?.close();
      clearInterval(watch);
      clearTimeout(timer);
      for (const t of timers) clearTimeout(t);
      signal.removeEventListener("abort", cancel);
      ipcMain.off("opendive:review", respond);
      ipcMain.off("opendive:painted", painted);
      ipcMain.off("review:opened", opened);
      ipcMain.off("review:height", resized);
      if (registered) globalShortcut.unregister(shortcut);
      resolve(approved);
      close();
    };
    // Morph back into the pill and hand over to the bar. The decision is
    // already made; the closing card takes no input.
    const close = () => {
      let ended = false,
        handedBack = false;
      let release;
      const done = new Promise((r) => (release = r));
      // The bar's pill returns under the card, once.
      const handBack = () => {
        if (handedBack || !announced) return;
        handedBack = true;
        onVisible?.(false, "back");
      };
      const end = () => {
        if (ended) return;
        ended = true;
        clearInterval(orderWatch);
        for (const t of closeTimers) clearTimeout(t);
        handBack();
        if (!panel.isDestroyed()) panel.destroy();
        if (announced) onVisible?.(false);
        if (closing?.panel === panel) closing = null;
        release();
      };
      const closeTimers = [];
      const pill = pillBounds();
      if (!shown || !visible() || !pill || reducedMotion()) return end();
      passThrough(true);
      const window = panel.getBounds();
      closing = { panel, end, done };
      panel.webContents.send("close", {
        to: inside(
          {
            x: pill.x - window.x,
            y: pill.y - window.y,
            width: pill.width,
            height: pill.height,
          },
          window.width,
          window.height,
        ),
        radius: Number(anchor?.radius?.()) || review.radius,
      });
      closeTimers.push(
        setTimeout(() => {
          // The pill returns under the card, then the card goes.
          handBack();
          closeTimers.push(setTimeout(end, timing.handover));
        }, timing.close),
      );
    };
    const cancel = () => finish(false);
    pending = panel;
    counter++;
    // A pause lasts until an explicit decision or cancellation.
    const timer = pause
      ? null
      : setTimeout(() => {
          onTimeout?.();
          cancel();
        }, 24000);
    signal.addEventListener("abort", cancel, { once: true });
    ipcMain.on("opendive:review", respond);
    ipcMain.on("opendive:painted", painted);
    ipcMain.on("review:opened", opened);
    ipcMain.on("review:height", resized);
    panel.webContents.once("preload-error", cancel);
    anchor?.on("move", reposition);
    anchor?.on("resize", reposition);
    screen.on("display-removed", reposition);
    screen.on("display-metrics-changed", reposition);
    panel.once("hide", cancel);
    panel.once("minimize", cancel);
    panel.on("closed", () => {
      cancel();
      if (closing?.panel === panel) closing.end();
    });
    panel.webContents.once("render-process-gone", () => {
      cancel();
      if (closing?.panel === panel) closing.end();
    });
    panel.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    panel.webContents.on("will-navigate", (e) => e.preventDefault());
    panel.setContentProtection(true);
    windows?.noTransitions?.(handle);
    keepAboveApps(panel);
    panel
      .loadFile(path.join(__dirname, "review.html"))
      .then(() => {
        if (pending !== panel) return;
        panel.webContents.send("proposal", {
          locale,
          action,
          reason,
          details,
          picture,
          marker,
          shortcut: "",
          pause,
          state: pause ? tr("Paused") : tr("Waiting for you"),
          title: pause
            ? typeof label === "string"
              ? label
              : ""
            : changed
              ? tr("The target changed")
              : tr("Scend wants to"),
          cancel: pause ? tr("Stop") : tr("Deny"),
          allow: pause ? tr("Resume") : tr("Allow once"),
          stop: tr("Stop"),
          more: tr("Details"),
          less: tr("Hide details"),
          note: area
            ? tr("Check the field before you allow typing.")
            : changed
              ? tr("Check the new image before you allow.")
              : ["press", "type"].includes(step.action)
                ? tr("Check which app is in front.")
                : "",
        });
      })
      .catch(cancel);
  });
}
module.exports = {
  approve,
  patchMatches,
  settled,
  reviewing: () => !!pending,
  reviewCount: () => counter,
};
