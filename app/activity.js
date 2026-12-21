function updateScope(name) {
  workScope = name || "";
  taskStrip();
}
let simulating = false,
  changing = false;
function taskStrip() {
  const mode = changing
    ? [tr("Changing the request"), tr("Cancel")]
    : simulating
      ? [tr("Simulation · Nothing runs"), tr("Stop simulating")]
      : workScope
        ? [
            tr("Window · {name}", { name: workScope }),
            tr("Use the main screen"),
          ]
        : null;
  $("modeTag").hidden = !mode;
  if (mode) {
    $("modeText").textContent = mode[0];
    $("modeTag").title = mode[1];
    $("modeTag").setAttribute("aria-label", mode[0] + " · " + mode[1]);
  }
  refresh();
}
$("modeTag").onclick = () => {
  if (changing) scend.send("stop");
  else if (simulating) scend.invoke("activity", false).catch(fail);
  else if (workScope) scend.invoke("windows", "").catch(fail);
};
