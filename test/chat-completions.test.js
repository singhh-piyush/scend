const test = require("node:test");
const assert = require("node:assert/strict");
const { CustomGateway } = require("../app/vercel");
const { translate } = require("../app/i18n");

function makeClient(request, errors) {
  return new CustomGateway(
    "sample",
    {
      baseUrl: "http://127.0.0.1:8081/v1",
      model: "vision/model",
      preferences: "",
      arm() {},
      cancel() {},
      status() {},
      frame: async () => "data:image/jpeg;base64,AA==",
      act: assert.fail,
      done: assert.fail,
      error: (message) => errors.push(message),
    },
    request,
  );
}

test("null or non-JSON gateway responses report clean provider errors", async () => {
  const errors = [];
  await makeClient(
    async () => new Response("null", { status: 200 }),
    errors,
  ).ask("What is on screen?");
  await makeClient(
    async () => new Response("<html>proxy error</html>", { status: 200 }),
    errors,
  ).ask("What is on screen?");
  assert.equal(errors[0], "No response from Custom gateway.");
  assert.equal(errors[1], "Invalid response from Custom gateway.");
});

test("truncated JSON text never reaches the final answer or history", async () => {
  const errors = [],
    answers = [];
  const client = makeClient(
    async () =>
      Response.json({
        choices: [{ finish_reason: "length", message: { content: "Cut off" } }],
      }),
    errors,
  );
  client.done = (text) => answers.push(text);
  await client.ask("Summarize this page");
  assert.deepEqual(answers, []);
  assert.deepEqual(client.history, []);
  assert.deepEqual(errors, [
    "Custom gateway reached its reply limit. Try a smaller request.",
  ]);
});

function toolResponse(args, finish_reason) {
  return Response.json({
    choices: [
      {
        finish_reason,
        message: {
          role: "assistant",
          tool_calls: [
            {
              id: "call-1",
              type: "function",
              function: { name: "desktop", arguments: args },
            },
          ],
        },
      },
    ],
  });
}

test("malformed tool call arguments report clean errors instead of raw TypeError or SyntaxError", async () => {
  const errors = [];
  await makeClient(async () => toolResponse("{truncated"), errors).ask(
    "Scroll down",
  );
  await makeClient(async () => toolResponse("null"), errors).ask("Scroll down");
  assert.equal(errors[0], "Invalid tool arguments from Custom gateway.");
  // The invalid plan goes back to the model; this fixture repeats the same
  // call, which pauses as a duplicate. Nothing runs either way (act fails).
  assert.match(errors[1], /Duplicate tool request/);
});

test("a truncated JSON tool reply cannot dispatch actions or capture a follow-up frame", async () => {
  const errors = [],
    actions = [];
  let frames = 0;
  const args = JSON.stringify({ steps: [{ action: "scroll", dy: 90 }] });
  const client = makeClient(async () => toolResponse(args, "length"), errors);
  client.frame = async () => "screen-" + ++frames;
  client.act = async (steps) => actions.push(steps);
  await client.ask("Show more of this article");
  assert.deepEqual(actions, []);
  assert.equal(frames, 1);
  assert.deepEqual(errors, [
    "Custom gateway reached its reply limit. Try a smaller request.",
  ]);
});

test("closed ChatCompletions client ignores late ask() and duplicate fail()", async () => {
  let requests = 0;
  const errors = [];
  const client = makeClient(async () => {
    requests++;
    return Response.json({ choices: [{ message: { content: "ok" } }] });
  }, errors);
  client.close();
  client.fail("late error");
  await client.ask("Hello");
  assert.equal(requests, 0);
  assert.deepEqual(errors, []);
});

const steps = '{"steps":[{"action":"click","x":125,"y":250}]}';

test("a desktop call written as text gets a local hint and never acts", async () => {
  for (const content of [
    steps,
    steps + "}\n</tool_call>",
    "<tool_call>" + steps + "</tool_call>",
  ]) {
    const errors = [],
      answers = [];
    let actions = 0,
      frames = 0;
    const client = makeClient(
      async () => Response.json({ choices: [{ message: { content } }] }),
      errors,
    );
    client.frame = async () => "image-" + ++frames;
    client.act = () => actions++;
    client.done = (answer) => answers.push(answer);
    await client.ask("Click the sample button");
    assert.equal(actions, 0);
    assert.equal(frames, 1);
    assert.deepEqual(errors, []);
    assert.equal(answers.length, 1);
    assert.ok(answers[0].startsWith(content + "\n\n"));
    assert.match(answers[0], /with tool calls/);
    assert.equal(client.history.at(-1).content, content);
  }
});

