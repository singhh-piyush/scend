let workScope = "",
  simulating = false,
  workScreens = { ids: [], choice: "all" };
// With more than one screen: all of them, or one. The main one is first.
function screenOptions(list) {
  const { ids, choice } = workScreens;
  if (ids.length < 2)
    return list.replaceChildren(new Option(tr("Main screen"), ""));
  const option = (label, value) => {
    const on = !workScope && value === choice;
    return new Option(label, "screen:" + value, on, on);
  };
  list.replaceChildren(
    option(tr("All screens"), "all"),
    ...ids.map((id, i) =>
      i
        ? option(tr("Screen {number}", { number: i + 1 }), id)
        : option(tr("Main screen"), "main"),
    ),
  );
}
$("listWindows").onclick = async () => {
  $("listWindows").disabled = true;
  try {
    const rows = await scend.invoke("windows");
    const list = $("workWindow");
    screenOptions(list);
    if (workScope && !rows.some((w) => w.selected))
      list.add(new Option(workScope + " · unavailable", "missing", true, true));
    for (const w of rows)
      list.add(new Option(w.label, w.value, w.selected, w.selected));
    list.focus();
  } catch (e) {
    warning(message(e));
  } finally {
    $("listWindows").disabled = false;
  }
};
$("workWindow").onchange = async () => {
  const list = $("workWindow");
  list.disabled = true;
  try {
    await scend.invoke("windows", list.value);
    if (list.value.startsWith("screen:"))
      workScreens.choice = list.value.slice(7);
  } catch (e) {
    warning(message(e));
    refreshActivity();
  } finally {
    list.disabled = false;
  }
};
function renderActivity({
  simulation,
  entries,
  scope,
  windowSupport,
  screens = [],
  workScreen = "all",
}) {
  workScope = scope || "";
  workScreens = { ids: screens, choice: workScreen };
  $("windowOptions").hidden = !windowSupport;
  const list = $("workWindow");
  screenOptions(list);
  if (workScope)
    list.add(new Option(workScope + " · background", "current", true, true));
  simulating = simulation;
  $("simulate").checked = simulation;
  $("activityCount").textContent = String(entries.length);
  $("activityList").replaceChildren();
  $("clearActivity").hidden = !entries.length;
  const line = (parent, tag, text) => {
    const node = document.createElement(tag);
    node.textContent = text;
    parent.append(node);
    return node;
  };
  if (!entries.length) line($("activityList"), "p", tr("Nothing yet."));
  for (const task of entries) {
    const row = line($("activityList"), "details", "");
    const time = new Date(task.at).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    const stats = [task.provider, time];
    if (task.elapsed != null)
      stats.push((task.elapsed / 1000).toFixed(1) + " s");
    if (task.firstDispatch != null)
      stats.push("First dispatch " + task.firstDispatch + " ms");
    const verified = task.steps.filter((s) => s.state === "Verified").length;
    const replans = task.steps.filter((s) => s.state === "Replanning").length;
    if (verified) stats.push(verified + " verified");
    if (replans) stats.push(replans + " replanned");
    if (task.discarded) stats.push(task.discarded + " skipped");
    if (task.tokens != null)
      stats.push(task.tokens.toLocaleString() + " tokens");
    if (task.usd != null) stats.push("$" + task.usd.toFixed(6));
    const header = line(
      row,
      "summary",
      task.status + " · " + task.steps.length + " steps",
    );
    line(header, "small", stats.join(" · "));
    for (const step of task.steps) {
      line(
        row,
        "p",
        "+" +
          (step.ms / 1000).toFixed(2) +
          " s · " +
          step.action.replaceAll("_", " ") +
          " · " +
          step.state +
          (step.sequence
            ? " · " +
              (step.sequence.sent ?? "?") +
              "/" +
              step.sequence.total +
              " sent"
            : "") +
          (step.duration != null ? " · " + step.duration + " ms" : "") +
          (step.checkMs != null
            ? " (incl. " + step.checkMs + " ms preparation and approval)"
            : ""),
      );
    }
    if (task.hint) line(row, "p", task.hint);
    if (!task.steps.length) line(row, "p", "No desktop input.");
  }
}
async function refreshActivity(op) {
  taskLogs();
  $("simulate").disabled = true;
  try {
    renderActivity(await scend.invoke("activity", op));
  } catch (error) {
    $("simulate").checked = simulating;
    fail(error);
  } finally {
    $("simulate").disabled = false;
  }
}
$("simulate").onchange = () => refreshActivity($("simulate").checked);
$("clearActivity").onclick = () => refreshActivity("clear");
async function taskLogs(op) {
  try {
    const { count } = await scend.invoke("taskLogs", op);
    $("clearTaskLogs").disabled = !count;
    $("clearTaskLogs").textContent = count
      ? tr("Clear {count}", { count })
      : tr("Clear");
  } catch (error) {
    fail(error);
  }
}
$("openTaskLogs").onclick = () => taskLogs("open");
$("clearTaskLogs").onclick = () => taskLogs("clear");
