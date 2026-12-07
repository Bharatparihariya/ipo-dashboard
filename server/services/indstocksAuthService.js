const axios = require("axios");
const speakeasy = require("speakeasy");

const TOKEN_URL = "https://api.indmoney.com/generate/token";
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const TOKEN_REFRESH_MARGIN_MS = 5 * 60 * 1000;
const TOKEN_GENERATION_GAP_MS = 60 * 1000;
const TOKEN_REQUEST_TIMEOUT_MS = 12 * 1000;

let cachedToken;
let cachedTokenExpiresAt = 0;
let tokenGenerationPromise;
let lastTokenGenerationAttemptAt = 0;

class AuthServiceError extends Error {
  constructor(code, message, statusCode) {
    super(message);
    this.name = "AuthServiceError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

function getCredentials() {
  const clientId = process.env.INDSTOCKS_CLIENT_ID?.trim();
  const mpin = process.env.INDSTOCKS_MPIN?.trim();
  const totpSecret = process.env.INDSTOCKS_TOTP_SECRET?.trim();

  if (!clientId || !mpin || !totpSecret) {
    throw new AuthServiceError(
      "AUTH_NOT_CONFIGURED",
      "INDstocks credentials are not configured on the backend.",
      503,
    );
  }

  if (!/^[A-Z2-7]+=*$/i.test(totpSecret)) {
    throw new AuthServiceError(
      "AUTH_CONFIGURATION_INVALID",
      "INDSTOCKS_TOTP_SECRET must be the raw Base32 key from TOTP setup (A-Z and 2-7 only, with optional trailing padding). Do not use an access token, one-time code, or provisioning URL.",
      503,
    );
  }

  return { clientId, mpin, totpSecret };
}

function getNextTokenExpiry(now = Date.now()) {
  const indiaNow = new Date(now + IST_OFFSET_MS);
  const nextExpiryInIndia = new Date(
    Date.UTC(
      indiaNow.getUTCFullYear(),
      indiaNow.getUTCMonth(),
      indiaNow.getUTCDate(),
      7,
    ),
  );

  if (indiaNow.getUTCHours() >= 7) {
    nextExpiryInIndia.setUTCDate(nextExpiryInIndia.getUTCDate() + 1);
  }

  return nextExpiryInIndia.getTime() - IST_OFFSET_MS;
}

function mapAuthFailure(error) {
  if (!error.response) {
    return new AuthServiceError(
      "AUTH_PROVIDER_UNAVAILABLE",
      "Could not reach INDstocks token authentication. Check the network and try later.",
      502,
    );
  }

  if (error.response.status === 429) {
    return new AuthServiceError(
      "AUTH_RATE_LIMITED",
      "INDstocks is throttling token generation. The backend will not retry immediately.",
      429,
    );
  }

  if (error.response.status >= 500) {
    return new AuthServiceError(
      "AUTH_PROVIDER_UNAVAILABLE",
      "INDstocks token authentication is temporarily unavailable.",
      502,
    );
  }

  return new AuthServiceError(
    "AUTH_REJECTED",
    "INDstocks rejected authentication. Verify the MPIN, TOTP setup, server clock, and credentials.",
    401,
  );
}

async function generateToken() {
  const { clientId, mpin, totpSecret } = getCredentials();
  const now = Date.now();
  const waitRemaining = TOKEN_GENERATION_GAP_MS - (now - lastTokenGenerationAttemptAt);

  if (lastTokenGenerationAttemptAt && waitRemaining > 0) {
    throw new AuthServiceError(
      "AUTH_RATE_LIMITED",
      "Token generation is temporarily paused to respect INDstocks' one-per-minute limit.",
      429,
    );
  }

  const totp = speakeasy.totp({ secret: totpSecret, encoding: "base32" });
  lastTokenGenerationAttemptAt = now;

  let response;
  try {
    response = await axios.post(
      TOKEN_URL,
      { mpin, totp },
      {
        headers: {
          "x-api-key": clientId,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        timeout: TOKEN_REQUEST_TIMEOUT_MS,
      },
    );
  } catch (error) {
    throw mapAuthFailure(error);
  }

  const token = response.data?.token;
  if (typeof token !== "string" || !token.trim()) {
    throw new AuthServiceError(
      "AUTH_INVALID_RESPONSE",
      "INDstocks returned an unexpected token response.",
      502,
    );
  }

  cachedToken = token.trim();
  cachedTokenExpiresAt = getNextTokenExpiry();
  return cachedToken;
}

async function getAccessToken() {
  if (cachedToken && Date.now() < cachedTokenExpiresAt - TOKEN_REFRESH_MARGIN_MS) {
    return cachedToken;
  }

  if (!tokenGenerationPromise) {
    tokenGenerationPromise = generateToken().finally(() => {
      tokenGenerationPromise = undefined;
    });
  }

  return tokenGenerationPromise;
}

function invalidateAccessToken(rejectedToken) {
  if (cachedToken !== rejectedToken) return;
  cachedToken = undefined;
  cachedTokenExpiresAt = 0;
}

async function getAuthStatus({ authenticate = false } = {}) {
  let configured = false;
  try {
    getCredentials();
    configured = true;
  } catch (error) {
    if (!(error instanceof AuthServiceError)) throw error;
    return {
      configured,
      authenticated: false,
      expiresAt: null,
      error: { code: error.code, message: error.message },
    };
  }

  if (authenticate) {
    try {
      await getAccessToken();
    } catch (error) {
      if (!(error instanceof AuthServiceError)) throw error;
      return {
        configured,
        authenticated: false,
        expiresAt: null,
        error: { code: error.code, message: error.message },
      };
    }
  }

  return {
    configured,
    authenticated: Boolean(cachedToken && Date.now() < cachedTokenExpiresAt),
    expiresAt: cachedToken
      ? new Date(cachedTokenExpiresAt).toISOString()
      : null,
  };
}

module.exports = {
  AuthServiceError,
  getAccessToken,
  getAuthStatus,
  getNextTokenExpiry,
  invalidateAccessToken,
};