test("only a standalone desktop plan on a tool-enabled turn gets the hint", async () => {
  const errors = [],
    answers = [];
  let content;
  const client = makeClient(
    async () => Response.json({ choices: [{ message: { content } }] }),
    errors,
  );
  client.done = (answer) => answers.push(answer);
  client.tr = (text) => translate("zh-Hans", text);
  for (content of [
    "For example, " + steps,
    "```json\n" + steps + "\n```",
    '{"steps":[{"action":"mix"}]}',
    '{"steps":[{"action":"click"}],"description":"example"}',
    '{"steps":[',
  ]) {
    await client.ask("Explain this snippet");
    assert.equal(answers.at(-1), content);
  }
  content = steps;
  await client.ask("What did I just ask?");
  assert.equal(answers.at(-1), content);
  await client.ask("Click the sample button");
  assert.match(answers.at(-1), /工具调用/);
  assert.deepEqual(errors, []);
});

test("request failures use fixed messages without the key or upstream text", async () => {
  const { OpenRouter } = require("../app/openrouter");
  const { Vercel } = require("../app/vercel");
  const { DeepSeek } = require("../app/deepseek");
  const options = (errors, tr) => ({
    model: "vision/model",
    preferences: "",
    tr,
    arm() {},
    cancel() {},
    status() {},
    frame: async () => "data:image/jpeg;base64,AA==",
    act: assert.fail,
    done: assert.fail,
    error: (message) => errors.push(message),
  });

  // The real fetch rejects this header before connecting and quotes it.
  const key = "sk-or-v1-sample\nsecret";
  const errors = [];
  await new OpenRouter(key, options(errors)).ask("What is on screen?");
  assert.deepEqual(errors, [
    "OpenRouter request failed. Check your network and API key.",
  ]);

  const failed = (code) =>
    Object.assign(TypeError("fetch failed"), {
      cause: Object.assign(Error("connect " + code + " " + key), { code }),
    });
  for (const [Client, label] of [
    [Vercel, "Vercel AI Gateway"],
    [DeepSeek, "DeepSeek"],
  ]) {
    for (const [error, message] of [
      [
        failed("ENOTFOUND"),
        "Couldn’t find {provider}. Check your network and DNS.",
      ],
      [
        failed("ECONNREFUSED"),
        "{provider} refused the connection. Check your network or proxy.",
      ],
      [
        failed("UND_ERR_CONNECT_TIMEOUT"),
        "Couldn’t reach {provider}. Check your network or proxy.",
      ],
      [
        failed("CERT_HAS_EXPIRED"),
        "Couldn’t verify {provider}’s certificate. Check your clock or network.",
      ],
      [
        failed("UNKNOWN"),
        "{provider} request failed. Check your network and API key.",
      ],
      [
        new DOMException(
          "The operation was aborted due to timeout",
          "TimeoutError",
        ),
        "{provider} timed out. Try again.",
      ],
    ]) {
      for (const locale of ["en", "ko", "zh-Hans"]) {
        const tr = (text, values) => translate(locale, text, values);
        const errors = [];
        await new Client("sample", options(errors, tr), async () =>
          Promise.reject(error),
        ).ask("What is on screen?");
        const expected = translate(locale, message, { provider: label });
        assert.deepEqual(errors, [expected]);
        assert.ok(expected.includes(label));
        if (locale !== "en") assert.notEqual(expected, message);
      }
    }
  }
});

