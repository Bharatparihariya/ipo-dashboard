const axios = require("axios");
const {
  getAccessToken,
  invalidateAccessToken,
} = require("./indstocksAuthService");

const API_BASE_URL = "https://api.indstocks.com";
const MAX_CODES_PER_BATCH = 1000;
const REQUEST_TIMEOUT_MS = 15 * 1000;
const PROVIDER_REQUEST_GAP_MS = 220;
const INSTRUMENT_CACHE_TTL_MS = 12 * 60 * 60 * 1000;

let cachedInstruments;
let instrumentsFetchedAt = 0;
let instrumentsPromise;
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
  return {
    scripCode,
    exchange: scripCode.startsWith("NSE_") ? "NSE" : "BSE",
    livePrice: finiteNumber(value.live_price),
    dayChange: finiteNumber(value.day_change),
    dayChangePercentage: finiteNumber(value.day_change_percentage),
    volume: finiteNumber(value.volume),
    previousClose: finiteNumber(value.prev_close),
    dayHigh: finiteNumber(value.day_high),
    dayLow: finiteNumber(value.day_low),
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
  const quotes = {};

  for (let start = 0; start < scripCodes.length; start += MAX_CODES_PER_BATCH) {
    const batch = scripCodes.slice(start, start + MAX_CODES_PER_BATCH);
    const response = await requestQuoteBatch(batch);
    const payload = response.data;
    if (
      !payload ||
      typeof payload !== "object" ||
      payload.status !== "success" ||
      !payload.data ||
      typeof payload.data !== "object" ||
      Array.isArray(payload.data)
    ) {
      throw new MarketServiceError(
        "QUOTES_INVALID_RESPONSE",
        "INDstocks returned an unexpected quote response.",
        502,
      );
    }

    for (const code of batch) {
      quotes[code] = normalizeQuote(code, payload.data[code]);
    }
  }

  return { quotes, fetchedAt: new Date().toISOString() };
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

async function getInstruments(exchanges = ["NSE", "BSE"]) {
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
  return cachedInstruments.filter((instrument) => allowed.has(instrument.exchange));
}

module.exports = {
  MarketServiceError,
  getInstruments,
  getQuotes,
  isValidScripCode,
  normalizeQuote,
  normalizeScripCodes,
  parseEquityInstrumentCsv,
};
