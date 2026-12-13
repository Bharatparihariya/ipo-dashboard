const test = require("node:test");
const assert = require("node:assert/strict");
const {
  getIpoIdentity,
  mergeIpoData,
} = require("../services/ipoAggregationService");

test("uses symbols before normalized names for IPO identity", () => {
  assert.equal(getIpoIdentity({ symbol: "ABC" }), "symbol:abc");
  assert.equal(getIpoIdentity({ name: "Example Industries Limited" }), "name:example");
});

test("merges GMP fields server-side and preserves missing GMP as null", () => {
  const result = mergeIpoData(
    {
      fetchedAt: "2026-12-13T10:00:00.000Z",
      categories: {
        active: [{ name: "Example Industries Limited", issue_price: 100 }],
        upcoming: [{ name: "No GMP Company" }],
      },
    },
    {
      fetchedAt: "2026-12-13T10:01:00.000Z",
      issues: [{ name: "Example Industries Limited", gmp: 25, subscription: "4.2x" }],
    },
  );

  assert.equal(result.categories.active[0].gmp, 25);
  assert.equal(result.categories.active[0].gmpSubscription, "4.2x");
  assert.equal(result.categories.active[0].sources.gmp, "Investorgain");
  assert.equal(result.categories.upcoming[0].gmp, null);
  assert.deepEqual(result.sourceUpdatedAt, {
    indianApi: "2026-12-13T10:00:00.000Z",
    investorgain: "2026-12-13T10:01:00.000Z",
  });
});

test("matches a symbol-bearing IndianAPI record to a name-only GMP record", () => {
  const result = mergeIpoData(
    { fetchedAt: "2026-12-13T10:00:00.000Z", categories: { active: [{ symbol: "EXAMPLE", name: "Example Industries Limited" }] } },
    { fetchedAt: "2026-12-13T10:01:00.000Z", issues: [{ name: "Example Industries Limited", gmp: 42 }] },
  );
  assert.equal(result.categories.active[0].gmp, 42);
});

test("matches parent-company IPO names to their brand alias", () => {
  const result = mergeIpoData(
    { fetchedAt: "2026-12-13T10:00:00.000Z", categories: { active: [{ symbol: "PRISMOYO", name: "Oravel Stays (OYO)" }] } },
    { fetchedAt: "2026-12-13T10:01:00.000Z", issues: [{ name: "OYO", gmp: 0.5 }] },
  );
  assert.equal(result.categories.active[0].gmp, 0.5);
});
