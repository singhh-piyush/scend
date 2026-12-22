// Answers the bar's request to see the screen (getDisplayMedia).

// The screen source that shows display `id`. Windows can leave a source's
// display_id empty, so a source that can't be any other display counts too.
// Null rather than a guess: the model must never see and click by the wrong
// screen.
function sourceFor(sources, displays, id) {
  const exact = sources.find((s) => s.display_id === String(id));
  if (exact) return exact;
  const others = new Set(
    displays.filter((d) => d.id !== id).map((d) => String(d.id)),
  );
  const rest = sources.filter((s) => !others.has(s.display_id));
  return rest.length === 1 ? rest[0] : null;
}

// Electron takes one answer per request. An object without a video throws and
// still uses the answer up, so "no" is null, and nothing answers twice.
// `find` gives the source, or null to refuse.
function displayHandler(find, warn = console.warn) {
  return async (request, callback) => {
    let video = null;
    try {
      video = await find(request);
    } catch (e) {
      warn("Screen sharing:", e.message);
    }
    callback(video ? { video } : null);
  };
}

module.exports = { sourceFor, displayHandler };
