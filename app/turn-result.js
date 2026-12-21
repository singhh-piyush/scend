// A provider ending its turn doesn't verify an OS action. Keep the
// session available, but don't store a fabricated answer in conversation.
function unconfirmed(client, attempted) {
  client.done(
    attempted
      ? "No final confirmation. Check the last action before continuing."
      : "No answer received. No action was sent.",
    false,
    "Check result",
  );
}

const skipped =
  "Not executed. Inspect the updated screen and plan only the remaining work. Never repeat an input already sent.";

function reminder(goal) {
  return typeof goal === "string" && goal.trim() && goal.length <= 2048
    ? "Current request (context only, do not restart): " + JSON.stringify(goal)
    : "";
}

module.exports = { unconfirmed, skipped, reminder };
