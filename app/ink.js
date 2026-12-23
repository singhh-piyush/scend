// Colours for what Scend draws and writes on screen. Named colours come from
// tokens.css; #RRGGBB is taken as it is. Everything stays readable on any
// background: text gets a box it stands out from, lines get an edge.
const { token } = require("./tokens");

const COLORS = [
  "accent",
  "red",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
  "white",
  "black",
];
// Also taken, though not offered: models use these names anyway.
const MORE = ["teal", "cyan", "pink", "brown", "gray", "grey"];
function color(value) {
  if (value == null || value === "") return undefined;
  const name = String(value).trim().toLowerCase();
  if (COLORS.includes(name) || MORE.includes(name)) return name;
  const hex = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/.exec(name)?.[1];
  if (!hex)
    throw Error(
      `Use a color such as ${COLORS.slice(1).join(", ")} or #RRGGBB.`,
    );
  return "#" + (hex.length === 3 ? hex.replace(/./g, "$&$&") : hex);
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
function luminance(hex) {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
const DARK = token("narrate-dark"),
  LIGHT = token("narrate-light");
// `shade` is the tone that stands out from what is behind the mark.
const shadeOf = (shade) => (shade === "light" ? LIGHT : DARK);
function ink(name, shade) {
  if (!name || name === "accent") return shadeOf(shade);
  return name[0] === "#" ? name : token("mark-" + name);
}
// What goes on or around a colour: light where that is easy to read.
const against = (hex) => (contrast(hex, LIGHT) >= 2.9 ? LIGHT : DARK);
// The outline a line needs where it would be lost: solid, dark around any
// colour that isn't dark itself. null when it stands out from everything in
// `behind` (colours), which is most of the time. Nothing known: outlined.
function outline(hex, behind) {
  if (behind?.length && behind.every((b) => contrast(hex, b) >= 2)) return null;
  return contrast(hex, DARK) >= 2 ? DARK : LIGHT;
}
// Two colours so close that a line of one is lost on the other.
const alike = (a, b) => {
  const [x, y] = [rgb(a), rgb(b)];
  return Math.hypot(...x.map((v, i) => v - y[i])) < 60;
};
// Coloured text keeps the tone of its box unless it would be hard to read.
function textTone(hex, shade) {
  if (contrast(hex, shadeOf(shade)) >= 3) return shade;
  return against(hex) === DARK ? "dark" : "light";
}

module.exports = {
  COLORS,
  color,
  ink,
  against,
  contrast,
  outline,
  alike,
  textTone,
};
