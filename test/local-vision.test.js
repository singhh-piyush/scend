const test = require("node:test");
const assert = require("node:assert/strict");
const LocalVision = require("../app/local-vision");

// A fake Ollama: /api/show reports a local vision model, /api/chat replies
// in order from the list.
function client(replies) {
  const acted = [],
    errors = [],
    done = [];
  let n = 0;
  const request = async (url) => {
    if (url.endsWith("/api/show"))
      return Response.json({ capabilities: ["vision", "completion"] });
    return Response.json({
      done: true,
      done_reason: "stop",
      message: { role: "assistant", content: JSON.stringify(replies[n++]) },
    });
  };
  const lv = new LocalVision(
    null,
    {
      provider: "ollama",
      model: "qwen3-vl:4b-instruct",
      preferences: "",
      arm() {},
      cancel() {},
      status() {},
      frame: async () => "data:image/jpeg;base64,AA==",
      act: async (steps) => {
        acted.push(steps);
        return "Applied";
      },
      done: (t) => done.push(t),
      error: (e) => errors.push(e),
    },
    request,
  );
  return { lv, acted, errors, done };
}

test("a plan that types the same text twice in a row goes back unrun", async () => {
  const type = { action: "type", text: "Hello from Scend" };
  const { lv, acted, errors, done } = client([
    { answer: "", steps: [type, type, type] },
    { answer: "", steps: [type] },
    { answer: "Typed it.", steps: [] },
  ]);
  await lv.ask("Type Hello from Scend in the open note");
  assert.deepEqual(errors, []);
  assert.equal(acted.length, 1);
  assert.deepEqual(
    acted[0].map((s) => s.action),
    ["type"],
  );
  assert.deepEqual(done, ["Typed it."]);
});

test("the same text with other steps between still runs", async () => {
  const type = { action: "type", text: "secret" };
  const { lv, acted, errors } = client([
    { answer: "", steps: [type, { action: "press", text: "tab" }, type] },
    { answer: "Done.", steps: [] },
  ]);
  await lv.ask("Fill both fields with secret");
  assert.deepEqual(errors, []);
  assert.equal(acted.length, 1);
  assert.equal(acted[0].length, 3);
});
