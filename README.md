# IPOdesk

IPOdesk is a responsive Indian IPO market dashboard built with Vue 3 and Vite. It provides searchable listings, category filters, a calendar, company details, dark mode, and CSV export.

## Development

```sh
npm install
npm run dev
```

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

## Cloudflare Pages deployment

Connect the GitHub repository to Cloudflare Pages with the Vite preset, build command `npm run build`, and output directory `dist`. Add `VITE_INDIAN_API_KEY` under the Pages project's build environment variables. Vite embeds `VITE_` variables in the client bundle, so this API key is visible to visitors and is not a deploy-time secret.