test("an interrupted gateway stream reports an incomplete reply and discards the draft", async () => {
  const message = "{provider} stopped mid-reply. Check your connection.";
  const values = { provider: "Custom gateway" };
  for (const abrupt of [true, false]) {
    for (const locale of ["en", "ko", "zh-Hans", "zh-Hant"]) {
      const errors = [];
      let stream, preview;
      const body = new ReadableStream({
        start(controller) {
          stream = controller;
        },
      });
      const response = new Response(body, {
        headers: { "content-type": "text/event-stream" },
      });
      const client = makeClient(async () => response, errors);
      client.tr = (text, data) => translate(locale, text, data);
      client.status = (text) => (preview = text);
      const turn = client.ask("Describe this page");
      stream.enqueue(
        Buffer.from('data: {"choices":[{"delta":{"content":"Draft"}}]}\n\n'),
      );
      await new Promise(setImmediate);
      assert.equal(preview, "Draft");
      if (abrupt) stream.error(new TypeError("terminated"));
      else stream.close();
      await turn;

      const expected = translate(locale, message, values);
      assert.deepEqual(errors, [expected]);
      assert.ok(expected.includes(values.provider));
      if (locale !== "en")
        assert.notEqual(expected, translate("en", message, values));
      assert.equal(response.body.locked, false);
      assert.deepEqual(client.history, []);
    }
  }
});

test("a stream that outlasts the request deadline reports a timeout", async () => {
  const errors = [];
  const client = makeClient(async () => {
    // The request signal aborts the body read with this reason.
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(": waiting\n\n"));
      },
      pull(controller) {
        controller.error(
          new DOMException(
            "The operation was aborted due to timeout",
            "TimeoutError",
          ),
        );
      },
    });
    return new Response(body, {
      headers: { "content-type": "text/event-stream" },
    });
  }, errors);
  client.tr = (text, values) => translate("zh-Hans", text, values);
  await client.ask("What is on screen?");
  assert.deepEqual(errors, ["Custom gateway 响应超时。请重试。"]);
});

test("a local pause leaves a chat completion gateway usable on the next request", async () => {
  const { guardInput, InputPause } = require("../app/input-guard");
  let count = 0;
  const errors = [],
    answers = [];
  const client = makeClient(
    async () =>
      ++count === 1
        ? toolResponse(
            JSON.stringify({ steps: [{ action: "type", text: "sample" }] }),
            "tool_calls",
          )
        : Response.json({
            choices: [
              { finish_reason: "stop", message: { content: "Ready." } },
            ],
          }),
    errors,
  );
  client.act = () =>
    guardInput(
      new AbortController().signal,
      () => {
        throw new InputPause("keyboard");
      },
      () => client.interrupt(),
    );
  client.done = (t) => answers.push(t);
  await client.ask("first");
  assert.equal(count, 1);
  await client.ask("new request");
  assert.deepEqual(errors, []);
  assert.deepEqual(answers, ["Ready."]);
  client.close();
});

test("a late catalog applies at the next inference, not to the tool call already received", async () => {
  const gate = Promise.withResolvers();
  const nativeCatalog = require("../app/driver-tools").catalog(
    { available: true, connect: () => gate.promise },
    false,
    1,
  );
  const seen = [],
    errors = [];
  const client = makeClient(async (_, req) => {
    seen.push(JSON.parse(req.body).tools.map((t) => t.function.name));
    if (seen.length === 1)
      return toolResponse(
        JSON.stringify({ steps: [{ action: "wait" }] }),
        "tool_calls",
      );
    return Response.json({
      choices: [
        {
          finish_reason: "stop",
          message: { role: "assistant", content: "Ready" },
        },
      ],
    });
  }, errors);
  client.nativeCatalog = nativeCatalog;
  client.act = async () => {
    gate.resolve(
      new Map([["list_windows", { inputSchema: { properties: {} } }]]),
    );
    await nativeCatalog.ready;
  };
  client.done = () => {};
  await new Promise((resolve) => setTimeout(resolve, 10));
  await client.ask("Check the screen");
  assert.deepEqual(errors, []);
  assert.deepEqual(seen, [
    ["desktop", "narrate", "annotate"],
    ["desktop", "narrate", "annotate", "list_windows"],
  ]);
});

