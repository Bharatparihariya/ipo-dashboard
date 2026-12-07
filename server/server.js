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
  isValidScripCode,
} = require("./services/indstocksMarketService");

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
  const knownError = error instanceof AuthServiceError || error instanceof MarketServiceError;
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
    ? ["NSE", "BSE"]
    : String(exchangeParam).split(",").map((exchange) => exchange.trim().toUpperCase());
  try {
    const instruments = await getInstruments(exchanges);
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
