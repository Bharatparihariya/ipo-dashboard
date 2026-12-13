const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizePayload } = require("../services/indianApiIpoService");

test("normalizes IPO categories and annotates provider category", () => {
  const result = normalizePayload({ active: [{ name: "Example IPO" }], upcoming: null });
  assert.equal(result.categories.active[0].apiCategory, "active");
  assert.deepEqual(result.categories.closed, []);
  assert.equal(result.issues.length, 1);
});

test("rejects an invalid IPO provider payload", () => {
  assert.throws(() => normalizePayload({ data: [] }), { code: "IPO_INVALID_RESPONSE" });
  assert.throws(() => normalizePayload({ active: "invalid" }), { code: "IPO_INVALID_RESPONSE" });
});
