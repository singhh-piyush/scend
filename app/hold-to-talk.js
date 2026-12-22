// One shortcut, two uses: a short press does what it always did, and holding
// it talks. Windows only reports that the shortcut went down, so this watches
// the key until it is let go.
class HoldToTalk {
  // down(): whether the key is still held. tap, start and end are called once.
  constructor({ down, tap, start, end, after = 250 }) {
    Object.assign(this, { down, tap, start, end, after });
  }
  // Windows can repeat a held shortcut. Only the first press counts.
  press() {
    if (this.timer) return;
    const since = performance.now();
    let talking = false;
    this.timer = setInterval(() => {
      if (this.down()) {
        if (talking || performance.now() - since < this.after) return;
        talking = true;
        return this.start();
      }
      this.close();
      if (talking) this.end();
      else this.tap();
    }, 20);
  }
  close() {
    clearInterval(this.timer);
    this.timer = null;
  }
}
module.exports = { HoldToTalk };
