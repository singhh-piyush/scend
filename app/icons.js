// Line icons for the app window and Apps and tools, on a 24-unit grid.
// `data-icon="name"` puts one at the start of an element.
const iconPaths = {
  // Approvals. `risk` marks the levels that act without asking.
  ask: "M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-6l-5 4v-4H6a2 2 0 0 1-2-2zM10 8.5a2 2 0 1 1 2.6 1.9c-.4.1-.6.4-.6.8M12 13.2v.1",
  shield: "M12 3 5 6v5c0 5 3 8 7 10 4-2 7-5 7-10V6zM9 12l2 2 4-4",
  risk: "M12 4 2.8 19.5h18.4zM12 10v4.5M12 17v.1",
  // Results of a check
  ready:
    "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM8.5 12.2l2.4 2.4 4.6-5",
  problem: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 7.8v5M12 16v.1",
  unknown: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z",
  checking: "M12 3.5a8.5 8.5 0 1 1-8.5 8.5",
  // Settings
  account: "M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4.5 20.5a7.5 7.5 0 0 1 15 0",
  bookmark: "M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1z",
  brush:
    "M20 4 10 14M7.5 14a3 3 0 0 1 3 3c0 2-1.5 3-3.5 3H4c1-1 .5-2.5.5-3.5a3 3 0 0 1 3-2.5z",
  calendar: "M5 6h14v14H5zM5 10.5h14M9 3.5V7M15 3.5V7",
  chart: "M5 20v-7M12 20V5M19 20v-10",
  clock: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 7.5V12l3 2",
  cloud: "M7 18.5a4 4 0 0 1-.5-8 5.5 5.5 0 0 1 10.6-1 4.5 4.5 0 0 1-.6 9z",
  computer: "M4 5h16v11H4zM9 20h6M12 16v4",
  cursor: "m5 4 14 6-6 2.5L10.5 19z",
  download: "M12 4v11M7.5 10.5 12 15l4.5-4.5M5 20h14",
  eye: "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z",
  file: "M6 3.5h8l4 4v13H6zM14 3.5v4h4M9 12.5h6M9 16h6",
  flag: "M6 21V4h12l-3 4 3 4H6",
  glow: "M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM12 3v1.5M12 19.5V21M3 12h1.5M19.5 12H21M5.6 5.6l1 1M17.4 17.4l1 1M18.4 5.6l-1 1M6.6 17.4l-1 1",
  grid: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  help: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM9.7 9.7a2.3 2.3 0 1 1 3.2 2.1c-.6.3-.9.7-.9 1.4M12 16.2v.1",
  keyboard: "M3 7h18v11H3zM7 11v.1M11 11v.1M15 11v.1M8 14.5h8",
  language:
    "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM3.5 12h17M12 3.5c5 5 5 12 0 17M12 3.5c-5 5-5 12 0 17",
  layers: "m12 4 9 4.5-9 4.5-9-4.5zM3.5 13l8.5 4.3 8.5-4.3",
  mic: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3",
  mouse:
    "M12 3a5.5 5.5 0 0 0-5.5 5.5v7a5.5 5.5 0 0 0 11 0v-7A5.5 5.5 0 0 0 12 3zM12 7v3.5",
  note: "M5 6h14M5 11h14M5 16h8",
  power: "M12 3v8M7 6a8 8 0 1 0 10 0",
  record:
    "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  reasoning:
    "M9 17.5h6M10 20.5h4M8.5 14.5a6 6 0 1 1 7 0c-.6.5-.9 1.1-.9 1.8h-5.2c0-.7-.3-1.3-.9-1.8z",
  refresh: "M19.5 9A8 8 0 1 0 20 13M20 4v5h-5",
  speaker:
    "M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11",
  speed: "M13 3 5 13.5h6L10 21l8-10.5h-6z",
  steps: "M4 19h5v-5h5V9h5V4",
  taskbar: "M4 5h16v14H4zM4 15.5h16M7 17.3h2",
  terminal: "m5 6 6 6-6 6M13 18h7",
  theme: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 4v16M15 5v14M18 7v10",
  trial: "M9 4h6M10 4v6l-5 9h14l-5-9V4M8 14.5h8",
  voice: "M4 10v4M8 6v12M12 9v6M16 4v16M20 10v4",
  window: "M3.5 5h17v14h-17zM3.5 9.5h17",
  // Home's task list
  click: "M9 9l10.5 4-4.5 1.8L13 19.5zM4 9h1.5M9 4v1.5M5.5 5.5l1 1",
  draw: "M4 20l1-4.5L16 4.5l3.5 3.5L8.5 19z",
  label: "M4 5h7l9 9-6.5 6.5-9.5-9.5zM8 9v.1",
  picture: "M4 5h16v14H4zM4 16l5-5 4 4 2.5-2.5L20 17M15.5 9v.1",
  scroll: "M12 4v16M8 8l4-4 4 4M8 16l4 4 4-4",
  // Opens somewhere else
  out: "M8 16 16.5 7.5M9.5 7.5h7v7",
  stop: "M7 7h10v10H7z",
};

function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute("d", iconPaths[name]);
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("icon");
  svg.dataset.name = name;
  svg.append(path);
  return svg;
}
// An icon and its words, for labels that change.
function iconText(element, name, text) {
  element.replaceChildren(icon(name), text);
}

if (typeof document !== "undefined")
  for (const element of document.querySelectorAll("[data-icon]"))
    element.prepend(icon(element.dataset.icon));
if (typeof module !== "undefined") module.exports = { iconPaths };
