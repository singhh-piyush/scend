// Which screen Scend works on. The model sees one screen at a time, at full
// sharpness, and its positions are thousandths of that screen. With more than
// one, Scend goes to the screen where a window comes to the front, and the
// model can ask for another one (the "screen" action). Windows only.

// The main screen first, then the others from left to right. Their place in
// this list is their number, for the person and for the model.
function ordered(displays, main) {
  return [...displays].sort(
    (a, b) =>
      (b.id === main) - (a.id === main) ||
      a.bounds.x - b.bounds.x ||
      a.bounds.y - b.bounds.y,
  );
}
// The saved choice: "all", "main" or the id of one display.
const validChoice = (value) =>
  value === "all" ||
  value === "main" ||
  (typeof value === "string" && /^-?\d{1,20}$/.test(value));
// The screens a choice allows. A screen that is gone leaves the main one:
// never one the person didn't pick.
function allowed(list, choice = "all") {
  if (choice === "all") return list;
  const one = list.find((d) => String(d.id) === choice);
  return one || list.length ? [one ?? list[0]] : [];
}

// The display a window is on, or null when it spans two or more, as the
// desktop itself does.
function holds(displays, rect) {
  if (!rect) return null;
  const share = ({ bounds: b }) => {
    const w =
      Math.min(rect.x + rect.width, b.x + b.width) - Math.max(rect.x, b.x);
    const h =
      Math.min(rect.y + rect.height, b.y + b.height) - Math.max(rect.y, b.y);
    return w > 0 && h > 0 ? { area: w * h, all: b.width * b.height } : null;
  };
  let best = null,
    most = 0,
    full = 0;
  for (const display of displays) {
    const part = share(display);
    if (!part) continue;
    if (part.area >= part.all * 0.9) full++;
    if (part.area > most) [best, most] = [display, part.area];
  }
  return full > 1 ? null : best;
}

class Screens {
  constructor({ displays, main, choice, front, changed }) {
    Object.assign(this, { displays, main, choice, front, changed });
    this.id = null;
    this.seen = null; // the window and screen it last went to
  }
  list() {
    return ordered(this.displays(), this.main());
  }
  allowed() {
    return allowed(this.list(), this.choice());
  }
  // The screen Scend works on now. One that is gone or not allowed any more
  // leaves the first that is.
  now() {
    const list = this.allowed();
    return list.find((d) => d.id === this.id) ?? list[0] ?? null;
  }
  // The person's choice as it holds now: a screen that is gone counts as the
  // main one, and so does the main one picked by its id.
  chosen() {
    if (this.choice() === "all") return "all";
    const [one] = this.allowed();
    return !one || one.id === this.main() ? "main" : String(one.id);
  }
  several() {
    return this.allowed().length > 1;
  }
  go(display) {
    const before = this.now()?.id;
    this.id = display.id;
    if (before === display.id) return false;
    this.changed();
    return true;
  }
  // The window in front, and the screen it is on.
  place() {
    const win = this.front();
    const display = win && holds(this.list(), win.rect);
    return display && { key: win.id + ":" + display.id, display };
  }
  // Goes where a window came to the front, or where the one in front went.
  // It stays where it is while nothing changed there, so a look at another
  // screen lasts. Returns whether it moved.
  follow() {
    if (!this.several()) return false;
    const place = this.place();
    if (!place || place.key === this.seen) return false;
    this.seen = place.key;
    return this.allowed().some((d) => d.id === place.display.id)
      ? this.go(place.display)
      : false;
  }
  // A new task starts at the window in front.
  begin() {
    this.seen = null;
  }
  // The model asks for a screen by number. Null when there is none.
  pick(number) {
    const display = this.list()[number - 1];
    if (!display || !this.allowed().some((d) => d.id === display.id))
      return null;
    this.seen = this.place()?.key ?? this.seen;
    this.go(display);
    return display;
  }
  // Keys go to the window in front, whatever the model looks at. Goes to that
  // window's screen. Returns whether it had to.
  toFront() {
    if (!this.several()) return false;
    const place = this.place();
    if (!place || !this.allowed().some((d) => d.id === place.display.id))
      return false;
    this.seen = place.key;
    return this.go(place.display);
  }
  number(id = this.now()?.id) {
    return 1 + this.list().findIndex((d) => d.id === id);
  }
  // For the model, with each screenshot. `apps` gives the names of the apps
  // that show on a screen.
  note(apps = () => []) {
    if (!this.several()) return "";
    const list = this.list(),
      now = this.now();
    const others = list
      .filter((d) => d.id !== now.id)
      .map((d) => {
        const names = apps(d).map((name) => JSON.stringify(name));
        return (
          `screen ${this.number(d.id)}` +
          (d.id === list[0].id ? " (main)" : "") +
          (names.length ? " shows " + names.join(", ") : "")
        );
      });
    return (
      `The user has ${list.length} screens. This image is screen ${this.number()}` +
      (now.id === list[0].id ? " (main)" : "") +
      ` only, and all positions are on it. Not in the image: ${others.join("; ")}. To see or use another one, call desktop with action screen and its number in screen, as the last step.`
    );
  }
}

module.exports = { Screens, ordered, allowed, holds, validChoice };
