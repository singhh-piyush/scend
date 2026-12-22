const test = require("node:test");
const assert = require("node:assert/strict");
const { readMessage, CutOffError } = require("../app/chat-stream");
const { OpenRouter } = require("../app/openrouter");
const { Vercel } = require("../app/vercel");

const headers = { "Content-Type": "Text/Event-Stream ; charset=utf-8" };
const response = (data) => new Response(data, { headers });
const event = (data) => "data: " + JSON.stringify(data) + "\n\n";
const delta = (part = {}, finish_reason = null) =>
  event({ choices: [{ index: 0, delta: part, finish_reason }] });
const tool = (args, name = "desktop") => ({
  index: 0,
  id: "call-1",
  type: "function",
  function: { name, arguments: args },
});
const calls = (...parts) => ({ tool_calls: parts });
const finish = delta({}, "tool_calls");
const args = JSON.stringify({ steps: [{ action: "scroll", dy: 200 }] });

function streaming() {
  let source;
  const state = { cancelled: 0 };
  const body = new ReadableStream({
    start(controller) {
      source = controller;
    },
    cancel() {
      state.cancelled++;
    },
  });
  state.send = (text) => source.enqueue(Buffer.from(text));
  state.response = response(body);
  return state;
}

test("non-streaming gateways keep complete JSON and headerless mocks", async () => {
  const message = { role: "assistant", content: "Hello", provider: "custom" };
  const payload = { choices: [{ message }] };
  assert.deepEqual(await readMessage(Response.json(payload)), message);
  assert.equal(await readMessage({ json: async () => payload }), message);
  assert.equal(await readMessage({ json: async () => ({}) }), undefined);
});

test("JSON answers require a successful finish when the gateway reports one", async () => {
  const message = { role: "assistant", content: "A partial answer" };
  const choice = { index: 0, message, finish_reason: "stop" };
  for (const tool_calls of [undefined, null, []]) {
    const payload = {
      choices: [{ ...choice, message: { ...message, tool_calls } }],
    };
    const answer = await readMessage(Response.json(payload));
    assert.equal(answer.content, message.content);
  }
  for (const result of [
    { error: "private", choices: [choice] },
    { choices: [{ ...choice, error: "private" }] },
    { choices: [{ ...choice, message: { ...message, error: "private" } }] },
    { choices: [{ ...choice, message: { ...message, tool_calls: {} } }] },
    ...["content_filter", "tool_calls", "error", null].map((finish_reason) => ({
      choices: [{ ...choice, finish_reason }],
    })),
  ])
    await assert.rejects(readMessage(Response.json(result)), {
      message: "The model sent an invalid response.",
    });
});

test("JSON tool replies respect the finish reason and preserve gateway metadata", async () => {
  const message = {
    role: "assistant",
    ...calls({ ...tool(args), extra_content: { signature: "opaque" } }),
  };
  const choice = { index: 0, message, finish_reason: "tool_calls" };
  for (const entry of [choice, { message }])
    assert.deepEqual(
      await readMessage(Response.json({ choices: [entry] })),
      message,
    );
  for (const result of [
    { choices: [choice, choice] },
    { choices: [{ ...choice, index: 1 }] },
    { error: { message: "private" }, choices: [choice] },
    { type: "error", choices: [choice] },
    { choices: [{ ...choice, error: "private" }] },
    { choices: [{ ...choice, message: { ...message, error: "private" } }] },
    { choices: [{ ...choice, message: { ...message, function_call: {} } }] },
    { choices: [{ ...choice, message: { ...message, refusal: "private" } }] },
    { choices: [{ ...choice, message: { ...message, role: "user" } }] },
    ...["content_filter", "stop", "error", null].map((finish_reason) => ({
      choices: [{ ...choice, finish_reason }],
    })),
  ])
    await assert.rejects(readMessage(Response.json(result)), {
      message: "The model sent an invalid response.",
    });
});

