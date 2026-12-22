const { unconfirmed, skipped } = require("./turn-result");
const native = require("./driver-tools");
const WebSocket = require("ws");
const { isDeepStrictEqual } = require("node:util");
const { setTimeout: delay } = require("node:timers/promises");
const {
  localTools,
  validate,
  modelSteps,
  rejection,
  REJECTIONS,
  local,
  trimSentence,
} = require("./commands");
const { matchLabel, readWords } = require("./pointing");
const { recoverIdle, ready } = require("./live-recovery");
const { SpeechOnset } = require("./speech");
const { google, router } = require("./gemini-wire");
const { liveModels } = require("./providers");
const { planTool, budget } = require("./persistence");
const { TaskRun, guide, readOnly, unchecked } = require("./task-run");
const { geminiReview } = require("./gemini-review");

const jpeg = "data:image/jpeg;base64,";
const frameInterval = 1000;

// Before the socket opens, a transport error says nothing about the API key.
// Match only known codes. The error text can contain a credential or URL.
function openingFailure(code) {
  switch (code) {
    case "ECONNREFUSED":
      return "Gemini Live refused the connection. Check your network or proxy.";
    case "ENETUNREACH":
    case "EHOSTUNREACH":
    case "ENETDOWN":
      return "Couldn’t reach Gemini Live. Check your network or proxy.";
    case "CERT_NOT_YET_VALID":
    case "CERT_HAS_EXPIRED":
    case "CERT_REVOKED":
    case "CERT_UNTRUSTED":
    case "CERT_REJECTED":
    case "CERT_SIGNATURE_FAILURE":
    case "DEPTH_ZERO_SELF_SIGNED_CERT":
    case "SELF_SIGNED_CERT_IN_CHAIN":
    case "UNABLE_TO_GET_ISSUER_CERT":
    case "UNABLE_TO_GET_ISSUER_CERT_LOCALLY":
    case "UNABLE_TO_VERIFY_LEAF_SIGNATURE":
    case "ERR_TLS_CERT_ALTNAME_INVALID":
      return "Couldn’t verify Gemini Live’s certificate. Check your clock or network.";
    default:
      return "Gemini Live connection failed. Try again.";
  }
}

// One capture at a time. Skip unchanged background frames.
// A tool result must never be paired with a frame taken before the action.
class ScreenStream {
  constructor(frame, send, error) {
    this.frame = frame;
    this.send = send;
    this.error = error;
    this.lastSent = -Infinity;
    this.controller = new AbortController();
  }
  close() {
    clearTimeout(this.timer);
    this.controller.abort();
    this.previous = null;
  }
  async update(inline = false) {
    const { signal } = this.controller;
    while (this.reading) await this.reading;
    if (signal.aborted) return;
    clearTimeout(this.timer);
    this.reading = this.capture(signal, inline);
    try {
      return await this.reading;
    } finally {
      this.reading = null;
      if (!signal.aborted && this.continuous)
        this.timer = setTimeout(
          () => this.update().catch(this.error),
          frameInterval,
        );
    }
  }
  async capture(signal, inline) {
    let frame = await this.frame(this.continuous);
    // Gemini's ordered content and tool responses accept an inline image.
    // This keeps a new observation tied to the exact request that needs it.
    if (inline && !signal.aborted) {
      if (!frame?.startsWith(jpeg))
        throw Error("Missing Gemini Live screen frame.");
      this.previous = frame;
      return frame.slice(jpeg.length);
    }
    if (signal.aborted || !frame || this.previous === frame) return;
    const wait = this.lastSent + frameInterval - performance.now();
    if (wait > 0) {
      // A just-completed action may still have the same view. In that case
      // we already returned above, without holding up the tool response.
      await delay(Math.ceil(wait), null, { signal }).catch(() => {});
      if (signal.aborted) return;
      frame = await this.frame(this.continuous);
    }
    if (signal.aborted || !frame || this.previous === frame) return;
    if (!frame.startsWith(jpeg))
      throw Error("Gemini Live needs a JPEG screen frame.");
    this.send(frame.slice(jpeg.length));
    this.lastSent = performance.now();
    this.previous = frame;
  }
}

