const {
  getIndianApiIpoData,
} = require("./indianApiIpoService");
const {
  getInvestorgainIpoData,
} = require("./investorgainIpoService");

const CACHE_TTL_MS = 5 * 60 * 1000;

let cachedData;
let cachedAt = 0;
let pendingRequest;

function normalizeIdentity(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/\b(private|limited|ltd|pvt|india|industries|industry)\b/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function firstValue(record, keys) {
  for (const key of keys) {
    const value = record?.[key];
    if (value !== null && value !== undefined && value !== "") return value;
  }
  return null;
}

function getIpoIdentity(record) {
  const symbol = firstValue(record, ["symbol", "Symbol", "ipo_symbol"]);
  if (symbol) return `symbol:${String(symbol).trim().toLowerCase()}`;

  const name = firstValue(record, [
    "name",
    "companyName",
    "company_name",
    "ipo_name",
    "~ipo_name",
  ]);
  const normalizedName = normalizeIdentity(name);
  return normalizedName ? `name:${normalizedName}` : null;
}

function getIpoIdentities(record) {
  const identities = [];
  const symbol = firstValue(record, ["symbol", "Symbol", "ipo_symbol"]);
  if (symbol) identities.push(`symbol:${String(symbol).trim().toLowerCase()}`);

  const name = firstValue(record, [
    "name",
    "companyName",
    "company_name",
    "ipo_name",
    "~ipo_name",
  ]);
  const normalizedName = normalizeIdentity(name);
  if (normalizedName) identities.push(`name:${normalizedName}`);

  // Providers may use a parent-company name on one side and a public brand
  // name on the other, e.g. "Oravel Stays (OYO)" versus "OYO".
  const aliases = String(name || "").match(/\(([^)]+)\)/g) || [];
  for (const alias of aliases) {
    const normalizedAlias = normalizeIdentity(alias.replace(/[()]/g, ""));
    if (normalizedAlias) identities.push(`name:${normalizedAlias}`);
  }
  return identities;
}

function mergeGmpRecord(ipo, gmp) {
  if (!gmp) {
    return {
      ...ipo,
      gmp: null,
      gmpPercentage: null,
      gmpLow: null,
      gmpHigh: null,
      gmpSubscription: null,
      gmpUpdatedAt: null,
      sources: { ipo: "IndianAPI", gmp: null },
    };
  }

  return {
    ...ipo,
    gmp: gmp.gmp ?? null,
    gmpPercentage: gmp.gmpPercentage ?? null,
    gmpLow: gmp.gmpLow ?? null,
    gmpHigh: gmp.gmpHigh ?? null,
    gmpSubscription: gmp.subscription ?? null,
    gmpUpdatedAt: gmp.lastUpdated || null,
    gmpSourcePath: gmp.sourcePath || null,
    sources: { ipo: "IndianAPI", gmp: "Investorgain" },
  };
}

function mergeIpoData(indianData, gmpData) {
  const gmpByIdentity = new Map();
  for (const record of gmpData.issues || []) {
    for (const identity of getIpoIdentities(record)) {
      gmpByIdentity.set(identity, record);
    }
  }

  const mergeRecords = (records) => records.map((record) => {
    const gmp = getIpoIdentities(record)
      .map((identity) => gmpByIdentity.get(identity))
      .find(Boolean);
    return mergeGmpRecord(record, gmp || null);
  });

  const categories = Object.fromEntries(
    Object.entries(indianData.categories).map(([category, records]) => [
      category,
      mergeRecords(records),
    ]),
  );

  return {
    categories,
    issues: Object.values(categories).flat(),
    fetchedAt: new Date().toISOString(),
    sourceUpdatedAt: {
      indianApi: indianData.fetchedAt || null,
      investorgain: gmpData.fetchedAt || null,
    },
    sources: gmpData.fetchedAt ? ["IndianAPI", "Investorgain"] : ["IndianAPI"],
  };
}

async function fetchUnifiedData({ forceRefresh = false } = {}) {
  const [indianResult, gmpResult] = await Promise.allSettled([
    getIndianApiIpoData({ forceRefresh }),
    getInvestorgainIpoData({ forceRefresh }),
  ]);

  if (indianResult.status === "rejected") throw indianResult.reason;

  const gmpData = gmpResult.status === "fulfilled"
    ? gmpResult.value
    : { issues: [], fetchedAt: null };
  const merged = mergeIpoData(indianResult.value, gmpData);

  return {
    ...merged,
    providerStatus: {
      indianApi: "available",
      investorgain: gmpResult.status === "fulfilled" ? "available" : "unavailable",
    },
    providerErrors: gmpResult.status === "rejected"
      ? { investorgain: "GMP data is temporarily unavailable." }
      : {},
  };
}

async function getUnifiedIpoData({ forceRefresh = false } = {}) {
  if (!forceRefresh && cachedData && Date.now() - cachedAt < CACHE_TTL_MS) {
    return { ...cachedData, fromCache: true };
  }

  const sharedPendingRequest = Boolean(pendingRequest);
  if (!pendingRequest) {
    pendingRequest = fetchUnifiedData({ forceRefresh })
      .then((data) => {
        cachedData = data;
        cachedAt = Date.now();
        return data;
      })
      .finally(() => {
        pendingRequest = undefined;
      });
  }

  const data = await pendingRequest;
  return { ...data, fromCache: sharedPendingRequest };
}

module.exports = {
  getIpoIdentity,
  getIpoIdentities,
  mergeIpoData,
  getUnifiedIpoData,
};
