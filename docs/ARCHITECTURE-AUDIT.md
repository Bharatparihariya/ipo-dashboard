# IPOdesk architecture audit and redevelopment plan

Date: 2026-12-13

## Audit scope

The repository was inspected before implementation changes, including the Vue application, Express API, provider adapters, tests, package manifests, environment configuration names, and current working-tree changes.

## Current architecture

### Frontend

- Vue 3 Composition API with Vite; there is no Vue Router.
- `src/App.vue` owns navigation, theme state, the sidebar, and stock selection. Views are conditionally mounted from an in-memory `activePage` value.
- IPO screens are implemented in `src/views/DashboardView.vue` and `src/views/IpoDetailView.vue`.
- Stock screens are implemented in `src/views/StockMarketView.vue`, `src/views/StockDetailView.vue`, and `src/views/MyWatchlistView.vue`.
- IPO data access is in `services/ipoService.js`; stock data access and local watchlist persistence are in `src/services/stockService.js`.
- Styling is centralized in `src/style.css` (2,753 lines). `src/components/HelloWorld.vue` is unused starter code.
- Chart.js is not installed and no chart implementation exists.

### Backend

- `server/server.js` is a single Express entry point with CORS, JSON parsing, an in-memory IP rate limiter, error responses, and route handlers.
- INDstocks authentication is isolated in `server/services/indstocksAuthService.js`; credentials remain server-side and access tokens are cached in process memory.
- INDstocks market access is isolated in `server/services/indstocksMarketService.js`.
- IPO detail data comes from IndianAPI through `server/services/indianApiIpoService.js`.
- GMP/subscription data comes from Investorgain through `server/services/investorgainIpoService.js`.
- There is no database, persistent server cache, job queue, WebSocket server, authentication system, or news provider integration.

### Existing API surface

| Route | Current purpose | Current status |
| --- | --- | --- |
| `GET /api/health` | Health check | Working |
| `GET /api/ipos` | IndianAPI IPO categories/details | Working, cached and request-deduplicated in process |
| `GET /api/ipos/gmp` | Investorgain GMP/subscription feed | Working, separate endpoint and cache |
| `GET /api/stocks/auth-status` | Authenticate/report INDstocks status | Working when configured |
| `GET /api/stocks/instruments?exchange=NSE` | Full filtered instrument master | Working, 12-hour in-process cache |
| `GET/POST /api/stocks/quotes` | INDstocks quote snapshots | Working, batches up to 1,000 |
| `GET /api/stocks/quotes/:scripCode` | Single quote snapshot | Working |

## Data flow findings

### IPO flow

1. `DashboardView.vue` calls `getIpoData()`.
2. It then calls `getGmpData()` separately.
3. The browser normalizes provider records and merges GMP by a lossy normalized company-name string.
4. `IpoDetailView.vue` receives the merged list record; it does not request a unified detail resource.

This creates duplicate browser/backend request paths, weak identity matching, and partial-detail behavior when one provider fails. The target is one backend aggregation request for IPO detail/list data, with provider-specific source metadata and field-level availability preserved.

### Stock flow

1. The browser requests all NSE cash instruments (roughly 23k according to the current provider master).
2. The market view requests quotes for the first 500 instruments and up to 100 search matches.
3. Search filters the already downloaded master locally and debounces quote loading by 350ms.
4. Stock detail requests a fresh single REST snapshot on mount and on manual refresh.
5. Watchlist symbols are stored in browser localStorage; watchlist view re-downloads the full instrument master before requesting saved quotes.

This avoids loading 23k quotes, but still transfers and retains the entire instrument master in every browser and has no backend search endpoint or shared client cache. It is not yet an NSE-only terminal experience because the UI and storage still support BSE.

## Working features to preserve

- IPO category normalization, table filtering/sorting/pagination, calendar, CSV export, theme toggle, loading/error/empty states, and detail panel.
- Backend-only IPO and INDstocks credentials.
- INDstocks TOTP token caching, refresh-on-401 behavior, quote batching, instrument CSV parsing, and duplicate scrip-code suppression.
- Local watchlist persistence and stock navigation.
- Existing CORS, timeout, rate-limit, and consistent success/error response shape.

## Incomplete or risky areas

