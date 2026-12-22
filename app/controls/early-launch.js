// The driver can take more than four seconds to answer a launch, long after
// the app's window is in front. Go on as soon as that window can be seen.
const { setTimeout: delay } = require("node:timers/promises");

const plain = (text) =>
  String(text || "")
    .trim()
    .toLowerCase();
// "Untitled - Paint" and "Calculator" name their app last. A notification or
// another app that comes up meanwhile doesn't match.
function shows(window, name) {
  const wanted = plain(name);
  const title = plain(
    String(window?.title || "")
      .split(/ [-–—] /)
      .at(-1),
  );
  return !!wanted && [title, plain(window?.app?.name)].includes(wanted);
}

// pending: the driver's answer. front(): the window in front. before: the
// windows that were there already. sent(): whether the launch has gone out,
// since the person may still be deciding on a card.
async function launched(
  pending,
  name,
  { front, before, sent, signal, sleep = delay },
) {
  let answered = false;
  const answer = pending.finally(() => (answered = true));
  const look = async () => {
    let seen = null;
    while (!answered) {
      await sleep(80, undefined, { signal });
      const window = sent() ? front() : null;
      const id =
        window?.hwnd && !before.has(window.hwnd) && shows(window, name)
          ? window.hwnd
          : null;
      // Twice in a row, so a splash that is replaced at once doesn't count.
      if (id && id === seen) return { active: true, early: true };
      seen = id;
    }
    return answer;
  };
  // A failure after the window came up changes nothing.
  answer.catch(() => {});
  return Promise.race([answer, look()]);
}
module.exports = { launched };
