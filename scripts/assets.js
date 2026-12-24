// Renders Scend's icons from the Tide mark in app/tide.js (docs/design
// Tide.dc.html): the app and installer icon, the tray icons and the Store
// tiles.
//   node scripts/assets.js          render app, tray and Store icons
//   node scripts/assets.js --check  fail if assets/icon.svg is out of date
//   node scripts/assets.js --readme render the README Store banner and social preview
const fs = require("node:fs");
const path = require("node:path");
const { wave } = require("../app/tide");

const root = path.join(__dirname, "..");
const black = "#000000",
  white = "#fafafa",
  edge = "#333333";
// The static water of the app icon, in the mark's 120 × 56 box.
const water = {
  back: wave(-10, 27, 30, [10, 6, 12, 8], 6, 60),
  front: wave(-10, 31, 24, [8, 12, 6, 10], 7, 60),
};

// The pill outline with its water, filling the box x, y, w × h. Small sizes
// get a flat water line instead of waves, which turn to noise there.
function pill(x, y, w, h, ink, stroke, flat) {
  const r = h / 2;
  const id = "p" + Math.round(w * 10);
  const inner = `<rect x="${x + stroke}" y="${y + stroke}" width="${w - 2 * stroke}" height="${h - 2 * stroke}" rx="${r - stroke}"/>`;
  const fill = flat
    ? `<rect x="${x}" y="${y + h * 0.58}" width="${w}" height="${h}" fill="${ink}"/>`
    : `<g transform="translate(${x} ${y}) scale(${w / 120} ${h / 56})">` +
      `<path d="${water.back}" fill="${ink}" opacity=".3"/>` +
      `<path d="${water.front}" fill="${ink}"/></g>`;
  return (
    `<clipPath id="${id}">${inner}</clipPath>` +
    `<g clip-path="url(#${id})">${fill}</g>` +
    `<rect x="${x + stroke / 2}" y="${y + stroke / 2}" width="${w - stroke}" height="${h - stroke}" rx="${r - stroke / 2}" fill="none" stroke="${ink}" stroke-width="${stroke}"/>`
  );
}

// White on black, centred on a rounded square (the mockup's 104 px tile).
function appIcon(flat = false) {
  const w = 84,
    h = 40;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">\n` +
    `<rect x=".5" y=".5" width="127" height="127" rx="32" fill="${black}" stroke="${edge}"/>\n` +
    pill((128 - w) / 2, (128 - h) / 2, w, h, white, flat ? 6 : 3.2, flat) +
    `\n</svg>\n`
  );
}

// The tray glyph alone, for Windows: white on a dark taskbar, black on a
// light one.
function trayGlyph(ink) {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">` +
    pill(1, 8.5, 30, 15, ink, 2.6, true) +
    `</svg>`
  );
}

