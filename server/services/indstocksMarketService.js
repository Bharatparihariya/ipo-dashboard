const axios = require("axios");
const {
  getAccessToken,
  invalidateAccessToken,
} = require("./indstocksAuthService");

const API_BASE_URL = "https://api.indstocks.com";
const MAX_CODES_PER_BATCH = 1000;
const REQUEST_TIMEOUT_MS = 15 * 1000;
const PROVIDER_REQUEST_GAP_MS = 220;
const QUOTE_CACHE_TTL_MS = 5 * 1000;
const INSTRUMENT_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const HISTORICAL_CACHE_TTL_MS = 5 * 60 * 1000;
const HISTORICAL_MAX_CODES = 5;
const HISTORICAL_MAX_RANGES_MS = Object.freeze({
  "1minute": 7 * 24 * 60 * 60 * 1000,
  "2minute": 7 * 24 * 60 * 60 * 1000,
  "3minute": 7 * 24 * 60 * 60 * 1000,
  "4minute": 7 * 24 * 60 * 60 * 1000,
  "5minute": 7 * 24 * 60 * 60 * 1000,
  "10minute": 7 * 24 * 60 * 60 * 1000,
  "15minute": 7 * 24 * 60 * 60 * 1000,
  "30minute": 7 * 24 * 60 * 60 * 1000,
  "60minute": 15 * 24 * 60 * 60 * 1000,
  "120minute": 15 * 24 * 60 * 60 * 1000,
  "180minute": 15 * 24 * 60 * 60 * 1000,
  "240minute": 15 * 24 * 60 * 60 * 1000,
  "1day": 365 * 24 * 60 * 60 * 1000,
  "1week": 365 * 24 * 60 * 60 * 1000,
  "1month": 365 * 24 * 60 * 60 * 1000,
});

let cachedInstruments;
let instrumentsFetchedAt = 0;
let instrumentsPromise;
const historicalCache = new Map();
const historicalPromises = new Map();
const quoteCache = new Map();
const quotePromises = new Map();
let lastQuoteRequestAt = 0;
let quoteRequestQueue = Promise.resolve();

