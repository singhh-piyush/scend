// Windows gives the focus to the next window in the stack when the one in
// front closes or is minimized. Scend's bar stays on top of every app, so it
// is often that window, and Home can be too. During a task that looks as if
// the person had switched to Scend, and the task would pause.
//
// This tells the two apart, and puts the next app in front when it was
// Windows. A Scend window the person chose keeps the focus.
const OWN_INPUT = 1500; // a window can take this long to close after a click
const CHOSEN = 2000; // from opening Scend to its window being in front
class HandBack {
  // `scend`: whether a handle is Scend's bar or Home. `last`: the window in
  // front before it.
  constructor({ driver, scend, last, now = () => performance.now() }) {
    Object.assign(this, { driver, scend, last, now });
    this.sentAt = this.chosenAt = -Infinity;
    // Who put Scend in front: null while it isn't, "windows" or "person".
    this.by = null;
  }
  // Scend sent an input of its own.
  sent() {
    this.sentAt = this.now();
  }
  // The person clicked on the bar or Home, or opened it.
  chosen() {
    this.chosenAt = this.now();
    if (this.by) this.by = "person";
  }
  // A request was sent from the bar. Opening it for that is over.
  submitted() {
    this.chosenAt = -Infinity;
    this.by = null;
  }
  // Called often, so the change is judged close to when it happened.
  look() {
    const front = this.driver.active();
    if (!front || !this.scend(front)) {
      // Nothing is in front for a moment while the focus moves.
      if (front) this.by = null;
      return this.by;
    }
    if (this.by) return this.by;
    const now = this.now(),
      last = this.last();
    if (now - this.chosenAt < CHOSEN) this.by = "person";
    else if (now - this.sentAt < OWN_INPUT || (last && this.driver.gone(last)))
      this.by = "windows";
    else this.by = "person";
    return this.by;
  }
  // Put the next app in front. False when the focus stays where it is.
  give() {
    if (this.look() !== "windows") return false;
    // The person is doing something right now. Leave it to them.
    if (this.driver.mouseDown() || this.driver.typing()) return false;
    return this.next();
  }
  // A request was sent, and the bar let go of the focus. If the window it was
  // for (`target`) is gone, the bar can still hold it (`held`). The model
  // looks at the screen first, so it can start at the next app. A built-in
  // command types or presses at once, so it must not land in another app.
  release({ target, held, builtIn }) {
    return !target && held && !builtIn && this.next();
  }
  // The next app, or the desktop when no app has a window left.
  next() {
    const target = this.driver.nextWindow();
    if (!target) return false;
    this.driver.focus(target);
    const front = this.driver.active();
    if (!front || this.scend(front)) return false;
    this.by = null;
    return true;
  }
}
module.exports = { HandBack };
