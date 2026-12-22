// Adapt the installed MCP catalog to providers' function declarations.
// Cua owns the action schemas, selectors, preconditions and execution.
const {
  tool,
  narrateTool,
  narrateSteps,
  annotateTool,
  localTools,
  modelSteps,
} = require("./commands");
const { askSteps } = require("./question");
const direct = {
  get_browser_state: [
    "Inspect a connected browser. First bind with pid + window_id. Then read one tab with target_id + tab_id for fresh refs. Never set up a browser automatically.",
    "pid window_id target_id tab_id",
  ],
  browser_click: [
    "Click one fresh ref in the bound tab. Trusted background input only.",
    "target_id tab_id ref",
  ],
  browser_type: [
    "Enter text in a fresh editable ref in the bound tab.",
    "target_id tab_id ref text replace",
  ],
  browser_select: [
    "Select an option in the bound tab by label or value.",
    "target_id tab_id ref label value",
  ],
  browser_navigate: [
    "Navigate a bound tab to a user-requested public HTTPS URL.",
    "target_id tab_id url",
  ],
  list_windows: [
    "Find a window ID and PID for an application. Prefer a known ID.",
    "app pid on_screen_only",
  ],
  get_window_state: [
    "Inspect one window's accessibility tree and fresh element tokens. Narrow with query.",
    "pid window_id query max_elements max_depth",
  ],
  verify_state: [
    "Check the result in a specific window using accessibility predicates.",
    "pid window_id expect timeout_ms stable_samples",
  ],
  run_steps: [
    "Prefer one reviewed run_steps call for consecutive, predictable actions in the same window. End the batch before navigation, an unknown result or a decision. Never include a speculative follow-up. For clicks set only args.name and args.role OR only args.element_token. Never combine them. Use desktop for coordinates and drags. Use pid and window_id alone if known. Otherwise use app or window. Use wait_for for preconditions. Only set expect when the new result is known. Omit expect when a button may change or disappear. Stops on failure. Never retry a sent step.",
    "app window pid window_id steps",
  ],
};
function definitions(tools, live = false, bound = false, extra = []) {
  const result = bound ? [] : [...localTools, ...extra];
  for (const [name, [description, keys]] of Object.entries(direct)) {
    if (bound && !require("./workspace").actions.includes(name)) continue;
    // Live sessions already support postconditions on run_steps. Keep
    // verify_state discoverable through desktop without its large nested
    // schema on every turn. Preserve all validation on the driver side.
    if (live && name === "verify_state") continue;
    const schema = tools?.get(name)?.inputSchema;
    if (!schema?.properties) continue;
    const fields = keys
      .split(" ")
      .filter((k) => !bound || !["app", "window"].includes(k));
    if (schema.required?.some((k) => !fields.includes(k))) continue;
    const properties = Object.fromEntries(
      fields
        .filter((k) => schema.properties[k])
        .map((k) => {
          const field = schema.properties[k];
          if (!live) return [k, field];
          const { description: _, ...compact } = field;
          return [k, compact];
        }),
    );
    if (name === "run_steps") {
      const item = properties.steps?.items?.properties;
      if (!item?.tool?.enum || !item.args) continue;
      // Expand otherwise opaque objects for models that require concrete fields.
      const names = item.tool.enum.filter(
        (n) => tools.has(n) && !["drag", "move_cursor"].includes(n),
      );
      if (!names.length) continue;
      const args = {};
      for (const n of names) {
        const props = tools.get(n)?.inputSchema?.properties || {};
        for (const k of [
          "key",
          "keys",
          "text",
          "value",
          "element_token",
          "ui_tree_revision",
          "direction",
          "amount",
        ]) {
          if (props[k]) {
            const { description: _, ...field } = props[k];
            args[k] = field;
          }
        }
      }
      const string = { type: "string" },
        integer = { type: "integer" };
      const selector = { role: string, name: string };
      const check = {
        type: "object",
        properties: {
          ...selector,
          text: string,
          gone: { type: "boolean" },
          timeout_ms: integer,
        },
      };
      properties.steps = {
        type: "array",
        minItems: 1,
        maxItems: 64,
        items: {
          type: "object",
          required: ["tool", "args"],
          properties: {
            tool: { type: item.tool.type, enum: names },
            args: {
              type: "object",
              properties: { ...selector, nth: integer, ...args },
            },
            wait_for: check,
            ...(item.timeout_ms && {
              timeout_ms: { type: "integer", minimum: 0, maximum: 10000 },
            }),
            expect: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  ...check.properties,
                  value_contains: string,
                  value: string,
                  selected: { type: "boolean" },
                  enabled: { type: "boolean" },
                },
              },
              maxItems: 4,
            },
          },
        },
      };
    }
    result.push({
      type: "function",
      name,
      description:
        bound && name === "run_steps"
          ? "Run a reviewed background sequence in the selected window only. Inspect it first. Use a fresh element_token or a role and name. Stop before a decision and check known outcomes with expect."
          : description,
      parameters: {
        type: "object",
        properties,
        required:
          name === "browser_click"
            ? ["target_id", "tab_id", "ref"]
            : schema.required || [],
      },
    });
  }
  return result;
}
// `extra` holds tools that depend on a setting, such as follow-up questions.
function catalog(cua, live = false, budget = 1500, bound = false, extra = []) {
  const own = [...localTools, ...extra];
  if (!cua.available)
    return !bound && extra.length ? Promise.resolve(own) : undefined;
  // A cold or unavailable driver shouldn't hold up the voice connection.
  // The desktop tool still connects on demand.
  let latest;
  const connection = cua.connect();
  connection.catch(() => {}); // an actual tool call reports startup failures
  const ready = (cua.discovery ?? connection)
    .then((tools) => definitions(tools, live, bound, extra))
    .catch(() => (bound ? [] : own))
    .then((tools) => (latest = tools));
  if (bound) return ready;
  let timer;
  const fallback = new Promise((resolve) => {
    timer = setTimeout(() => resolve(own), budget);
    timer.unref();
  });
  // Only mutable providers can start with a partial catalog. Keep discovery
  // alive after the budget expires, without mutating any in-flight request.
  const initial = Promise.race([ready, fallback]).finally(() =>
    clearTimeout(timer),
  );
  return Object.assign(initial, { ready, current: () => latest ?? initial });
}
const supports = (tools, name) =>
  name === tool.name ||
  name === narrateTool.name ||
  name === annotateTool.name ||
  !!tools?.some((t) => t.name === name);
function requested(tools, name, args) {
  if (!supports(tools, name)) throw Error("Unknown tool");
  if (name === tool.name) return args?.steps;
  if (name === narrateTool.name) return narrateSteps(args);
  if (name === "ask") return askSteps(args);
  if (name === annotateTool.name)
    return [
      {
        action: "annotate",
        marks: args?.marks ?? args,
        ...(args?.done === true && {
          done: true,
          say:
            typeof args.say === "string" ? args.say.trim().slice(0, 300) : "",
        }),
      },
    ];
  if (!args || typeof args !== "object" || Array.isArray(args))
    throw Error("Invalid Cua arguments");
  return [
    { action: "cua", text: JSON.stringify({ tool: name, arguments: args }) },
  ];
}
function actions(tools, name, args) {
  return modelSteps(requested(tools, name, args));
}
module.exports = { catalog, definitions, supports, requested, actions };
