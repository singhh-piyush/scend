// Runs window-free-capture.js in a process of its own (clean-shot.js). The
// Windows API behind it can leak or crash; here that never touches Scend.
const capture = require("./window-free-capture").create();
process.parentPort.on("message", ({ data: { id, rect, windows } }) => {
  process.parentPort.postMessage({
    id,
    image: capture?.grab(rect, windows.map(BigInt)) ?? null,
  });
});
