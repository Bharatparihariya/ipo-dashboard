const API_URL = "https://stock.indianapi.in/ipo";
const CACHE_NAME = "ipodesk-ipo-api-v1";
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_TIMESTAMP_HEADER = "x-ipodesk-cached-at";

export const IPO_CATEGORY_LABELS = Object.freeze({
  closed: "Closed",
  active: "Active",
  listed: "Listed",
  upcoming: "Upcoming",
  pre_apply: "Pre-Apply",
});

async function readCachedData() {
  if (!globalThis.caches) return null;

  try {
    const cache = await globalThis.caches.open(CACHE_NAME);
    const response = await cache.match(API_URL);
    if (!response) return null;

    const cachedAt = Number(response.headers.get(CACHE_TIMESTAMP_HEADER));
    const now = Date.now();
    if (!Number.isFinite(cachedAt) || cachedAt > now || now - cachedAt >= CACHE_TTL_MS) {
      await cache.delete(API_URL);
      return null;
    }

    return { data: await response.json(), cachedAt };
  } catch (error) {
    console.warn("Unable to read cached IPO data; requesting a fresh response.", error);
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

export async function getIpoData({ forceRefresh = false } = {}) {
  const apiKey = import.meta.env.VITE_INDIAN_API_KEY?.trim();

  if (!apiKey) {
    throw new Error(
      "IndianAPI key is missing. Add VITE_INDIAN_API_KEY to your .env file.",
    );
  }

  const cached = forceRefresh ? null : await readCachedData();
  let data;
  let fetchedAt;

  if (cached) {
    data = cached.data;
    fetchedAt = cached.cachedAt;
  } else {
    const response = await fetch(API_URL, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "x-api-key": apiKey,
      },
    });

    if (!response.ok) {
      throw new Error(`IndianAPI error: ${response.status} ${response.statusText}`);
    }

    try {
      data = await response.json();
    } catch {
      throw new Error("IndianAPI returned an invalid JSON response.");
    }

    fetchedAt = Date.now();
  }

  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Invalid IndianAPI response: expected an IPO categories object.");
  }

  const categoryKeys = Object.keys(IPO_CATEGORY_LABELS);
  if (!categoryKeys.some((category) => Object.hasOwn(data, category))) {
    throw new Error("Invalid IndianAPI response: no IPO category arrays were found.");
  }

  const categories = Object.fromEntries(
    categoryKeys.map((category) => {
      const records = data[category];
      if (records == null) {
        return [category, []];
      }
      if (!Array.isArray(records)) {
        throw new Error(
          `Invalid IndianAPI response: "${category}" must be an array.`,
        );
      }
      return [
        category,
        records.map((ipo, index) => {
          if (!ipo || typeof ipo !== "object" || Array.isArray(ipo)) {
            throw new Error(
              `Invalid IndianAPI response: ${category}[${index}] is not an IPO object.`,
            );
          }
          return { ...ipo, apiCategory: category };
        }),
      ];
    }),
  );

  if (!cached) await writeCachedData(data, fetchedAt);

  return {
    categories,
    issues: categoryKeys.flatMap((category) => categories[category]),
    fromCache: Boolean(cached),
    fetchedAt: new Date(fetchedAt).toISOString(),
  };
}
