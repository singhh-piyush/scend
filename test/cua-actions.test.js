const test = require("node:test");
const assert = require("node:assert/strict");
test("driver argument errors ran nothing and go back to the model", () => {
  const { argumentError } = require("../app/cua-actions");
  assert.equal(
    argumentError("Cua Driver · Missing required integer field: pid"),
    true,
  );
  assert.equal(
    argumentError(
      "Cua Driver · hotkey: invalid arguments: text was unexpected",
    ),
    true,
  );
  // A failure after the input went out is not one.
  assert.equal(
    argumentError("Cua Driver · Click failed: window closed"),
    false,
  );
  assert.equal(argumentError("Missing required integer field: pid"), false);
});
