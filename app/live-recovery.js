const timing = require("./step-timing");

// Re-open a lost, idle voice connection once per minute. Never replay
// audio, a user message or a pending tool. A fresh session has no history.
function recoverIdle(client, code, reopen) {
  if (
    ![1006, 1012, 1013, "ECONNRESET", "EPIPE", "ETIMEDOUT"].includes(code) ||
    !client.streaming ||
    !client.ready ||
    client.closed ||
    client.turn ||
    client.pending ||
    client.executingTurn != null ||
    (client.speaking != null && client.speaking !== false) ||
    client.onset.blocks ||
    client.canReconnect?.() === false ||
    (client.recoveredAt != null &&
      performance.now() - client.recoveredAt < 60000)
  )
    return false;
  client.recoveredAt = performance.now();
  client.reconnecting = true;
  client.connectionStatus?.("Reconnecting…");
  reopen();
  return true;
}
function ready(client) {
  client.ready = true;
  if (!client.reconnecting) return;
  client.reconnecting = false;
  client.connectionStatus?.("Reconnected · New conversation");
}
// No connection was made.
const unsent = ["EAI_AGAIN", "ECONNREFUSED", "UND_ERR_CONNECT_TIMEOUT"];
// The connection dropped. A kept-open one the service has closed meanwhile
// fails like this at once, which a new connection solves.
const dropped = [
  "ECONNRESET",
  "EPIPE",
  "UND_ERR_SOCKET",
  "ERR_CONNECTION_RESET",
  "ERR_CONNECTION_CLOSED",
  "ERR_CONNECTION_ABORTED",
  "ERR_CONNECTION_FAILED",
  "ERR_EMPTY_RESPONSE",
  "ERR_SOCKET_NOT_CONNECTED",
  "ERR_HTTP2_PROTOCOL_ERROR",
  "ERR_HTTP2_PING_FAILED",
  "ERR_HTTP2_SERVER_REFUSED_STREAM",
  "ERR_QUIC_PROTOCOL_ERROR",
  "ERR_FAILED",
];
// Repeats a request that got no answer, once. A tool only ever runs after a
// whole reply, so nothing is done twice. A drop later than `quick` ms may cut
// off a reply that was being written, and is never repeated: nor is a request
// that was answered, even in part, or timed out.
async function requestModel(request, url, options, quick = 2000) {
  const { signal } = options;
  signal.throwIfAborted();
  const started = performance.now();
  try {
    return await request(url, options);
  } catch (error) {
    const code = error?.cause?.code;
    timing.note({ failed: String(code ?? error?.name).slice(0, 40) });
    if (
      !unsent.includes(code) &&
      !(dropped.includes(code) && performance.now() - started < quick)
    )
      throw error;
    await require("node:timers/promises").setTimeout(250, undefined, {
      signal,
    });
    signal.throwIfAborted();
    return request(url, options);
  }
}
module.exports = { recoverIdle, ready, requestModel };
