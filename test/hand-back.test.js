const test = require("node:test");
const assert = require("node:assert/strict");
const { HandBack } = require("../app/hand-back");

const BAR = 1n,
  CHROME = 2n,
  WORD = 3n,
  DESKTOP = 4n;
function setup({ front = CHROME, next = WORD } = {}) {
  const state = {
    front,
    next,
    now: 10000,
    last: CHROME,
    closed: new Set(),
    typing: false,
    held: false,
    refuses: false,
    focused: [],
  };
  const hand = new HandBack({
    driver: {
      active: () => state.front,
      gone: (id) => state.closed.has(id),
      typing: () => state.typing,
      mouseDown: () => state.held,
      nextWindow: () => state.next,
      focus(id) {
        state.focused.push(id);
        if (!state.refuses) state.front = id;
      },
    },
    scend: (id) => id === BAR,
    last: () => state.last,
    now: () => state.now,
  });
  hand.look();
  return { state, hand };
}

test("closing the window in front hands the focus to the next app, not to Scend", () => {
  const { state, hand } = setup();
  hand.sent();
  state.now += 5000; // the app took its time to close
  state.closed.add(CHROME);
  state.front = BAR;
  assert.equal(hand.give(), true);
  assert.equal(state.front, WORD);
  assert.equal(hand.look(), null);
});

test("with no window left, the desktop comes to the front", () => {
  const { state, hand } = setup({ next: DESKTOP });
  state.closed.add(CHROME);
  state.front = BAR;
  assert.equal(hand.give(), true);
  assert.equal(state.front, DESKTOP);
});

test("a window behind another one that Scend just closed counts too", () => {
  // The one in front before is still open, and was the last one seen.
  const { state, hand } = setup();
  hand.sent();
  state.now += 200;
  state.front = BAR;
  assert.equal(hand.give(), true);
});

test("a bar the person clicked or opened keeps the focus", () => {
  for (const input of [false, true]) {
    const { state, hand } = setup();
    if (input) hand.sent();
    hand.chosen();
    state.now += 100;
    state.front = BAR;
    assert.equal(hand.give(), false);
    // The app closing later doesn't take the bar away from them.
    state.closed.add(CHROME);
    state.now += 5000;
    assert.equal(hand.give(), false);
    assert.deepEqual(state.focused, []);
  }
});

test("opening the bar to send a request doesn't count during the task", () => {
  const { state, hand } = setup();
  hand.chosen();
  hand.submitted();
  state.now += 1000;
  hand.sent();
  state.closed.add(CHROME);
  state.front = BAR;
  assert.equal(hand.give(), true);
});

test("switching to Scend another way, with the app still open, keeps the focus", () => {
  const { state, hand } = setup();
  state.front = BAR;
  assert.equal(hand.give(), false);
  assert.deepEqual(state.focused, []);
});

test("a click on the bar after Windows put it in front makes it the person's", () => {
  const { state, hand } = setup();
  state.closed.add(CHROME);
  state.front = BAR;
  assert.equal(hand.look(), "windows");
  hand.chosen();
  assert.equal(hand.give(), false);
});

test("nothing moves while the person types or holds a button", () => {
  for (const busy of ["typing", "held"]) {
    const { state, hand } = setup();
    state.closed.add(CHROME);
    state.front = BAR;
    state[busy] = true;
    assert.equal(hand.give(), false);
    assert.deepEqual(state.focused, []);
    state[busy] = false;
    assert.equal(hand.give(), true);
  }
});

test("a built-in command never moves on to another app", () => {
  // The window it was for has closed, and the bar still has the focus.
  const { state, hand } = setup();
  state.closed.add(CHROME);
  state.front = BAR;
  assert.equal(hand.release({ held: true, builtIn: true }), false);
  assert.equal(state.front, BAR);
  assert.deepEqual(state.focused, []);
  // The model looks at the screen first, so its request can go on.
  assert.equal(hand.release({ held: true, builtIn: false }), true);
  assert.equal(state.front, WORD);
});

test("a request leaves the focus alone when its window is still there", () => {
  const { state, hand } = setup();
  assert.equal(hand.release({ target: CHROME, held: true }), false);
  assert.equal(hand.release({ held: false }), false);
  assert.deepEqual(state.focused, []);
});

test("a refused hand-over is reported, so the task still pauses", () => {
  const { state, hand } = setup();
  state.closed.add(CHROME);
  state.front = BAR;
  state.refuses = true;
  assert.equal(hand.give(), false);
  assert.equal(state.front, BAR);
});

test("Scend in front once more is judged again", () => {
  const { state, hand } = setup();
  hand.chosen();
  state.front = BAR;
  assert.equal(hand.look(), "person");
  state.front = state.last = WORD;
  assert.equal(hand.look(), null);
  state.now += 5000;
  state.closed.add(WORD);
  state.front = BAR;
  state.next = DESKTOP;
  assert.equal(hand.give(), true);
});