test("only the terminal choice releases a tool, without waiting for usage or EOF", async () => {
  const stream = streaming();
  const previews = [];
  const read = readMessage(stream.response, undefined, (text) =>
    previews.push(text),
  );
  const extra = { google: { thought_signature: "signed" } };
  const details = [{ type: "reasoning.encrypted", data: "opaque" }];
  stream.send(
    ": OPENROUTER PROCESSING\n\n" +
      delta({ role: "assistant", reasoning_details: details }),
  );
  stream.send(
    delta(calls({ ...tool(args.slice(0, 8), "desk"), extra_content: extra })),
  );
  stream.send(
    delta(
      calls({ index: 0, function: { name: "top", arguments: args.slice(8) } }),
    ),
  );
  // The arguments are already valid JSON, but the response is still open.
  let ready = false;
  read.then(() => {
    ready = true;
  });
  await new Promise(setImmediate);
  assert.equal(ready, false);
  stream.send(finish);
  const result = await read;
  assert.deepEqual(result, {
    role: "assistant",
    content: null,
    reasoning_details: details,
    tool_calls: [
      {
        id: "call-1",
        type: "function",
        function: { name: "desktop", arguments: args },
        extra_content: extra,
      },
    ],
  });
  assert.deepEqual(previews, []);
  assert.equal(stream.cancelled, 1);
  assert.equal(stream.response.body.locked, false);
});

test("streams accumulated display text across UTF-8 and CRLF boundaries", async () => {
  const stream = streaming();
  const previews = [];
  const read = readMessage(stream.response, undefined, (text) =>
    previews.push(text),
  );
  const text =
    ": keepalive\r\nid: update\r\n" +
    'data: {"choices": [\r\ndata: {"delta":{"content":"오늘"}}]}\r\n\r\n' +
    delta({ content: " 🌻" }, "stop").replaceAll("\n", "\r");
  for (const byte of Buffer.from(text)) stream.send([byte]);
  assert.deepEqual(await read, { role: "assistant", content: "오늘 🌻" });
  assert.deepEqual(previews, ["오늘", "오늘 🌻"]);
  assert.equal(stream.cancelled, 1);
});

test("a tool may finish with its final fragment in the same event", async () => {
  const data =
    event({ choices: [], usage: {} }) +
    delta(calls(tool(args)), "tool_calls") +
    "data: [DONE]\n\n";
  const message = await readMessage(response(data));
  assert.equal(message.tool_calls[0].function.arguments, args);
});

const second = (args, name = "desktop") => ({
  ...tool(args, name),
  index: 1,
  id: "call-2",
});
test("a reply can hold several calls, in one event or in mixed fragments", async () => {
  const other = JSON.stringify({ steps: [{ action: "wait" }] });
  const expected = [tool(args), second(other)].map(
    ({ index, ...call }) => call,
  );
  const rest = (index, text) => ({ index, function: { arguments: text } });
  for (const data of [
    delta(calls(tool(args), second(other)), "tool_calls"),
    delta(calls(tool(args))) + delta(calls(second(other))) + finish,
    delta(calls(tool(args.slice(0, 9)), second(other.slice(0, 5)))) +
      delta(calls(rest(1, other.slice(5)))) +
      delta(calls(rest(0, args.slice(9)))) +
      finish,
  ])
    assert.deepEqual(await readMessage(response(data)), {
      role: "assistant",
      content: null,
      tool_calls: expected,
    });
});

test("one bad call refuses the whole reply", async () => {
  const first = delta(calls(tool(args)));
  const many = (n) =>
    delta(
      calls(
        ...Array.from({ length: n }, (_, index) => ({
          ...tool(args),
          index,
          id: "call-" + index,
        })),
      ),
      "tool_calls",
    );
  for (const data of [
    first + delta(calls(second('{"private":'))) + finish,
    first + delta(calls(second("[]"))) + finish,
    first + delta(calls({ ...second(args), id: "" })) + finish,
    first + delta(calls({ ...second(args), id: "call-1" })) + finish,
    first + delta(calls(second(args, ""))) + finish,
    first + delta(calls(second(args))),
    first + delta(calls(second(args))) + delta({}, "stop"),
    ...[2, -1, 0.5, "1", null].map(
      (index) => first + delta(calls({ ...second(args), index })) + finish,
    ),
    delta(calls(second(args))) + finish,
    many(21),
  ])
    await assert.rejects(readMessage(response(data)), (error) => {
      assert.doesNotMatch(error.message, /private/);
      return true;
    });
  const message = await readMessage(response(many(20)));
  assert.equal(message.tool_calls.length, 20);
});

