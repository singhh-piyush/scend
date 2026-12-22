// One tooltip for the whole window. It shows an element's `data-tip`, or a
// setting's hint while that is folded away. A button with only an icon gets
// its name too. Clicking a setting's name still opens its hint for good.
const tip = document.createElement("div");
tip.id = "tooltip";
tip.setAttribute("role", "tooltip");
tip.popover = "manual";
document.body.append(tip);

const tipped = "[data-tip], .name[aria-expanded='false']";
let tipFor = null,
  pressed = null,
  tipTimer,
  tipClosed = -Infinity;

function tipText(element) {
  if (element.dataset.tip) return element.dataset.tip;
  const hint = element.parentElement.querySelector(".tip");
  // .keep hints are already on screen.
  return element.parentElement.classList.contains("keep") || hint?.hidden
    ? ""
    : hint?.textContent.trim().replace(/\s+/g, " ") || "";
}
function hideTip() {
  clearTimeout(tipTimer);
  if (tip.matches(":popover-open")) {
    tip.hidePopover();
    tipClosed = performance.now();
  }
  tipFor = null;
}
function showTip(element) {
  const text = tipText(element);
  if (!text || !element.isConnected) return;
  const name = element.innerText.trim() ? "" : element.ariaLabel;
  tip.replaceChildren();
  if (name) {
    const title = document.createElement("b");
    title.textContent = name;
    tip.append(title);
  }
  tip.append(text);
  tip.showPopover();
  // Beside the sidebar's entries, under everything else, inside the window.
  const at = element.getBoundingClientRect();
  const { width, height } = tip.getBoundingClientRect();
  const fit = (v, size, room) => Math.max(8, Math.min(v, room - size - 8));
  const beside = !!element.closest("#navigation");
  const under = at.bottom + 6 + height + 8 <= innerHeight;
  const x = beside ? at.right + 8 : at.left;
  const y = beside
    ? at.top + (at.height - height) / 2
    : under
      ? at.bottom + 6
      : at.top - height - 6;
  tip.style.left = fit(x, width, innerWidth) + "px";
  tip.style.top = fit(y, height, innerHeight) + "px";
}
function waitTip(element, delay) {
  if (element === tipFor) return;
  hideTip();
  if (!element) return;
  tipFor = element;
  tipTimer = setTimeout(() => showTip(element), delay);
}
const tippedAt = (target) => target.closest?.(tipped) || null;
document.addEventListener("pointerover", (e) => {
  if (e.pointerType === "touch") return;
  // A click needs no explanation until the pointer comes back.
  if (tippedAt(e.target) !== pressed) pressed = null;
  if (pressed) return;
  // Moving on from one tooltip to the next shows it at once.
  const open = tip.matches(":popover-open");
  waitTip(
    tippedAt(e.target),
    open || performance.now() - tipClosed < 250 ? 0 : 450,
  );
});
document.documentElement.addEventListener("pointerleave", hideTip);
document.addEventListener("focusin", (e) => {
  const element = tippedAt(e.target);
  if (!element) return hideTip();
  element.setAttribute("aria-description", tipText(element));
  if (element.matches(":focus-visible")) waitTip(element, 0);
});
document.addEventListener("focusout", hideTip);
for (const type of ["pointerdown", "keydown", "scroll", "wheel"])
  document.addEventListener(type, hideTip, { capture: true, passive: true });
document.addEventListener(
  "pointerdown",
  (e) => (pressed = tippedAt(e.target)),
  true,
);
window.addEventListener("blur", hideTip);
