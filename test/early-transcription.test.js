const test = require("node:test");
const assert = require("node:assert/strict");
const { setImmediate: tick } = require("node:timers/promises");
const { endpoint } = require("../app/local-services");
const LocalVision = require("../app/local-vision");
const { Vercel, CustomGateway } = require("../app/vercel");
const { OpenRouter } = require("../app/openrouter");

function setup(Client, recognize) {
  const actions = [],
    signals = [],
    errors = [];
  const client = new Client(
    null,
    {
      baseUrl: "https://gateway.example.com/v1",
      arm() {},
      cancel() {},
      status() {},
      done() {},
      error: (message) => errors.push(message),
      frame: assert.fail,
      act: async (steps, local) => {
        assert.equal(local, true);
        actions.push(...steps);
      },
    },
    async (url, options) => {
      signals.push(options.signal);
      assert.equal(url, endpoint("whisper") + "/inference");
      const text = await recognize(signals.length);
      return Response.json({ text });
    },
  );
  const input = (n, loud = false) => {
    const frame = Buffer.alloc(client.rate / 25, loud ? 20 : 0);
    for (let i = 0; i < n; i++) client.audio(frame);
  };
  input(10, true);
  return { client, input, actions, signals, errors };
}

for (const Client of [LocalVision, Vercel, CustomGateway]) {
  test(
    Client.name +
      " explains an empty Whisper result and accepts the next command",
    async () => {
      const { client, input, actions, signals, errors } = setup(Client, (n) =>
        n === 1 ? "[BLANK_AUDIO]" : n === 2 ? "   " : "Scroll down.",
      );
      const replies = [],
        previews = [];
      client.done = (text) => replies.push(text);
      client.partial = (text) => previews.push(text);
      input(12);
      await tick();
      assert.deepEqual(replies, []);
      input(1);
      await tick();
      assert.equal(signals.length, 2);
      assert.deepEqual(actions, []);
      assert.deepEqual(replies, ["Didn’t catch that. Try again or type it."]);
      assert.deepEqual(previews, [""]);

      input(10, true);
      input(13);
      await tick();
      assert.deepEqual(previews, ["", "Scroll down"]);
      assert.deepEqual(actions, [{ action: "scroll", dy: 600 }]);
      assert.deepEqual(errors, []);
    },
  );

  test(
    Client.name + " transcribes locally during the pause and waits to act",
    async () => {
      const { input, signals, actions, errors } = setup(
        Client,
        () => "Scroll down.",
      );
      input(5);
      assert.equal(signals.length, 0);
      input(7);
      await tick();
      assert.equal(signals.length, 1);
      assert.deepEqual(actions, []);
      input(1);
      await tick();
      assert.deepEqual(actions, [{ action: "scroll", dy: 600 }]);
      assert.equal(signals.length, 1);
      assert.deepEqual(errors, []);
    },
  );

  test(
    Client.name + " reports an early Whisper timeout once without retrying",
    async () => {
      const late = Promise.withResolvers();
      const { client, input, signals, actions, errors } = setup(
        Client,
        () => late.promise,
      );
      const { translate } = require("../app/i18n");
      client.tr = (key, values) => translate("zh-Hans", key, values);
      input(13);
      late.reject(new DOMException("deadline", "TimeoutError"));
      await tick();
      assert.equal(signals.length, 1);
      assert.deepEqual(actions, []);
      assert.deepEqual(errors, [
        "本地 Whisper 用时超过 30 秒。请缩短命令或换用更小的模型。",
      ]);
    },
  );

  test(
    Client.name + " drops the first transcript when speech resumes",
    async () => {
      const { input, signals, actions, errors } = setup(Client, (n) =>
        n === 1 ? "Click." : "Scroll up.",
      );
      input(12);
      await tick();
      input(5, true);
      assert(signals[0].aborted);
      input(13);
      await tick();
      assert.deepEqual(actions, [{ action: "scroll", dy: -600 }]);
      assert.equal(signals.length, 2);
      assert.deepEqual(errors, []);
    },
  );

  test(
    Client.name + " cancels a late transcript before and after the pause",
    async () => {
      for (const quiet of [6, 13]) {
        const late = Promise.withResolvers();
        const { client, input, signals, actions, errors } = setup(
          Client,
          () => late.promise,
        );
        input(quiet);
        client.close();
        late.resolve("Click.");
        await tick();
        assert.equal(signals.length, 1);
        assert(signals[0].aborted);
        assert.deepEqual(actions, []);
        assert.deepEqual(errors, []);
      }
    },
  );
}

test("a Simplified Whisper transcript stays local with Traditional Chinese selected", async () => {
  const { client, input, actions, errors } = setup(
    CustomGateway,
    () => "向下滚动。",
  );
  client.language = "zh-Hant";
  input(13);
  await tick();
  assert.deepEqual(errors, []);
  assert.deepEqual(actions, [{ action: "scroll", dy: 600 }]);
});