class MarketServiceError extends Error {
  constructor(code, message, statusCode) {
    super(message);
    this.name = "MarketServiceError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

function isValidScripCode(value) {
  return typeof value === "string" && /^(NSE|BSE)_\d+$/.test(value);
}

function normalizeScripCodes(values) {
  if (!Array.isArray(values) || values.length === 0) {
    throw new MarketServiceError(
      "INVALID_SCRIP_CODES",
      "Provide one or more NSE_ or BSE_ scrip codes.",
      400,
    );
  }

  const uniqueCodes = [...new Set(values.map((value) => String(value).trim()))];
  if (uniqueCodes.some((code) => !isValidScripCode(code))) {
    throw new MarketServiceError(
      "INVALID_SCRIP_CODES",
      "Each scrip code must use the NSE_<digits> or BSE_<digits> format.",
      400,
    );
  }
  if (uniqueCodes.length > 10000) {
    throw new MarketServiceError(
      "TOO_MANY_SCRIP_CODES",
      "A maximum of 10,000 scrip codes may be requested at once.",
      400,
    );
  }

  return uniqueCodes;
}

function finiteNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function normalizeQuote(scripCode, quote) {
  const value = quote && typeof quote === "object" ? quote : {};
  const livePrice = finiteNumber(value.live_price);
  const previousClose = finiteNumber(value.prev_close);
  const dayChange = finiteNumber(value.day_change)
    ?? (livePrice !== null && previousClose !== null ? livePrice - previousClose : null);
  const dayChangePercentage = finiteNumber(value.day_change_percentage)
    ?? (dayChange !== null && previousClose ? (dayChange / previousClose) * 100 : null);
  return {
    scripCode,
    exchange: scripCode.startsWith("NSE_") ? "NSE" : "BSE",
    livePrice,
    dayChange,
    dayChangePercentage,
    open: finiteNumber(value.day_open ?? value.open ?? value.open_price),
    volume: finiteNumber(value.volume),
    previousClose: finiteNumber(value.prev_close),
    dayHigh: finiteNumber(value.day_high),
    dayLow: finiteNumber(value.day_low),
    week52High: finiteNumber(value["52week_high"] ?? value.week_52_high ?? value.week52_high),
    week52Low: finiteNumber(value["52week_low"] ?? value.week_52_low ?? value.week52_low),
    tradedValue: finiteNumber(value.traded_value),
    marketStatus: value.market_status || null,
    sector: null,
    marketCap: null,
  };
}

function parseCsvRow(line) {
  const cells = [];
  let cell = "";
  let quoted = false;

  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '"') {
      if (quoted && line[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === "," && !quoted) {
      cells.push(cell);
      cell = "";
    } else {
      cell += character;
    }
  }
  cells.push(cell);
  return cells;
}

function parseEquityInstrumentCsv(csv, exchanges = ["NSE", "BSE"]) {
  if (typeof csv !== "string" || !csv.trim()) {
    throw new MarketServiceError(
      "INSTRUMENTS_INVALID_RESPONSE",
      "INDstocks returned an empty instrument master.",
      502,
    );
  }

  const rows = csv.split(/\r?\n/).filter((line) => line.trim());
  const headers = parseCsvRow(rows.shift()).map((header) => header.trim().toUpperCase());
  const column = Object.fromEntries(headers.map((header, index) => [header, index]));
  for (const required of ["EXCH", "SEGMENT", "SECURITY_ID", "INSTRUMENT_NAME"]) {
    if (!Object.hasOwn(column, required)) {
      throw new MarketServiceError(
        "INSTRUMENTS_INVALID_RESPONSE",
        "INDstocks returned an unexpected equity instrument master.",
        502,
      );
    }
  }

  const allowedExchanges = new Set(exchanges);
  const seen = new Set();
  const instruments = [];
  for (const row of rows) {
    const cells = parseCsvRow(row);
    const exchange = (cells[column.EXCH] || "").trim().toUpperCase();
    const segment = (cells[column.SEGMENT] || "").trim().toUpperCase();
    const securityId = (cells[column.SECURITY_ID] || "").trim();
    const instrumentType = (cells[column.INSTRUMENT_NAME] || "").trim().toUpperCase();
    if (
      !allowedExchanges.has(exchange) ||
      segment !== "E" ||
      instrumentType !== "EQUITY" ||
      !/^\d+$/.test(securityId)
    ) {
      continue;
    }

    const scripCode = `${exchange}_${securityId}`;
    if (seen.has(scripCode)) continue;
    seen.add(scripCode);

    const value = (name) => {
      const index = column[name];
      return index === undefined ? "" : (cells[index] || "").trim();
    };
    instruments.push({
      scripCode,
      exchange,
      securityId,
      symbol: value("TRADING_SYMBOL") || value("SYMBOL_NAME"),
      name: value("CUSTOM_SYMBOL") || value("TRADING_SYMBOL") || value("SYMBOL_NAME"),
      series: value("SERIES") || null,
      isin: value("ISIN") || null,
      sector: null,
      marketCap: null,
    });
  }

  if (!instruments.length) {
    throw new MarketServiceError(
      "INSTRUMENTS_INVALID_RESPONSE",
      "INDstocks returned no eligible NSE/BSE cash-market equities.",
      502,
    );
  }
  return instruments;
}

async function requestProvider(url, options = {}) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const token = await getAccessToken();
    try {
      return await axios.get(url, {
        ...options,
        headers: {
          Accept: options.responseType === "text" ? "text/csv" : "application/json",
          Authorization: token,
        },
        timeout: REQUEST_TIMEOUT_MS,
      });
    } catch (error) {
      const status = error.response?.status;
      if ((status === 401 || status === 403) && attempt === 0) {
        invalidateAccessToken(token);
        continue;
      }
      if (status === 401 || status === 403) {
        throw new MarketServiceError(
          "AUTH_TOKEN_EXPIRED",
          "INDstocks rejected the access token. Check its status and TOTP configuration.",
          502,
        );
      }
      if (status === 400) {
        throw new MarketServiceError(
          "PROVIDER_REJECTED_REQUEST",
          "INDstocks rejected the requested instruments.",
          400,
        );
      }
      if (status === 429) {
        throw new MarketServiceError(
          "PROVIDER_RATE_LIMITED",
          "INDstocks rate limit reached. Wait briefly before refreshing.",
          429,
        );
      }
      if (!error.response) {
        throw new MarketServiceError(
          "PROVIDER_UNAVAILABLE",
          "Could not reach INDstocks. Check the network and try again.",
          502,
        );
      }
      throw new MarketServiceError(
        "PROVIDER_ERROR",
        "INDstocks could not complete the market data request.",
        502,
      );
    }
  }
  throw new MarketServiceError(
    "AUTH_TOKEN_EXPIRED",
    "INDstocks rejected the access token. Check its status and TOTP configuration.",
    502,
  );
}

