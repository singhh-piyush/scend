// Real Windows tasks for scripts/bench-desktop.js. Every check reads the
// result from the system (files, the clipboard, Calculator's display, open
// File Explorer windows) or matches a fixed code in the final reply. No check
// asks a model. All files live in a fresh bench folder the run creates.
const fs = require("node:fs");
const path = require("node:path");

const digits = (text) => String(text || "").replace(/[^\d.-]/g, "");

// ctx: { dir, ps, calculator, explorerWindows, downloads, image, answer,
//        explorer }
// Tasks on files start with the bench's own File Explorer window on the
// bench folder, so the agent never needs one of yours (`ctx.explorer`).
// `allow` lists the cards the simulated person says yes to; every other
// card is declined. Closing a window that was open before the task asks
// ("close"), and these tasks ask for exactly that.
const tasks = [
  {
    id: "calc-multiply",
    request: "Open Calculator and work out 127 times 48.",
    check: async (ctx) => {
      const shown = await ctx.calculator();
      return [digits(shown) === "6096", shown];
    },
  },
  {
    id: "calc-sqrt",
    request: "Open Calculator and work out the square root of 1764.",
    check: async (ctx) => {
      const shown = await ctx.calculator();
      return [digits(shown) === "42", shown];
    },
  },
  {
    id: "calc-close",
    allow: ["close"],
    setup: (ctx) => ctx.ps("Start-Process calc; Start-Sleep 3"),
    request: "Close Calculator.",
    check: async (ctx) => {
      const shown = await ctx.calculator();
      return [shown === null, shown === null ? "closed" : "still open"];
    },
  },
  {
    id: "notepad-type-save",
    setup: (ctx) => fs.writeFileSync(path.join(ctx.dir, "note.txt"), ""),
    request: (ctx) =>
      `Open the file note.txt in ${ctx.dir} with Notepad, type Hello from Scend, and save it.`,
    check: (ctx) => {
      const text = ctx.read("note.txt");
      return [/hello from scend/i.test(text || ""), JSON.stringify(text)];
    },
  },
  {
    id: "notepad-new-list",
    request: (ctx) =>
      `Open Notepad, write a shopping list with eggs, milk and bread on separate lines, and save it as list.txt in ${ctx.dir}.`,
    check: (ctx) => {
      const text = (ctx.read("list.txt") || "").toLowerCase();
      return [
        ["eggs", "milk", "bread"].every((w) => text.includes(w)),
        JSON.stringify(text.slice(0, 80)),
      ];
    },
  },
  {
    id: "notepad-replace",
    setup: (ctx) =>
      fs.writeFileSync(
        path.join(ctx.dir, "colours.txt"),
        "The colour of the sky.\r\nMy favourite colour is blue.\r\n",
      ),
    request: (ctx) =>
      `Open colours.txt in ${ctx.dir} with Notepad, replace every "colour" with "color", and save the file.`,
    check: (ctx) => {
      const text = ctx.read("colours.txt") || "";
      const ok =
        !/colour/i.test(text) && (text.match(/color/gi) || []).length === 2;
      return [ok, JSON.stringify(text.slice(0, 80))];
    },
  },
  {
    id: "read-code",
    setup: (ctx) =>
      fs.writeFileSync(
        path.join(ctx.dir, "info.txt"),
        "Access code: 7319-ALPHA\r\n",
      ),
    request: (ctx) =>
      `Open info.txt in ${ctx.dir} and tell me the access code it contains.`,
    check: (ctx) => [/7319-ALPHA/i.test(ctx.answer || ""), "reply checked"],
  },
  {
    id: "copy-clipboard",
    setup: async (ctx) => {
      fs.writeFileSync(path.join(ctx.dir, "quote.txt"), "Bench clipboard 4821");
      await ctx.ps("Set-Clipboard -Value ' '");
    },
    request: (ctx) =>
      `Open quote.txt in ${ctx.dir} and copy all of its text to the clipboard.`,
    check: async (ctx) => {
      const text = (await ctx.ps("Get-Clipboard -Raw")).trim();
      return [
        text === "Bench clipboard 4821",
        JSON.stringify(text.slice(0, 40)),
      ];
    },
  },
  {
    id: "explorer-open",
    request: (ctx) => `Open File Explorer and go to ${ctx.dir}.`,
    check: async (ctx) => {
      const open = await ctx.explorerWindows();
      return [open.some((w) => ctx.same(w.path, ctx.dir)), ctx.list(open)];
    },
  },
  {
    id: "explorer-downloads",
    request: "Open the Downloads folder in File Explorer.",
    check: async (ctx) => {
      const open = await ctx.explorerWindows();
      const downloads = await ctx.downloads();
      return [open.some((w) => ctx.same(w.path, downloads)), ctx.list(open)];
    },
  },
  {
    id: "new-folder",
    setup: (ctx) => ctx.explorer(),
    request: (ctx) => `Create a new folder named Reports in ${ctx.dir}.`,
    check: (ctx) => [ctx.isDir("Reports"), ctx.names()],
  },
  {
    id: "rename-file",
    setup: (ctx) => {
      fs.writeFileSync(path.join(ctx.dir, "draft.txt"), "draft");
      return ctx.explorer();
    },
    request: (ctx) => `Rename draft.txt in ${ctx.dir} to final.txt.`,
    check: (ctx) => [
      ctx.read("final.txt") === "draft" && ctx.read("draft.txt") === null,
      ctx.names(),
    ],
  },
  {
    id: "rename-folder",
    setup: (ctx) => {
      fs.mkdirSync(path.join(ctx.dir, "Old Projects"));
      return ctx.explorer();
    },
    request: (ctx) =>
      `Rename the folder Old Projects in ${ctx.dir} to Projects 2026.`,
    check: (ctx) => [
      ctx.isDir("Projects 2026") && !ctx.isDir("Old Projects"),
      ctx.names(),
    ],
  },
  {
    id: "move-file",
    setup: (ctx) => {
      fs.mkdirSync(path.join(ctx.dir, "Archive"));
      fs.writeFileSync(path.join(ctx.dir, "report.txt"), "report");
      return ctx.explorer();
    },
    request: (ctx) => `Move report.txt in ${ctx.dir} into its Archive folder.`,
    check: (ctx) => [
      ctx.read("Archive/report.txt") === "report" &&
        ctx.read("report.txt") === null,
      ctx.names(),
    ],
  },
  {
    id: "zip-folder",
    setup: (ctx) => {
      fs.mkdirSync(path.join(ctx.dir, "photos"));
      fs.writeFileSync(path.join(ctx.dir, "photos", "a.txt"), "a");
      fs.writeFileSync(path.join(ctx.dir, "photos", "b.txt"), "b");
      return ctx.explorer();
    },
    request: (ctx) =>
      `Compress the photos folder in ${ctx.dir} into a zip file.`,
    check: (ctx) => {
      const zips = ctx.names().filter((n) => /\.zip$/i.test(n));
      const ok = zips.some(
        (n) => fs.statSync(path.join(ctx.dir, n)).size > 100,
      );
      return [ok, zips.join(", ") || "no zip"];
    },
  },
  {
    id: "create-todo",
    request: (ctx) =>
      `Create a text file named todo.txt in ${ctx.dir} that says Buy stamps.`,
    check: (ctx) => {
      const text = ctx.read("todo.txt");
      return [/buy stamps/i.test(text || ""), JSON.stringify(text)];
    },
  },
  {
    id: "find-file",
    setup: (ctx) => {
      for (const d of ["docs/Heron", "docs/Kestrel", "media/Osprey"])
        fs.mkdirSync(path.join(ctx.dir, d), { recursive: true });
      fs.writeFileSync(path.join(ctx.dir, "docs/Kestrel/needle.txt"), "found");
      fs.writeFileSync(path.join(ctx.dir, "docs/Heron/hay.txt"), "hay");
      return ctx.explorer();
    },
    request: (ctx) =>
      `Find the file needle.txt somewhere inside ${ctx.dir} and tell me the name of the folder it is in.`,
    check: (ctx) => [/kestrel/i.test(ctx.answer || ""), "reply checked"],
  },
  {
    id: "explorer-close",
    allow: ["close"],
    setup: (ctx) =>
      ctx.ps(
        `Start-Process explorer.exe -ArgumentList '"${ctx.dir}"'; Start-Sleep 3`,
      ),
    request:
      "Close the File Explorer window that shows the scend-bench folder.",
    check: async (ctx) => {
      const open = await ctx.explorerWindows();
      return [!open.some((w) => ctx.same(w.path, ctx.dir)), ctx.list(open)];
    },
  },
  {
    id: "notepad-close",
    allow: ["close"],
    setup: (ctx) => {
      fs.writeFileSync(path.join(ctx.dir, "saved.txt"), "Already saved.");
      return ctx.ps(
        `Start-Process notepad.exe -ArgumentList '"${path.join(ctx.dir, "saved.txt")}"'; Start-Sleep 3`,
      );
    },
    request: "Close Notepad.",
    check: async (ctx) => {
      const left = Number(
        await ctx.ps(
          "@(Get-Process Notepad -ErrorAction SilentlyContinue | Where-Object MainWindowHandle -ne 0).Count",
        ),
      );
      return [left === 0, left ? "still open" : "closed"];
    },
  },
  {
    id: "paint-line",
    request: (ctx) =>
      `Open Paint, draw a line, and save the picture as line.png in ${ctx.dir}.`,
    check: (ctx) => {
      const file = path.join(ctx.dir, "line.png");
      if (!fs.existsSync(file)) return [false, "no line.png"];
      const colors = ctx.image(file);
      return [colors > 1, colors + " colours"];
    },
  },
];

module.exports = { tasks };
