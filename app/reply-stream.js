// Providers supply the accumulated text. Paint the first fragment immediately,
// retain only the latest preview in each interval and never delay a final result.
function replyStream(send) {
  let timer, pending;
  function flush() {
    timer = undefined;
    if (pending === undefined) return;
    const text = pending;
    pending = undefined;
    preview(text);
  }
  function preview(text) {
    if (timer !== undefined) {
      pending = text;
      return;
    }
    timer = setTimeout(flush, 40);
    send("previewReply", text);
  }
  function cancel() {
    clearTimeout(timer);
    timer = pending = undefined;
  }
  function status(text) {
    cancel();
    send("status", text);
  }
  return { preview, status, cancel };
}
module.exports = replyStream;
