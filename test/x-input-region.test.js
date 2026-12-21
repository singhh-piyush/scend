const test = require("node:test");
const assert = require("node:assert/strict");
const {
  xInputRegion,
  physicalRects,
  windowId,
} = require("../app/x-input-region");

function fakeFfi(display = { fake: "display" }) {
  const calls = [];
  const libs = [];
  return {
    calls,
    libs,
    load: () => ({
      load(name) {
        libs.push(name);
        return {
          func(signature) {
            const name = signature.match(/(\w+)\(/)[1];
            return (...args) => {
              calls.push([name, ...args]);
              return name === "XOpenDisplay" ? display : 0;
            };
          },
        };
      },
      struct() {},
    }),
  };
}

test("rects become physical pixels rounded outwards", () => {
  assert.deepEqual(
    physicalRects([{ x: 100, y: 12, width: 360, height: 56 }], 1),
    [{ x: 100, y: 12, width: 360, height: 56 }],
  );
  // 125%: 100.5 → 125.625 starts at 125, 460.5 → 575.625 ends at 576.
  assert.deepEqual(
    physicalRects([{ x: 100.5, y: 12, width: 360, height: 56 }], 1.25),
    [{ x: 125, y: 15, width: 451, height: 70 }],
  );
  assert.deepEqual(physicalRects([{ x: 1, y: 1, width: 3, height: 3 }], 1.5), [
    { x: 1, y: 1, width: 5, height: 5 },
  ]);
  // An empty region is valid: the whole window lets clicks through.
  assert.deepEqual(physicalRects([], 2), []);
  assert.deepEqual(physicalRects([{ x: 0, y: 0, width: -4, height: 2 }], 1), [
    { x: 0, y: 0, width: 0, height: 2 },
  ]);
});

test("invalid regions are rejected before any native call", () => {
  for (const [rects, scale] of [
    [null, 1],
    [[{ x: 0, y: 0, width: 1 }], 1],
    [[{ x: NaN, y: 0, width: 1, height: 1 }], 1],
    [[{ x: 0, y: 0, width: 1, height: 1 }], 0],
    [Array(17).fill({ x: 0, y: 0, width: 1, height: 1 }), 1],
  ])
    assert.throws(() => physicalRects(rects, scale), /Invalid input region/);
});

test("the window id comes from the 4- or 8-byte native handle", () => {
  const four = Buffer.alloc(4);
  four.writeUInt32LE(0x4a00007);
  assert.equal(windowId(four), 0x4a00007);
  const eight = Buffer.alloc(8);
  eight.writeBigUInt64LE(0x4a00007n);
  assert.equal(windowId(eight), 0x4a00007);
  assert.throws(() => windowId(Buffer.alloc(2)), /Invalid window handle/);
  assert.throws(() => windowId("0x4a00007"), /Invalid window handle/);
});

test("only the input shape of the given window is set, then flushed", () => {
  const ffi = fakeFfi();
  const region = xInputRegion({ load: ffi.load, displayName: ":1" });
  assert.deepEqual(ffi.libs, ["libX11.so.6", "libXext.so.6"]);
  assert.deepEqual(ffi.calls, [["XOpenDisplay", ":1"]]);
  const handle = Buffer.alloc(4);
  handle.writeUInt32LE(77);
  region.set(handle, [{ x: 10, y: 8, width: 360, height: 56 }], 1.5);
  const [, combine, flush] = ffi.calls;
  assert.deepEqual(combine, [
    "XShapeCombineRectangles",
    { fake: "display" },
    77,
    2, // ShapeInput: the bounding (drawn) shape is left alone
    0,
    0,
    [{ x: 15, y: 12, width: 540, height: 84 }],
    1,
    0, // ShapeSet
    0, // Unsorted
  ]);
  assert.deepEqual(flush, ["XFlush", { fake: "display" }]);
  // Nothing ever reads from or closes the private connection.
  assert.deepEqual(
    ffi.calls.map(([name]) => name),
    ["XOpenDisplay", "XShapeCombineRectangles", "XFlush"],
  );
});

test("no X display or no native library means no region", () => {
  assert.equal(xInputRegion({ load: fakeFfi().load, displayName: "" }), null);
  assert.equal(
    xInputRegion({
      load: () => {
        throw Error("Cannot find module 'koffi'");
      },
      displayName: ":0",
    }),
    null,
  );
  assert.equal(
    xInputRegion({ load: fakeFfi(null).load, displayName: ":0" }),
    null,
  );
});

test("the region module only touches the SHAPE input of one window", () => {
  const source = require("node:fs").readFileSync(
    require.resolve("../app/x-input-region"),
    "utf8",
  );
  const used = [...source.matchAll(/\b(X[A-Z]\w+)\(/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(used)].sort(), [
    "XFlush",
    "XOpenDisplay",
    "XShapeCombineRectangles",
  ]);
});
