const API_URL = "https://stock.indianapi.in/ipo";
const CACHE_TTL_MS = 15 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 12 * 1000;
const RETRY_DELAYS_MS = [250, 750];
const CATEGORY_KEYS = ["closed", "active", "listed", "upcoming", "pre_apply"];

let cachedData;
let cachedAt = 0;
let pendingRequest;

class IndianApiIpoServiceError extends Error {
  constructor(code, message, statusCode = 502) {
    super(message);
    this.name = "IndianApiIpoServiceError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

function getApiKey() {
  const key = (process.env.INDIAN_API_KEY || process.env.VITE_INDIAN_API_KEY)?.trim();
  if (!key) throw new IndianApiIpoServiceError("IPO_NOT_CONFIGURED", "IndianAPI credentials are not configured on the backend.", 503);
  return key;
}

function normalizePayload(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new IndianApiIpoServiceError("IPO_INVALID_RESPONSE", "IndianAPI returned an invalid IPO response.");
  }
  if (!CATEGORY_KEYS.some((key) => Object.hasOwn(payload, key))) {
    throw new IndianApiIpoServiceError("IPO_INVALID_RESPONSE", "IndianAPI returned no IPO categories.");
  }
  const categories = Object.fromEntries(CATEGORY_KEYS.map((category) => {
    const records = payload[category];
    if (records == null) return [category, []];
    if (!Array.isArray(records)) throw new IndianApiIpoServiceError("IPO_INVALID_RESPONSE", `IndianAPI category ${category} is not an array.`);
    return [category, records.filter((record) => record && typeof record === "object" && !Array.isArray(record)).map((record) => ({ ...record, apiCategory: category }))];
  }));
  return { categories, issues: CATEGORY_KEYS.flatMap((category) => categories[category]) };
}

function wait(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

async function fetchFresh() {
  const apiKey = getApiKey();
  let lastError;
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      const response = await fetch(API_URL, {
        headers: { Accept: "application/json", "x-api-key": apiKey },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) {
        const retryable = response.status === 408 || response.status === 429 || response.status >= 500;
        if (!retryable || attempt === RETRY_DELAYS_MS.length) throw new IndianApiIpoServiceError("IPO_UPSTREAM_ERROR", `IndianAPI returned HTTP ${response.status}.`, 502);
        await wait(RETRY_DELAYS_MS[attempt]);
        continue;
      }
      let payload;
      try { payload = await response.json(); } catch { throw new IndianApiIpoServiceError("IPO_INVALID_JSON", "IndianAPI returned invalid JSON."); }
      return normalizePayload(payload);
    } catch (error) {
      lastError = error instanceof IndianApiIpoServiceError ? error : new IndianApiIpoServiceError("IPO_PROVIDER_UNAVAILABLE", "Could not reach IndianAPI.");
      if (attempt === RETRY_DELAYS_MS.length) throw lastError;
      await wait(RETRY_DELAYS_MS[attempt]);
    }
  }
  throw lastError;
}

async function getIndianApiIpoData({ forceRefresh = false } = {}) {
  if (!forceRefresh && cachedData && Date.now() - cachedAt < CACHE_TTL_MS) return { ...cachedData, fromCache: true };
  if (pendingRequest) return { ...(await pendingRequest), fromCache: true };
  pendingRequest = fetchFresh().then((data) => {
    cachedData = { ...data, fetchedAt: new Date().toISOString() };
    cachedAt = Date.now();
    return cachedData;
  }).finally(() => { pendingRequest = undefined; });
  return { ...(await pendingRequest), fromCache: false };
}

module.exports = { IndianApiIpoServiceError, getIndianApiIpoData, normalizePayload };
