const test = require("node:test");
const assert = require("node:assert/strict");
const { create, limit, openings } = require("../app/window-free-capture");

const screen = { x: 0, y: 0, width: 100, height: 100 };
const area = { x: 1, y: 2, width: 2, height: 2 };

// Stands in for the native layer. `pictures` overrides successive reads.
function fake({ pictures = [], start = true, monitor = screen } = {}) {
  const calls = [];
  let next = 0;
  const native = {
    physical: (work) => work(),
    start: () => (calls.push(["start"]), start),
    monitor: () => monitor,
    open(rect, ids) {
      calls.push(["open", ids]);
      return ++next;
    },
    read(control, { width, height }) {
      calls.push(["read", control]);
      if (pictures.length) {
        const picture = pictures.shift();
        if (picture instanceof Error) throw picture;
        return picture;
      }
      const data = Buffer.alloc(width * height * 4, 7);
      return { width, height, stride: width * 4, data };
    },
    shut: (control) => calls.push(["shut", control]),
    stop: () => calls.push(["stop"]),
  };
  const capture = create({
    platform: "win32",
    arch: "x64",
    load: () => native,
  });
  const count = (name) => calls.filter(([call]) => call === name).length;
  return { capture, calls, count };
}

test("is unavailable off Windows x64 or when the API doesn't load", () => {
  const load = () => assert.fail("must not load");
  assert.equal(create({ platform: "linux", arch: "x64", load }), null);
  assert.equal(create({ platform: "win32", arch: "arm64", load }), null);
  const broken = () => {
    throw Error("no library");
  };
  assert.equal(create({ platform: "win32", arch: "x64", load: broken }), null);
});

test("packs rows and makes every pixel opaque", () => {
  const data = Buffer.from([
    1, 2, 3, 9, 4, 5, 6, 9, 0, 0, 0, 0, 7, 8, 9, 9, 10, 11, 12, 9, 0, 0, 0, 0,
  ]);
  const { capture } = fake({
    pictures: [{ width: 2, height: 2, stride: 12, data }],
  });
  assert.deepEqual(capture.grab(area), {
    width: 2,
    height: 2,
    data: Buffer.from([
      1, 2, 3, 255, 4, 5, 6, 255, 7, 8, 9, 255, 10, 11, 12, 255,
    ]),
  });
});

test("reuses a control only for the same area and windows", () => {
  const { capture, calls, count } = fake();
  const handle = Buffer.alloc(8);
  handle.writeBigUInt64LE(5n);
  capture.grab(area, [handle, 6]);
  capture.grab(area, [6n, 5, 5]);
  assert.equal(count("open"), 1);
  assert.deepEqual(calls[1], ["open", [5n, 6n]]);
  capture.grab(area, [5]);
  capture.grab({ ...area, x: 3 }, [5]);
  assert.equal(count("open"), 3);
  assert.equal(count("shut"), 2);
  assert.equal(count("start"), 1);
});

test("tries once more when a picture is incomplete, then gives up", () => {
  const unfilled = () => {
    const data = Buffer.alloc(16, 7);
    data.fill(0, 0, 4);
    return { width: 2, height: 2, stride: 8, data };
  };
  const once = fake({ pictures: [unfilled()] });
  assert.ok(once.capture.grab(area));
  assert.equal(once.count("open"), 2);
  const twice = fake({ pictures: [unfilled(), unfilled()] });
  assert.equal(twice.capture.grab(area), null);
  assert.equal(twice.count("open"), twice.count("shut"));
});

test("refuses what it can't capture safely, before any native work", () => {
  const { capture, calls } = fake();
  const many = Array.from({ length: limit + 1 }, (_, i) => i + 1);
  assert.equal(capture.grab(area, many), null);
  assert.equal(capture.grab(area, [0]), null);
  assert.equal(capture.grab(area, ["window"]), null);
  assert.equal(capture.grab({ ...area, x: 99 }), null);
  assert.equal(capture.grab({ ...area, y: -1 }), null);
  assert.equal(capture.grab({ ...area, width: 0 }), null);
  assert.equal(capture.grab({ ...area, x: 1.5 }), null);
  assert.equal(capture.grab(), null);
  assert.deepEqual(calls, []);
  assert.ok(capture.grab(area, many.slice(1)));
});

test("works on a monitor left of the main one", () => {
  const { capture } = fake({
    monitor: { x: -100, y: -20, width: 100, height: 100 },
  });
  assert.ok(capture.grab({ x: -100, y: -20, width: 100, height: 100 }));
});

test("returns null when the native side fails", () => {
  assert.equal(fake({ start: false }).capture.grab(area), null);
  assert.equal(fake({ monitor: null }).capture.grab(area), null);
  const thrown = fake({ pictures: [Error("lost")] });
  assert.equal(thrown.capture.grab(area), null);
  assert.equal(thrown.count("shut"), 1);
  assert.ok(thrown.capture.grab(area));
});

test("stops opening controls at the limit", () => {
  const { capture, count } = fake();
  for (let i = 0; i < openings; i++) assert.ok(capture.grab(area, [i + 1]));
  assert.equal(capture.grab(area, [999]), null);
  assert.equal(count("open"), openings);
});

test("closes once, and only what it opened", () => {
  const { capture, calls } = fake();
  capture.grab(area);
  capture.close();
  capture.close();
  assert.deepEqual(calls.slice(-2), [["shut", 1], ["stop"]]);
  assert.equal(capture.grab(area), null);
  const unused = fake();
  unused.capture.close();
  assert.deepEqual(unused.calls, []);
});

test("captures the real screen", (t) => {
  const capture = create();
  if (!capture) return t.skip("Windows x64 only");
  try {
    const image = capture.grab({ x: 0, y: 0, width: 320, height: 200 });
    // CI machines may have no desktop to read.
    if (!image) return t.skip("The Magnification API isn't available here");
    assert.equal(image.width, 320);
    assert.equal(image.height, 200);
    assert.equal(image.data.length, 320 * 200 * 4);
    for (let i = 3; i < image.data.length; i += 4)
      if (image.data[i] !== 255) assert.fail("A pixel isn't opaque");
  } finally {
    capture.close();
  }
});
