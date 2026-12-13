# IPOdesk Phase 11 Plan: Production Market Terminal

Date: 2026-12-13

## Phase 11.1 audit findings

The current project has a Vue 3/Vite frontend and a separate CommonJS Express
backend. The frontend uses Composition API components, but it does not use Vue
Router yet. Navigation is currently state-driven in `src/App.vue`, so browser
deep links and route guards do not exist.

The current authentication state is:

- Firebase is not installed or configured.
- There is no login, registration, password reset, profile, session observer, or
  protected route implementation.
- The backend does not verify application-user identity and has no user model or
  user-scoped persistence layer.
- INDstocks authentication is a separate provider concern. Its credentials and
  access token remain backend-only and must not be reused as application-user
  authentication.
- Watchlist and recently viewed symbols are stored in browser localStorage using
  `ipodesk-stock-watchlist-v1` and `ipodesk-stock-recent-v1`.
- Existing watchlists are validated as NSE/BSE-shaped scrip codes in the client,
  but they are not associated with a user account or synchronized between
  devices.
- The backend already provides IPO aggregation, bounded NSE instrument lookup,
  quotes, and historical data routes. These routes must remain functional while
  user authentication is introduced.

The existing implementation and user changes are preserved. This phase adds
documentation only; it does not add Firebase dependencies or change runtime
behavior.

## Target authentication architecture

### Client

Use the Firebase Web SDK for:

1. Google sign-in through `GoogleAuthProvider`.
2. Email/password registration and sign-in.
3. Password reset email and email verification.
4. A single auth state observer initialized before protected application views.
5. Explicit persistence policy, with browser-local persistence as the default
   product behavior and a future “remember me” choice if required.

The Firebase web configuration is not a credential for privileged access, but
it must still be supplied through Vite environment variables and restricted to
the intended Firebase project. The Admin service account private key must never
be bundled into the frontend.

### Backend

Add a small Firebase Admin integration only for routes that need server-side
identity. The middleware will read `Authorization: Bearer <Firebase ID token>`
and verify it with the Admin SDK before attaching a normalized user identity to
the request. Missing, expired, malformed, and revoked-token cases will return a
consistent 401 response. INDstocks routes can remain public/read-only unless a
later requirement makes them account-specific.

The backend will use one Firebase Admin initialization path and environment
configuration suitable for deployment. No ID token, service-account key, or
INDstocks token will be logged or returned to the browser.

### Persistent user data

Authenticated watchlists need a server-side store; localStorage alone cannot
provide cross-device persistence or trustworthy user ownership. Because Firebase
is the requested identity platform and this repository currently has no
database, Firestore is the lowest-friction first persistence option. It avoids
introducing a second database service and can enforce ownership using the
verified UID. A relational database remains a valid future choice if screening,
alerts, portfolios, or complex queries require it.

The first-login migration will:

1. Read the existing anonymous local watchlist.
2. Validate and deduplicate NSE instruments server-side.
3. Merge it into the authenticated user's default watchlist without deleting
   existing cloud symbols.
4. Mark the migration complete only after a successful write.
5. Keep anonymous localStorage behavior for signed-out use, without presenting
   it as synchronized account data.

## Required configuration (names only)

Frontend `.env`:

```text
VITE_FIREBASE_API_KEY=
VITE_FIREBASE_AUTH_DOMAIN=
VITE_FIREBASE_PROJECT_ID=
VITE_FIREBASE_STORAGE_BUCKET=
VITE_FIREBASE_MESSAGING_SENDER_ID=
VITE_FIREBASE_APP_ID=
```

Backend `.env` or a deployment secret manager:

```text
FIREBASE_PROJECT_ID=
FIREBASE_CLIENT_EMAIL=
FIREBASE_PRIVATE_KEY=
```

The backend service-account values are examples of a secret-manager-backed
configuration. They must not be committed. Production deployment should prefer
the platform's application default credentials or secret manager over a private
key in a flat file.

## Incremental execution plan

### 11.1 Repository and capability audit — current phase

- Document current architecture, routes, storage, data ownership, and test
  baseline.
- Confirm the absence of Firebase/auth/router/user persistence.
- Keep provider limitations explicit; do not fabricate market data.

### 11.2 Firebase setup and auth foundation

- Add the Firebase client dependency and a single initialization module.
- Add an auth composable/store with loading, signed-out, and signed-in states.
- Implement Google, email/password, sign-out, reset email, verification, and
  friendly error mapping.
- Add a minimal auth screen without disrupting the existing IPO workspace.

### 11.3 Routing and protected application shell

- Introduce Vue Router only after mapping the existing state navigation.
- Preserve all current IPO pages and stock detail flows as route views.
- Add public/authenticated route guards and a redirect-back target.
- Add profile and account menu behavior.

### 11.4 Backend identity verification and persistence

- Add Firebase Admin initialization and bearer-token middleware.
- Add user-scoped watchlist APIs with request validation, ownership checks,
  consistent responses, and rate limits.
- Add Firestore repository abstraction and tests with mocked Firebase boundaries.
- Migrate anonymous localStorage watchlists once per signed-in user.

### 11.5 Central market data engine and streaming

- Keep the existing quote cache/deduplication engine as the source of truth.
- Add a backend-owned INDstocks WebSocket adapter only after credentialed
  connection and subscription behavior are verified.
- Reconnect with backoff, unsubscribe inactive instruments, and fall back to
  bounded REST polling when streaming is unavailable.
- Never send provider credentials or raw provider tokens to Vue.

### 11.6 Advanced chart and technical analysis

- Preserve actual historical OHLCV handling and range limitations.
- Add candlestick rendering only with verified OHLC data and a compatible
  Chart.js financial adapter.
- Add overlays/panels for SMA, EMA, RSI, MACD, Bollinger Bands, and VWAP.
- Add calculation and rendering tests for insufficient data, gaps, and invalid
  values.

### 11.7 Dashboard and terminal UX

- Add only provider-backed indices, movers, volume, breadth, sector, and news.
- Add authenticated multi-watchlist management and recently-viewed handling.
- Improve loading, empty, error, stale-data, market-closed, and mobile states.
- Preserve IPO/GMP source attribution and the existing no-fake-data policy.

### 11.8 Production hardening and release verification

- Add request cancellation, structured safe logging, security headers, CORS
  allow-listing, validation, and route-level rate limits.
- Review bundle and environment exposure; scan for secrets and accidental token
  logging.
- Run frontend build, backend tests, indicator tests, auth middleware tests,
  API contract tests, and manual responsive/browser checks.
- Document deployment setup, Firebase console settings, Firestore rules, and
  rollback steps.

## Phase 11 acceptance gates

No phase is considered complete merely because the UI renders. Each phase must
show its changed files, API/storage impact, tests, and known provider limits.
The final release must demonstrate:

- application auth persistence and protected navigation;
- verified backend identity for user-owned data;
- cross-device watchlist persistence and safe anonymous migration;
- actual INDstocks quotes/history/stream data or an explicit unavailable state;
- no fake prices, candles, indices, or news;
- preserved IPO/GMP behavior and source attribution;
- passing frontend build and backend/unit/API tests;
- no credentials or provider tokens in the client bundle.

## Audit references

- Current implementation audit: [ARCHITECTURE-AUDIT.md](./ARCHITECTURE-AUDIT.md)
- Provider capability plan: [PHASE-10-PLAN.md](./PHASE-10-PLAN.md)
- Current frontend shell: `src/App.vue`
- Current stock persistence boundary: `src/services/stockService.js`
- Current backend entry point: `server/server.js`
