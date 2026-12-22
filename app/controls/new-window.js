// "Open Notepad and type hello" needs no look at the screen in between, if
// what was typed can only land in an empty text field of the window that this
// step just opened. These rules decide that. Anything else, or any doubt,
// stops the batch and shows the model the new window, as before.
const { setTimeout: delay } = require("node:timers/promises");

const keyboard = new Set(["type", "press", "wait"]);
// Clicks and drags were planned without seeing the window, so they have to
// wait. The first input must be typing: a shortcut could hit anything.
function plannable(steps) {
  return (
    steps.length > 0 &&
    steps[0].action === "type" &&
    steps.every((s) => keyboard.has(s.action))
  );
}
// Calculator has no text field. Digits and operators can only calculate.
const calculator = (app, steps) =>
  /^calculator(?:app)?$/i.test(app?.name || "") &&
  /^[\d\s.,+\-*/%()=]+$/.test(steps[0].text);

// steps: what is left of the batch. opened(): the window this launch opened,
// if it still exists. active(): the window in front.
async function mayContinue(
  steps,
  { opened, active, app, blank, signal, sleep = delay, tries = 6 },
) {
  if (!plannable(steps)) return false;
  // A new window can take a moment to put the cursor in its field.
  for (let i = 0; i < tries; i++) {
    if (i) await sleep(150, undefined, { signal });
    signal?.throwIfAborted();
    const window = opened();
    if (!window || active() !== window) return false;
    const ready = calculator(app(), steps) || (await blank()) === true;
    signal?.throwIfAborted();
    if (ready) return active() === window;
  }
  return false;
}
module.exports = { mayContinue };