class Gemini {
  onset = new SpeechOnset();
  constructor(key, callbacks, Socket = WebSocket) {
    Object.assign(this, callbacks);
    this.Socket = Socket;
    this.direct = this.provider === "gemini";
    if (!liveModels[this.provider]?.includes(this.model))
      throw Error("Choose a Gemini Live model in Settings.");
    if (
      !key ||
      (!this.direct && !key.startsWith("sk-or-")) ||
      (this.direct && key.startsWith("sk-"))
    )
      throw Error(
        this.direct
          ? "Add a Google Gemini API key in Settings."
          : "Add an OpenRouter API key in Settings.",
      );
    this.wire = (this.direct ? google : router)(
      key,
      this.model,
      [this.preferences, this.persist && guide].filter(Boolean).join("\n"),
      this.speaker ? this.replyVoice : undefined,
      this.contextWindow,
      this.pause,
    );
    this.rate = this.wire.rate;
    this.seen = new Set();
  }
  async voiceReady() {
    await this.connect();
  }
  connect() {
    if (this.closed) return Promise.resolve();
    return (this.connection ??= this.open());
  }
  open(retry = true) {
    return new Promise((resolve, reject) => {
      const { url, headers } = this.wire;
      const ws = (this.ws = new this.Socket(url, {
        headers,
        perMessageDeflate: false,
        handshakeTimeout: 10000,
      }));
      const current = () => !this.closed && ws === this.ws;
      const recover = (code) =>
        current() &&
        !this.closingInterrupted &&
        recoverIdle(this, code, () => {
          this.disconnect();
          this.handle = null;
          this.renew = false;
          this.connect().catch((e) => this.fail(e.message));
        });
      const fail = (message) => {
        if (!current()) return;
        if (this.ready) this.fail(message);
        else {
          reject(Error(message));
          this.disconnect();
        }
      };
      const setup = async () => {
        // Gemini fixes tool declarations in setup. Never reconnect over speech
        // or silently pin a reduced catalog after a slow driver startup.
        const tools =
          this.nativeCatalog &&
          (await (this.nativeCatalog.ready ?? this.nativeCatalog));
        if (!current()) return;
        this.tools = tools;
        this.send(
          this.wire.setup(
            this.handle,
            this.persist ? [...(tools ?? localTools), planTool] : this.tools,
          ),
        );
      };
      this.finishConnect = resolve;
      this.timeout = setTimeout(
        () => fail("Gemini Live connection timed out."),
        15000,
      );
      const retryHandshake = () => {
        // No session was established, so no input or action is replayed.
        this.finishConnect = null;
        this.disconnect({ keepDeadline: true });
        const retrying = delay(400).then(() =>
          this.closed || this.connection !== retrying
            ? undefined
            : this.open(false),
        );
        this.connection = retrying;
        resolve(retrying);
      };
      let opened = false;
      ws.on("open", () => {
        opened = true;
        if (current() && this.direct) setup();
      });
      ws.on("error", (error) => {
        if (!current()) return;
        if (recover(error?.code)) return;
        // The socket URL may contain a key. Never display the raw error.
        // ws emits a code-less handshake timeout before the setup timer fires.
        if (
          !opened &&
          (error?.code === "ETIMEDOUT" ||
            error?.message === "Opening handshake has timed out")
        )
          return fail("Gemini Live connection timed out.");
        switch (error?.code) {
          case "ECONNRESET":
            if (retry && !opened) return retryHandshake();
            return fail(
              "Gemini Live connection was reset. Check your network and try again.",
            );
          case "ENOTFOUND":
          case "EAI_AGAIN":
            return fail(
              "Could not resolve the Gemini Live server. Check your network and DNS.",
            );
          default:
            if (!opened) {
              const message = openingFailure(error?.code);
              return fail(this.tr?.(message) ?? message);
            }
            fail(
              "Gemini Live connection failed. Check your network and API key.",
            );
        }
      });
      ws.on("unexpected-response", (_, res) => {
        res.resume();
        if (!current()) return;
        if (retry && res.statusCode === 503) return retryHandshake();
        fail(
          {
            401: "Check your Gemini Live provider key.",
            402: "OpenRouter needs more credits.",
            403: "Check your API key and access to this Live model.",
            429: "Gemini Live rate limit reached. Try again shortly.",
            503: "Gemini Live is temporarily unavailable. Try again shortly.",
          }[res.statusCode] ||
            "Gemini Live refused the connection (" + res.statusCode + ").",
        );
      });
      ws.on("close", (code, reason) => {
        if (recover(code)) return;
        // Google can accept the WebSocket and then refuse the session.
        // 1011 alone is generic. Never display the provider's raw reason.
        if (
          this.direct &&
          code === 1011 &&
          /^You exceeded your current quota\b/i.test(reason?.toString())
        ) {
          const message =
            "Gemini Live quota reached. Check your Google AI Studio limits.";
          return fail(this.tr?.(message) ?? message);
        }
        fail(
          code === 1008 || code === 1007
            ? "Check your API key and access to " + this.model + "."
            : "Gemini Live disconnected. Start again to reconnect.",
        );
      });
      ws.on("message", (data) => {
        if (!current()) return;
        let event;
        try {
          event = this.wire.read(JSON.parse(data));
        } catch {
          return fail("Invalid Gemini Live message.");
        }
        if (event.error)
          return fail(
            "Gemini Live request failed. Check model access and quota.",
          );
        if (event.setup) return setup();
        if (event.ready && !this.ready) {
          clearTimeout(this.timeout);
          ready(this);
          this.finishConnect = null;
          this.screen = new ScreenStream(
            this.frame,
            (data) => this.send(this.wire.image(data)),
            (e) => fail(e.message),
          );
          if (this.streaming) this.startVideo();
          resolve();
          return;
        }
        if (this.ready) this.receive(event).catch((e) => fail(e.message));
      });
    });
  }
  send(message) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(message));
  }
  startVideo() {
    const screen = this.screen;
    screen.continuous = true;
    screen.update().catch((e) => {
      if (screen === this.screen) this.fail(e.message);
    });
  }
  audio(bytes, talking) {
    if (this.closed || !this.ready) return;
    const data = Buffer.from(bytes);
    if (data.length !== this.rate / 25) return;
    if (!this.streaming) {
      this.streaming = true;
      this.startVideo();
    }
    // Bound the backlog on a slow uplink. Acting on seconds-old input is unsafe.
    if (this.ws.bufferedAmount > 1024 * 1024)
      return this.fail("Gemini Live upload stalled. Check your connection.");
    this.send(this.wire.audio(data.toString("base64")));
    // Detect onset even before a turn exists. A transcript fragment
    // starting a turn mid-sentence must not re-arm the same utterance.
    if (
      this.onset.push(data, this.rate, talking) &&
      this.turn &&
      (!this.direct || this.turn.pending || this.turn.rounds || this.turn.reply)
    )
      this.barge();
  }
  begin(text) {
    this.speaker?.(null);
    this.turn?.controller.abort();
    const turn = (this.turn = {
      rounds: 0,
      reply: "",
      controller: new AbortController(),
      run: TaskRun.start(this, text),
    });
    // Every way a turn can end aborts it. An unfinished task stays resumable.
    turn.controller.signal.addEventListener("abort", () => turn.run?.close(), {
      once: true,
    });
    this.arm();
    this.prepare?.();
    this.status("Thinking…");
    this.deadline(turn);
    return turn;
  }
  // Count only pauses after delivered characters. Reserving time for the
  // whole string would also extend approval waits and stalled actions.
  typingPause(ms) {
    if (this.turn?.pending) this.turn.pacing += ms;
  }
  // A review has its own bounded timeout. It must not also exhaust
  // the provider watchdog while the user is deciding.
  reviewVisible(visible) {
    const turn = this.turn;
    if (!turn?.pending || turn.controller.signal.aborted) return;
    turn.reviewing = visible;
    this.deadline(turn);
  }
  deadline(turn) {
    clearTimeout(this.timer);
    if (turn.reviewing) return;
    turn.pacing = 0;
    const expire = () => {
      if (this.turn !== turn) return;
      if (turn.pacing) {
        this.timer = setTimeout(expire, turn.pacing);
        turn.pacing = 0;
        return;
      }
      this.fail("Gemini Live timed out. Start again to retry.");
    };
    this.timer = setTimeout(expire, 30000);
  }
  async ask(text) {
    if (this.closed) return;
    const turn = this.begin(text);
    turn.preparing = true;
    await this.connect();
    if (this.turn !== turn) return;
    const data = await this.screen.update(this.direct);
    if (this.turn !== turn) return;
    if (!this.screen.previous?.startsWith(jpeg))
      throw Error("Gemini Live needs a JPEG screen frame.");
    turn.request = text;
    this.expect(turn, text);
    const hint = this.observe && (await this.observe(this.screen.previous));
    if (this.turn !== turn) return;
    turn.observed = true;
    turn.preparing = false;
    for (const message of this.wire.text(
      [hint, turn.run?.note(), text].filter(Boolean).join("\n"),
      data,
    ))
      this.send(message);
  }
  // Only constrain the next tool call. A transcript never triggers input by itself.
  expect(turn, raw) {
    if (turn.rounds || typeof raw !== "string") return;
    const text = trimSentence(raw);
    const step = local(text, this.language);
    turn.builtin =
      step?.action === "scroll" || /^press space$/i.test(text) ? step : null;
    turn.target = /^(?:point (?:at|to)|highlight) (?:the )?(.{1,120})$/i.exec(
      text,
    )?.[1];
    if (turn.target && this.screen?.previous) {
      turn.reading = this.findLabel(
        this.screen.previous,
        turn.target,
        turn.controller.signal,
        turn,
      );
    }
  }
  // Transcript fragments refine the target on one frame. Read its words once
  // per turn, so the cache ends with the turn.
  findLabel(frame, text, signal, turn = {}) {
    if (turn.ocr?.frame !== frame)
      turn.ocr = { frame, words: this.readWords(frame, signal) };
    return turn.ocr.words.then(
      (r) => r && matchLabel(r.words, text, r.width, r.height),
    );
  }
  readWords(frame, signal) {
    return readWords(frame, signal);
  }
  async receive(e) {
    if (e.resume) this.handle = e.resume.resumable ? e.resume.newHandle : null;
    if (e.renew) {
      this.renew = true;
      return this.renewIfIdle();
    }
    if (e.cost != null) this.cost?.(e.cost);
    if (this.turn && e.usage) this.usage?.(e.usage);
    // Google sends interrupted → turnComplete for the old generation. The
    // next input transcript can already be in progress at that boundary.
    if (this.direct && e.interrupted)
      this.closingInterrupted = !(e.done || e.intermediate);
    else if (this.closingInterrupted) {
      if (e.calls?.length || e.delta || e.pcm?.length)
        this.closingInterrupted = false;
      else if (e.done || e.intermediate) {
        this.closingInterrupted = false;
        if (!e.transcript) return;
        e = { ...e, done: false, intermediate: false };
      }
    }
    if (e.cancelled && this.turn?.deferred) {
      this.turn.deferred = this.turn.deferred.filter(
        (c) => !e.cancelled.includes(c.id),
      );
    }
    if (e.started) this.speaking = true;
    if (
      e.started ||
      e.interrupted ||
      e.cancelled?.some((id) => this.turn?.pending?.has(id))
    ) {
      this.barge();
      return;
    }
    if (e.spoken && this.streaming) {
      this.speaking = false;
      if (!this.turn) this.begin();
    }
    const turn = this.turn;
    // Never let a frame, a greeting or a late response initiate desktop input.
    if (!turn || turn.preparing) return;
    if (e.transcript && this.streaming) {
      // Google streams input transcription in fragments; OpenRouter sends it whole.
      turn.heard = this.direct
        ? (turn.heard || "") + e.transcript
        : e.transcript;
      this.expect(turn, turn.heard);
      turn.run?.hear(turn.heard);
      this.goalKnown?.(turn.heard);
      this.partial?.(turn.heard);
      if (!turn.rounds) this.deadline(turn);
    }
    if (e.pcm?.length && this.speaker) {
      if (!turn.pending) {
        turn.played = true;
        if (turn.rounds) turn.followup = true;
      }
      for (const chunk of e.pcm) this.speaker(chunk);
      this.deadline(turn);
    }
    if (e.delta) {
      if (turn.rounds && !turn.pending) turn.followup = true;
      turn.reply += e.delta;
      this.status(turn.reply, true);
      // Audio playback can outlast the transcript by more than a second.
      if (!turn.previewed && !turn.rounds && turn.reply.trim()) {
        turn.previewed = true;
        this.preview?.(turn.reply);
      }
      this.deadline(turn);
    }
    if (e.calls?.length) return this.execute(turn, e.calls);
    if (e.intermediate) turn.toolTurn = false;
    if (e.done) {
      // Native NON_BLOCKING tools close the originating model turn before
      // generating a follow-up. The router folds the calls into response.done.
      if (turn.toolTurn && !e.completed && !turn.followup) {
        turn.toolTurn = false;
        return;
      }
      if (turn.pending) return;
      const answer = turn.reply.trim();
      if (
        (answer || turn.played) &&
        !turn.builtin &&
        !turn.target &&
        turn.run?.needsReview(answer)
      )
        return this.review(turn, answer);
      this.finish(turn, () => {
        if (answer || turn.played) this.done(answer || "Voice reply");
        else unconfirmed(this, turn.rounds);
      });
    }
  }
  finish(turn, report) {
    turn.controller.abort();
    this.turn = null;
    clearTimeout(this.timer);
    report();
    this.renewIfIdle();
  }
  // The model says it is done. Check that on a fresh screen before showing it.
  async review(turn, answer) {
    const { run, controller } = turn;
    // Late calls wait for their acknowledgement, as during an action.
    turn.pending = new Set();
    clearTimeout(this.timer);
    this.status(this.tr?.("Checking the result…") ?? "Checking the result…");
    this.arm();
    let data;
    try {
      data = await this.screen.update(this.direct);
    } catch (e) {
      // New speech empties a capture in flight. That is not its problem.
      if (this.turn !== turn) return;
      throw e;
    }
    if (this.turn !== turn) return;
    const frame = this.screen.previous;
    const result = await run.review(
      answer || "Done.",
      async (request) =>
        geminiReview({
          Socket: this.Socket,
          wire: this.wire,
          direct: this.direct,
          ...(await run.view(request, frame)),
          signal: controller.signal,
        }),
      controller.signal,
    );
    if (this.turn !== turn) return;
    if (turn.deferred) {
      for (const message of this.wire.results(turn.deferred, data, true))
        this.send(message);
      turn.deferred = null;
    }
    if (!result.again)
      return this.finish(turn, () => {
        const message = result.message || "Voice reply";
        this.done(
          result.unchecked ? unchecked(message, this.tr) : message,
          false,
          result.outcome,
        );
      });
    turn.pending = null;
    turn.reply = "";
    turn.played = false;
    turn.followup = false;
    turn.toolTurn = false;
    // A fixed step may need the same input as the last one before the check.
    turn.previous = null;
    turn.skipped = false;
    this.deadline(turn);
    for (const message of this.wire.text(result.again, data))
      this.send(message);
  }
  // Answers calls that sent no input, with the current screen.
  async answerCalls(turn, results) {
    turn.reply = "";
    turn.played = false;
    turn.toolTurn = this.direct;
    turn.followup = false;
    turn.pending = new Set(results.map((r) => r.id));
    let data;
    try {
      data = await this.screen.update(this.direct);
    } catch (e) {
      if (this.turn !== turn) return;
      throw e;
    }
    if (this.turn !== turn) return;
    if (turn.deferred) results.push(...turn.deferred);
    turn.deferred = null;
    turn.pending = null;
    if (turn.run) results.at(-1).response.output += "\n" + turn.run.note();
    this.deadline(turn);
    for (const message of this.wire.results(results, data)) this.send(message);
  }
  renewIfIdle() {
    if (!this.renew || this.turn || this.speaking || this.closed) return;
    this.renew = false;
    this.disconnect();
    this.connect().catch((err) => this.fail(err.message));
  }
  async execute(turn, calls) {
    if (calls.every((c) => this.seen.has(c.id))) return;
    const { run } = turn;
    const limit = run?.calls ?? 20;
    // plan only writes the contract and todo list. It never acts.
    const plans = [];
    if (run) {
      for (const { id, name, args } of calls) {
        if (name !== planTool.name || this.seen.has(id)) continue;
        if (typeof id !== "string" || !id || turn.rounds >= limit)
          throw Error("Invalid Gemini Live tool call.");
        this.seen.add(id);
        turn.rounds++;
        plans.push({ id, name, response: { output: run.plan(args) } });
      }
      calls = calls.filter((c) => c.name !== planTool.name);
      if (turn.pending) (turn.deferred ??= []).push(...plans);
      else if (!calls.length && plans.length)
        return this.answerCalls(turn, plans);
      if (!calls.length) return;
    }
    const single = !!(turn.builtin || turn.target);
    // Do not queue actions planned against an obsolete frame. Acknowledge
    // their IDs alongside the active tool's result and one fresh observation.
    if (turn.pending) {
      for (const { id, name } of calls) {
        if (this.seen.has(id)) continue;
        if (
          typeof id !== "string" ||
          !id ||
          !native.supports(this.tools, name) ||
          turn.rounds >= limit
        )
          throw Error("Invalid Gemini Live tool call.");
        this.seen.add(id);
        turn.rounds++;
        (turn.deferred ??= []).push({
          id,
          name,
          response: {
            output: skipped,
          },
        });
      }
      return;
    }
    if (turn.rounds + calls.length > limit)
      throw Error(run ? budget(run.ensure()) : "Paused. Ask to continue.");
    const ids = new Set();
    let broken;
    const batches = calls.map((c) => {
      if (
        !native.supports(this.tools, c.name) ||
        typeof c.id !== "string" ||
        !c.id ||
        ids.has(c.id) ||
        this.seen.has(c.id)
      )
        throw Error("Invalid Gemini Live tool call.");
      ids.add(c.id);
      try {
        return native.requested(this.tools, c.name, c.args);
      } catch (e) {
        broken ??= e;
      }
    });
    if (!this.screen.previous)
      throw Error("Waiting for a screen image. Retry your request.");
    let invalid = false;
    for (const [i, steps] of batches.entries()) {
      if (broken) break;
      try {
        batches[i] = modelSteps(steps);
      } catch (e) {
        if (e.code === "INVALID_DESTINATION") invalid = true;
        else broken = e;
      }
    }
    // Nothing in the group ran, so the model may correct it.
    if (broken) {
      turn.rejected = (turn.rejected || 0) + 1;
      if (turn.rejected > REJECTIONS) throw broken;
      for (const id of ids) this.seen.add(id);
      turn.rounds += calls.length;
      return this.answerCalls(turn, [
        ...plans,
        ...calls.map(({ id, name }) => ({
          id,
          name,
          response: { output: rejection(broken) },
        })),
      ]);
    }
    turn.rejected = 0;
    if (invalid) {
      for (const id of ids) this.seen.add(id);
      const stop = !!turn.rejectedLocation;
      turn.rejectedLocation = true;
      turn.reply = "";
      turn.played = false;
      turn.rounds += calls.length;
      turn.toolTurn = this.direct;
      turn.followup = false;
      const results = [
        ...plans,
        ...calls.map(({ id, name }) => ({
          id,
          name,
          response: {
            output:
              "No actions ran in this batch. Use visit with a public HTTPS homepage only, or launch with an installed app name. If unsure, ask for clarification.",
          },
        })),
      ];
      for (const message of this.wire.results(
        results,
        this.screen.previous.slice(jpeg.length),
        stop,
      ))
        this.send(message);
      if (stop) {
        turn.controller.abort();
        this.turn = null;
        clearTimeout(this.timer);
        this.done(
          "Couldn’t open that destination. Try the website’s homepage or the full app name.",
          false,
          "Stopped · Destination",
        );
        this.renewIfIdle();
      } else this.deadline(turn);
      return;
    }
    if (single) {
      const first = batches[0][0];
      if (turn.builtin) {
        if (first.action !== turn.builtin.action)
          throw Error("Action did not match the spoken command.");
        batches[0] = validate([turn.builtin]);
      } else if (!["label", "box"].includes(first.action)) {
        throw Error("A pointing request can only draw a marker.");
      } else batches[0] = [first];
    }
    // Live providers can retry an action with a new call ID before the
    // updated screen arrives. Don't apply an identical input twice.
    const repeat =
      batches.flat().some((s) => s.action !== "wait") &&
      isDeepStrictEqual(turn.previous, batches);
    if (repeat && turn.skipped) {
      this.turn = null;
      clearTimeout(this.timer);
      turn.controller.abort();
      this.done(
        "Paused a repeated action. Ask to continue.",
        false,
        "Check result",
      );
      this.renewIfIdle();
      return;
    }
    // Nothing in the group runs when one part of it must not.
    let held;
    if (run && !single && !repeat)
      for (const [i, steps] of batches.entries()) {
        const ahead = batches.slice(0, i).filter((b) => !readOnly(b)).length;
        if ((held = run.hold(steps, ahead))) break;
      }
    if (held) {
      for (const id of ids) this.seen.add(id);
      turn.rounds += calls.length;
      return this.answerCalls(turn, [
        ...plans,
        ...calls.map(({ id, name }) => ({
          id,
          name,
          response: { output: held },
        })),
      ]);
    }
    turn.previous = batches;
    turn.skipped = repeat;
    turn.pending = ids;
    turn.toolTurn = this.direct;
    turn.followup = false;
    turn.rounds += calls.length;
    for (const id of ids) this.seen.add(id);
    const results = [...plans];
    let needsObservation = false;
    try {
      // Live audio has no initial text turn. Keep the first lookup local.
      if (!turn.observed && this.observe) {
        await this.observe(this.screen.previous, false);
        if (this.turn !== turn) return;
        turn.observed = true;
      }
      for (const [i, steps] of batches.entries()) {
        const skip = repeat || needsObservation || (i > 0 && single);
        let input = steps;
        if (!skip && turn.target && turn.reading) {
          const point = await turn.reading;
          if (this.turn !== turn) return;
          if (point)
            input = validate([
              { action: "label", text: turn.target, ...point },
            ]);
        }
        const key =
          run && !skip && !single ? run.intent(input, turn.reply) : null;
        const output = needsObservation
          ? "Skipped. Inspect the updated screen and plan the remaining steps."
          : skip
            ? "This action already ran. The duplicate was skipped. Stop and wait for a new request."
            : await this.act(input);
        if (this.turn !== turn) return;
        if (key) run.acted(key, input, output);
        // Separate tool calls in a single event were planned on one frame.
        // Never let one spill into a new window or an unverified result.
        if (
          !skip &&
          (input.some((s) => s.action === "visit") || this.needsScreen?.())
        )
          needsObservation = true;
        results.push({
          id: calls[i].id,
          name: calls[i].name,
          response: { output: output || "Executed" },
        });
      }
      // Calls can still arrive during capture or accessibility reads.
      const collectSkipped = () => {
        if (turn.deferred) results.push(...turn.deferred);
      };
      // The app already knows when an exact one-step request is complete.
      // Acknowledge it without asking the model to act or narrate again.
      if (single && !this.speaker && !this.needsScreen?.()) {
        collectSkipped();
        for (const message of this.wire.results(results, null, true))
          this.send(message);
        this.turn = null;
        turn.controller.abort();
        clearTimeout(this.timer);
        this.done(turn.target ? "Marked · " + turn.target : "Done");
        this.renewIfIdle();
        return;
      }
      this.arm();
      const data = await this.screen.update(this.direct);
      if (this.turn !== turn) return;
      const hint = this.observe && (await this.observe(this.screen.previous));
      if (this.turn !== turn) return;
      collectSkipped();
      turn.deferred = null;
      const feedback = results.at(-1).response;
      if (hint) feedback.output += "\n" + hint;
      if (run?.state) feedback.output += "\n" + run.note();
      const goal = turn.request || turn.heard;
      if (goal && goal.length <= 2048) feedback.task = goal;
      // Narration produced before the result cannot confirm its outcome.
      turn.reply = "";
      turn.played = false;
      turn.pending = null;
      this.deadline(turn);
      for (const message of this.wire.results(results, data))
        this.send(message);
    } catch (e) {
      if (this.turn === turn) throw e;
    }
  }
  barge() {
    this.speaker?.(null);
    if (!this.turn) return;
    this.turn.controller.abort();
    this.turn = null;
    clearTimeout(this.timer);
    this.cancel();
    this.done("Listening…");
  }
  interrupt() {
    this.turn?.controller.abort();
    this.cancel();
    if (this.turn || this.speaking) {
      this.turn = null;
      this.speaking = false;
      this.handle = null;
      this.disconnect();
      if (this.streaming) this.connect().catch((e) => this.fail(e.message));
    }
  }
  disconnect({ keepDeadline = false } = {}) {
    clearTimeout(this.timeout);
    if (!keepDeadline) clearTimeout(this.timer);
    this.closingInterrupted = false;
    this.screen?.close();
    this.screen = null;
    this.ready = false;
    this.connection = null;
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    this.finishConnect?.();
    this.finishConnect = null;
  }
  close() {
    this.turn?.controller.abort();
    this.closed = true;
    this.turn = null;
    this.disconnect();
    this.handle = null;
  }
  fail(message) {
    if (this.closed) return;
    this.close();
    this.error(message);
  }
}
module.exports = { Gemini };
