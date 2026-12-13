
const API_URL =
  "https://webnodejs.investorgain.com/cloud/v2/report/data-read/331/1/12/2026/2026-27/0/all?search=";

const CACHE_TTL_MS = 5 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 15000;

let cachedData = null;
let cacheExpiresAt = 0;
let pendingRequest = null;

const STATUS_LABELS = Object.freeze({
  U: "Upcoming",
  O: "Open",
  C: "Closed",
  LP: "Listed",
});

class InvestorgainServiceError extends Error {
  constructor(message, statusCode = 502, code = "INVESTORGAIN_ERROR") {
    super(message);
    this.name = "InvestorgainServiceError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

function decodeHtml(value = "") {
  return String(value)
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#8377;/gi, "₹")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, code) =>
      String.fromCodePoint(Number(code))
    )
    .replace(/\s+/g, " ")
    .trim();
}

function toNumber(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const number = Number(
    String(value).replace(/[₹,%x,\s]/g, "")
  );

  return Number.isFinite(number) ? number : null;
}

function getGmpDetails(value) {
  const html = String(value || "");

  const boldMatch = html.match(
    /<b[^>]*>\s*([^<]+)\s*<\/b>/i
  );

  const amount = toNumber(
    boldMatch ? boldMatch[1] : decodeHtml(html).match(/-?\d+(?:\.\d+)?/)?.[0]
  );

  const percentMatch = html.match(
    /\(\s*(-?[\d,.]+)\s*%\s*\)/
  );

  const rangeMatch = decodeHtml(html).match(
    /([\d.]+)\s*↓\s*\/\s*([\d.]+)\s*↑/
  );

  return {
    amount,
    percentage: percentMatch
      ? toNumber(percentMatch[1])
      : null,
    low: rangeMatch ? toNumber(rangeMatch[1]) : null,
    high: rangeMatch ? toNumber(rangeMatch[2]) : null,
  };
}

function normalizeInvestorgainRecord(record) {
  if (!record || typeof record !== "object") {
    throw new InvestorgainServiceError(
      "Invalid IPO record received.",
      502,
      "INVALID_RECORD"
    );
  }

  const gmp = getGmpDetails(record.GMP);

  const statusCode = String(record["~ipo_status1"] || "");

  const name =
    record["~ipo_name"] ||
    record.Name?.match(/title=["']([^"']+)/i)?.[1] ||
    decodeHtml(record.Name);

  return {
    id: record["~id"] ?? null,
    name: decodeHtml(name),

    category: record["~IPO_Category"] || record["~ipo_category1"] || null,

    statusCode,
    status: STATUS_LABELS[statusCode] || "Unknown",

    gmp: gmp.amount,
    gmpPercentage: gmp.percentage,
    gmpLow: gmp.low,
    gmpHigh: gmp.high,

    subscription: record.Sub || null,
    price: toNumber(record["Price (₹)"]),
    issueSize: decodeHtml(record["IPO Size"] || ""),
    lotSize: toNumber(record.Lot),
    peRatio: toNumber(record["~P/E"]),

    openDate: record["~Srt_Open"] || null,
    closeDate: record["~Srt_Close"] || null,
    allotmentDate: record["~Srt_BoA_Dt"] || null,
    listingDate: record["~Str_Listing"] || null,

    anchorAvailable: /✅|✓|yes/i.test(
      String(record.Anchor || "")
    ),

    rating: (String(record["&#128293;Rating"] || "").match(/🔥/g) || []).length,

    lastUpdated: decodeHtml(record["Updated-On"] || ""),

    sourcePath: record["~urlrewrite_folder_name"] || null,
    source: "Investorgain",
  };
}

function normalizeResponse(payload) {
  if (
    !payload ||
    !Array.isArray(payload.reportTableData)
  ) {
    throw new InvestorgainServiceError(
      "Investorgain returned an unexpected response format.",
      502,
      "INVALID_RESPONSE"
    );
  }

  return {
    issues: payload.reportTableData.map(normalizeInvestorgainRecord),
    totalRecords: Number(payload.totalRecords) || 0,
    totalPages: Number(payload.totalPages) || 0,
    currentTime: payload.currentTime || null,
  };
}

async function fetchIpoData() {
  let response;

  try {
    response = await fetch(API_URL, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "User-Agent": "IPOdesk/1.0",
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new InvestorgainServiceError(
      "Unable to connect to Investorgain.",
      502,
      "NETWORK_ERROR"
    );
  }

  if (!response.ok) {
    throw new InvestorgainServiceError(
      `Investorgain API returned HTTP ${response.status}.`,
      502,
      "UPSTREAM_ERROR"
    );
  }

  let payload;

  try {
    payload = await response.json();
  } catch {
    throw new InvestorgainServiceError(
      "Investorgain returned invalid JSON.",
      502,
      "INVALID_JSON"
    );
  }

  return normalizeResponse(payload);
}

async function getInvestorgainIpoData({ forceRefresh = false } = {}) {
  if (
    !forceRefresh &&
    cachedData &&
    Date.now() < cacheExpiresAt
  ) {
    return {
      ...cachedData,
      fromCache: true,
    };
  }

  if (pendingRequest) {
    const result = await pendingRequest;
    return { ...result, fromCache: true };
  }

  pendingRequest = fetchIpoData();

  try {
    const result = await pendingRequest;

    cachedData = {
      ...result,
      fetchedAt: new Date().toISOString(),
    };

    cacheExpiresAt = Date.now() + CACHE_TTL_MS;

    return {
      ...cachedData,
      fromCache: false,
    };
  } finally {
    pendingRequest = null;
  }
}

module.exports = {
  InvestorgainServiceError,
  normalizeInvestorgainRecord,
  normalizeResponse,
  getInvestorgainIpoData,
};
