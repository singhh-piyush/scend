// Exactly one operation can access the active snapshot. A timeout invalidates
// subsequent targeting. Never replay input if the outcome is uncertain.
class Access {
  constructor(adapter, limit) {
    this.adapter = adapter;
    this.limit = limit;
  }
  close() {
    this.pending?.abort();
    this.adapter?.close?.();
  }
  async run(method, target = {}) {
    if (!this.adapter || (this.pending && method !== "snapshot")) return null;
    this.pending?.abort();
    const controller = (this.pending = new AbortController());
    const { signal } = controller;
    const timer = setTimeout(
      () => controller.abort(),
      this.limit ?? (method === "snapshot" ? 310 : 520),
    );
    try {
      const result = await this.adapter[method]({ ...target, signal });
      return signal.aborted ? null : result;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      if (this.pending === controller) this.pending = null;
    }
  }
}

function platformAccess() {
  switch (process.platform) {
    case "win32":
      return new Access(require("./windows"), 3150);
    case "linux":
      return new Access(require("./linux"), 900);
    default:
      return new Access(null);
  }
}
module.exports = { Access, platformAccess };