for (const provider of [
  "openrouter",
  "vercel",
  "trustedrouter",
  "custom",
  "deepseek",
]) {
  test(
    provider +
      " reports parallel calls against a stale frame and verifies a fresh plan",
    async () => {
      const { createAgent } = require("../app/agent");
      let calls = 0;
      const done = [],
        acted = [];
      const bot = createAgent(
        "test",
        {},
        {
          provider,
          baseUrl: "http://127.0.0.1:8081/v1",
          model: "fixture",
          preferences: "",
          arm() {},
          cancel() {},
          status() {},
          error: assert.fail,
          frame: async () => "screen" + calls,
          act: async (steps) => {
            acted.push(steps);
            return "Applied";
          },
          done: (t) => done.push(t),
        },
      );
      const call = (id, x) => ({
        id,
        type: "function",
        function: {
          name: "desktop",
          arguments: JSON.stringify({
            steps: [{ action: "click", x, y: 500 }],
          }),
        },
      });
      bot.request = async (_, options) => {
        const { messages } = JSON.parse(options.body);
        const reply = (message) =>
          Response.json({
            choices: [{ message: { role: "assistant", ...message } }],
          });
        if (++calls === 1)
          return reply({ tool_calls: [call("one", 100), call("two", 200)] });
        if (calls === 2) {
          assert.deepEqual(
            messages.slice(-3, -1).map((m) => m.tool_call_id),
            ["one", "two"],
          );
          assert.match(messages.at(-2).content, /Not executed/);
          assert.equal(messages.at(-1).content.at(-1).image_url.url, "screen1");
          return reply({ tool_calls: [call("new", 300)] });
        }
        return reply({ content: "Finished." });
      };
      await bot.ask("Choose the two buttons");
      assert.deepEqual(
        acted.map((steps) => steps[0].x),
        [100, 300],
      );
      assert.deepEqual(done, ["Finished."]);
    },
  );
}
test("a malformed second gateway call prevents the first from executing", async () => {
  const errors = [];
  const bot = makeClient(
    async () =>
      Response.json({
        choices: [
          {
            message: {
              tool_calls: ["one", "two"].map((id, i) => ({
                id,
                type: "function",
                function: {
                  name: "desktop",
                  arguments: i
                    ? "{"
                    : JSON.stringify({
                        steps: [{ action: "click", x: 2, y: 3 }],
                      }),
                },
              })),
            },
          },
        ],
      }),
    errors,
  );
  let count = 0;
  bot.act = async () => count++;
  await bot.ask("Review the window");
  assert.equal(count, 0);
  assert.match(errors[0], /Invalid tool arguments/);
});
test("an invalid plan goes back to the model, and nothing runs", async () => {
  const { createAgent } = require("../app/agent");
  let calls = 0;
  const done = [],
    acted = [];
  const bot = createAgent(
    "test",
    {},
    {
      provider: "deepseek",
      model: "fixture",
      preferences: "",
      arm() {},
      cancel() {},
      status() {},
      error: assert.fail,
      frame: async () => "screen" + calls,
      act: async (steps) => {
        acted.push(steps);
        return "Applied";
      },
      done: (t) => done.push(t),
    },
  );
  const call = (id, steps) => ({
    id,
    type: "function",
    function: { name: "desktop", arguments: JSON.stringify({ steps }) },
  });
  // A native tool mixed with another step, as DeepSeek sent on 19 Dec 2026.
  const mixed = [
    { action: "cua", text: JSON.stringify({ tool: "list_windows" }) },
    { action: "click", x: 1, y: 1 },
  ];
  bot.request = async (_, options) => {
    const { messages } = JSON.parse(options.body);
    const reply = (message) =>
      Response.json({
        choices: [{ message: { role: "assistant", ...message } }],
      });
    calls++;
    if (calls <= 2) {
      if (calls === 2)
        assert.match(
          messages.at(-2).content,
          /Rejected, nothing ran: Use one native tool/,
        );
      return reply({ tool_calls: [call("bad" + calls, mixed)] });
    }
    if (calls === 3)
      return reply({
        tool_calls: [call("good", [{ action: "click", x: 5, y: 5 }])],
      });
    return reply({ content: "Finished." });
  };
  await bot.ask("Open the clock");
  assert.deepEqual(
    acted.map((s) => s[0].x),
    [5],
  );
  assert.deepEqual(done, ["Finished."]);
  // A third invalid plan in one request stops the task.
  calls = 0;
  const errors = [];
  bot.error = (m) => errors.push(m);
  bot.request = async () =>
    Response.json({
      choices: [
        {
          message: {
            role: "assistant",
            tool_calls: [call("x" + ++calls, mixed)],
          },
        },
      ],
    });
  await bot.ask("Open the clock");
  assert.equal(calls, 3);
  assert.match(errors.join(), /one native tool/);
});

