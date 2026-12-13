# IPOdesk

IPOdesk is a responsive Indian IPO market dashboard built with Vue 3 and Vite. It provides searchable listings, category filters, a calendar, company details, dark mode, and CSV export.

## Development

```sh
npm install
npm install --prefix server
npm run dev
```

`npm run dev` starts both the Express API (`localhost:5000`) and Vite (`localhost:5173`) together. Press Ctrl+C once to stop both. Use `npm run dev:web` or `npm run dev:server` only when you intentionally want to start one side.

Create a production build with:

```sh
npm run build
```

## IndianAPI configuration

Copy `server/.env.example` to `server/.env` and set your IndianAPI key on the backend:

```env
INDIAN_API_KEY=your_indian_api_key_here
```

The backend requests IndianAPI and Investorgain in parallel through one unified `GET /api/ipos` aggregation endpoint; the frontend never receives either provider key. The response contains IPO fields, GMP/subscription fields, source attribution, provider status, and source timestamps. Upstream and merged IPO data are cached in the backend process and the browser. These caches are process/browser-local and are not shared across server instances.

The Refresh button bypasses both caches and requests fresh data. Cache entries contain IPO response data only, not the API key.

## INDstocks stock market

The Stock Market and My Watchlist pages use the private Express API in `server/`. The backend keeps INDstocks credentials out of the Vue bundle and obtains tokens using INDstocks' documented TOTP endpoint. No market prices are generated or substituted locally.

Copy `server/.env.example` to `server/.env`, then configure `INDIAN_API_KEY`, `INDSTOCKS_CLIENT_ID`, `INDSTOCKS_MPIN`, and `INDSTOCKS_TOTP_SECRET` on the backend only. Set `VITE_STOCK_API_URL=http://localhost:5000` in the frontend `.env`. IPO and stock services remain separate.

Install dependencies once with `npm install` and `npm install --prefix server`, then run both frontend and backend from the project root using `npm run dev`.

The first request to `/api/stocks/auth-status`, the instrument master, or quotes creates a token if one is not cached. INDstocks allows only one TOTP token at a time; run a single backend instance per account. The backend keeps the provider instrument master server-side and exposes bounded NSE search/lookup results; the browser does not download the full master. The provider documents REST quote snapshots for up to 1,000 instruments per upstream call. Sector, market capitalization, and index live prices remain unavailable in the current integration. No WebSocket feed is enabled until the streaming integration is verified with configured credentials.

Stock detail history now uses the backend route `/api/stocks/history/:scripCode?range=1D|1W|1M|3M|6M|1Y|5Y`. The backend calls INDstocks' documented historical OHLCV endpoint, pages provider-limited windows, normalizes timestamps and candle fields, and caches the result. The chart shows real close and volume data only; an empty/error state is shown when the provider returns no candles or authentication is unavailable.

Backend checks (PowerShell or a shell with `curl`):

```sh
curl.exe http://localhost:5000/api/health
curl.exe http://localhost:5000/api/stocks/auth-status
curl.exe "http://localhost:5000/api/stocks/quotes?scripCodes=NSE_2885"
curl.exe "http://localhost:5000/api/stocks/quotes?scripCodes=BSE_500325"
curl.exe "http://localhost:5000/api/stocks/quotes?scripCodes=NSE_2885,NSE_11536,BSE_500325,BSE_532540"
curl.exe "http://localhost:5000/api/stocks/quotes?scripCodes=NSE_invalid"
curl.exe http://localhost:5000/api/stocks/auth-status
```

The auth-status call ensures/reuses the cached token and reports its expiry without returning the token. On expiry, the next authenticated call generates a replacement automatically. To verify refresh in a real account, call auth-status after the documented expiry (07:00 IST) or restart the backend after expiry; there is deliberately no endpoint to force or expose token state. `npm test` in `server/` runs the backend unit tests. A live provider quote/authentication check still requires valid INDstocks credentials and network access.

## Cloudflare Pages deployment

Connect the frontend to Cloudflare Pages with the Vite preset, build command `npm run build`, and output directory `dist`. Deploy the Express backend separately and configure `INDIAN_API_KEY` there; do not expose provider credentials as `VITE_` variables.
