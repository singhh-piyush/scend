// A made-up registration form for scripts/bench-marks.js, drawn off screen.
//   npx electron scripts/form-fixture.js
const fs = require("node:fs"),
  path = require("node:path");
const { fixture } = require("./pointing");
const W = 1440,
  H = 900;
// id, label, left, top, width
const fields = [
  ["given", "Given name(s)", 90, 170, 300],
  ["surname", "Family name", 420, 170, 300],
  ["born", "Date of birth", 90, 250, 300],
  ["documentNumber", "Travel document no.", 420, 250, 300],
  ["address1", "Street and house number", 90, 380, 630],
  ["address2", "Address line 2 (optional)", 90, 460, 300],
  ["postcode", "Postcode", 420, 460, 140],
  ["city", "City", 580, 460, 140],
  ["account", "Account number", 90, 590, 630],
  ["bic", "BIC / SWIFT", 90, 670, 300],
  ["bank", "Bank", 420, 670, 300],
  ["contactName", "Next of kin", 830, 170, 480],
  ["contactPhone", "Their phone number", 830, 250, 480],
  ["notes", "Remarks", 830, 380, 480],
];
const submit = [1130, 800, 180, 44];
// The label above a field counts as the field.
function formBox(id) {
  if (id === "submit") {
    const [x, y, w, h] = submit;
    return [x, y, x + w, y + h];
  }
  const [, , x, y, w] = fields.find((f) => f[0] === id);
  return [x, y - 24, x + w, y + 40];
}
const html = `<meta charset=utf-8><style>*{box-sizing:border-box}body{margin:0;font:15px Segoe UI;background:#eef0f3;color:#1d2330}
header{height:56px;background:#17365c;color:#fff;padding:16px 90px;font-size:18px}h2,label,div,button{position:absolute;margin:0}
h2{font-size:18px;font-weight:600}div{background:#fff;border:1px solid #a9b1bd;border-radius:4px;height:40px}
main{position:absolute;inset:80px 60px 30px;background:#fff;border-radius:6px}button{background:#17365c;color:#fff;border:0;border-radius:4px;font:inherit}</style>
<header>Exchange programme registration</header><main></main>
<h2 style="left:90px;top:104px">About you</h2><h2 style="left:90px;top:318px">Where you live</h2>
<h2 style="left:90px;top:528px">Refunds</h2><h2 style="left:830px;top:104px">Other people</h2><h2 style="left:830px;top:318px">Anything else</h2>
${fields.map(([, l, x, y, w]) => `<label style="left:${x}px;top:${y - 24}px">${l}</label><div style="left:${x}px;top:${y}px;width:${w}px"></div>`).join("")}
<button style="left:${submit[0]}px;top:${submit[1]}px;width:${submit[2]}px;height:${submit[3]}px">Review and send</button>
<button style="left:980px;top:800px;width:130px;height:44px;background:#dfe3e9;color:#1d2330">Save for later</button>`;
async function draw() {
  const { app, BrowserWindow } = require("electron");
  await app.whenReady();
  const win = new BrowserWindow({
    width: W,
    height: H,
    show: false,
    frame: false,
    useContentSize: true,
    webPreferences: { offscreen: { deviceScaleFactor: 1 } },
  });
  await win.loadURL("data:text/html," + encodeURIComponent(html));
  await new Promise((resolve) => setTimeout(resolve, 400));
  const image = await win.webContents.capturePage(undefined, {
    stayHidden: true,
  });
  fs.writeFileSync(fixture("win-form"), image.toPNG({ scaleFactor: 1 }));
  console.log(path.relative(".", fixture("win-form")), image.getSize());
  app.quit();
}
module.exports = { formBox, html };
if (
  process.argv.some((a) => path.resolve(a) === __filename) &&
  process.versions.electron &&
  !process.argv.some((a) => a.includes("bench-marks"))
)
  draw();
