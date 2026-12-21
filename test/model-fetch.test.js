const test = require("node:test");
const assert = require("node:assert/strict");
const { modelFetch, networkError } = require("../app/model-fetch");
const { requestModel } = require("../app/live-recovery");

test("model requests never carry cookies and keep their options", async () => {
  let seen;
  const signal = new AbortController().signal;
  const request = modelFetch({
    fetch: async (url, options) => ((seen = { url, options }), "response"),
  });
  const reply = await request("https://example.test/v1/chat/completions", {
    method: "POST",
    body: "{}",
    signal,
  });
  assert.equal(reply, "response");
  assert.equal(seen.options.credentials, "omit");
  assert.equal(seen.options.method, "POST");
  assert.equal(seen.options.signal, signal);
});

test("Chromium network errors keep the Node codes for retry and messages", () => {
  const code = (message) => networkError(Error(message)).cause?.code;
  assert.equal(code("net::ERR_NAME_NOT_RESOLVED"), "ENOTFOUND");
  assert.equal(code("net::ERR_CONNECTION_REFUSED"), "ECONNREFUSED");
  assert.equal(code("net::ERR_CERT_AUTHORITY_INVALID"), "CERT_UNTRUSTED");
  assert.equal(code("net::ERR_SOMETHING_NEW"), "ERR_SOMETHING_NEW");
  const timeout = new DOMException("timed out", "TimeoutError");
  assert.equal(networkError(timeout), timeout);
});

test("a refused connection is retried once, like before", async () => {
  let calls = 0;
  const request = modelFetch({
    fetch: async () => {
      if (++calls === 1) throw Error("net::ERR_CONNECTION_REFUSED");
      return "ok";
    },
  });
  const signal = new AbortController().signal;
  assert.equal(await requestModel(request, "https://x.test", { signal }), "ok");
  assert.equal(calls, 2);
});