test("reads don't count toward the step limit; actions still stop at 20", async () => {
  const { createAgent } = require("../app/agent");
  const run = async (plan) => {
    let calls = 0;
    const done = [],
      errors = [],
      acted = [];
    const bot = createAgent(
      "test",
      {},
      {
        provider: "deepseek",
        model: "fixture",
        preferences: "",
        arm() {},
        cancel() {},
        status() {},
        error: (m) => errors.push(m),
        frame: async () => "screen" + calls,
        act: async (steps) => {
          acted.push(steps[0].action);
          return "Applied";
        },
        done: (t) => done.push(t),
      },
    );
    bot.request = async () => {
      const steps = plan(calls++);
      const message = steps
        ? {
            tool_calls: [
              {
                id: "c" + calls,
                type: "function",
                function: {
                  name: "desktop",
                  arguments: JSON.stringify({ steps }),
                },
              },
            ],
          }
        : { content: "Finished." };
      return Response.json({
        choices: [{ message: { role: "assistant", ...message } }],
      });
    };
    await bot.ask("Do the task");
    return { done, errors, acted };
  };
  const read = [
    { action: "cua", text: JSON.stringify({ tool: "list_windows" }) },
  ];
  const click = [{ action: "click", x: 5, y: 5 }];
  // 25 reads, then one click, then the answer.
  const looked = await run((n) => (n < 25 ? read : n === 25 ? click : null));
  assert.deepEqual(looked.errors, []);
  assert.deepEqual(looked.done, ["Finished."]);
  assert.equal(looked.acted.length, 26);
  // Clicks forever stop after 20.
  const clicked = await run(() => click);
  assert.equal(clicked.acted.length, 20);
  assert.match(clicked.errors[0], /Step limit/);
  // Reads forever stop after 40 requests.
  const stuck = await run(() => read);
  assert.equal(stuck.acted.length, 40);
  assert.match(stuck.errors[0], /Step limit/);
});

test("a custom gateway streams, says what is written, and falls back once", async () => {
  const chunk = (delta, finish_reason = null) =>
    "data: " +
    JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] }) +
    "\n\n";
  const sse = (text) =>
    new Response(text, { headers: { "content-type": "text/event-stream" } });
  const whole = () =>
    Response.json({ choices: [{ message: { content: "Whole reply" } }] });
  const run = async (first) => {
    const asked = [],
      said = [],
      errors = [];
    const client = makeClient(async (url, { body }) => {
      asked.push(JSON.parse(body).stream === true);
      return asked.length === 1 ? first() : whole();
    }, errors);
    client.writing = (tool) => said.push(tool);
    client.act = async () => "Drawn.";
    client.done = (answer) => said.push(answer);
    await client.ask("Look at this and answer");
    await client.ask("And again");
    return { asked, said, errors };
  };
  // Refused, or streamed in a way Scend can't read: a whole reply instead,
  // and no more tries after that worked.
  for (const first of [
    () => new Response("no", { status: 400 }),
    () => sse(chunk({ content: "Hi" }, "tool_calls")),
  ])
    assert.deepEqual(await run(first), {
      asked: [true, false, false],
      said: ["Whole reply", "Whole reply"],
      errors: [],
    });
  // A wrong key is not a reason to ask again.
  const refused = await run(() => new Response("no", { status: 401 }));
  assert.deepEqual(refused.asked, [true]);
  assert.equal(refused.errors.length, 1);
});

