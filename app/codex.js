const { unconfirmed, skipped } = require("./turn-result");
const native = require("./driver-tools");
const { spawn } = require("node:child_process");
const { createHash } = require("node:crypto");
const { createInterface } = require("node:readline");
const { homedir, tmpdir } = require("node:os");
const { join, dirname, delimiter } = require("node:path");
const { existsSync, realpathSync } = require("node:fs");
const {
  tool,
  validate,
  modelSteps,
  rejection,
  REJECTIONS,
  maxSteps,
  instant,
  LocalCommands,
} = require("./commands");
const { ready, transcribe } = require("./local-services");
const { instructions } = require("./realtime");
const { Speech, noTranscript, beginUtterance } = require("./speech");
const { takeProviderEnvironment } = require("./providers");
const { planTool, budget } = require("./persistence");
const { TaskRun, guide, unchecked } = require("./task-run");
const { verdictTool } = require("./gemini-review");
const turnTimeout = 90000;
const reviewTimeout = 60000;
// The check between rounds also says whether the task got closer.
const roundSchema = {
  ...verdictTool.parameters,
  required: ["verdicts", "progress", "changed"],
  properties: {
    ...verdictTool.parameters.properties,
    progress: { type: "boolean" },
    changed: { type: "string" },
  },
};

function command() {
  const win = process.platform === "win32";
  const home = homedir();
  const folders = [
    join(home, ".local", "bin"),
    join(home, ".codex", "packages", "standalone", "current", "bin"),
    ...(win ? [join(process.env.APPDATA || home, "npm")] : ["/usr/local/bin"]),
    ...(process.env.PATH || "").split(delimiter),
  ];
  for (const dir of folders.filter(Boolean)) {
    const file = join(dir, win ? "codex.exe" : "codex");
    if (existsSync(file)) {
      const real = realpathSync(file);
      if (!real.endsWith(".js")) return [file, []];
      const node = join(dirname(file), "node");
      return [existsSync(node) ? node : "node", [real]];
    }
    const js = join(dir, "node_modules", "@openai", "codex", "bin", "codex.js");
    if (win && existsSync(js)) return ["node.exe", [js]];
  }
  throw Error(
    "Install Codex CLI, then reopen Settings and sign in with ChatGPT.",
  );
}

// Some models get tools of Codex's own: a terminal, sub-agents and a way to ask
// the user that Scend can't show. The model then used that one, and nobody saw
// the question. isolatedDynamicTools (Codex 0.179) leaves only Scend's tools.
// Earlier versions ignore it, so their own question tools are turned off too.
// It refuses a thread without developer instructions.
const none = "Use only what this conversation gives you.";
const onlyOurs = (config) => ({
  isolatedDynamicTools: true,
  config: { "tools.experimental_request_user_input.enabled": false, ...config },
});

class Server {
  constructor() {
    const [program, args] = command();
    const env = { ...process.env };
    takeProviderEnvironment(env);
    this.child = spawn(
      program,
      [
        ...args,
        "app-server",
        "--stdio",
        "-c",
        'model_provider="openai"',
        "-c",
        'web_search="disabled"',
        "-c",
        "features.shell_tool=false",
        "-c",
        "features.apps=false",
      ],
      {
        env,
        cwd: tmpdir(),
        windowsHide: true,
        stdio: ["pipe", "pipe", "ignore"],
      },
    );
    this.pending = new Map();
    this.seq = 0;
    this.child.once("error", () =>
      this.close("Could not launch Codex. Check the CLI installation."),
    );
    this.child.once("exit", () =>
      this.close("Codex stopped. Update the Codex CLI and retry."),
    );
    this.child.stdin.on("error", () =>
      this.close("Lost the connection to Codex."),
    );
    createInterface({ input: this.child.stdout }).on("line", (line) => {
      if (this.closed) return;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        return;
      }
      if (!msg || typeof msg !== "object") return;
      if (msg.method) {
        if (msg.id != null && msg.method !== "item/tool/call") {
          this.send({
            id: msg.id,
            error: { code: -32601, message: "Unsupported request" },
          });
          return;
        }
        this.onEvent?.(msg);
      } else this.pending.get(msg.id)?.(msg);
    });
  }
  send(msg) {
    if (!this.closed) this.child.stdin.write(JSON.stringify(msg) + "\n");
  }
  request(method, params = {}) {
    if (this.closed) return Promise.reject(Error("Codex disconnected."));
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      const timer = setTimeout(
        () =>
          this.pending.get(id)?.({
            error: { message: "Codex timed out during " + method },
          }),
        30000,
      );
      this.pending.set(id, (msg) => {
        clearTimeout(timer);
        this.pending.delete(id);
        if (msg.error)
          reject(Error(msg.error.message || "Codex request failed."));
        else resolve(msg.result);
      });
      this.send({ id, method, params });
    });
  }
  async account() {
    await this.request("initialize", {
      clientInfo: {
        name: "scend",
        title: "Scend",
        version: require("../package.json").version,
      },
      capabilities: { experimentalApi: true },
    });
    this.send({ method: "initialized", params: {} });
    const res = await this.request("account/read", {
      refreshToken: false,
    });
    return res?.account?.type === "chatgpt";
  }
  close(message) {
    if (this.closed) return;
    this.closed = true;
    for (const reject of this.pending.values())
      reject({ error: { message: message || "Cancelled" } });
    this.child.stdin.end();
    this.child.kill();
    if (message) this.onError?.(message);
  }
}

