# Phase 10 market-terminal plan and provider capability findings

Date: 2026-12-13

## Phase 10.1 provider verification

Verified against the official INDstocks/INDmoney API documentation:

| Capability | Official contract | Decision |
| --- | --- | --- |
| Full quote | `GET /market/quotes/full`, up to 1,000 `scrip-codes`; includes LTP, day change, day open/high/low, previous close, 52-week high/low, volume and quote metadata | Use existing backend adapter; correct field normalization to the documented names |
| Historical OHLCV | `GET /market/historical/{interval}`; up to 5 live instruments; request times in epoch milliseconds; candles return `ts/o/h/l/c/v` | Add a backend-proxied historical endpoint with strict interval/range validation |
| Supported history intervals | 1m–30m (7 days), 60m–240m (15 days), 1day/1week/1month (1 year per call); longer ranges require date-window paging | Map UI ranges to safe interval/window requests and merge windows server-side where needed |
| Indian price WebSocket | `wss://ws-prices.indstocks.com/api/v1/ws/prices`; `Authorization` handshake; `ltp`/`quote`; `SEGMENT:TOKEN` subscription tokens | Eligible for a backend-owned streaming engine, but requires a WebSocket client dependency and live credential verification before activation |
| Index instruments | `GET /market/instruments?source=index`; three-column CSV with index name and security ID; examples include NIFTY 50 | Add server-side index master parsing and quote lookup; show only indices returned by the provider |
| Sector/industry/market cap | Not present in the verified full-quote or instrument contracts | Keep unavailable unless a separately verified provider is added |
| Market status/holiday calendar | Not established in the verified Indian-market pages | Do not infer status from a clock alone; expose snapshot timestamp and unavailable status until a verified source is integrated |

Official references:

- https://api-docs.indstocks.com/MarketQuote/
- https://api-docs.indstocks.com/historicalData/
- https://api-docs.indstocks.com/Websockets/
- https://api-docs.indstocks.com/instruments/

## Phase 10.2 centralized market-data architecture

- Keep credentials and upstream access in the Express backend.
- Add a market-data service boundary for quotes, historical candles, index instruments, cache policy, request deduplication, retries, and normalized errors.
- Use short-lived quote caching and keyed in-flight promises to collapse duplicate component requests.
- Use a longer-lived server-side historical cache keyed by instrument, interval, and window.
- Return a consistent response with `data`, `source`, `dataType`, `fetchedAt`, `delayed`, and provider status.
- Do not expose provider tokens or direct upstream URLs to Vue.

## Phase 10.3 historical integration

- Implement `/api/stocks/history/:scripCode` with validated range and interval parameters.
- Normalize provider candles to `{ timestamp, open, high, low, close, volume }`.
- Reject unsupported windows instead of silently returning a misleading range.
- Add tests for timestamp conversion, invalid intervals, invalid ranges, empty history, and provider errors.

## Phase 10.4 chart engine

- Upgrade the Chart.js component to consume normalized OHLCV candles.
- Render close-price and volume charts first; add candlesticks only with a maintained financial-chart adapter and a tested bundle.
- Keep updates incremental and destroy chart instances on unmount.
- Make range buttons request real data and keep unavailable ranges explicit.

## Phase 10.5 technical analysis

- Add pure, provider-agnostic indicator functions for SMA, EMA, RSI, MACD, Bollinger Bands and VWAP.
- Calculate only from actual returned candles and expose insufficient-data states.
- Validate against deterministic known sample datasets before rendering indicators.

## Phase 10.6–10.8 dashboard and hardening

- Add provider-backed index cards, centralized quote refresh, live stream fallback/polling, and market lists.
- Keep unsupported sector/news/market-status fields explicitly unavailable.
- Add cancellation, retries/backoff, lifecycle cleanup, API contract tests, runtime smoke checks, and responsive verification.

## Phase status

- **10.1 complete:** official provider contracts verified; quote field normalization corrected; capability findings recorded.
- **10.2 complete:** backend market-data boundary now owns historical validation, paging, caching, deduplication, and normalized provider errors.
- **10.3 complete:** `/api/stocks/history/:scripCode?range=...` implemented and wired to the stock detail chart with real OHLCV data.
- **10.4 complete:** Chart.js renders normalized close-price history plus volume with real range requests, incremental updates, tooltips, and lifecycle cleanup. Candlesticks remain optional pending adapter evaluation.
- **10.5 complete:** SMA/EMA/RSI/MACD/Bollinger/VWAP calculations and deterministic tests are in place; stock detail shows indicator snapshots when sufficient candles exist.
- **10.6 in progress:** stock detail uses a shared reference-counted quote subscription engine and backend quote cache/deduplication. Provider-backed index live values remain pending because the verified index master and WebSocket contracts still require account-level validation.
- **10.7–10.8 pending:** final terminal layout refinements, index/live stream validation, UI hardening, and expanded runtime testing.