test("refuses partial, conflicting and failed tool streams", async () => {
  const pending = delta(calls(tool(args)));
  for (const data of [
    pending,
    pending + "data: [DONE]\n\n",
    pending + finish.trimEnd(),
    pending + delta({}, "length"),
    pending + delta({}, "stop"),
    pending + delta({}, "content_filter"),
    pending + delta({ refusal: "no" }, "tool_calls"),
    pending + delta({ error: "private" }, "tool_calls"),
    event({ id: "one", choices: [{ delta: calls(tool(args)) }] }) +
      event({
        id: "two",
        choices: [{ delta: {}, finish_reason: "tool_calls" }],
      }),
    pending + event({ error: { message: "private" }, choices: [] }) + finish,
    pending + "event: error\ndata: {}\n\n" + finish,
    pending + "data: private\n\n" + finish,
    pending + delta(calls({ index: 1 })) + finish,
    pending + delta(calls({ id: "call-2", index: 0 })) + finish,
    delta(calls(tool(args), tool(args))) + finish,
    delta(calls({ ...tool(args), type: "command" })) + finish,
    event({ choices: [{ index: 1, delta: calls(tool(args)) }] }) + finish,
    event({ choices: [{ delta: calls(tool(args)) }, { delta: {} }] }) + finish,
    delta(calls(tool('{"private":'))) + finish,
    delta(calls(tool("[]"))) + finish,
    delta(calls(tool({}))) + finish,
    delta(calls({ ...tool(args), id: "" })) + finish,
    delta({ content: "Text only" }, "tool_calls"),
  ]) {
    await assert.rejects(readMessage(response(data)), (error) => {
      assert.doesNotMatch(error.message, /private/);
      return true;
    });
  }
});

test("Stop cancels an idle reader and prevents a buffered finish from escaping", async () => {
  for (const waiting of [true, false]) {
    const controller = new AbortController();
    const stream = streaming();
    const read = readMessage(stream.response, controller.signal, () =>
      controller.abort(),
    );
    if (waiting) {
      stream.send(delta(calls(tool(args))));
      await new Promise(setImmediate);
      controller.abort();
    } else {
      stream.send(
        delta({ content: "Wait" }) + delta(calls(tool(args)), "tool_calls"),
      );
    }
    await assert.rejects(read, { name: "AbortError" });
    assert.equal(stream.cancelled, 1);
    assert.equal(stream.response.body.locked, false);
  }
});

test("an aborted stream read preserves the request deadline", async () => {
  const deadline = new AbortController();
  const response = new Response(
    new ReadableStream({
      start(controller) {
        deadline.signal.addEventListener("abort", () => {
          controller.error(new DOMException("aborted", "AbortError"));
        });
      },
    }),
    { headers },
  );
  const reading = readMessage(response, deadline.signal);
  deadline.abort(new DOMException("deadline", "TimeoutError"));
  await assert.rejects(reading, { name: "TimeoutError" });
  assert.equal(response.body.locked, false);
});

test("a reply cut off at the length limit is never used, streamed or whole", async () => {
  for (const message of [
    { role: "assistant", content: "Half" },
    { role: "assistant", ...calls(tool(args)) },
  ])
    await assert.rejects(
      readMessage(
        Response.json({ choices: [{ message, finish_reason: "length" }] }),
      ),
      CutOffError,
    );
  const stream = streaming();
  const read = readMessage(stream.response);
  stream.send(delta({ content: "Half" }, "length"));
  await assert.rejects(read, CutOffError);
});

test("a long reply passes, however much its events are wrapped", async () => {
  const wrap = "x".repeat(300);
  const line = (delta, finish_reason = null) =>
    "data: " +
    JSON.stringify({ id: "1", wrap, choices: [{ delta, finish_reason }] }) +
    "\n\n";
  const body =
    line({ content: "a" }).repeat(9000) + line({ content: "b" }, "stop");
  assert(body.length > 3 * 1024 * 1024);
  let pieces = 0;
  const message = await readMessage(
    new Response(body, { headers }),
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    0,
    () => pieces++,
  );
  assert.equal(message.content, "a".repeat(9000) + "b");
  assert(pieces > 0);
});

test("oversized streams stop before buffering an unterminated event", async () => {
  const stream = streaming();
  const read = readMessage(stream.response);
  stream.send("data: " + "x".repeat(1024 * 1024));
  await assert.rejects(read, /too large/);
  assert.equal(stream.cancelled, 1);
});