// Only exact, single navigation commands can bypass a ChatGPT turn.
function navigation(step) {
  return (
    step?.action === "scroll" ||
    step?.action === "open" ||
    step?.action === "visit" ||
    (step?.action === "press" &&
      /^(?:primary\+[0-9tfl=-]|ctrl\+(?:shift\+)?tab|pageup|pagedown|left|right|up|down)$/.test(
        step.text,
      ))
  );
}

// Remember only the last inline screenshot sent in this turn. A remote URL
// could return different pixels on every request.
function frameHash(url) {
  if (
    typeof url !== "string" ||
    !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(url) ||
    (url.length - url.indexOf(",") - 1) % 4
  )
    return;
  return createHash("sha256").update(url).digest("hex");
}

// Structured output needs every object closed.
function strict(schema) {
  if (schema?.type === "array")
    return { ...schema, items: strict(schema.items) };
  if (schema?.type !== "object") return schema;
  return {
    ...schema,
    additionalProperties: false,
    properties: Object.fromEntries(
      Object.entries(schema.properties).map(([k, v]) => [k, strict(v)]),
    ),
  };
}

class Subscription {
  constructor(_, callbacks, Transport = Server) {
    Object.assign(this, callbacks);
    this.generation = 0;
    this.rate = this.localVoice ? 16000 : 24000;
    this.server = new Transport();
    this.server.onError = (message) => this.fail(message);
    this.server.onEvent = (msg) => {
      const g = this.generation;
      this.receive(msg).catch((e) => {
        if (this.generation === g) this.fail(e.message);
      });
    };
    this.speech = new Speech(
      () => beginUtterance(this),
      (url, pending, revision) => {
        const g = this.generation;
        this.ask(null, url, pending, revision).catch((e) => {
          if (g === this.generation) this.fail(e.message);
        });
      },
      this.prepare,
      this.rate,
      this.pause,
    );
    if (this.localVoice) {
      this.shortcuts ??= new LocalCommands();
      this.request ??= fetch;
      this.speech.useLocalTranscription(
        (audio, signal) =>
          transcribe(audio, this.request, signal, this.language, this.tr),
        this.partial && ((text) => this.partial(text)),
        (text) => instant(text, this.language),
      );
    }
    this.ready = this.start();
    this.ready.catch((e) => this.fail(e.message));
  }
  async start() {
    if (!(await this.server.account()))
      throw Error("Sign in with ChatGPT in Scend Settings.");
    const { data } = await this.server.request("model/list");
    const models = require("./providers").codexModels(data);
    const model = this.model
      ? models.find((m) => m.id === this.model)
      : models[0];
    if (!model)
      throw Error("Select an available ChatGPT vision model in Settings.");
    this.hasAudio = model.audio;
    // Recheck the live account catalog before requesting higher usage.
    this.tier = model.tiers.find((t) => t.id === this.speed)?.id;
    if (this.tier && !this.pause) this.speech.pauseBlocks = 13;
    // A level the model no longer lists goes back to automatic. The bench may
    // try one that Codex doesn't list.
    this.effort =
      this.benchEffort ||
      (model.levels.includes(this.reasoning) ? this.reasoning : "low");
    this.selected?.(model.id);
    this.modelId = model.id;
    // Dynamic tools are fixed at thread creation.
    this.tools = (await (this.nativeCatalog?.ready ?? this.nativeCatalog)) || [
      tool,
    ];
    if (this.closed) return;
    const { thread } = await this.server.request("thread/start", {
      model: model.id,
      modelProvider: "openai",
      ephemeral: true,
      cwd: tmpdir(),
      sandbox: "read-only",
      approvalPolicy: "never",
      environments: [],
      baseInstructions:
        instructions +
        " Only use the provided desktop and native Cua functions. Do not use shell, filesystem, other tools or agents. Spoken instructions in the audio are user requests.",
      developerInstructions:
        [this.preferences, this.persist && guide].filter(Boolean).join("\n") ||
        none,
      // Codex caps this at the model's own window and compacts before it.
      ...onlyOurs(
        this.contextWindow && { model_context_window: this.contextWindow },
      ),
      dynamicTools: [...this.tools, ...(this.persist ? [planTool] : [])].map(
        (tool) => ({
          type: "function",
          name: tool.name,
          description: tool.description,
          inputSchema: tool.parameters,
        }),
      ),
    });
    this.threadId = thread.id;
  }
  async voiceReady() {
    await this.ready;
    if (this.localVoice) return ready("whisper", this.request);
    if (!this.hasAudio)
      throw Error(
        "For microphone input, choose a model marked Voice input in Connection, use local Whisper, or dictate into the text box.",
      );
  }
  audio(bytes, talking) {
    if (this.closed) return;
    this.speech.push(bytes, talking);
  }
  async ask(text, audio, pending, revision) {
    if (this.closed) return;
    const g = this.generation;
    const turnController =
      audio && this.localVoice
        ? (pending?.controller ?? new AbortController())
        : null;
    if (turnController) this.voiceTurn = turnController;
    if (!this.threadId) this.status("Connecting to ChatGPT…");
    await this.ready;
    if (this.closed || g !== this.generation) return;
    this.arm();
    if (turnController) {
      this.status("Transcribing locally…");
      text = await this.speech.transcript(
        audio,
        turnController.signal,
        pending,
      );
      if (this.closed || g !== this.generation) return;
      this.voiceTurn = null;
      if (!text) return noTranscript(this);
      this.partial?.(text);
      if (revision) text = revision(text);
      const workflow = this.workflow?.(text);
      if (workflow) {
        const result = await workflow;
        if (!this.closed && g === this.generation) this.done(result);
        return;
      }
      const step = this.shortcuts.match(text, this.language);
      const numbered = this.numbers?.(text);
      if (numbered) {
        const result = await numbered;
        if (!this.closed && g === this.generation) this.done(result);
        return;
      }
      if (navigation(step)) {
        const result = await this.act(validate([step]), true);
        if (this.closed || g !== this.generation) return;
        this.shortcuts.completed(step);
        return this.done(result || "Done · " + text);
      }
      if (this.point && (await this.point(text))) {
        if (!this.closed && g === this.generation) this.done("Marked");
        return;
      }
      if (this.closed || g !== this.generation) return;
      audio = null;
    }
    if (this.localVoice && text) this.goalKnown?.(text);
    this.endRun();
    const run = TaskRun.start(this, text);
    this.run = run;
    this.status("Looking…");
    const url = await this.frame();
    if (this.closed || g !== this.generation) return;
    this.status("Thinking…");
    const hint = this.observe && (await this.observe(url));
    if (this.closed || g !== this.generation) return;
    const input = [
      { type: "image", url },
      ...[hint, run?.note()]
        .filter(Boolean)
        .map((text) => ({ type: "text", text, text_elements: [] })),
      audio
        ? { type: "audio", url: audio }
        : { type: "text", text, text_elements: [] },
    ];
    await this.startTurn(g, input, url);
  }
  async startTurn(g, input, url) {
    // The app server can emit turn notifications before its RPC response.
    // Keep them until we know which turn they belong to.
    const starting = (this.starting = { events: [] });
    let turn;
    try {
      ({ turn } = await this.server.request("turn/start", {
        threadId: this.threadId,
        input,
        effort: this.effort,
        ...(this.tier ? { serviceTierForTurn: this.tier } : {}),
      }));
    } finally {
      if (this.starting === starting) this.starting = null;
    }
    if (!turn?.id)
      throw Error("ChatGPT could not start the request. Try again.");
    if (g !== this.generation || this.closed) {
      this.abort(turn.id);
      return;
    }
    this.current = {
      id: turn.id,
      reply: "",
      rounds: 0,
      lastFrame: frameHash(url),
      frameChanged: false,
    };
    this.deadline(this.current);
    for (const event of starting.events) await this.receive(event);
  }
  deadline(active) {
    clearTimeout(this.timer);
    if (!active || active.pending) return;
    this.timer = setTimeout(() => {
      if (this.current === active)
        this.fail(
          "ChatGPT stopped responding. Check your connection and try again.",
        );
    }, turnTimeout);
    this.timer.unref?.();
  }
  // The done-check: one turn in a thread of its own, on the same connection.
  // It has no tools and sees only the conditions and a fresh screenshot.
  async askReviewer(
    { system, prompt },
    url,
    g,
    schema = verdictTool.parameters,
  ) {
    const { thread } = await this.server.request("thread/start", {
      model: this.modelId,
      modelProvider: "openai",
      ephemeral: true,
      cwd: tmpdir(),
      sandbox: "read-only",
      approvalPolicy: "never",
      environments: [],
      baseInstructions: system,
      developerInstructions: none,
      ...onlyOurs(),
      dynamicTools: [],
    });
    if (this.closed || g !== this.generation) throw Error("Stopped");
    let timer;
    const review = { threadId: thread.id, text: "" };
    const answer = new Promise((resolve, reject) => {
      Object.assign(review, { resolve, reject });
      timer = setTimeout(
        () => reject(Error("Review timed out")),
        reviewTimeout,
      );
    });
    this.reviewing = review;
    // Stop can reject it before anything waits for it.
    answer.catch(() => {});
    let finished = false;
    try {
      const { turn } = await this.server.request("turn/start", {
        threadId: thread.id,
        input: [
          { type: "image", url },
          { type: "text", text: prompt, text_elements: [] },
        ],
        // Not the chosen level, so less thinking is checked the same way.
        effort: "low",
        outputSchema: strict(schema),
        ...(this.tier ? { serviceTierForTurn: this.tier } : {}),
      });
      review.turnId = turn?.id;
      const text = await answer;
      finished = true;
      return text;
    } finally {
      clearTimeout(timer);
      // Stopped or timed out: don't leave the reviewer working.
      if (!finished && review.turnId && !this.closed)
        this.abort(review.turnId, review.threadId);
      if (this.reviewing === review) this.reviewing = null;
    }
  }
  receiveReview({ id, method, params: p }) {
    const review = this.reviewing;
    if (id != null)
      this.server.send({ id, result: { success: false, contentItems: [] } });
    else if (method === "thread/tokenUsage/updated") {
      const { last, total } = p.tokenUsage ?? {};
      if (last && (!total || total.totalTokens !== review.tokens)) {
        review.tokens = total?.totalTokens;
        this.spent(last);
      }
    } else if (
      method === "item/completed" &&
      p.item?.type === "agentMessage" &&
      typeof p.item.text === "string"
    )
      review.text = p.item.text;
    else if (method === "error" && !p.willRetry)
      review.reject(Error("Review failed"));
    else if (method === "turn/completed") {
      if (p.turn?.status === "completed") review.resolve(review.text);
      else review.reject(Error("Review failed"));
    }
  }
  spent(last) {
    if (this.run) this.run.tokens += last.totalTokens || 0;
    this.usage?.(last);
  }
  // Another round of the automatic step limit, if the task got closer. The
  // model waits for its tool result meanwhile.
  async more(active) {
    const { run, generation: g } = this;
    const stopped = () => this.closed || this.current !== active;
    active.pending = true;
    this.deadline(active);
    try {
      return await run.more(
        active.rounds,
        async (request) => {
          if (stopped()) throw Error("Stopped");
          this.status(this.tr?.("Checking progress…") ?? "Checking progress…");
          this.arm();
          const url = await this.frame();
          const view = await run.view(request, url);
          if (!url || stopped()) throw Error("Stopped");
          return this.askReviewer(view, view.frame, g, roundSchema);
        },
        stopped,
      );
    } finally {
      active.pending = false;
      if (!stopped()) this.deadline(active);
    }
  }
  // The model says it is done. Check that on a fresh screen before showing it.
  async review(answer, g) {
    const { run } = this;
    const stopped = () => this.closed || g !== this.generation;
    this.status(this.tr?.("Checking the result…") ?? "Checking the result…");
    this.arm();
    const url = await this.frame();
    if (stopped()) return;
    const result = await run.review(answer, async (request) => {
      const view = await run.view(request, url);
      if (!url || stopped()) throw Error("Stopped");
      return this.askReviewer(view, view.frame, g);
    });
    if (stopped()) return;
    if (result.again) {
      this.status("Thinking…");
      return this.startTurn(
        g,
        [
          { type: "image", url },
          { type: "text", text: result.again, text_elements: [] },
        ],
        url,
      );
    }
    this.endRun();
    this.done(
      result.unchecked ? unchecked(result.message, this.tr) : result.message,
      true,
      result.outcome,
    );
  }
  // An unfinished task stays resumable.
  endRun() {
    const review = this.reviewing;
    this.reviewing = null;
    review?.reject(Error("Stopped"));
    this.run?.close();
    this.run = null;
  }
  async receive(event) {
    const { id, method, params: p } = event;
    if (this.reviewing && p?.threadId === this.reviewing.threadId)
      return this.receiveReview(event);
    if (
      this.starting &&
      p?.threadId === this.threadId &&
      (p.turnId || p.turn?.id)
    ) {
      if (this.starting.events.length >= 256)
        throw Error("ChatGPT sent too many events before starting. Try again.");
      this.starting.events.push(event);
      return;
    }
    const active = this.current;
    if (
      !active ||
      p?.threadId !== this.threadId ||
      (p.turnId || p.turn?.id) !== active.id
    ) {
      if (id != null)
        this.server.send({ id, result: { success: false, contentItems: [] } });
      return;
    }
    this.deadline(active);
    if (method === "error") {
      if (p.willRetry) {
        this.status("Reconnecting to ChatGPT…");
        return;
      }
      throw Error(p.error?.message || "ChatGPT request failed. Try again.");
    }
    if (method === "thread/tokenUsage/updated") {
      const { last, total } = p.tokenUsage ?? {};
      if (last && (!total || total.totalTokens !== active.tokens)) {
        active.tokens = total?.totalTokens;
        this.spent(last);
      }
      return;
    }
    if (method === "item/tool/call") {
      if (id == null || active.seen?.has(id))
        throw Error("Paused · Duplicate or missing tool request.");
      (active.seen ??= new Set()).add(id);
      const { run } = this;
      const plan = run && p.tool === planTool.name;
      if (!plan && !native.supports(this.tools, p.tool))
        throw Error("Paused. Ask to continue.");
      active.rounds++;
      if (!run && active.rounds > 20) throw Error("Paused. Ask to continue.");
      // Counted after the check below, which can allow more.
      const over = () => run && (run.spent || active.rounds > run.calls);
      if (plan && over()) throw Error(budget(run.ensure()));
      const reply = (text, success = true) =>
        this.server.send({
          id,
          result: { success, contentItems: [{ type: "inputText", text }] },
        });
      // plan only writes the contract and todo list. It never acts.
      if (plan) return reply(run.plan(p.arguments));
      if (active.pending) {
        this.server.send({
          id,
          result: {
            success: false,
            contentItems: [{ type: "inputText", text: skipped }],
          },
        });
        return;
      }
      active.said = active.reply;
      active.reply = "";
      let steps, planned;
      try {
        steps = native.requested(this.tools, p.tool, p.arguments);
        planned = modelSteps(steps);
      } catch (e) {
        // A question that can't be shown is no reason to end the task.
        if (p.tool === "ask")
          return reply("Nobody was asked: " + e.message + ".", false);
        // Nothing ran, so the model may correct the whole call. Never replay
        // part of a batch.
        active.rejected = (active.rejected || 0) + 1;
        if (active.rejected > REJECTIONS) throw e;
        return reply(
          // Codex can exceed the schema limit by appending a wait.
          Array.isArray(steps) && steps.length > maxSteps
            ? `No actions ran. Send at most ${maxSteps} actions including waits, then inspect the screen before continuing.`
            : rejection(e),
          false,
        );
      }
      active.rejected = 0;
      const next = run && (await this.more(active));
      if (this.current !== active) return;
      if (over()) throw Error(budget(run.ensure()));
      const held = run?.hold(planned);
      if (held) return reply(held, false);
      const key = run?.intent(planned, active.said);
      active.pending = true;
      // A person may take as long as needed to review a proposed action.
      this.deadline(active);
      let result;
      try {
        result = await this.act(planned);
      } catch (e) {
        if (this.current !== active) return;
        throw e;
      }
      if (this.current !== active) return;
      if (key) run.acted(key, planned, result);
      // Its answer, when the model adds nothing after it.
      const mark = planned.at(-1);
      active.shown = mark?.done && mark.drawn ? mark.say : "";
      this.arm();
      const imageUrl = await this.frame();
      if (this.current !== active) return;
      const hint = this.observe && (await this.observe(imageUrl));
      if (this.current !== active) return;
      const hash = frameHash(imageUrl);
      const unchanged = hash && hash === active.lastFrame;
      // A wait immediately after a screen transition can leave the model
      // referring to the old target. Show the settled view once. Later waits
      // on the same screen still get just the result and fresh control hints.
      const repeatForWait =
        unchanged &&
        active.frameChanged &&
        steps.every((step) => step.action === "wait");
      const contentItems = [
        {
          type: "inputText",
          text: [
            result || "Executed",
            repeatForWait &&
              "The screen stayed the same while waiting. Use the attached image.",
            unchanged &&
              !repeatForWait &&
              "Fresh screenshot is unchanged. Refer to the last image in this turn.",
            hint,
            next,
            run?.note(),
          ]
            .filter(Boolean)
            .join("\n"),
        },
      ];
      if (!unchanged || repeatForWait)
        contentItems.push({ type: "inputImage", imageUrl });
      active.pending = false;
      active.reply = "";
      this.deadline(active);
      this.server.send({ id, result: { success: true, contentItems } });
      active.frameChanged = Boolean(hash && active.lastFrame && !unchanged);
      active.lastFrame = hash;
      this.status("Checking…");
    }
    if (method === "item/agentMessage/delta" && typeof p.delta === "string") {
      // A single turn can contain commentary, tools and a separate answer.
      if (p.itemId && p.itemId !== active.itemId) {
        active.itemId = p.itemId;
        active.reply = "";
      }
      this.status((active.reply += p.delta), true);
    }
    if (
      method === "item/completed" &&
      p.item?.type === "agentMessage" &&
      typeof p.item.text === "string"
    ) {
      active.itemId = p.item.id ?? active.itemId;
      active.reply = p.item.text;
    }
    if (method === "turn/completed") {
      if (active.pending)
        throw Error("ChatGPT ended the turn during an action.");
      this.current = null;
      this.deadline(null);
      if (p.turn?.status !== "completed")
        throw Error(p.turn?.error?.message || "ChatGPT request interrupted.");
      if (!active.reply.trim()) active.reply = active.shown || "";
      if (active.reply.trim() && this.run?.needsReview(active.reply))
        return this.review(active.reply, this.generation);
      this.endRun();
      if (active.reply.trim()) this.done(active.reply, true);
      else unconfirmed(this, active.rounds);
    }
  }
  abort(turnId, threadId = this.threadId) {
    this.server.request("turn/interrupt", { threadId, turnId }).catch(() => {});
  }
  interrupt() {
    this.generation++;
    this.starting = null;
    this.deadline(null);
    this.voiceTurn?.abort();
    this.voiceTurn = null;
    this.speech.reset();
    if (this.current) this.abort(this.current.id);
    this.current = null;
    this.endRun();
    this.cancel();
  }
  close() {
    this.closed = true;
    this.generation++;
    this.starting = null;
    this.deadline(null);
    this.voiceTurn?.abort();
    this.voiceTurn = null;
    this.speech.reset();
    this.current = null;
    this.endRun();
    this.server.close();
  }
  fail(message) {
    if (!this.closed) {
      this.close();
      this.error(message);
    }
  }
}
module.exports = { Subscription, Server };