function requestQuoteBatch(batch) {
  const request = quoteRequestQueue.then(async () => {
    const wait = PROVIDER_REQUEST_GAP_MS - (Date.now() - lastQuoteRequestAt);
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    lastQuoteRequestAt = Date.now();
    return requestProvider(`${API_BASE_URL}/market/quotes/full`, {
      params: { "scrip-codes": batch.join(",") },
    });
  });
  quoteRequestQueue = request.then(() => undefined, () => undefined);
  return request;
}

async function getQuotes(values) {
  const scripCodes = normalizeScripCodes(values);
  const cacheKey = [...scripCodes].sort().join(",");
  const cached = quoteCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < QUOTE_CACHE_TTL_MS) {
    return { ...cached.data, fromCache: true };
  }
  if (quotePromises.has(cacheKey)) return { ...(await quotePromises.get(cacheKey)), fromCache: true };

  const promise = (async () => {
    const quotes = {};
    for (let start = 0; start < scripCodes.length; start += MAX_CODES_PER_BATCH) {
      const batch = scripCodes.slice(start, start + MAX_CODES_PER_BATCH);
      const response = await requestQuoteBatch(batch);
      const payload = response.data;
      if (!payload || typeof payload !== "object" || payload.status !== "success" || !payload.data || typeof payload.data !== "object" || Array.isArray(payload.data)) {
        throw new MarketServiceError("QUOTES_INVALID_RESPONSE", "INDstocks returned an unexpected quote response.", 502);
      }
      for (const code of batch) quotes[code] = normalizeQuote(code, payload.data[code]);
    }
    return { quotes, fetchedAt: new Date().toISOString() };
  })();
  quotePromises.set(cacheKey, promise);
  try {
    const data = await promise;
    quoteCache.set(cacheKey, { data, cachedAt: Date.now() });
    return { ...data, fromCache: false };
  } finally {
    quotePromises.delete(cacheKey);
  }
}

function normalizeHistoricalCandle(candle) {
  if (!candle || typeof candle !== "object") return null;
  const timestamp = Number(candle.ts);
  const open = finiteNumber(candle.o);
  const high = finiteNumber(candle.h);
  const low = finiteNumber(candle.l);
  const close = finiteNumber(candle.c);
  const volume = finiteNumber(candle.v);
  if (!Number.isFinite(timestamp) || [open, high, low, close].some((value) => value === null)) return null;
  return { timestamp: timestamp * 1000, open, high, low, close, volume };
}

function validateHistoricalRequest({ scripCodes, interval, startTime, endTime }) {
  const codes = normalizeScripCodes(scripCodes);
  if (codes.length > HISTORICAL_MAX_CODES) {
    throw new MarketServiceError("HISTORY_TOO_MANY_CODES", "Historical data supports at most five instruments per request.", 400);
  }
  if (!Object.hasOwn(HISTORICAL_MAX_RANGES_MS, interval)) {
    throw new MarketServiceError("HISTORY_INVALID_INTERVAL", "Unsupported historical interval.", 400);
  }
  if (!Number.isInteger(startTime) || !Number.isInteger(endTime) || startTime >= endTime) {
    throw new MarketServiceError("HISTORY_INVALID_RANGE", "Historical start and end times must be valid epoch milliseconds with start before end.", 400);
  }
  return codes;
}

async function fetchHistoricalWindow({ scripCodes, interval, startTime, endTime }) {
  const response = await requestProvider(`${API_BASE_URL}/market/historical/${encodeURIComponent(interval)}`, {
    params: {
      "scrip-codes": scripCodes.join(","),
      start_time: startTime,
      end_time: endTime,
    },
  });
  const payload = response.data;
  if (!payload || payload.success !== true || !payload.data || typeof payload.data !== "object") {
    throw new MarketServiceError("HISTORY_INVALID_RESPONSE", "INDstocks returned an unexpected historical-data response.", 502);
  }
  return payload.data;
}