for (const Provider of [OpenRouter, Vercel]) {
  test(
    Provider.label + " runs a finished call before EOF and sends a fresh frame",
    async () => {
      const first = streaming(),
        next = streaming();
      const requests = [],
        actions = [],
        previews = [],
        answers = [];
      let frames = 0;
      const client = new Provider(
        "test",
        {
          model: "example",
          preferences: "",
          arm() {},
          status: (text) => previews.push(text),
          frame: async () => "screen-" + ++frames,
          observe: async (url) => "controls-" + url,
          act: async (steps) => {
            actions.push(steps);
          },
          done: (text) => answers.push(text),
          error: assert.fail,
        },
        async (_, { body }) => {
          requests.push(JSON.parse(body));
          return requests.length === 1 ? first.response : next.response;
        },
      );

      const turn = client.ask("Show more of this article");
      first.send(delta(calls(tool(args))));
      await new Promise(setImmediate);
      assert.equal(requests[0].stream, true);
      assert.deepEqual(actions, []);

      // Neither provider connection ever sends [DONE] or closes on its own.
      first.send(finish);
      await new Promise(setImmediate);
      assert.equal(first.cancelled, 1);
      assert.deepEqual(actions, [JSON.parse(args).steps]);
      assert.equal(requests[1].stream, true);
      const { messages } = requests[1];
      assert.equal(messages.at(-3).tool_calls[0].function.arguments, args);
      assert.equal(messages.at(-2).tool_call_id, "call-1");
      assert.equal(messages.at(-1).content.at(-1).image_url.url, "screen-2");
      assert.doesNotMatch(JSON.stringify(messages), /screen-1/);

      next.send(delta({ content: "All " }));
      await new Promise(setImmediate);
      assert.equal(previews.at(-1), "All ");
      assert.deepEqual(answers, []);
      next.send(delta({ content: "done" }, "stop"));
      await turn;
      assert.equal(next.cancelled, 1);
      assert.deepEqual(answers, ["All done"]);
      assert.equal(actions.length, 1);
    },
  );
}

test("a streamed plan runs with its first action, and a second action waits for a new screen", async () => {
  const requests = [],
    acted = [],
    answers = [];
  const plan = JSON.stringify({ conditions: ["The article moved"] });
  const verdict = JSON.stringify({
    verdicts: [{ met: true, evidence: "The article moved." }],
  });
  const client = new OpenRouter(
    "test",
    {
      model: "example",
      preferences: "",
      persist: { store: null, takeResume: () => null },
      arm() {},
      status() {},
      frame: async () => "screen-" + requests.length,
      act: async (steps) => {
        acted.push(steps);
        return "Applied";
      },
      done: (text) => answers.push(text),
      error: assert.fail,
    },
    async (_, { body }) => {
      const sent = JSON.parse(body);
      requests.push(sent);
      // The reviewer's request has no tools.
      if (!sent.tools)
        return Response.json({ choices: [{ message: { content: verdict } }] });
      if (requests.length > 1)
        return response(delta({ content: "Scrolled." }, "stop"));
      return response(
        delta(
          calls(tool(plan, "plan"), second(args), {
            ...tool(args),
            index: 2,
            id: "call-3",
          }),
          "tool_calls",
        ),
      );
    },
  );
  await client.ask("Show more of this article");
  assert.deepEqual(acted, [JSON.parse(args).steps]);
  const replies = requests[1].messages.filter((m) => m.role === "tool");
  assert.deepEqual(
    replies.map((m) => m.tool_call_id),
    ["call-1", "call-2", "call-3"],
  );
  assert.match(replies[0].content, /Contract saved/);
  assert.equal(replies[1].content, "Applied");
  assert.match(replies[2].content, /Not executed/);
  assert.deepEqual(answers, ["Scrolled."]);
  assert.equal(requests.length, 3);
});

test("the tool is named as soon as the model starts to write its call", async () => {
  const named = [];
  await readMessage(
    new Response(
      delta({ reasoning_content: "Hmm" }) +
        delta(calls({ ...tool('{"a":'), index: 0 })) +
        delta(calls({ index: 0, function: { arguments: "1}" } })) +
        finish,
      { headers: { "content-type": "text/event-stream" } },
    ),
    undefined,
    undefined,
    undefined,
    undefined,
    (name) => named.push(name),
  );
  assert.deepEqual(named, ["desktop"]);
});
