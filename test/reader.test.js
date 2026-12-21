const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const {
  engineFor,
  plainReply,
  synthesize,
  googleAudio,
  openaiAudio,
} = require("../app/reader");
const ReplyAudio = require("../app/speaker");
test("cloud speech is opt-in per connection and never used for system speech", async () => {
  const config = {
    readers: { chatgpt: "gemini-3.8-flash-tts", studio: "other" },
  };
  assert.equal(engineFor(config, "chatgpt"), config.readers.chatgpt);
  for (const id of ["studio", "ollama", "custom", "openrouter"])
    assert.equal(engineFor(config, id), "system");
  let touched = false;
  await assert.rejects(
    synthesize(config, "studio", "hello", () => {
      touched = true;
    }),
    /No cloud/,
  );
  assert.equal(touched, false);
  assert.equal(plainReply("**Go** [here](https://example.org/a)"), "Go here");
  assert.equal(plainReply("Done"), "");
});
test("Google reader requests a single stateless text interaction with no tools or screen", async () => {
  let call;
  class Client {
    interactions = {
      create: async (a, b) => {
        call = { a, b };
        return { output_audio: { data: "AAAA" } };
      },
    };
  }
  const signal = new AbortController().signal;
  assert.equal(
    await googleAudio(
      { text: "Hi", voice: "Kore", model: "gemini-3.8-flash-tts", signal },
      Client,
    ),
    "AAAA",
  );
  assert.deepEqual(call.a.input, [
    { type: "user_input", content: [{ type: "text", text: "Hi" }] },
  ]);
  assert.equal(call.a.store, false);
  assert.equal(call.a.tools, undefined);
  assert.equal(call.b.fetch_options.signal, signal);
});
test("OpenAI audio is text-only, tool-free and stops on cancellation", async () => {
  let client;
  class Client extends EventEmitter {
    constructor() {
      super();
      client = this;
      this.socket = new EventEmitter();
    }
    send(event) {
      this.sent = event;
    }
    close() {
      this.closed = true;
    }
  }
  for (const cancel of [true, false]) {
    const control = new AbortController();
    const result = openaiAudio(
      {
        signal: control.signal,
        text: "Read this",
        voice: "marin",
        model: "gpt-realtime-2.1-mini",
      },
      Client,
    );
    client.socket.emit("open");
    assert.deepEqual(client.sent.response.tools, []);
    assert.equal(client.sent.response.input[0].content[0].type, "input_text");
    client.emit("response.output_audio.delta", { delta: "AQI=" });
    if (cancel) {
      control.abort();
      await assert.rejects(result, /unavailable/);
    } else {
      client.emit("response.done", { response: { status: "completed" } });
      assert.equal(await result, "AQI=");
    }
    assert.equal(client.closed, true);
  }
});
test("a stopped reader cannot play late audio", async () => {
  let resolve;
  const decoded = new Promise((r) => (resolve = r));
  const player = new ReplyAudio(() => ({
    decodeAudioData: () => decoded,
    createBufferSource() {
      throw Error("late playback");
    },
  }));
  let error = false;
  player.unavailable = () => (error = true);
  const started = player.narrate({ format: "wav", data: "AQI=" });
  assert(player.active);
  player.stop();
  resolve({});
  await started;
  assert(!player.active);
  assert(!error);
});