async function getHistoricalData({ scripCodes, interval, startTime, endTime }) {
  const codes = validateHistoricalRequest({ scripCodes, interval, startTime, endTime });
  const cacheKey = `${codes.join(",")}:${interval}:${startTime}:${endTime}`;
  const cached = historicalCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < HISTORICAL_CACHE_TTL_MS) {
    return { ...cached.data, fromCache: true };
  }
  if (historicalPromises.has(cacheKey)) return { ...(await historicalPromises.get(cacheKey)), fromCache: true };

  const promise = (async () => {
    const candlesByCode = Object.fromEntries(codes.map((code) => [code, []]));
    const maxWindow = HISTORICAL_MAX_RANGES_MS[interval];
    let cursorEnd = endTime;
    while (cursorEnd > startTime) {
      const cursorStart = Math.max(startTime, cursorEnd - maxWindow);
      const windowData = await fetchHistoricalWindow({ scripCodes: codes, interval, startTime: cursorStart, endTime: cursorEnd });
      for (const code of codes) {
        const candles = Array.isArray(windowData[code]?.candles) ? windowData[code].candles : [];
        candlesByCode[code].push(...candles.map(normalizeHistoricalCandle).filter(Boolean));
      }
      cursorEnd = cursorStart;
    }
    for (const code of codes) {
      const unique = new Map(candlesByCode[code].map((candle) => [candle.timestamp, candle]));
      candlesByCode[code] = [...unique.values()].sort((a, b) => a.timestamp - b.timestamp);
    }
    return { candles: candlesByCode, fetchedAt: new Date().toISOString(), source: "INDstocks", dataType: "historical" };
  })();
  historicalPromises.set(cacheKey, promise);
  try {
    const data = await promise;
    historicalCache.set(cacheKey, { data, cachedAt: Date.now() });
    return { ...data, fromCache: false };
  } finally {
    historicalPromises.delete(cacheKey);
  }
}

async function fetchEquityInstruments() {
  const response = await requestProvider(`${API_BASE_URL}/market/instruments`, {
    params: { source: "equity" },
    responseType: "text",
    transformResponse: [(data) => data],
  });
  if (typeof response.data !== "string") {
    throw new MarketServiceError(
      "INSTRUMENTS_INVALID_RESPONSE",
      "INDstocks returned an unexpected instrument master.",
      502,
    );
  }
  return response.data;
}

async function getInstruments(exchanges = ["NSE", "BSE"], options = {}) {
  const uniqueExchanges = [...new Set(exchanges)];
  if (
    uniqueExchanges.length === 0 ||
    uniqueExchanges.some((exchange) => !["NSE", "BSE"].includes(exchange))
  ) {
    throw new MarketServiceError(
      "INVALID_EXCHANGE",
      "Exchange must be NSE, BSE, or both.",
      400,
    );
  }

  if (!cachedInstruments || Date.now() - instrumentsFetchedAt >= INSTRUMENT_CACHE_TTL_MS) {
    if (!instrumentsPromise) {
      instrumentsPromise = fetchEquityInstruments()
        .then((csv) => {
          cachedInstruments = parseEquityInstrumentCsv(csv);
          instrumentsFetchedAt = Date.now();
          return cachedInstruments;
        })
        .finally(() => {
          instrumentsPromise = undefined;
        });
    }
    await instrumentsPromise;
  }

  const allowed = new Set(uniqueExchanges);
  const query = String(options.search || "").trim().toLowerCase();
  const requestedCodes = Array.isArray(options.scripCodes)
    ? new Set(options.scripCodes)
    : null;
  const limit = Number.isInteger(options.limit) && options.limit > 0
    ? Math.min(options.limit, 250)
    : null;
  const offset = Number.isInteger(options.offset) && options.offset >= 0
    ? options.offset
    : 0;

  const filtered = cachedInstruments.filter((instrument) => {
    if (!allowed.has(instrument.exchange)) return false;
    if (requestedCodes && !requestedCodes.has(instrument.scripCode)) return false;
    if (!query) return true;
    return [instrument.symbol, instrument.name, instrument.scripCode]
      .some((value) => String(value || "").toLowerCase().includes(query));
  });

  return limit === null ? filtered : filtered.slice(offset, offset + limit);
}

module.exports = {
  MarketServiceError,
  getInstruments,
  getQuotes,
  getHistoricalData,
  HISTORICAL_MAX_RANGES_MS,
  normalizeHistoricalCandle,
  validateHistoricalRequest,
  isValidScripCode,
  normalizeQuote,
  normalizeScripCodes,
  parseEquityInstrumentCsv,
};
