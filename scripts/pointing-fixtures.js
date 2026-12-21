// Deterministic layouts for the two displays that would otherwise reveal
// monitor configuration or taskbar history. Keep in sync with pointing.js.
const { Resvg } = require("@resvg/resvg-js");
const { writeFileSync } = require("node:fs");
const { fixture } = require("./pointing");
const rect = (x, y, w, h, c = "#363636", r = 5) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c}"/>`;
const text = (x, y, s, size = 16) =>
  `<text font-size="${size}" x="${x}" y="${y}">${s}</text>`;
const path = (d) =>
  `<path d="${d}" fill="none" stroke="#eee" stroke-width="2"/>`;
function draw(name, h, body) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="${h}" font-family="sans-serif" fill="white">${rect(0, 0, 1920, h, "#202020", 0)}${body.join("")}</svg>`;
  writeFileSync(
    fixture("win-" + name + "-dark"),
    new Resvg(svg, { font: { defaultFontFamily: "Arial" } }).render().asPng(),
  );
}
draw("settings", 1032, [
  text(36, 44, "Settings", 20),
  rect(18, 105, 286, 38),
  text(34, 130, "Find a setting"),
  ...[
    "System",
    "Bluetooth &amp; devices",
    "Network &amp; internet",
    "Personalization",
    "Apps",
    "Accounts",
    "Time &amp; language",
    "Gaming",
    "Accessibility",
    "Privacy &amp; security",
    "Update",
  ].map(
    (s, i) =>
      rect(16, 167 + i * 42, 280, 36, i ? "#202020" : "#363636") +
      text(48, 191 + i * 42, s),
  ),
  text(640, 83, "System   ›   Display", 28),
  rect(640, 120, 990, 320, "#2b2b2b"),
  text(670, 160, "Select a display to change its settings"),
  rect(945, 205, 210, 140, "#245a87"),
  text(1042, 284, "1", 33),
  rect(1163, 230, 175, 115),
  text(1240, 297, "2", 30),
  rect(1237, 396, 130, 32),
  text(1272, 418, "Identify"),
  rect(1380, 396, 218, 32),
  text(1393, 418, "Extend these displays"),
  rect(640, 448, 990, 70, "#303030"),
  text(675, 490, "Multiple displays", 19),
  path("M1578 487l8 -8 8 8"),
  rect(640, 520, 990, 270, "#292929"),
  ...[
    "Make this my main display",
    "Remember window locations",
    "Minimize windows when a monitor is disconnected",
    "Ease cursor movement between displays",
  ].map(
    (s, i) =>
      rect(670, 535 + i * 50, 21, 21, "#878787", 3) +
      rect(672, 537 + i * 50, 17, 17, "#303030", 2) +
      text(703, 551 + i * 50, s),
  ),
  text(670, 752, "Detect other displays"),
  rect(1436, 730, 130, 32),
  text(1475, 752, "Detect"),
  text(640, 853, "Brightness &amp; color", 21),
  rect(640, 880, 990, 68),
  text(675, 920, "Night light"),
]);
draw("taskbar", 48, [
  ...[0, 1, 2, 3].map((i) =>
    rect(16 + (i % 2) * 13, 12 + Math.floor(i / 2) * 13, 11, 11, "#51b5ff", 1),
  ),
  rect(62, 7, 264, 34),
  text(82, 30, "Search"),
  rect(378, 14, 27, 18, "#ffc95c"),
  rect(423, 12, 24, 24, "#3ca9e6", 12),
  rect(467, 14, 24, 19, "#f1f1f1"),
  rect(511, 9, 20, 30, "#98bbcd", 2),
  rect(514, 12, 14, 6, "#253a52", 1),
  ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) =>
    rect(514 + (i % 3) * 5, 20 + Math.floor(i / 3) * 5, 4, 4, "#253a52", 1),
  ),
  '<path fill="#e1c89a" d="M551 24a14 14 0 1 1 20 13q-5 2-5-3t-7-2q-8 1-8-8"/>',
  ...["red", "blue", "green"].map((c, i) =>
    rect(555 + i * 7, 16 + (i === 1 ? 0 : 4), 5, 5, c, 3),
  ),
  path("M562 32l15 -22"),
  rect(600, 11, 19, 26, "#98c9e9", 2),
  path("M603 17h13M603 22h13M603 27h13"),
  ...Array.from(
    { length: 8 },
    (_, i) =>
      `<rect x="650" y="9" width="6" height="9" transform="rotate(${45 * i} 653 24)"/>`,
  ),
  rect(642, 13, 22, 22, "white", 11),
  rect(647, 18, 12, 12, "#202020", 6),
  path("M1671 27l7-7 7 7"),
  text(1820, 30, "12:00"),
]);
