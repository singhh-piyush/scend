const fs = require("node:fs");
const path = require("node:path");

const named = (value) => typeof value === "string" && value.trim().length > 0;
const tuple = (value, length) =>
  Array.isArray(value) &&
  value.length === length &&
  value.every(Number.isFinite);

function onScreen([x0, y0, x1, y1], [width, height]) {
  return (
    x0 >= 0 && y0 >= 0 && x0 < x1 && y0 < y1 && x1 <= width && y1 <= height
  );
}

function underRoot(root, file) {
  const rel = path.relative(root, file);
  return (
    rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel)
  );
}

function pngSize(root, image) {
  const file = path.resolve(root, image);
  if (!underRoot(root, file)) throw new Error("outside the image root");

  // Check the resolved path too, in case a link points outside the capture.
  const real = fs.realpathSync.native(file);
  if (!underRoot(fs.realpathSync.native(root), real))
    throw new Error("outside the image root");
  if (!fs.statSync(real).isFile()) throw new Error("expected a file");

  const header = Buffer.alloc(24);
  const fd = fs.openSync(real, "r");
  try {
    if (fs.readSync(fd, header) !== header.length)
      throw new Error("truncated PNG header");
  } finally {
    fs.closeSync(fd);
  }
  // PNG signature, IHDR length and chunk type precede the dimensions.
  if (header.toString("hex", 0, 16) !== "89504e470d0a1a0a0000000d49484452")
    throw new Error("invalid PNG header");
  return [header.readUInt32BE(16), header.readUInt32BE(20)];
}

function validateManifest(entries, root) {
  if (!Array.isArray(entries)) return ["Manifest must be an array"];
  const errors = [];
  const ids = new Set();
  const sizes = new Map();
  for (const [index, entry] of entries.entries()) {
    const {
      id,
      image,
      screen,
      scale,
      monitor = 0,
      kind,
      target,
      box,
    } = entry ?? {};
    const error = (message) =>
      errors.push(`Entry ${index} (${named(id) ? id : "?"}): ${message}`);
    if (!named(id)) error("missing or invalid id");
    else if (ids.has(id)) error("duplicate id");
    else ids.add(id);

    if (!["100", "150", "200"].includes(scale)) error("invalid scale");
    if (!Number.isFinite(monitor)) error("invalid monitor");
    if (!["text", "icon"].includes(kind)) error("invalid kind");
    if (!named(target)) error("missing target");

    const validScreen =
      tuple(screen, 2) && screen.every((n) => Number.isInteger(n) && n > 0);
    if (!validScreen) error("invalid screen dimensions");
    if (!tuple(box, 4) || (validScreen && !onScreen(box, screen)))
      error("box must be non-empty and inside the screen");

    if (!named(image)) {
      error("missing image");
      continue;
    }
    try {
      if (!sizes.has(image)) sizes.set(image, pngSize(root, image));
      const [width, height] = sizes.get(image);
      if (validScreen && (width !== screen[0] || height !== screen[1]))
        error(`screen does not match image ${image} (${width}x${height})`);
    } catch (err) {
      error(`image ${image}: ${err.message}`);
    }
  }
  return errors;
}

function fromUiTree({ image, screen, scale, monitor = 0, elements }) {
  const entries = [];
  for (const [index, element] of elements.entries()) {
    if (!named(element?.name) || !tuple(element.rect, 4)) continue;
    if (
      element.visible === false ||
      element.hidden ||
      element.offscreen ||
      element.isOffscreen
    )
      continue;

    const [x, y, w, h] = element.rect;
    const box = [x, y, x + w, y + h];
    if (w < 12 || h < 12 || !onScreen(box, screen)) continue;

    entries.push({
      id: `${image}-${index}`,
      image,
      screen,
      scale,
      monitor,
      kind: /^(text|hyperlink|menuitem|listitem)$/i.test(element.role)
        ? "text"
        : "icon",
      target: element.name.trim(),
      box,
    });
  }
  return entries;
}

module.exports = { validateManifest, fromUiTree };