test("a reply has time while it keeps arriving, and its second try starts afresh", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const settle = async () => {
    for (let i = 0; i < 20; i++) await new Promise(setImmediate);
  };
  const line = (delta, finish_reason = null) =>
    new TextEncoder().encode(
      "data: " +
        JSON.stringify({ choices: [{ delta, finish_reason }] }) +
        "\n\n",
    );
  const start = () => {
    const errors = [],
      answers = [],
      streams = [];
    const client = makeClient(async (url, { signal }) => {
      if (streams.length === 1 && client.second) return client.second(signal);
      let body;
      const stream = new ReadableStream({ start: (c) => (body = c) });
      signal.addEventListener("abort", () => body.error(signal.reason));
      streams.push(body);
      return new Response(stream, {
        headers: { "content-type": "text/event-stream" },
      });
    }, errors);
    client.done = (answer) => answers.push(answer);
    return { client, errors, answers, streams };
  };
  // Four minutes of steady writing.
  const long = start();
  const asked = long.client.ask("Describe this");
  await settle();
  for (let i = 0; i < 8; i++) {
    long.streams[0].enqueue(line({ content: "a" }));
    await settle();
    t.mock.timers.tick(30000);
  }
  long.streams[0].enqueue(line({ content: "b" }, "stop"));
  await settle();
  t.mock.timers.tick(300); // no token counts follow
  await asked;
  assert.deepEqual(long.errors, []);
  assert.deepEqual(long.answers, ["aaaaaaaab"]);
  // A minute of silence.
  const quiet = start();
  const waiting = quiet.client.ask("Describe this");
  await settle();
  quiet.streams[0].enqueue(line({ content: "a" }));
  await settle();
  t.mock.timers.tick(60000);
  await waiting;
  assert.deepEqual(quiet.errors, ["Custom gateway timed out. Try again."]);
  // Unreadable after 80 s, then a whole reply that takes 80 s more.
  const again = start();
  again.client.second = (signal) =>
    new Promise((resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason));
      setTimeout(
        () =>
          resolve(
            Response.json({ choices: [{ message: { content: "Whole" } }] }),
          ),
        80000,
      );
    });
  const both = again.client.ask("Describe this");
  await settle();
  t.mock.timers.tick(40000);
  again.streams[0].enqueue(line({ content: "a" }));
  await settle();
  t.mock.timers.tick(40000);
  again.streams[0].enqueue(line({ content: "b" }, "tool_calls"));
  await settle();
  t.mock.timers.tick(80000);
  await both;
  assert.deepEqual(again.errors, []);
  assert.deepEqual(again.answers, ["Whole"]);
});

test("a reply cut off at the length limit says so and isn't asked for twice", async () => {
  let calls = 0;
  const errors = [];
  const client = makeClient(async () => {
    calls++;
    return new Response(
      "data: " +
        JSON.stringify({
          choices: [{ delta: { content: "Half" }, finish_reason: "length" }],
        }) +
        "\n\n",
      { headers: { "content-type": "text/event-stream" } },
    );
  }, errors);
  await client.ask("Describe this");
  assert.equal(calls, 1);
  assert.deepEqual(errors, [
    "Custom gateway reached its reply limit. Try a smaller request.",
  ]);
});

