
const API_BASE_URL = (
  import.meta.env.VITE_STOCK_API_URL || "http://localhost:5000"
).replace(/\/+$/, "");
const API_URL = `${API_BASE_URL}/api/ipos`;
const CACHE_NAME = "ipodesk-ipo-api-v1";
const CACHE_TTL_MS = 15 * 60 * 1000;
const CACHE_TIMESTAMP_HEADER = "x-ipodesk-cached-at";

export const IPO_CATEGORY_LABELS = Object.freeze({
  closed: "Closed",
  active: "Active",
  listed: "Listed",
  upcoming: "Upcoming",
  pre_apply: "Pre-Apply",
});

// =====================================
// IndianAPI Cache
// =====================================

async function readCachedData() {
  if (!globalThis.caches) return null;

  try {
    const cache = await globalThis.caches.open(CACHE_NAME);
    const response = await cache.match(API_URL);

    if (!response) return null;

    const cachedAt = Number(
      response.headers.get(CACHE_TIMESTAMP_HEADER)
    );

    const now = Date.now();

    if (
      !Number.isFinite(cachedAt) ||
      cachedAt > now ||
      now - cachedAt >= CACHE_TTL_MS
    ) {
      await cache.delete(API_URL);
      return null;
    }

    return {
      data: await response.json(),
      cachedAt,
    };
  } catch (error) {
    console.warn(
      "Unable to read cached IPO data; requesting a fresh response.",
      error
    );
    return null;
  }
}
async function writeCachedData(data, fetchedAt) {
  if (!globalThis.caches) return;

  try {
    const cache = await globalThis.caches.open(CACHE_NAME);

    const response = new Response(JSON.stringify(data), {
      headers: {
        "Content-Type": "application/json",
        [CACHE_TIMESTAMP_HEADER]: String(fetchedAt),
      },
    });

    await cache.put(API_URL, response);
  } catch (error) {
    console.warn("Unable to cache IPO data.", error);
  }
}

// =====================================
// IndianAPI IPO Data
// =====================================

export async function getIpoData({ forceRefresh = false } = {}) {
  const cached = forceRefresh ? null : await readCachedData();

  let data;
  let fetchedAt;

  if (cached) {
    data = cached.data;
    fetchedAt = cached.cachedAt;
  } else {
    const response = await fetch(`${API_URL}${forceRefresh ? "?refresh=true" : ""}`, { headers: { Accept: "application/json" } });

    if (!response.ok) throw new Error(`IPO server error: ${response.status} ${response.statusText}`);

    try {
      const result = await response.json();
      if (!result?.success || !result.data) throw new Error(result?.error?.message || "IPO server returned an invalid response.");
      data = result.data.categories ? Object.fromEntries(Object.entries(result.data.categories)) : result.data;
      fetchedAt = result.meta?.fetchedAt || result.data.fetchedAt || Date.now();
    } catch (error) {
      if (error instanceof Error && error.message !== "Unexpected end of JSON input") throw error;
      throw new Error("IndianAPI returned an invalid JSON response.");
    }

    fetchedAt ||= Date.now();
  }

  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error(
      "Invalid IndianAPI response: expected an IPO categories object."
    );
  }

  const categoryKeys = Object.keys(IPO_CATEGORY_LABELS);

  if (!categoryKeys.some((category) => Object.hasOwn(data, category))) {
    throw new Error(
      "Invalid IndianAPI response: no IPO category arrays were found."
    );
  }

  const categories = Object.fromEntries(
    categoryKeys.map((category) => {
      const records = data[category];

      if (records == null) {
        return [category, []];
      }

      if (!Array.isArray(records)) {
        throw new Error(
          `Invalid IndianAPI response: "${category}" must be an array.`
        );
      }

      return [
        category,
        records.map((ipo, index) => {
          if (!ipo || typeof ipo !== "object" || Array.isArray(ipo)) {
            throw new Error(
              `Invalid IndianAPI response: ${category}[${index}] is not an IPO object.`
            );
          }

          return {
            ...ipo,
            apiCategory: category,
          };
        }),
      ];
    })
  );

  if (!cached) {
    await writeCachedData(data, fetchedAt);
  }

  return {
    categories,
    issues: categoryKeys.flatMap(
      (category) => categories[category]
    ),
    fromCache: Boolean(cached),
    fetchedAt: new Date(fetchedAt).toISOString(),
  };
}