- IPO GMP is still a separate API call and is merged in the browser by company name.
- No unified IPO detail endpoint or server-side aggregation contract.
- Stock details lack open, 52-week range, traded value, market status, sector, industry, market cap, historical candles, or Chart.js.
- No actual live update mechanism; the current UI is manual REST refresh only.
- Requested indices, most-active list, news, and recently viewed stocks are not backed by available provider data.
- The current provider adapter explicitly returns `sector` and `marketCap` as `null`; indices are unavailable from the documented quote path.
- The current market page still loads all NSE instruments and has legacy exchange-switching code despite the product requirement being NSE-only.
- `MyWatchlistView.vue` can show a fallback synthetic label for a missing instrument identifier; this is acceptable for a display fallback but must never become a quote fallback.
- The working tree already contains user changes in `README.md`, `server/server.js`, IPO services/views, and `src/views/StockMarketView.vue`; these must be preserved.
- Several UI strings show mojibake (`â€”`, `â‚¹`, etc.), indicating an encoding/transport defect to clean up during UI work.
- The application has no URL-level routing/deep links, no authentication, and no persistent user account model.

## Baseline verification

- `npm run build`: passed.
- `npm test --prefix server`: passed; 6 tests passed.
- Editor problem check: no errors reported.

Provider-backed live auth/quote verification is not possible without valid configured INDstocks credentials and external network access; no fake values will be introduced to compensate.

## Redevelopment plan

### Phase 1 — audit and contracts

- Keep this audit as the source of truth for current behavior and constraints.
- Define normalized response schemas, source/last-updated semantics, and explicit `null` handling.
- Add focused tests for identity matching, financial calculations, unavailable-provider behavior, and cache/deduplication.

### Phase 2 — unified IPO aggregation

- Add a backend aggregation service and one unified IPO details/list endpoint.
- Fetch IndianAPI and Investorgain internally in parallel, deduplicate concurrent requests, cache each upstream and the merged result, and return provider/source metadata.
- Match records using stable symbol/identifier fields first, with conservative normalized-name matching only as a fallback; never overwrite authoritative fields with missing GMP data.
- Update the frontend to issue one IPO request and keep the existing IPO UI behavior.
- Retain the old route temporarily only if compatibility is required, then remove duplicate frontend usage.

### Phase 3 — NSE instrument/search optimization

- Make NSE the only market scope in the UI and storage contract.
- Add server-side symbol/name search over the cached master, deduplicate by stable NSE identifier, and return bounded result sets.
- Add client request deduplication and short-lived caches for instruments/search/quotes.
- Load quotes only for dashboard/watchlist/detail symbols.

### Phase 4 — stock terminal and charts

- Add a normalized stock-detail response and a historical-data capability only if INDstocks actually provides it.
- Install/use Chart.js with a reusable Vue chart component, range controls, nearest-point tooltip, volume support, and loading/empty/error states.
- Keep quote updates incremental and dispose chart instances/timers on unmount.

### Phase 5 — live updates

- Verify whether INDstocks supports an authenticated WebSocket/stream endpoint for this account. If supported, add a backend fan-out; otherwise use bounded polling of actual provider snapshots and label them accurately as snapshot/delayed data.
- Expose market status from provider/session data or a documented exchange calendar; do not infer unavailable prices.

### Phase 6 — dashboard intelligence

- Add real provider-backed index cards, gainers/losers/most-active, watchlist, and recently viewed data only when source fields exist.
- Keep unsupported cards explicitly unavailable with source explanations instead of placeholders or fabricated values.
- Add news only after selecting and validating a reliable source and attribution model.

### Phase 7 — UI/UX system

- Consolidate the dark terminal visual system, semantic positive/negative/neutral colors, responsive tables/cards, skeletons, and accessible empty/error states.
- Fix encoding defects, remove unused starter assets/components, and preserve working IPO workflows.

### Phase 8 — hardening

- Centralize validation, provider timeouts, structured logging, cache policy, rate limits, and error mapping.
- Add race-condition tests, cache/dedup tests, API contract tests, build checks, and responsive/manual verification.
- Review secret handling and ensure no provider token/key reaches the client bundle.

### Phase 9 — release verification

- Run frontend build, backend tests, focused integration checks, and configured live-provider checks.
- Verify no fake market values, correct change formulas, source timestamps, no full-page refresh on quote updates, and existing IPO behavior.

## Implementation gate

Phase 1 is complete with this document and the clean baseline checks above. Phases 2–4 are now implemented incrementally: IPO aggregation, bounded NSE instrument search, actual quote polling/normalization, and the Chart.js component are in place. The chart remains in an explicit unavailable state until the provider exposes a historical-data contract. The remaining dashboard/index/news completeness depends on verified provider capabilities and should not be filled with synthetic values.
