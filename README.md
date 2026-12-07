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

Copy `.env.example` to `.env` and set your IndianAPI key:

```env
VITE_INDIAN_API_KEY=your_indian_api_key_here
```

The frontend requests `https://stock.indianapi.in/ipo` directly and reads the `closed`, `active`, `listed`, `upcoming`, and `pre_apply` arrays. Because this is a browser-only integration, Vite environment variables are included in the client bundle and the key is visible to users; this setup does not keep the key secret.

Successful IPO responses are stored in the browser Cache Storage for up to 24 hours and reused across reloads in the same browser. The Refresh button bypasses the cache and requests fresh data. Cache entries contain IPO response data only, not the API key. This cache is browser-specific and does not share requests across different users or devices.

## INDstocks stock market

The Stock Market and My Watchlist pages use the private Express API in `server/`. The backend keeps INDstocks credentials out of the Vue bundle and obtains tokens using INDstocks' documented TOTP endpoint. No market prices are generated or substituted locally.

Copy `server/.env.example` to `server/.env`, then configure `INDSTOCKS_CLIENT_ID`, `INDSTOCKS_MPIN`, and `INDSTOCKS_TOTP_SECRET` on the backend only. Set `VITE_STOCK_API_URL=http://localhost:5000` in the frontend `.env`. Keep the existing `VITE_INDIAN_API_KEY` for the IPO service; the IPO and stock services remain separate.

Install dependencies once with `npm install` and `npm install --prefix server`, then run both frontend and backend from the project root using `npm run dev`.

The first request to `/api/stocks/auth-status`, the instrument master, or quotes creates a token if one is not cached. INDstocks allows only one TOTP token at a time; run a single backend instance per account. The provider documents REST quote snapshots for up to 1,000 instruments per upstream call. Sector and market capitalization are not part of its documented equity master or full-quote response and are shown as unavailable. Index prices are also shown as unavailable because the current documented REST quote endpoint does not include index instruments. No WebSocket feed is enabled until the REST integration can be verified with configured credentials.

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

Connect the GitHub repository to Cloudflare Pages with the Vite preset, build command `npm run build`, and output directory `dist`. Add `VITE_INDIAN_API_KEY` under the Pages project's build environment variables. Vite embeds `VITE_` variables in the client bundle, so this API key is visible to visitors and is not a deploy-time secret.
