// One of Phonon's helper threads (phonon-worker.js). The package's helper is
// written for a browser's Web Worker, so this gives it the few names it uses.
const { parentPort, workerData } = require("node:worker_threads");
globalThis.self = globalThis;
globalThis.postMessage = (message) => parentPort.postMessage(message);
globalThis.addEventListener = (_, fn) =>
  parentPort.on("message", (data) => fn({ data }));
globalThis.removeEventListener = () => {};
import(workerData);
