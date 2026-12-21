const { mkdirSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const assert = require("node:assert/strict");

// Called only by the synthetic Electron smoke suite. Production sessions
// can contain private data and must never supply benchmark images.
module.exports = async function captureFixture(window, name, target, crop) {
  if (process.env.SCEND_CAPTURE_POINTING !== "1") return;
  // Let the same pane and bar transitions used in production settle.
  await require("node:timers/promises").setTimeout(550);
  const bounds = await window.webContents.executeJavaScript(
    "(" +
      (async (target, crop) => {
        await document.fonts.ready;
        await new Promise((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(resolve));
        });
        const box = (selector) => {
          const { x, y, width, height } = document
            .querySelector(selector)
            .getBoundingClientRect();
          return { x, y, width, height };
        };
        return {
          width: innerWidth,
          height: innerHeight,
          target: box(target),
          crop: crop
            ? box(crop)
            : { x: 0, y: 0, width: innerWidth, height: innerHeight },
        };
      }).toString() +
      ")(" +
      JSON.stringify(target) +
      "," +
      JSON.stringify(crop ?? null) +
      ")",
  );
  const image = await window.webContents.capturePage();
  const { width, height } = image.getSize();
  const scaleX = width / bounds.width;
  const scaleY = height / bounds.height;
  const pixels = ({ x, y, width, height }) => {
    const left = Math.max(0, Math.floor(x * scaleX));
    const top = Math.max(0, Math.floor(y * scaleY));
    const right = Math.ceil((x + width) * scaleX);
    const bottom = Math.ceil((y + height) * scaleY);
    return { x: left, y: top, width: right - left, height: bottom - top };
  };
  const frame = pixels(bounds.crop);
  const control = pixels(bounds.target);
  assert.ok(
    control.width >= 2 && control.height >= 2,
    name + ": hidden target",
  );
  assert.ok(
    frame.x + frame.width <= width && frame.y + frame.height <= height,
    name + ": crop leaves window",
  );
  const box = [
    control.x - frame.x,
    control.y - frame.y,
    control.x + control.width - frame.x - 1,
    control.y + control.height - frame.y - 1,
  ];
  assert.ok(
    box[0] >= 0 && box[1] >= 0 && box[2] < frame.width && box[3] < frame.height,
    name + ": target leaves crop",
  );
  const output = join(__dirname, "../test/fixtures/pointing/v2");
  mkdirSync(output, { recursive: true });
  writeFileSync(join(output, name + ".png"), image.crop(frame).toPNG());
  console.log("Pointing fixture " + JSON.stringify({ name, box }));
};
