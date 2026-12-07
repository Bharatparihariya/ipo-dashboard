const test = require("node:test");
const assert = require("node:assert/strict");
const { getNextTokenExpiry } = require("../services/indstocksAuthService");

test("calculates the documented 07:00 IST token expiry across calendar days", () => {
  const beforeExpiry = Date.parse("2026-12-07T01:00:00.000Z");
  const afterExpiry = Date.parse("2026-12-07T01:31:00.000Z");

  assert.equal(
    new Date(getNextTokenExpiry(beforeExpiry)).toISOString(),
    "2026-12-07T01:30:00.000Z",
  );
  assert.equal(
    new Date(getNextTokenExpiry(afterExpiry)).toISOString(),
    "2026-12-08T01:30:00.000Z",
  );
});
