const $ = (id) => document.getElementById(id);
let catalog,
  apps,
  mode = "overview",
  current,
  running = false;
const call = window.studio;
const views = ["overview", "apps", "tools"];
for (const [name, layer] of Object.entries(smallTide))
  document.querySelector(".tide ." + name).setAttribute("d", layer.d);
function status(text) {
  $("status").textContent = text;
}
function output(text) {
  const pre = document.createElement("pre");
  pre.textContent = text;
  $("output").append(pre);
}
function show(item, button) {
  if (running) return;
  current = item;
  for (const b of $("items").children)
    b.setAttribute("aria-pressed", String(button === b));
  $("detail").scrollTop = 0;
  $("output").replaceChildren();
  status("");
  $("heading").textContent = item?.name || "No matches";
  $("tool").hidden = !item || mode !== "tools";
  $("run").hidden = !item;
  if (!item) {
    $("desc").textContent = "Try a different search.";
    return;
  }
  if (mode === "apps") {
    $("desc").textContent = [item.kind, item.running ? "Running" : "Installed"]
      .filter(Boolean)
      .join(" · ");
    $("run").textContent = "Open app";
  } else {
    $("desc").textContent = item.description;
    $("schema").textContent = JSON.stringify(item.inputSchema, null, 2);
    const fields = item.inputSchema.properties || {};
    const args = {};
    for (const k of item.inputSchema.required || []) {
      const f = fields[k] || {};
      args[k] =
        k === "session"
          ? "Scend"
          : (f.default ??
            f.enum?.[0] ??
            { boolean: false, array: [], object: {}, integer: 0, number: 0 }[
              f.type
            ] ??
            "");
    }
    $("args").value = JSON.stringify(args, null, 2);
    $("run").textContent = "Review and run";
  }
}
function filter() {
  const q = $("search").value.trim().toLowerCase().replaceAll(" ", "_");
  const rows = (mode === "tools" ? catalog?.tools : apps) || [];
  $("items").replaceChildren();
  let first;
  for (const item of rows) {
    if (!item.name.toLowerCase().replaceAll(" ", "_").includes(q)) continue;
    const b = document.createElement("button");
    b.textContent = item.name;
    b.onclick = () => show(item, b);
    $("items").append(b);
    first ??= item;
  }
  const count = $("items").childElementCount;
  $("count").textContent = count + (count === 1 ? " result" : " results");
  $("items").scrollTop = 0;
  show(first, $("items").firstChild);
}
function lock(flag) {
  running = flag;
  for (const id of ["search", "refresh", ...views, "args", "run"])
    $(id).disabled = flag;
  for (const b of document.querySelectorAll("[data-view]")) b.disabled = flag;
  $("cancel").hidden = !flag;
}
async function load(next) {
  if (running) return;
  mode = next;
  current = apps = catalog = null;
  $("count").textContent = "";
  $("summary").hidden = mode !== "overview";
  document.querySelector("main").hidden = document.querySelector(
    ".search",
  ).hidden = mode === "overview";
  for (const id of views)
    $(id).setAttribute("aria-pressed", String(mode === id));
  $("search").value = "";
  $("search").placeholder =
    mode === "apps" ? "Find an app" : "Find a tool, like scroll";
  $("items").replaceChildren();
  $("heading").textContent = "";
  $("desc").textContent = "";
  $("tool").hidden = $("run").hidden = true;
  $("output").replaceChildren();
  lock(true);
  status(mode === "overview" ? "" : "Loading…");
  $("connection").textContent = "Connecting…";
  $("connection").classList.remove("online");
  $("version").textContent = "Cua Driver";
  $("hint").textContent = "";
  try {
    catalog = await call("catalog");
    $("connection").textContent = "Connected";
    $("connection").classList.add("online");
    $("version").textContent = "Cua Driver " + catalog.version;
    $("toolsName").textContent = "Advanced tools · " + catalog.tools.length;
    $("hint").textContent =
      (catalog.themeError ? "Cursor theme didn’t load. " : "") +
      ({
        win32: "Doesn’t work in apps running as administrator.",
        linux:
          "Window tools depend on desktop permissions and session support.",
      }[catalog.platform] || "");
    if (mode === "apps") apps = await call("apps");
    status("");
  } catch (e) {
    if (!catalog) $("connection").textContent = "Unavailable";
    status(
      e.message.replace(
        /^Error invoking remote method 'studio:request': Error: /,
        "",
      ),
    );
  } finally {
    lock(false);
    if (mode !== "overview") {
      $("search").disabled = !(mode === "apps" ? apps : catalog);
      if (!$("search").disabled) filter();
      $("search").focus();
    }
  }
}
for (const id of views) $(id).onclick = () => load(id);
for (const b of document.querySelectorAll("[data-view]"))
  b.onclick = () => load(b.dataset.view);
$("refresh").onclick = () => load(mode);
$("search").oninput = filter;
$("cancel").onclick = () => call("cancel");
for (const b of document.querySelectorAll("[data-help]"))
  b.onclick = () => call("help", b.dataset.help);
$("run").onclick = async () => {
  if (!current || running) return;
  lock(true);
  status("Waiting for Cua Driver…");
  $("output").replaceChildren();
  try {
    if (mode === "apps") status(await call("launch", current.index));
    else {
      const args = $("args").value;
      JSON.parse(args);
      const r = await call("run", { name: current.name, args });
      status(r.error ? "The tool refused" : "Result");
      output(r.text);
      for (const url of r.images || []) {
        const img = document.createElement("img");
        img.src = url;
        img.alt = "Cua Driver result";
        $("output").append(img);
      }
      $("output").scrollIntoView({ block: "start" });
    }
  } catch (e) {
    status(e.message);
  } finally {
    lock(false);
  }
};
load(mode);
