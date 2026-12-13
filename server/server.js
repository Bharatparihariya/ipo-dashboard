require("dotenv").config();

const cors = require("cors");
const express = require("express");
const {
  AuthServiceError,
  getAccessToken,
  getAuthStatus,
} = require("./services/indstocksAuthService");
const {
  MarketServiceError,
  getInstruments,
  getQuotes,
  getHistoricalData,
  isValidScripCode,
} = require("./services/indstocksMarketService");

const {
  IndianApiIpoServiceError,
} = require("./services/indianApiIpoService");
const { getUnifiedIpoData } = require("./services/ipoAggregationService");

const app = express();
const port = Number(process.env.PORT) || 5000;
const frontendOrigin = process.env.FRONTEND_ORIGIN || "http://localhost:5173";
const RATE_WINDOW_MS = 60 * 1000;
const RATE_LIMIT = 60;
const rateBuckets = new Map();

app.disable("x-powered-by");
app.use(cors({
  origin(origin, callback) {
    if (!origin || origin === frontendOrigin) return callback(null, true);
    return callback(new Error("Origin is not allowed by CORS."));
  },
  methods: ["GET", "POST", "OPTIONS"],
  allowedHeaders: ["Content-Type"],
  maxAge: 600,
}));
app.use(express.json({ limit: "256kb" }));

function rateLimit(req, res, next) {
  const now = Date.now();
  const key = req.ip;
  let bucket = rateBuckets.get(key);
  if (!bucket || now - bucket.startedAt >= RATE_WINDOW_MS) {
    bucket = { startedAt: now, count: 0 };
    rateBuckets.set(key, bucket);
  }
  bucket.count += 1;
  if (bucket.count > RATE_LIMIT) {
    res.set("Retry-After", String(Math.ceil((bucket.startedAt + RATE_WINDOW_MS - now) / 1000)));
    return res.status(429).json({
      success: false,
      error: { code: "RATE_LIMITED", message: "Too many requests. Please retry shortly." },
    });
  }
  if (rateBuckets.size > 1000) {
    for (const [ip, entry] of rateBuckets) {
      if (now - entry.startedAt >= RATE_WINDOW_MS) rateBuckets.delete(ip);
    }
  }
  return next();
}

function sendError(res, error) {
  const knownError = error instanceof AuthServiceError || error instanceof MarketServiceError || error instanceof IndianApiIpoServiceError;
  if (!knownError) {
    console.error("Stock API request failed unexpectedly.");
    return res.status(500).json({
      success: false,
      error: { code: "INTERNAL_ERROR", message: "The stock request could not be completed." },
    });
  }
  return res.status(error.statusCode).json({
    success: false,
    error: { code: error.code, message: error.message },
  });
}

app.get("/api/ipos", rateLimit, async (req, res) => {
  try {
    const data = await getUnifiedIpoData({
      forceRefresh: String(req.query.refresh).toLowerCase() === "true",
    });
    return res.json({
      success: true,
      data,
      meta: {
        sources: data.sources,
        sourceUpdatedAt: data.sourceUpdatedAt,
        fetchedAt: data.fetchedAt,
        fromCache: data.fromCache,
      },
      error: null,
    });
  } catch (error) {
    return sendError(res, error);
  }
});

function parseCodes(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  const codes = value.split(",").map((code) => code.trim());
  return codes.every(isValidScripCode) ? codes : null;
}

app.get("/api/health", (req, res) => {
  res.json({ success: true, data: { status: "ok" } });
});

app.get("/api/stocks/auth-status", rateLimit, async (req, res) => {
  try {
    const status = await getAuthStatus({ authenticate: true });
    if (!status.authenticated) {
      const error = status.error || {
        code: "AUTH_REQUIRED",
        message: "INDstocks authentication is not available.",
      };
      return res.status(503).json({ success: false, error, data: status });
    }
    return res.json({
      success: true,
      data: {
        configured: status.configured,
        authenticated: true,
        expiresAt: status.expiresAt,
      },
    });
  } catch (error) {
    return sendError(res, error);
  }
});

app.get("/api/stocks/instruments", rateLimit, async (req, res) => {
  const exchangeParam = req.query.exchange;
  const exchanges = exchangeParam === undefined
    ? ["NSE"]
    : String(exchangeParam).split(",").map((exchange) => exchange.trim().toUpperCase());
  const search = typeof req.query.search === "string" ? req.query.search : "";
  const scripCodes = typeof req.query.scripCodes === "string"
    ? req.query.scripCodes.split(",").map((code) => code.trim())
    : undefined;
  if (scripCodes?.some((code) => !isValidScripCode(code))) {
    return res.status(400).json({
      success: false,
      error: { code: "INVALID_SCRIP_CODES", message: "One or more instrument identifiers are invalid." },
    });
  }
  const limit = req.query.limit === undefined ? 100 : Number(req.query.limit);
  const offset = req.query.offset === undefined ? 0 : Number(req.query.offset);
  if (!Number.isInteger(limit) || limit < 1 || limit > 250 || !Number.isInteger(offset) || offset < 0) {
    return res.status(400).json({
      success: false,
      error: { code: "INVALID_INSTRUMENT_PAGING", message: "limit must be 1-250 and offset must be a non-negative integer." },
    });
  }
  try {
    const instruments = await getInstruments(exchanges, { search, scripCodes, limit, offset });
    return res.json({ success: true, data: { instruments } });
  } catch (error) {
    return sendError(res, error);
  }
});