test("a streamed Fireworks reply keeps every call, its token counts and its times", async () => {
  const http = require("node:http");
  const timing = require("../app/step-timing");
  const call = (index, y) => ({
    index,
    id: "call-" + index,
    type: "function",
    function: {
      name: "desktop",
      arguments: JSON.stringify({ steps: [{ action: "scroll", dy: y }] }),
    },
  });
  const usage = {
    prompt_tokens: 900,
    completion_tokens: 40,
    prompt_tokens_details: { cached_tokens: 768 },
  };
  const choice = (delta, finish_reason = null) => ({
    choices: [{ index: 0, delta, finish_reason }],
  });
  // Its guide puts the counts in the last chunk, its reference in one after.
  for (const after of [false, true]) {
    let asked = 0;
    const server = http.createServer(async (request, response) => {
      for await (const _ of request);
      const send = (data) =>
        response.write("data: " + JSON.stringify(data) + "\n\n");
      const pause = () => new Promise((r) => setTimeout(r, 30));
      response.writeHead(200, { "Content-Type": "text/event-stream" });
      const last = asked++ > 0;
      send(choice({ role: "assistant", reasoning_content: "Two scrolls." }));
      await pause();
      if (last) send(choice({ content: "Did you want more?" }));
      else {
        send(choice({ tool_calls: [call(0, 200)] }));
        send(choice({ tool_calls: [call(1, 300)] }));
      }
      await pause();
      const end = choice({}, last ? "stop" : "tool_calls");
      send(after ? end : { ...end, usage });
      if (after) {
        await pause();
        send({ choices: [], usage });
      }
      response.end("data: [DONE]\n\n");
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const lines = [],
      errors = [],
      acted = [],
      named = [];
    const { file, write } = timing;
    Object.assign(timing, { file: "x", write: (_, l) => lines.push(l) });
    try {
      const client = makeClient(fetch, errors);
      client.endpoint = `http://127.0.0.1:${server.address().port}/v1/chat/completions`;
      client.act = async (steps) => {
        acted.push(...steps.map((s) => s.dy));
        return "Scrolled.";
      };
      client.writing = (tool) => named.push(tool);
      client.needsScreen = () => false;
      client.done = () => {};
      await client.ask("Scroll down twice");
    } finally {
      timing.end();
      Object.assign(timing, { file, write });
      server.closeAllConnections();
      server.close();
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(acted, [200, 300]);
    assert.deepEqual(named, ["desktop", "desktop"]);
    const steps = lines.map((l) => JSON.parse(l));
    assert.equal(steps.length, 2);
    for (const step of steps) {
      assert.deepEqual(step.tokens, { in: 900, cached: 768, out: 40 });
      assert(step.phases.response >= 50);
      assert(step.phases.request >= 0);
    }
  }
});

test("a chosen reasoning level goes with every step, but not with the review", async () => {
  const { CustomGateway } = require("../app/vercel");
  const { RouterText } = require("../app/openrouter");
  for (const [Provider, reasoning, field] of [
    [CustomGateway, undefined, {}],
    [CustomGateway, "none", { reasoning_effort: "none" }],
    [RouterText, "high", { reasoning: { effort: "high" } }],
  ]) {
    const sent = [];
    const script = [
      { name: "plan", arguments: '{"conditions":["Clicked"]}' },
      {
        name: "desktop",
        arguments: '{"steps":[{"action":"click","x":500,"y":500}]}',
      },
    ];
    const client = new Provider(
      "k",
      {
        baseUrl: "http://127.0.0.1:8081/v1",
        model: "m",
        preferences: "",
        reasoning,
        persist: { store: null, takeResume: () => null },
        arm() {},
        cancel() {},
        status() {},
        frame: async () => "data:image/jpeg;base64,AA==",
        act: async () => "Applied",
        done() {},
        error: assert.fail,
      },
      async (_, options) => {
        const body = JSON.parse(options.body);
        sent.push(body);
        const next = body.tools && script.shift();
        const message = next
          ? {
              role: "assistant",
              tool_calls: [
                { id: "c" + sent.length, type: "function", function: next },
              ],
            }
          : {
              role: "assistant",
              content: body.tools
                ? "Clicked."
                : '{"verdicts":[{"met":true,"evidence":"seen"}]}',
            };
        return Response.json({ choices: [{ message }] });
      },
    );
    await client.ask("Click the button");
    client.close();
    const level = ({ reasoning, reasoning_effort }) =>
      JSON.parse(JSON.stringify({ reasoning, reasoning_effort }));
    const steps = sent.filter((b) => b.tools),
      reviews = sent.filter((b) => !b.tools);
    assert.ok(steps.length >= 2);
    assert.equal(reviews.length, 1);
    for (const body of steps) assert.deepEqual(level(body), field);
    assert.deepEqual(level(reviews[0]), {});
  }
});

test("a gateway that refuses the reasoning level says which setting to change", async () => {
  const { CustomGateway } = require("../app/vercel");
  const errors = [];
  const client = new CustomGateway(
    "k",
    {
      baseUrl: "http://127.0.0.1:8081/v1",
      model: "m",
      preferences: "",
      reasoning: "low",
      arm() {},
      cancel() {},
      status() {},
      frame: async () => "data:image/jpeg;base64,AA==",
      act: assert.fail,
      done: assert.fail,
      error: (e) => errors.push(e),
    },
    async () => new Response("{}", { status: 400 }),
  );
  await client.ask("hello");
  assert.match(errors[0], /Set Reasoning to Automatic/);
});
