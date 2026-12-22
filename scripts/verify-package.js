// Cross-packaging needs the destination's optional Koffi dependency too.
const { copyFileSync, existsSync, mkdirSync } = require("node:fs");
const { join } = require("node:path");
const { verifySources } = require("./verify-sources");
module.exports = async ({
  appOutDir,
  electronPlatformName,
  arch,
  packager,
}) => {
  const cpu = require("builder-util").Arch[arch];
  const root = join(appOutDir, "resources");
  if (
    !existsSync(
      join(
        root,
        "cua",
        electronPlatformName === "win32" ? "cua-driver.exe" : "cua-driver",
      ),
    )
  )
    throw Error("Missing Cua Driver");
  const entries = verifySources(
    join(root, "app.asar"),
    packager.projectDir,
    electronPlatformName === "linux" ? ["packaging/omarchy/scend.lua"] : [],
  );
  const extra = entries.find(
    (s) => !/^\/(app|assets|node_modules|package\.json)(\/|$)/.test(s),
  );
  if (extra || !entries.includes("/app/main.js"))
    throw Error(
      "Unexpected package contents: " + (extra || "missing app/main.js"),
    );
  const buildTool = entries.find((s) =>
    /\/node_modules\/(?:@electron\/asar|electron-builder|electron-winstaller|glob)\/package\.json$/.test(
      s,
    ),
  );
  if (buildTool)
    throw Error("Unexpected build dependency in app: " + buildTool);
  for (const file of [
    "/assets/icon.png",
    "/app/bar-bounds.js",
    "/app/reply.js",
    "/node_modules/marked/lib/marked.umd.js",
    "/app/gateway-url.js",
    "/app/chat-stream.js",
    "/app/controls/review-preload.js",
    "/app/controls/review.html",
    "/app/controls/review.css",
    "/app/controls/linux.js",
    "/app/controls/windows.js",
    "/app/label-worker.js",
    "/node_modules/tesseract-wasm/dist/tesseract-core.wasm",
    "/node_modules/phonon-tts/THIRD_PARTY_LICENSES.md",
    "/node_modules/phonon-tts/wasm-threads/phonon_tts.js",
    "/node_modules/phonon-tts/wasm-threads/phonon_tts_bg.wasm",
    "/node_modules/tesseract-wasm/dist/tesseract-core-fallback.wasm",
    "/node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
  ]) {
    if (!entries.includes(file))
      throw Error("Missing application file: " + file);
  }
  if (electronPlatformName === "linux") {
    // Keep the standalone icon for desktop launchers. Listing it in
    // extraResources removes the copy used by the approval and tools windows.
    mkdirSync(join(root, "assets"), { recursive: true });
    copyFileSync(
      join(packager.projectDir, "assets/icon.png"),
      join(root, "assets/icon.png"),
    );
    if (!existsSync(join(root, "app.asar.unpacked", "app", "linux-startup.js")))
      throw Error(
        "The MCP launcher needs the Linux startup module outside ASAR.",
      );
    if (!existsSync(join(root, "app.asar.unpacked", "app", "gnome-portal.py")))
      throw Error(
        "The GNOME desktop portal helper must be available to Python.",
      );
    // The bar's X input region loads libX11 through koffi.
    koffi(root, electronPlatformName, cpu);
    return;
  }
  koffi(root, electronPlatformName, cpu);
};

function koffi(root, platform, cpu) {
  const name = "koffi-" + platform + "-" + cpu;
  if (
    !existsSync(
      join(
        root,
        "app.asar.unpacked",
        "node_modules",
        "@koromix",
        name,
        platform + "_" + cpu,
        "koffi.node",
      ),
    )
  )
    throw Error(
      "Missing " +
        name +
        ". Install dependencies on the target platform before packaging.",
    );
}