async function handleQuotes(req, res, codes) {
  if (!codes || codes.length === 0) {
    return res.status(400).json({
      success: false,
      error: {
        code: "INVALID_SCRIP_CODES",
        message: "Provide one or more comma-separated NSE_<digits> or BSE_<digits> scrip codes.",
      },
    });
  }
  try {
    const data = await getQuotes(codes);
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error);
  }
}

app.get("/api/stocks/quotes", rateLimit, (req, res) =>
  handleQuotes(req, res, parseCodes(req.query.scripCodes)),
);

app.post("/api/stocks/quotes", rateLimit, (req, res) => {
  const codes = Array.isArray(req.body?.scripCodes)
    ? req.body.scripCodes
    : null;
  if (codes && codes.some((code) => typeof code !== "string" || !isValidScripCode(code))) {
    return res.status(400).json({
      success: false,
      error: { code: "INVALID_SCRIP_CODES", message: "One or more scrip codes are invalid." },
    });
  }
  return handleQuotes(req, res, codes);
});

app.get("/api/stocks/quotes/:scripCode", rateLimit, (req, res) => {
  if (!isValidScripCode(req.params.scripCode)) {
    return res.status(400).json({
      success: false,
      error: { code: "INVALID_SCRIP_CODE", message: "Use NSE_<digits> or BSE_<digits>." },
    });
  }
  return handleQuotes(req, res, [req.params.scripCode]);
});

const HISTORY_RANGES = Object.freeze({
  "1D": { interval: "5minute", durationMs: 1 * 24 * 60 * 60 * 1000 },
  "1W": { interval: "15minute", durationMs: 7 * 24 * 60 * 60 * 1000 },
  "1M": { interval: "60minute", durationMs: 30 * 24 * 60 * 60 * 1000 },
  "3M": { interval: "1day", durationMs: 90 * 24 * 60 * 60 * 1000 },
  "6M": { interval: "1day", durationMs: 180 * 24 * 60 * 60 * 1000 },
  "1Y": { interval: "1day", durationMs: 365 * 24 * 60 * 60 * 1000 },
  "5Y": { interval: "1week", durationMs: 5 * 365 * 24 * 60 * 60 * 1000 },
});

app.get("/api/stocks/history/:scripCode", rateLimit, async (req, res) => {
  const { scripCode } = req.params;
  if (!isValidScripCode(scripCode)) {
    return res.status(400).json({ success: false, error: { code: "INVALID_SCRIP_CODE", message: "Use NSE_<digits> or BSE_<digits>." } });
  }
  const range = String(req.query.range || "1D").toUpperCase();
  const config = HISTORY_RANGES[range];
  if (!config) {
    return res.status(400).json({ success: false, error: { code: "INVALID_HISTORY_RANGE", message: "Use 1D, 1W, 1M, 3M, 6M, 1Y, or 5Y." } });
  }
  try {
    const endTime = Date.now();
    const result = await getHistoricalData({
      scripCodes: [scripCode],
      interval: config.interval,
      startTime: endTime - config.durationMs,
      endTime,
    });
    return res.json({ success: true, data: { ...result, range, interval: config.interval } });
  } catch (error) {
    return sendError(res, error);
  }
});

app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: { code: "NOT_FOUND", message: "The requested API route was not found." },
  });
});

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.message === "Origin is not allowed by CORS.") {
    return res.status(403).json({
      success: false,
      error: { code: "CORS_ORIGIN_DENIED", message: "This frontend origin is not allowed." },
    });
  }
  if (error.type === "entity.parse.failed") {
    return res.status(400).json({
      success: false,
      error: { code: "INVALID_JSON", message: "Request body must be valid JSON." },
    });
  }
  console.error("Stock API middleware failed unexpectedly.");
  return res.status(500).json({
    success: false,
    error: { code: "INTERNAL_ERROR", message: "The stock request could not be completed." },
  });
});

const server = app.listen(port, () => {
  console.log(`IPOdesk stock API listening on port ${port}.`);
});
server.requestTimeout = 90 * 1000;
server.headersTimeout = 95 * 1000;

process.on("SIGTERM", () => server.close(() => process.exit(0)));
process.on("SIGINT", () => server.close(() => process.exit(0)));