// The Store splash: the icon centred on a transparent 620 × 300 canvas.
function splash() {
  const icon = appIcon().replace(
    /<svg[^>]*>/,
    '<svg x="230" y="70" width="160" height="160" viewBox="0 0 128 128">',
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 620 300">${icon}</svg>`;
}

const icon = appIcon();
if (process.argv.includes("--check")) {
  const saved = fs.readFileSync(path.join(root, "assets/icon.svg"), "utf8");
  if (saved !== icon) {
    console.error("assets/icon.svg is out of date: run node scripts/assets.js");
    process.exit(1);
  }
  process.exit(0);
}

const { Resvg } = require("@resvg/resvg-js");
// home-v2.png is app/desktop.html in the dark theme at 980 × 640, captured at
// 2x with example tasks in place of a real history. backdrop.jpg is the Store's
// backdrop art, scaled down.
function readmeImages() {
  const directory = path.join(root, "docs/images");
  const home = fs.readFileSync(path.join(directory, "home-v2.png"));
  const backdrop = fs.readFileSync(path.join(directory, "backdrop.jpg"));
  const art = `data:image/jpeg;base64,${backdrop.toString("base64")}`;
  const shade = `<linearGradient id="shade">
      <stop offset="0" stop-color="#0a0a0a" stop-opacity=".8"/><stop offset=".5" stop-color="#0a0a0a" stop-opacity="0"/>
    </linearGradient>`;
  // The pinned geist package includes these static TTFs and its OFL license.
  const fonts = path.join(
    path.dirname(require.resolve("geist/font/sans")),
    "fonts/geist-sans",
  );
  const fontFiles = ["Regular", "SemiBold"].map((weight) =>
    path.join(fonts, `Geist-${weight}.ttf`),
  );

  function save(name, width, height, scale, content) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
      ${content}
    </svg>`;
    const image = new Resvg(svg, {
      fitTo: { mode: "zoom", value: scale },
      font: { loadSystemFonts: false, fontFiles, defaultFontFamily: "Geist" },
    }).render();
    fs.writeFileSync(path.join(directory, name), image.asPng());
  }

  // The rounded corners stay transparent, so the banner fits GitHub's light
  // and dark themes.
  save(
    "store.png",
    1280,
    440,
    2,
    `
    <clipPath id="banner"><rect width="1280" height="440" rx="24"/></clipPath>
    <clipPath id="home"><rect x="640" y="104" width="784" height="512" rx="14"/></clipPath>
    ${shade}
    <g clip-path="url(#banner)">
      <image y="-122" width="1920" height="1080" xlink:href="${art}"/>
      <rect width="1280" height="440" fill="url(#shade)"/>
      ${pill(72, 92, 86, 40, white, 3.4)}
      <g font-family="Geist">
        <g font-size="52" font-weight="600" letter-spacing="-2" fill="${white}">
          <text x="70" y="212">Scend is on the</text>
          <text x="70" y="270">Microsoft Store</text>
        </g>
        <text x="72" y="326" font-size="24" letter-spacing="-.4" fill="#a3a3a3">Free for Windows on x64 PCs.</text>
      </g>
      <image x="640" y="104" width="784" height="512" clip-path="url(#home)"
        xlink:href="data:image/png;base64,${home.toString("base64")}"/>
      <rect x="640" y="104" width="784" height="512" rx="14" stroke="${edge}" fill="none"/>
    </g>
    <rect x=".5" y=".5" width="1279" height="439" rx="23.5" stroke="${edge}" fill="none"/>`,
  );

  save(
    "social-1280x640.png",
    1280,
    640,
    1,
    `
    ${shade}
    <image y="-40" width="1920" height="1080" xlink:href="${art}"/>
    <rect width="1280" height="640" fill="url(#shade)"/>
    ${pill(82, 142, 120, 56, white, 4.6)}
    <g font-family="Geist">
      <text x="76" y="318" font-size="124" font-weight="600" letter-spacing="-6" fill="${white}">Scend</text>
      <g font-size="38" letter-spacing="-.8" fill="#c4c4c4">
        <text x="82" y="388">A second pair of hands</text>
        <text x="82" y="436">for your desktop.</text>
      </g>
      <text x="82" y="506" font-size="30" font-weight="600" letter-spacing="-.5" fill="${white}">On the Microsoft Store</text>
    </g>`,
  );
}

if (process.argv.includes("--readme")) {
  readmeImages();
  process.exit(0);
}

const render = (svg, width, target) =>
  fs.writeFileSync(
    path.join(root, target),
    new Resvg(svg, {
      fitTo: { mode: "width", value: width },
      font: { defaultFontFamily: "Arial" },
    })
      .render()
      .asPng(),
  );
fs.writeFileSync(path.join(root, "assets/icon.svg"), icon);
render(icon, 1024, "assets/icon.png");
// Linux trays sit on light and dark panels alike: the small tile reads on both.
render(appIcon(true), 44, "assets/tray.png");
render(trayGlyph(white), 32, "assets/tray-dark.png");
render(trayGlyph(black), 32, "assets/tray-light.png");
render(appIcon(true), 44, "packaging/store/Assets/Small.png");
render(appIcon(true), 50, "packaging/store/Assets/Store.png");
render(icon, 150, "packaging/store/Assets/Tile.png");
render(splash(), 620, "packaging/store/Assets/Splash.png");
