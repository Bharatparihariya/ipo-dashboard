const API_BASE_URL = (
  import.meta.env.VITE_STOCK_API_URL || "http://localhost:5000"
).replace(/\/+$/, "");
const WATCHLIST_KEY = "ipodesk-stock-watchlist-v1";
const RECENT_KEY = "ipodesk-stock-recent-v1";

function isScripCode(value) {
  return typeof value === "string" && /^(NSE|BSE)_\d+$/.test(value);
}

async function request(path, options = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      cache: "no-store",
      ...options,
      headers: {
        Accept: "application/json",
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...options.headers,
      },
    });
  } catch {
    throw new Error(
      `Could not connect to the stock API at ${API_BASE_URL}. Start the backend and check VITE_STOCK_API_URL.`,
    );
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error("The stock API returned an invalid response.");
  }
  if (!response.ok || payload.success !== true) {
    throw new Error(
      payload.error?.message || `Stock API request failed with HTTP ${response.status}.`,
    );
  }
  return payload.data;
}

export function getStockInstruments({ search = "", scripCodes = [], limit = 100, offset = 0 } = {}) {
  const params = new URLSearchParams({
    exchange: "NSE",
    limit: String(limit),
    offset: String(offset),
  });
  if (search.trim()) params.set("search", search.trim());
  if (scripCodes.length) params.set("scripCodes", scripCodes.join(","));
  return request(`/api/stocks/instruments?${params.toString()}`).then((data) =>
    data.instruments.filter(
      (instrument) =>
        instrument.exchange === "NSE" &&
        instrument.series === "EQ" &&
        instrument.scripCode.startsWith("NSE_")
    )
  );
}

export function getStockQuotes(scripCodes) {
  if (!Array.isArray(scripCodes) || scripCodes.length === 0) {
    return Promise.resolve({ quotes: {}, fetchedAt: null });
  }
  if (scripCodes.some((code) => !isScripCode(code))) {
    return Promise.reject(new Error("One or more watchlist scrip codes are invalid."));
  }
  if (scripCodes.length === 1) {
    return request(`/api/stocks/quotes/${encodeURIComponent(scripCodes[0])}`);
  }
  return request("/api/stocks/quotes", {
    method: "POST",
    body: JSON.stringify({ scripCodes }),
  });
}

export function getStockHistory(scripCode, range = "1D") {
  if (!isScripCode(scripCode)) {
    return Promise.reject(new Error("Invalid stock instrument for historical data."));
  }
  const params = new URLSearchParams({ range });
  return request(`/api/stocks/history/${encodeURIComponent(scripCode)}?${params.toString()}`);
}

export function getWatchlist() {
  const saved = localStorage.getItem(WATCHLIST_KEY);
  if (!saved) return [];

  try {
    const values = JSON.parse(saved);
    if (!Array.isArray(values)) return [];
    return [...new Set(values.filter(isScripCode))];
  } catch {
    return [];
  }
}

export function setWatchlist(scripCodes) {
  const normalized = [...new Set(scripCodes.filter(isScripCode))];
  localStorage.setItem(WATCHLIST_KEY, JSON.stringify(normalized));
  return normalized;
}

export function toggleWatchlist(scripCode) {
  if (!isScripCode(scripCode)) {
    throw new Error("Cannot save an invalid stock instrument.");
  }
  const current = getWatchlist();
  return setWatchlist(
    current.includes(scripCode)
      ? current.filter((code) => code !== scripCode)
      : [...current, scripCode],
  );
}

export function getRecentViewed() {
  try {
    const values = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(values) ? values.filter(isScripCode) : [];
  } catch {
    return [];
  }
}

export function recordRecentViewed(scripCode) {
  if (!isScripCode(scripCode)) return getRecentViewed();
  const next = [scripCode, ...getRecentViewed().filter((code) => code !== scripCode)].slice(0, 10);
  localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  return next;
}
