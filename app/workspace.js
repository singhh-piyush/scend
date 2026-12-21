// Window choices never leave the main process except for the local picker.
// The user can work in a different foreground app during a bound task.
const { parseTool } = require("./cua-actions");
const exact = (a, b) =>
  a.pid === b.pid && a.window_id === b.window_id && a.app_name === b.app_name;
const actions = ["get_window_state", "verify_state", "run_steps"];
function choices(data, display) {
  return (data.windows || [])
    .filter(
      (w) =>
        w.pid !== process.pid &&
        w.app_name &&
        [w.pid, w.window_id].every((n) => Number.isSafeInteger(n) && n > 0) &&
        !w.minimized &&
        w.is_on_screen !== false &&
        w.bounds?.width > 0 &&
        w.bounds?.height > 0,
    )
    .map((w) => ({
      pid: w.pid,
      window_id: w.window_id,
      app_name: w.app_name,
      label: [display(w.bounds), w.app_name, w.title?.slice(0, 100)]
        .filter(Boolean)
        .join(" · "),
    }));
}
function restricted(step, target) {
  if (step?.action !== "cua")
    throw Error(
      "Background window · Only reviewed window tools are available.",
    );
  const { tool, arguments: args = {} } = parseTool(step.text);
  const fields = {
    get_window_state: ["query", "max_elements", "max_depth"],
    verify_state: ["expect", "timeout_ms", "stable_samples"],
    run_steps: ["steps"],
  };
  if (
    !actions.includes(tool) ||
    Object.keys(args).some(
      (k) => !["pid", "window_id", ...fields[tool]].includes(k),
    ) ||
    ["pid", "window_id"].some(
      (k) => Object.hasOwn(args, k) && args[k] !== target[k],
    )
  )
    throw Error("Background window · Request outside the selected window.");
  return {
    action: "cua",
    text: JSON.stringify({
      tool,
      arguments: { ...args, pid: target.pid, window_id: target.window_id },
    }),
  };
}
async function confirmTarget(cua, target, signal) {
  const list = await cua.call(
    "list_windows",
    { pid: target.pid, on_screen_only: true },
    signal,
  );
  signal.throwIfAborted();
  if (
    !list.windows?.some(
      (w) => exact(w, target) && !w.minimized && w.is_on_screen !== false,
    )
  )
    throw Error("Background window · Window unavailable. Select it again.");
}
function summary(step, target) {
  const { tool, arguments: args } = parseTool(step.text);
  const title = "Background · " + target.app_name;
  if (tool === "run_steps")
    return (
      title +
      "\n" +
      args.steps
        .map(
          (s, i) =>
            i +
            1 +
            ". " +
            s.tool.replaceAll("_", " ") +
            (s.expect?.length ? " · check result" : ""),
        )
        .join("\n")
    );
  return (
    title +
    "\n" +
    (tool === "verify_state" ? "Check the result" : "Read window controls")
  );
}
function instructions(target) {
  return (
    "Background window only. Desktop pixels are withheld. The image is a placeholder. Use only get_window_state, verify_state and run_steps with pid " +
    target.pid +
    " and window_id " +
    target.window_id +
    ". Inspect controls first. Use names or fresh tokens. Never use global input or shortcuts. Verify using returned observations. If unsupported, explain and stop."
  );
}
function nextStep(steps, remaining) {
  const discarded = remaining?.length
    ? "Not executed in the previous plan: " +
      remaining.join(", ") +
      ". Check the original goal against the new screen. Replan unfinished work from current targets only. Never replay a batch or claim a skipped action succeeded. "
    : "";
  if (!steps?.length) return discarded;
  const last = steps.at(-1);
  const caution = steps.some((s) =>
    ["Dispatching", "Unconfirmed"].includes(s.state),
  );
  const evidence = steps
    .slice(-5)
    .map(
      (s) =>
        s.action +
        " " +
        s.state +
        (s.sequence
          ? " (" + (s.sequence.sent ?? "?") + "/" + s.sequence.total + " sent)"
          : ""),
    )
    .join(", ");
  return (
    discarded +
    (last.state === "Waited"
      ? "Waiting does not finish a task. If the next control is ready, continue now. "
      : "") +
    "Recent execution record: " +
    evidence +
    ". " +
    (caution
      ? "Inspect uncertain effects before continuing. Never replay dispatched steps."
      : last.state === "Verified"
        ? "Plan only remaining work. Skip checks already satisfied."
        : "Check the outcome before continuing. A sent action is not proof of success.")
  );
}
function diagnostic(task) {
  if (task.remaining?.length && task.status === "Check result")
    return "Part of the previous plan was skipped. Check the current screen before continuing.";
  const last = task.steps.at(-1);
  if (
    last?.state === "Unconfirmed" ||
    last?.state === "Dispatching" ||
    task.status === "Check result"
  )
    return "Check the last change in the app before retrying. It may have already run.";
  return (
    {
      "Stopped · Background":
        "Check that the selected window is open and supports background actions.",
      "Stopped · Driver":
        "Check Apps & tools and system permissions. Refresh the target before retrying.",
      "Stopped · Destination": "Check the app name or give a website address.",
      "Stopped · Provider": "Check your connection, model access and quota.",
      "Stopped · Input check":
        "Return to the intended window and inspect the target before resuming.",
      "Stopped · Keyboard":
        "Wait for keyboard input to finish before continuing.",
      "Stopped · Held key": "Release the shortcut and submit again.",
    }[task.status] || ""
  );
}
module.exports = {
  summary,
  choices,
  restricted,
  confirmTarget,
  instructions,
  nextStep,
  diagnostic,
  actions,
};
