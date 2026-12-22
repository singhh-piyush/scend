const { cost, runsCommand } = require("./cost");
const { asks, approvalLevel, pauseKind } = require("../approvals");
const { frontApp } = require("./front");
const { setTimeout: wait } = require("node:timers/promises");
const { controlMap, hints, hit, pointTarget, findLabel } = require("./map");

function sameField(expected, field) {
  return (
    !!field &&
    (!expected.editable || field.editable === true) &&
    ["id", "x", "y", "width", "height"].every(
      (key) => field[key] === expected[key],
    )
  );
}

const uncertain =
  "No visible change. Inspect the next image. Do not repeat this input or assume it worked.";
const uncertainClick =
  "No visible change near the click. Inspect the new image for effects elsewhere. Do not repeat the click or assume it worked.";
const changed =
  "The screen changed. Check the result in the new image before continuing.";
// Controls used to be read about this long after the image was taken.
const LATE_FIELD = 450;
const safeKey =
  /^(?:tab|shift\+tab|escape|left|right|up|down|home|end|pageup|pagedown|primary\+[lfta=\-1-9]|ctrl\+(?:shift\+)?tab)$/i;

// A model cannot grant itself permission with a "confirmed" flag or a reply.
// Unknown targets get the same review as explicitly sensitive ones.
function centerButton(step, item) {
  return (
    step.action === "click" &&
    item?.role === "button" &&
    Math.abs(step.x - item.x) <= 1 &&
    Math.abs(step.y - item.y) <= 1
  );
}
function needsReview(step) {
  // A control's name comes from the active app and cannot establish intent.
  if (step.action.includes("click")) return true;
  if (step.action === "press") return !safeKey.test(step.text);
  return ["drag", "record", "copy_region", "type"].includes(step.action);
}
const mutates = (s) =>
  s.action.includes("click") ||
  ["drag", "type", "press", "scroll", "open"].includes(s.action);
function signature({ action, x, y, toX, toY, dy, text }, item) {
  if (action === "drag") return JSON.stringify([action, x, y, toX, toY]);
  if (action.includes("click")) {
    if (!item) return { action, x, y };
    return JSON.stringify([action, item.target.window, item.target.control.id]);
  }
  if (action === "scroll") return JSON.stringify([action, dy]);
  return JSON.stringify([action, text]);
}
function repeats(attempt, retry) {
  if (!retry || typeof retry !== "object" || typeof attempt !== "object")
    return attempt === retry;
  return (
    attempt.action === retry.action &&
    Math.abs(attempt.x - retry.x) < 5 &&
    Math.abs(attempt.y - retry.y) < 5
  );
}
const { beforeInput } = require("../tasks");
const {
  samePatch,
  sameEnds,
  strokeShows,
  strokeRect,
  clickRect,
  cut,
} = require("../click-patch");
const stale = (reason = "Paused · The target changed. Ask again.") => {
  throw Error(reason);
};
function shifted(reason = "Paused · The target changed. Ask again.") {
  throw beforeInput(reason);
}

