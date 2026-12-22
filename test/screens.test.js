const test = require("node:test");
const assert = require("node:assert/strict");
const { Screens, holds, validChoice } = require("../app/screens");
const { validate } = require("../app/commands");

// A 1920x1080 main screen with a laptop at 150% to its right.
const main = { id: 11, bounds: { x: 0, y: 0, width: 1920, height: 1080 } };
const laptop = { id: 22, bounds: { x: 1920, y: 0, width: 1280, height: 800 } };
const at = (display, id = 1) => ({
  id,
  rect: {
    x: display.bounds.x + 50,
    y: 50,
    width: 600,
    height: 400,
  },
});
function setup(choice = "all", displays = [laptop, main]) {
  const state = { choice, displays, front: at(main), changes: 0 };
  const screens = new Screens({
    displays: () => state.displays,
    main: () => main.id,
    choice: () => state.choice,
    front: () => state.front,
    changed: () => state.changes++,
  });
  return { screens, state };
}

test("the main screen is number 1 and where work starts", () => {
  const { screens } = setup();
  assert.deepEqual(
    screens.list().map((d) => d.id),
    [11, 22],
  );
  assert.equal(screens.now().id, 11);
  assert.equal(screens.number(22), 2);
});

test("Scend goes where a window comes to the front, once", () => {
  const { screens, state } = setup();
  assert.equal(screens.follow(), false);
  state.front = at(laptop, 2);
  assert.equal(screens.follow(), true);
  assert.equal(screens.now().id, 22);
  assert.equal(state.changes, 1);
  assert.equal(screens.follow(), false);
  // The same window moved to the other screen.
  state.front = at(main, 2);
  assert.equal(screens.follow(), true);
  assert.equal(screens.now().id, 11);
});

test("a look at another screen lasts until the window in front changes", () => {
  const { screens, state } = setup();
  screens.follow();
  assert.equal(screens.pick(2).id, 22);
  assert.equal(screens.follow(), false);
  assert.equal(screens.now().id, 22);
  // Keys still go to the window in front, so that screen comes first.
  assert.equal(screens.toFront(), true);
  assert.equal(screens.now().id, 11);
  assert.equal(screens.toFront(), false);
  screens.pick(2);
  state.front = at(main, 9);
  assert.equal(screens.follow(), true);
  assert.equal(screens.now().id, 11);
  // A new task starts at the window in front again.
  screens.pick(2);
  screens.begin();
  assert.equal(screens.follow(), true);
  assert.equal(screens.pick(3), null);
  assert.equal(screens.pick(0), null);
});

test("one chosen screen is the only one Scend uses", () => {
  const { screens, state } = setup("main");
  state.front = at(laptop);
  assert.equal(screens.follow(), false);
  assert.equal(screens.toFront(), false);
  assert.equal(screens.pick(2), null);
  assert.equal(screens.now().id, 11);
  assert.equal(screens.note(), "");
  assert.equal(screens.chosen(), "main");
  state.choice = "22";
  assert.equal(screens.now().id, 22);
  assert.equal(screens.chosen(), "22");
  // Unplugged: the main one, and never a note about others.
  state.displays = [main];
  assert.equal(screens.now().id, 11);
  assert.equal(screens.chosen(), "main");
  assert.equal(screens.note(), "");
});

test("a screen that goes away during a task leaves the main one", () => {
  const { screens, state } = setup();
  screens.pick(2);
  state.displays = [main];
  assert.equal(screens.now().id, 11);
});

test("the desktop itself is on no one screen", () => {
  const all = [main, laptop];
  assert.equal(holds(all, { x: 0, y: 0, width: 3200, height: 1080 }), null);
  assert.equal(holds(all, { x: -8, y: -8, width: 1936, height: 1096 }), main);
  assert.equal(holds(all, at(laptop).rect), laptop);
  assert.equal(holds(all, { x: 9000, y: 0, width: 10, height: 10 }), null);
  assert.equal(holds(all, null), null);
});

test("the model hears which screen the image shows and what is on the others", () => {
  const { screens } = setup();
  const note = screens.note((d) => (d.id === 22 ? ["Spotify"] : ["Edge"]));
  assert.match(note, /2 screens\. This image is screen 1 \(main\) only/);
  assert.match(note, /screen 2 shows "Spotify"/);
  assert.doesNotMatch(note, /Edge/);
  screens.pick(2);
  assert.match(
    screens.note(),
    /This image is screen 2 only.*screen 1 \(main\)/,
  );
  assert.equal(setup("all", [main]).screens.note(), "");
});

test("a change of screen needs a number and comes last", () => {
  const look = { action: "screen", screen: 2 };
  assert.deepEqual(validate([{ action: "wait" }, look]).at(-1), look);
  assert.throws(() => validate([look, { action: "wait" }]), /last step/);
  for (const screen of [undefined, 0, 1.5, "2"])
    assert.throws(() => validate([{ action: "screen", screen }]), /number/);
});

test("only known choices are kept", () => {
  for (const good of ["all", "main", "498497315", "-3"])
    assert(validChoice(good));
  for (const bad of ["", "x", 3, null, "1 2"]) assert(!validChoice(bad));
});

test("input on another screen goes to its place in the whole desktop", async () => {
  const { nativeStep } = require("../app/cua-actions");
  const run = async (step, area) => {
    let sent;
    const props = ["scope", "from_x", "from_y", "to_x", "to_y"];
    const cua = {
      connect: async () =>
        new Map([
          [
            "drag",
            {
              inputSchema: {
                properties: Object.fromEntries(props.map((k) => [k, {}])),
              },
            },
          ],
        ]),
      cursor: async () => {},
      call: async (name, args) => {
        // It only knows the main screen.
        assert.notEqual(name, "get_screen_size");
        sent = args;
      },
    };
    const { signal } = new AbortController();
    await nativeStep(
      cua,
      step,
      null,
      laptop.bounds,
      signal,
      async () => {},
      undefined,
      false,
      null,
      area,
    );
    return sent;
  };
  const right = { x: 1920, y: 0, width: 1920, height: 1200 };
  assert.deepEqual(await run({ action: "click", x: 500, y: 500 }, right), {
    scope: "desktop",
    x: 2880,
    y: 600,
  });
  const left = { x: -1920, y: -120, width: 1920, height: 1200 };
  assert.deepEqual(
    await run({ action: "drag", x: 0, y: 0, toX: 500, toY: 1000 }, left),
    { scope: "desktop", from_x: -1920, from_y: -120, to_x: -960, to_y: 1079 },
  );
});