test("a Chinese Chrome transcript opens locally without a frame or gateway request", async () => {
  const { client, input, signals, actions, errors } = setup(
    CustomGateway,
    () => "打开 Chrome。",
  );
  client.language = "zh-Hant";
  input(13);
  await tick();
  assert.deepEqual(errors, []);
  assert.equal(signals.length, 1);
  assert.deepEqual(actions, [{ action: "open", text: "chrome" }]);
});

test("an early timeout is discarded if the speaker resumes", async () => {
  const { input, signals, actions, errors } = setup(LocalVision, (n) => {
    if (n === 1) throw new DOMException("deadline", "TimeoutError");
    return "Scroll down.";
  });
  input(6);
  await tick();
  assert.deepEqual(errors, []);
  input(5, true);
  input(13);
  await tick();
  assert.equal(signals.length, 2);
  assert.deepEqual(errors, []);
  assert.deepEqual(actions, [{ action: "scroll", dy: 600 }]);
});

test("a failed early request retries only the completed clip", async () => {
  const { input, signals, actions, errors } = setup(LocalVision, (n) => {
    if (n === 1) throw Error("transient");
    return "Scroll down.";
  });
  input(12);
  await tick();
  assert.equal(signals.length, 1);
  input(1);
  await tick();
  assert.equal(signals.length, 2);
  assert.deepEqual(actions, [{ action: "scroll", dy: 600 }]);
  assert.deepEqual(errors, []);
});

test("long speech and repeated pauses bound the amount of early local work", async () => {
  for (const long of [true, false]) {
    const { input, signals, actions } = setup(LocalVision, () => "Scroll up.");
    if (long) input(500, true);
    for (let pause = 0; pause < 6; pause++) {
      input(8);
      input(4, true);
    }
    await tick();
    assert.equal(signals.length, long ? 0 : 4);
    assert(signals.every((s) => s.aborted));
    assert.deepEqual(actions, []);
    input(13);
    await tick();
    assert.equal(signals.length, long ? 1 : 5);
    assert.deepEqual(actions, [{ action: "scroll", dy: -600 }]);
  }
});

test("speech reports partial text while the user speaks", async () => {
  const { Speech } = require("../app/speech");
  const partials = [];
  const speech = new Speech(
    () => {},
    () => {},
    undefined,
    16000,
  );
  speech.useLocalTranscription(
    async () => "open discord",
    (text) => partials.push(text),
  );
  const loud = Buffer.alloc(16000 / 25, 20);
  for (let i = 0; i < 20; i++) speech.push(loud);
  await tick();
  assert.deepEqual(partials, ["open discord"]);
});

test("a remote audio provider gets no speculative request", async () => {
  const { client, input, signals, actions } = setup(OpenRouter, assert.fail);
  input(client.speech.pauseBlocks - 1);
  await tick();
  client.close();
  assert.equal(signals.length, 0);
  assert.deepEqual(actions, []);
});

function talk(recognize) {
  const { Speech } = require("../app/speech");
  const partials = [],
    signals = [],
    sent = [];
  const speech = new Speech(
    () => {},
    (audio, pending) => sent.push(pending),
    undefined,
    16000,
    700,
  );
  speech.useLocalTranscription(
    (_, signal) => {
      signals.push(signal);
      return recognize(signals.length);
    },
    (text) => partials.push(text),
  );
  const say = (blocks, loud = true) => {
    for (let i = 0; i < blocks; i++)
      speech.push(Buffer.alloc(16000 / 25, loud ? 20 : 0));
  };
  return { say, partials, signals, sent };
}

test("the gaps between words don't stop the partial text", async () => {
  const first = Promise.withResolvers();
  const { say, partials, signals } = talk(() => first.promise);
  say(20);
  say(4, false);
  say(4);
  assert.equal(signals.length, 1);
  assert(!signals[0].aborted);
  first.resolve("open discord");
  await tick();
  assert.deepEqual(partials, ["open discord"]);
});

test("words read in a pause show when the person goes on", async () => {
  const reads = [1, 2, 3].map(() => Promise.withResolvers());
  const { say, partials, signals, sent } = talk((n) => reads[n - 1].promise);
  say(20);
  // The pause reads the whole clip, so the older read is not needed.
  say(10, false);
  assert(signals[0].aborted);
  assert(!signals[1].aborted);
  say(5);
  assert(!signals[1].aborted);
  reads[0].resolve("open");
  reads[1].resolve("open discord");
  await tick();
  assert.deepEqual(partials, ["open discord"]);
  // It was not the whole sentence, so it is never sent as one.
  say(35, false);
  assert.equal(sent.length, 1);
  assert.notEqual(sent[0]?.controller.signal, signals[1]);
});

test("a long sentence keeps getting partial text, a little less often", async () => {
  const { say, partials } = talk(async () => "words");
  const reads = [];
  for (let i = 0; i < 50 * 25; i++) {
    say(1);
    await null;
    await null;
    await null;
    await null;
    if (partials.length > reads.length) reads.push(i);
  }
  assert(reads.at(-1) > 50 * 22, "Words must still come after 22 seconds");
  assert(reads[1] - reads[0] <= 18);
  assert(reads.at(-1) - reads.at(-2) >= 50);
});