class Guard {
  constructor({
    access,
    bounds,
    read,
    approve,
    patchMatches,
    showLabel,
    delay = wait,
    reviewMode = () => "everything",
    active = () => undefined,
    front = frontApp,
    diagnostic = () => {},
    windowArea = () => null,
    // The area around a click without the agent cursor, or null where that
    // isn't available (click-patch.js).
    clickPatch = async () => null,
    // The whole screen without the agent cursor, or null where that isn't
    // available or not needed.
    cleanScreen = async () => null,
    // Whether a click that changed nothing may still be followed by this
    // stroke, as when a tool that is already selected is picked again.
    sameTool = () => false,
    screenChanged = () => true,
    // Whether a stroke shows in two screenshots, where those leave the agent
    // cursor out by themselves.
    strokeDrawn = () => false,
    // The app at a step's place, when known.
    under = () => undefined,
    // Autopilot's wait before a step that can't be undone.
    countdown = async () => {},
  }) {
    Object.assign(this, {
      windowArea,
      clickPatch,
      cleanScreen,
      sameTool,
      screenChanged,
      strokeDrawn,
      access,
      bounds,
      read,
      approve,
      patchMatches,
      showLabel,
      delay,
      reviewMode,
      active,
      front,
      under,
      countdown,
      diagnostic,
    });
    this.reset();
  }
  get resultPending() {
    return this.awaitingScreen || this.unverifiedClick || this.unverified;
  }
  // The approval level decides (approvals.js). A numbered selection is
  // chosen locally from a badge, so it gets the preview and one-time approval
  // described in SECURITY.md, except in Autopilot.
  asks(step, item, kind, floors = {}) {
    return asks(this.reviewMode(), {
      kind,
      numbered: item?.number != null,
      ...floors,
    });
  }
  get level() {
    return approvalLevel(this.reviewMode());
  }
  reset(keepAccess = false) {
    this.preparing = null;
    this.controller?.abort();
    this.controller = new AbortController();
    // A numbered selection spans two commands and needs the original AX references.
    if (!keepAccess) this.access.close();
    this.observation = this.retry = this.cached = this.attempt = null;
    this.untouched = this.known = null;
    this.confirmedChange = false;
    this.unverified = false;
    this.unverifiedClick = false;
    this.observedFocus = this.focusClick = null;
    this.awaitingScreen = false;
  }
  get signal() {
    return this.controller.signal;
  }
  map(observation) {
    const bounds = this.bounds();
    if (!bounds) return Promise.resolve([]);
    return this.access.run("snapshot").then((s) => {
      if (observation) {
        observation.keyboard = s?.keyboard;
        if (!s?.keyboard) this.planLateField(observation);
      }
      return controlMap(s, bounds);
    });
  }
  // A window that is still opening may not have given its field the focus yet.
  // Look once more while the model is thinking, about when the slower helper
  // used to answer. Typing still needs this same field to have the focus
  // (checkKeyboard).
  planLateField(observation) {
    const { signal } = this;
    const focus = this.active();
    const current = () =>
      !signal.aborted &&
      (this.observation === observation || this.preparing === observation) &&
      this.active() === focus;
    const read = async () => {
      if (!current()) return;
      const late = await this.access.run("keyboard");
      if (current()) observation.keyboard = late?.keyboard;
    };
    // One read at most: after the wait, or as soon as a step needs it.
    let reading;
    const once = () => (reading ??= read());
    observation.lateField = {
      now: once,
      // A click only has to stay out of the way of a read that has begun.
      skip: () => (reading ??= Promise.resolve()),
    };
    this.delay(LATE_FIELD, undefined, { signal }).then(once, () => {});
  }
  // The name of the control under a click in the current observation, or
  // "" when unknown. For the task scope only; never establishes intent.
  async nameAt(step) {
    const map = this.observation?.map;
    if (!map || step.x == null || !step.action.includes("click")) return "";
    try {
      return String(hit(await map, step.x, step.y)?.name || "");
    } catch {
      return "";
    }
  }
  // Bind the review to the exact control shown, even when several have
  // the same name. Never replace it with a new snapshot at this position.
  async select(item) {
    const { signal } = this;
    if (!(await this.access.run("matches", item.target))) stale();
    signal.throwIfAborted();
    const frame = await this.read();
    signal.throwIfAborted();
    if (!frame || hit([item], item.x, item.y) !== item) stale();
    this.observation = { frame, map: [item] };
    this.observedFocus = this.active();
  }
  async point(text, language) {
    const target = pointTarget(text, language);
    if (!target) return false;
    const { signal } = this;
    const item = findLabel(await this.map(), target);
    if (
      !item ||
      signal.aborted ||
      !(await this.access.run("matches", item.target)) ||
      signal.aborted
    )
      return false;
    await this.showLabel(
      { action: "label", text: target.label, x: item.x, y: item.y },
      item,
    );
    return !signal.aborted;
  }
  // Capture and accessibility belong to one observation. Begin both before
  // waiting on either, and discard a read spanning a window transition.
  async capture(read) {
    const { signal } = this;
    for (let attempt = 0; attempt < 2; attempt++) {
      signal.throwIfAborted();
      const current = { focus: this.active() };
      this.preparing = current;
      current.map = this.map(current);
      // Capture can fail or be superseded before observe consumes this.
      current.map.catch(() => {});
      const frame = await read();
      signal.throwIfAborted();
      if (this.preparing !== current) return "";
      if (current.focus && current.focus !== this.active()) {
        this.preparing = null;
        if (attempt) throw Error("Paused · Focus changed.");
        continue;
      }
      current.frame = frame;
      return frame;
    }
  }
  // Start a read only for a command, never for idle live video. Without
  // permission to share labels, model inference starts without waiting for it.
  async observe(frame, share = false) {
    const prepared = this.preparing;
    this.preparing = null;
    if (!frame) {
      this.observation = null;
      this.access.close();
      return "";
    }
    const matching = prepared?.frame === frame;
    this.observedFocus = matching ? prepared.focus : this.active();
    this.awaitingScreen = false;
    const current = (this.observation = matching ? prepared : { frame });
    current.map ??= this.map(current);
    if (!share) return "";
    const controls = await current.map;
    if (
      this.observation !== current ||
      (this.observedFocus && this.active() !== this.observedFocus)
    )
      return "";
    return hints(controls, current.keyboard?.editable);
  }
  takeFrame() {
    const cached = this.cached;
    this.cached = null;
    return cached &&
      cached.focus === this.active() &&
      performance.now() - cached.at < 180
      ? cached.frame
      : null;
  }
  requireObservation() {
    this.observation = this.cached = this.preparing = this.known = null;
    this.awaitingScreen = true;
  }
  // The rest of a batch may go on in the window it just opened
  // (new-window.js). Later checks compare with this window and image.
  adopt(frame) {
    this.invalidate();
    this.awaitingScreen = false;
    this.observedFocus = this.active();
    this.observation = { frame, map: null };
  }
  invalidate() {
    this.requireObservation();
    this.focusClick = this.retry = null;
    this.unverified = this.unverifiedClick = false;
  }
  websiteRequested() {
    this.invalidate();
    return "Website requested in the default browser. Remaining steps were skipped. Check the new screen before continuing the original task. If still loading, wait. Never open it twice.";
  }
  // A new foreground window invalidates every pending action, including
  // later tool calls already queued in the same model response.
  focusChanged(step) {
    this.invalidate();
    const click = step.action.includes("click");
    this.focusClick = click ? { x: step.x, y: step.y } : null;
    this.unverified = this.unverifiedClick = false;
    this.retry = click ? this.attempt : null;
    return (
      (click ? "Click sent. " : "") +
      "The foreground window changed. Remaining actions were skipped. Inspect the new screen. Do not repeat the input or assume it worked."
    );
  }
  async keyboardArea(keyboard, check, signal) {
    signal.throwIfAborted();
    const snapshot = await this.access.run("keyboard");
    signal.throwIfAborted();
    const field = snapshot?.keyboard;
    if (!sameField(keyboard, field)) {
      this.diagnostic(
        !field
          ? "focus-missing"
          : field.id !== keyboard.id
            ? "identity-changed"
            : "bounds-changed",
      );
      shifted("Paused · Keyboard focus changed. Nothing was typed.");
    }
    await check();
    const display = this.bounds();
    if (
      !display ||
      field.x < display.x ||
      field.y < display.y ||
      field.x + field.width > display.x + display.width ||
      field.y + field.height > display.y + display.height
    )
      stale("Paused · The focused control is outside the shared screen.");
    return {
      x: (field.x - display.x) / display.width,
      y: (field.y - display.y) / display.height,
      width: field.width / display.width,
      height: field.height / display.height,
    };
  }
  async checkKeyboard(proposal, step, check) {
    const { signal } = this;
    const { keyboard } = proposal;
    const verify = async () => {
      const area = await this.keyboardArea(keyboard, check, signal);
      signal.throwIfAborted();
      if (
        proposal.area &&
        Object.keys(area).some((k) => area[k] !== proposal.area[k])
      )
        stale("Paused · The display changed. Check the primary screen.");
      return area;
    };
    // Let a closing review panel, caret blink or focus animation settle.
    // Retry only observations. The driver has not received any keys yet.
    const compare = async (frame) => {
      let current, area;
      for (const ms of [0, 130, 380]) {
        if (ms) await this.delay(ms);
        signal.throwIfAborted();
        await check();
        area = await verify();
        current = await this.read();
        signal.throwIfAborted();
        if (!current) stale("Paused · No screen image. Check screen sharing.");
        if (this.patchMatches(frame, current, step, area)) {
          await verify();
          if (ms) this.diagnostic("repaint-settled");
          return null;
        }
      }
      return { frame: current, area };
    };
    const fresh = await compare(proposal.frame);
    if (!fresh) return;
    this.diagnostic("field-preview-renewed");
    // A lasting visual change requires a new decision on the same field,
    // when there was a decision. Never switch targets, retry a keystroke or
    // loop approval dialogs.
    await verify();
    if (proposal.reviewed) {
      if (!(await this.approve({ step, signal, ...fresh, changed: true })))
        throw Error("Action cancelled");
      signal.throwIfAborted();
      await this.delay(85);
      signal.throwIfAborted();
      await check(true);
    }
    if (await compare(fresh.frame)) {
      this.diagnostic("persistent-repaint");
      throw Object.assign(
        beforeInput("Paused · Wait for the field to settle before continuing."),
        { look: true },
      );
    }
    this.observation = { frame: fresh.frame, map: null };
  }
  async before(
    step,
    check,
    {
      requireReview = false,
      recovery = false,
      preflight = false,
      checkAtDispatch = false,
    } = {},
  ) {
    const { signal, observation } = this;
    this.cached = null;
    signal.throwIfAborted();
    if (this.awaitingScreen) throw Error("Paused · Waiting for a new screen.");
    if (
      this.observedFocus &&
      this.active() !== this.observedFocus &&
      mutates(step)
    )
      shifted("Paused · Focus changed.");
    if (this.unverified && !observation?.map && mutates(step))
      throw Error("Paused · Waiting for a new screen.");
    const click = step.action.includes("click");
    if (
      click &&
      this.focusClick &&
      repeats({ x: step.x, y: step.y }, this.focusClick)
    )
      stale("Paused · Click already sent. Check the new window.");
    const item =
      click && step.x != null && observation
        ? hit(await (observation.map ??= this.map()), step.x, step.y)
        : null;
    signal.throwIfAborted();
    if (click || step.action === "drag") await observation?.lateField?.skip();
    signal.throwIfAborted();
    if (mutates(step)) {
      this.attempt = signature(step, item);
      if (repeats(this.attempt, this.retry))
        throw Error("Paused · That action had no visible effect.");
    }
    const level = this.level;
    const command =
      (click || ["press", "type"].includes(step.action)) &&
      runsCommand(step, (click && this.under(step)) || this.front());
    const review =
      command ||
      needsReview(step) ||
      (level === "risky" &&
        step.action === "press" &&
        step.effect &&
        step.effect !== "none");
    if (!click && !review) return {};
    await check();
    let frame = observation?.frame ?? (await this.read());
    signal.throwIfAborted();
    if (!frame) stale("Paused · No screen image. Check screen sharing.");
    if (!observation && !this.observation)
      this.observation = { frame, map: null };
    let keyboard;
    if (this.observedFocus && ["type", "press"].includes(step.action)) {
      // Reuse the local fingerprint taken alongside the model image. Within
      // a batch, read the field following the previous step before review.
      if (observation?.pinnedField) keyboard = observation.pinnedField;
      else if (observation?.map) {
        await observation.map;
        if (!observation.keyboard) await observation.lateField?.now();
        keyboard = observation.keyboard;
      } else keyboard = (await this.access.run("keyboard"))?.keyboard;
      signal.throwIfAborted();
      await check();
    }
    // A saved sequence can outlive the connection for which someone
    // reduced model prompts. Always review its sensitive steps.
    let area,
      reviewed = false;
    const kind =
      review && (command || requireReview || level !== "auto")
        ? cost(step, {
            item,
            app: ["press", "type"].includes(step.action) ? this.front() : null,
            field: keyboard,
          }) ||
          ((click && (!item?.name || step.action === "right_click")) ||
          ["drag", "copy_region"].includes(step.action)
            ? "unknown"
            : null) ||
          (command ? "run" : null)
        : null;
    if (
      review &&
      (requireReview || this.asks(step, item, kind, { command, recovery }))
    ) {
      if (keyboard) {
        // A previous click or shortcut can leave an older screen in the
        // batch. Show the actual destination before asking for consent.
        area = await this.keyboardArea(keyboard, check, signal);
        signal.throwIfAborted();
        frame = await this.read();
        signal.throwIfAborted();
        if (!frame) stale("Paused · No screen image. Check screen sharing.");
        await check();
      } else if (command && ["press", "type"].includes(step.action)) {
        // A terminal names no field. The command was often typed after the
        // model's screenshot, so show the line as it stands now. The check
        // after the answer then compares with what the person saw.
        frame =
          (await this.steady(step, this.windowArea() || undefined)) ??
          (await this.read());
        signal.throwIfAborted();
        if (!frame) stale("Paused · No screen image. Check screen sharing.");
        await check();
      }
      if (
        !(await this.approve({
          step,
          item,
          frame,
          signal,
          area,
          kind,
          allowSpoken:
            !requireReview &&
            !kind &&
            item?.number == null &&
            ((step.action === "click" && !!item?.name) ||
              (step.action === "type" && !/[\r\n]/.test(step.text))),
        }))
      )
        throw Error("Action cancelled");
      reviewed = true;
      signal.throwIfAborted();
      await this.delay(85);
      signal.throwIfAborted();
      await check(true);
    } else if (level === "autopilot") {
      const pause = pauseKind(kind, { name: item?.name, pressed: !click });
      if (pause) {
        await this.countdown(pause, { signal, check });
        signal.throwIfAborted();
        await check();
      }
    }
    // Validate the focused control immediately before dispatch, after the
    // driver has connected. A blinking video outside this field is irrelevant.
    if (keyboard) return { keyboard, frame, area, reviewed };
    // Cua does not move the pointer before dispatch. Production checks the
    // approved target once, immediately before sending input.
    if ((preflight || checkAtDispatch) && (click || step.action === "drag")) {
      const proposal = { frame, target: item?.target, item, reviewed };
      if (checkAtDispatch) return proposal;
      await this.recheck(proposal, step, { check }, true);
      await check();
      return proposal;
    }
    // A target must still look as it did in the proposal after confirmation.
    // This also protects unlabelled controls and apps with no accessibility API.
    {
      // Keys and text go to the window in front: compare that window only,
      // not the whole screen, where other apps may be moving.
      const area = click ? undefined : this.windowArea() || undefined;
      const now = await this.read();
      signal.throwIfAborted();
      if (!this.patchMatches(frame, now, step, area))
        await this.lookAgain(
          frame,
          step,
          area,
          click
            ? "Paused · The target changed near the click."
            : "Paused · The target changed on screen.",
        );
    }
    await check();
    return item
      ? { frame, target: item.target, item, reviewed }
      : { frame, reviewed };
  }
  // The last look before a click also keeps the area around the target
  // without the agent cursor, for after() to compare with. For a stroke it is
  // the area from end to end. It is taken during the screenshot, so it adds
  // no wait of its own.
  async recheck(proposal, step, context, afterReview = false) {
    this.untouched = null;
    const { signal } = this;
    const patch = () =>
      (step.action === "drag" || step.action.includes("click")) && !afterReview
        ? this.clickPatch(step).catch(() => null)
        : null;
    const early = patch();
    const steady = await this.compareTarget(
      proposal,
      step,
      context,
      afterReview,
    );
    // The view moved in between: take it again from the settled one.
    const untouched = await (steady ? early : patch());
    signal.throwIfAborted();
    this.untouched = untouched;
  }
  async compareTarget(proposal, step, context, afterReview) {
    const { target, frame, item } = proposal;
    const { signal } = this;
    const verifyIdentity = async () => {
      signal.throwIfAborted();
      if (target && !(await this.access.run("matches", target))) shifted();
      signal.throwIfAborted();
    };
    const read = async (verify = true) => {
      if (verify) await verifyIdentity();
      signal.throwIfAborted();
      const image = await this.read();
      signal.throwIfAborted();
      if (!image) stale();
      return image;
    };
    const changed =
      step.action === "drag"
        ? "Paused · The drag target changed."
        : "Paused · The target changed near the click.";
    // Dispatch always verifies the native identity. The earlier post-dialog
    // check only needs to query accessibility if the preview changed.
    const now = await read(!afterReview);
    if (this.patchMatches(frame, now, step)) return true;
    if (!context) shifted(changed);
    if (!proposal.reviewed && (await this.onlyCursor(step, frame, now))) return;
    // A closing dialog, pointer or animation can appear in one video frame.
    // Retry the observation once, never the input, even without an AX label.
    await this.delay(125);
    signal.throwIfAborted();
    await context.check();
    const preview = await read();
    if (this.patchMatches(frame, preview, step)) return;
    // A verified, centered button can share the preview rectangle with
    // animated content. Compare the entire button plus its border instead,
    // only after revalidating its native identity in the original window.
    if (
      target &&
      item?.target === target &&
      centerButton(step, item) &&
      item.w >= 10 &&
      item.h >= 8 &&
      this.patchMatches(frame, preview, step, {
        x: item.left / 1000,
        y: item.top / 1000,
        width: item.w / 1000,
        height: item.h / 1000,
      })
    ) {
      await verifyIdentity();
      return;
    }
    // Never transfer an approval to a changed image. Only the original,
    // verified control may receive one fresh review for a single click.
    // A window that just opened, or a hover fade, takes a moment longer.
    // Without an approval to protect, wait for it to settle back.
    if (
      !proposal.reviewed &&
      !proposal.renewed &&
      (!target || item?.target !== target)
    ) {
      await this.lookAgain(frame, step, undefined, changed);
      await verifyIdentity();
      await context.check();
      return;
    }
    if (
      proposal.renewed ||
      !target ||
      item?.target !== target ||
      step.action !== "click"
    )
      throw Object.assign(beforeInput(changed), { look: true });
    await context.check();
    signal.throwIfAborted();
    // Renew only an approval that was given. A click the approval level let
    // through never had one, so it keeps the native identity check instead
    // of opening a card nobody asked for.
    if (proposal.reviewed) {
      if (
        !(await this.approve({
          step,
          item,
          frame: preview,
          signal,
          changed: true,
        }))
      )
        throw Error("Action cancelled");
      signal.throwIfAborted();
      await this.delay(85);
      signal.throwIfAborted();
      await context.check(true);
      if (context.restore) {
        await verifyIdentity();
        await context.restore();
      }
    } else await verifyIdentity();
    let settled = preview;
    const fresh = await read();
    if (!this.patchMatches(preview, fresh, step)) {
      // An approved change must hold still. Without an approval, the same
      // verified control may take a moment longer to finish a hover fade.
      if (proposal.reviewed) shifted(changed);
      settled = await this.steady(step, undefined);
      if (!settled) throw Object.assign(beforeInput(changed), { look: true });
      await verifyIdentity();
    }
    await context.check();
    signal.throwIfAborted();
    proposal.frame = settled;
    proposal.renewed = true;
    // Feedback must be measured from the confirmed hover state.
    this.observation = { frame: settled, map: null };
  }
  // After a stroke the agent cursor can still be on its way in the screenshot
  // that the next input is compared with. Where it arrives, or was, the target
  // looks changed. Compare the target without the cursor, with a picture from
  // before that screenshot (remember). Anything else that changed there, or
  // more of the screen than the cursor covers, still holds the input.
  async onlyCursor(step, frame, now) {
    const { known, signal } = this;
    const display = known && this.bounds();
    if (!display) return false;
    const stroke = step.action === "drag";
    if (!stroke && !step.action.includes("click")) return false;
    if (this.screenChanged(frame, now)) return false;
    const patch = await this.clickPatch(step).catch(() => null);
    signal.throwIfAborted();
    if (!patch) return false;
    const area = (stroke ? strokeRect : clickRect)(step, display);
    const before = known.step
      ? ["action", "x", "y", "toX", "toY"].every(
          (key) => known.step[key] === step[key],
        ) && known.picture
      : cut(known.picture, {
          ...area,
          x: area.x - display.x,
          y: area.y - display.y,
        });
    if (!before) return false;
    const same = stroke
      ? sameEnds(before, patch, step, display)
      : samePatch(before, patch);
    if (same) this.diagnostic("cursor-only");
    return same;
  }
  // Around the next target if it is known, otherwise the whole screen. Always
  // taken before the screenshot that the next input is compared with.
  async remember(following) {
    const { signal } = this;
    this.known = null;
    const picture = await (
      following ? this.clickPatch(following) : this.cleanScreen()
    ).catch(() => null);
    signal.throwIfAborted();
    if (picture) this.known = { step: following, picture };
  }
  // Wait for a view that stopped changing: two reads in a row that match
  // in `area` (or around the step's point). Returns that read, or null if
  // it kept changing past `limit`. Observation only, never retries input.
  async steady(step, area, limit = 1200) {
    const { signal } = this;
    const deadline = performance.now() + limit;
    let last = await this.read();
    signal.throwIfAborted();
    while (performance.now() < deadline) {
      await this.delay(90, undefined, { signal });
      signal.throwIfAborted();
      const now = await this.read();
      signal.throwIfAborted();
      if (last && now && this.patchMatches(last, now, step, area)) return now;
      last = now;
    }
    return null;
  }
  // The screen the model saw no longer matches where input would go. Give
  // a window that is opening or animating a moment to settle; if it settles
  // back to what the model saw, carry on. Otherwise send nothing and let the
  // model look again at the settled screen (tasks.js replan, no stop).
  async lookAgain(frame, step, area, reason) {
    const settled = await this.steady(step, area);
    if (settled && this.patchMatches(frame, settled, step, area)) {
      this.diagnostic("window-settled");
      return settled;
    }
    this.diagnostic(settled ? "window-changed" : "window-unsettled");
    throw Object.assign(beforeInput(reason), { look: true });
  }
  // Wait for a changed, settled desktop. The timeout bounds observation, never retries input.
  async settle(limit) {
    const { signal, observation } = this;
    if (!observation?.frame) {
      await this.delay(limit, undefined, { signal });
      return;
    }
    let last;
    const deadline = performance.now() + limit;
    for (const ms of [24, 42, 64, 92, 125, 155, 190]) {
      const remaining = deadline - performance.now();
      if (remaining <= 0) break;
      await this.delay(Math.min(ms, remaining), undefined, { signal });
      signal.throwIfAborted();
      const now = await this.read();
      signal.throwIfAborted();
      if (!now) continue;
      if (now !== observation.frame && last === now) return;
      last = now;
    }
  }
  // Only continue a click → type pair when the original writable field
  // already held focus. Never infer a successful toggle or submit from focus.
  async retainedField(step, field, signal) {
    const display = this.bounds();
    if (
      !field?.editable ||
      !display ||
      !this.observedFocus ||
      this.active() !== this.observedFocus
    )
      return;
    const x = display.x + (display.width * step.x) / 1000;
    const y = display.y + (display.height * step.y) / 1000;
    if (!(
      x > field.x &&
      x < field.x + field.width &&
      y > field.y &&
      y < field.y + field.height
    ))
      return;
    const current = await this.access.run("keyboard");
    signal.throwIfAborted();
    if (
      this.active() === this.observedFocus &&
      sameField(field, current?.keyboard)
    )
      return field;
  }
  async after(step, more, fresh = false, target, following) {
    this.confirmedChange = false;
    if (!mutates(step)) return "";
    const { signal, observation } = this;
    this.known = null;
    if (!observation) return "";
    const drag = step.action === "drag";
    const next = async () => {
      signal.throwIfAborted();
      if (drag && more && following) await this.remember(following);
      const frame = await this.read(fresh);
      signal.throwIfAborted();
      if (!frame) throw Error("No current screen. Paused.");
      return frame;
    };
    const local =
      (step.action.includes("click") || step.action === "drag") &&
      Number.isFinite(step.x) &&
      Number.isFinite(step.y);
    const untouched = this.untouched;
    this.untouched = null;
    // The area around the click or stroke once more, without the cursor.
    const again = async () => {
      const patch =
        untouched && (await this.clickPatch(step).catch(() => null));
      signal.throwIfAborted();
      return patch;
    };
    const unchangedStroke = async (frame) => {
      const patch = await again();
      const display = patch && this.bounds();
      // A thin line changes too little around its ends. Look along it too.
      if (display)
        return (
          !strokeShows(untouched, patch, step, display) &&
          sameEnds(untouched, patch, step, display) &&
          !this.screenChanged(observation.frame, frame)
        );
      return (
        frame === observation.frame ||
        (this.patchMatches(observation.frame, frame, step) &&
          !this.strokeDrawn(observation.frame, frame, step))
      );
    };
    const unchanged = async (frame) => {
      if (local && step.action === "drag") return unchangedStroke(frame);
      if (
        frame === observation.frame ||
        (local && this.patchMatches(observation.frame, frame, step))
      )
        return true;
      // Only the agent cursor may have arrived. Look again without it.
      if (!local || !untouched) return false;
      const patch = await again();
      return (
        !!patch &&
        samePatch(untouched, patch) &&
        !this.screenChanged(observation.frame, frame)
      );
    };
    // A blink or animation must not turn a failed toggle into success.
    // Read the same window and control locally, alongside the post-click frame.
    const control = target?.control;
    const binary =
      step.action === "click" && typeof control?.selected === "boolean";
    // Never cache this frame across a potentially slow accessibility query.
    const [image, state] = await Promise.all([
      next(),
      binary ? this.access.run("snapshot") : null,
    ]);
    signal.throwIfAborted();
    let frame = image;
    const findControl = (snapshot) =>
      binary && snapshot?.window === target.window
        ? snapshot.controls?.find(
            (c) =>
              c.id === control.id &&
              c.role === control.role &&
              c.name === control.name,
          )
        : null;
    let match = findControl(state);
    // Native controls may publish their new state one UI tick later. Only
    // poll the same, still-present control. Never retry the input itself.
    if (binary && match?.selected === control.selected) {
      await this.delay(120, undefined, { signal });
      signal.throwIfAborted();
      match = findControl(await this.access.run("snapshot"));
      signal.throwIfAborted();
    }
    const confirmed =
      binary &&
      typeof match?.selected === "boolean" &&
      match.selected !== control.selected;
    let same = binary ? !confirmed : await unchanged(frame);
    // A busy app can show a stroke later than a click.
    if (same && !binary)
      for (const ms of step.action === "drag" ? [120, 250] : [120]) {
        await this.delay(ms, undefined, { signal });
        frame = await next();
        same = await unchanged(frame);
        if (!same) break;
      }
    // The line is there, but the screenshot is older: the agent cursor is still
    // on its way to the end of the stroke. As the baseline it would hold the
    // next stroke, so wait as long as for a stroke that doesn't show yet.
    else if (
      step.action === "drag" &&
      untouched &&
      !same &&
      this.patchMatches(observation.frame, frame, step)
    ) {
      await this.delay(120, undefined, { signal });
      frame = await next();
    }
    // The model looks next. Right after a stroke Windows and the app are
    // still redrawing, and a picture from then no longer matches a moment
    // later, so the next input would be held. Strokes inside one call keep
    // the first picture: a window that opens in between must still hold them.
    if (step.action === "drag" && !more && !same) {
      await this.remember();
      const whole = { action: "look" };
      const area = this.windowArea() || undefined;
      frame = (await this.steady(whole, area, 500)) || (await next());
      signal.throwIfAborted();
    }
    const pinnedField =
      same &&
      more &&
      !target &&
      step.action === "click" &&
      following?.action === "type"
        ? await this.retainedField(step, observation.keyboard, signal)
        : undefined;
    // Picking a selected tool again changes nothing there, and the stroke that
    // follows is checked by itself.
    const retool =
      same &&
      more &&
      step.action === "click" &&
      following?.action === "drag" &&
      this.sameTool(step, following);
    signal.throwIfAborted();
    this.unverified = same && !pinnedField && !retool;
    this.unverifiedClick =
      this.unverified && local && step.action.includes("click");
    this.retry = same && !retool ? this.attempt : null;
    this.focusClick = null;
    this.cached =
      binary || pinnedField
        ? null
        : { frame, at: performance.now(), focus: this.active() };
    // Another complete call can arrive in this same model response.
    // Keep its baseline, but never reuse the previous control identities.
    this.observation = { frame, map: null, pinnedField };
    this.confirmedChange = confirmed;
    if (pinnedField)
      return "The same writable field still has focus. Do not repeat the click.";
    if (retool)
      return "No visible change near the click. The next stroke was still sent, because picking a selected tool again changes nothing there. Check the result.";
    if (confirmed)
      return (
        "Accessibility confirmed the same control is now " +
        (match.selected ? "selected or on." : "unselected or off.") +
        " Check the rest of the goal."
      );
    if (binary)
      return "Click sent. The control state change could not be confirmed. Inspect the new screen. Do not retry the click.";
    return this.unverified
      ? (this.unverifiedClick ? uncertainClick : uncertain) +
          (more ? " Remaining actions were skipped." : "")
      : changed;
  }
}
module.exports = { Guard, needsReview, mutates };
