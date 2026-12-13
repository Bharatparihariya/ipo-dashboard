
<script setup>
import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from "vue";

import {
  CircleAlert,
  RefreshCw,
  Search,
  Star,
} from "@lucide/vue";

import {
  getStockInstruments,
  getStockQuotes,
  getRecentViewed,
  getWatchlist,
  toggleWatchlist,
} from "../services/stockService";

const emit = defineEmits(["open-stock"]);

// Quote loading configuration
const INITIAL_INSTRUMENT_LIMIT = 100;
const INITIAL_QUOTE_LIMIT = 50;
const SEARCH_QUOTE_LIMIT = 100;
const SEARCH_DEBOUNCE_MS = 350;

// State
const instruments = ref([]);
const quotes = ref({});
const exchange = ref("NSE");
const search = ref("");
const loading = ref(false);
const error = ref("");
const savedCodes = ref(getWatchlist());
const updatedAt = ref(null);
const currentPage = ref(1);
const pageSize = 25;

// Tracks instruments whose quotes have already loaded.
const loadedQuoteCodes = ref([]);

// Prevents duplicate requests for the same stock.
const inFlightCodes = new Set();
let instrumentRequestId = 0;

let searchTimer = null;

// Computed values
const instrumentByCode = computed(
  () =>
    new Map(
      instruments.value.map((stock) => [
        stock.scripCode,
        stock,
      ]),
    ),
);

const visibleStocks = computed(() => {
  const query = search.value.trim().toLowerCase();

  return instruments.value
    .filter((stock) => {
      if (!query) return true;

      return (
        (stock.name || "").toLowerCase().includes(query) ||
        (stock.symbol || "").toLowerCase().includes(query) ||
        (stock.scripCode || "").toLowerCase().includes(query)
      );
    })
    .map((stock) => ({
      ...stock,
      quote: quotes.value[stock.scripCode] || null,
    }));
});

const pageCount = computed(() =>
  Math.max(
    1,
    Math.ceil(visibleStocks.value.length / pageSize),
  ),
);

const pageStocks = computed(() =>
  visibleStocks.value.slice(
    (currentPage.value - 1) * pageSize,
    currentPage.value * pageSize,
  ),
);

const movers = computed(() =>
  Object.values(quotes.value)
    .filter(
      (quote) =>
        Number.isFinite(quote.dayChangePercentage),
    )
    .sort(
      (a, b) =>
        b.dayChangePercentage - a.dayChangePercentage,
    ),
);

const gainers = computed(() =>
  movers.value.slice(0, 5),
);

const losers = computed(() =>
  [...movers.value].reverse().slice(0, 5),
);

const mostActive = computed(() =>
  Object.values(quotes.value)
    .filter((quote) => Number.isFinite(quote.volume))
    .sort((a, b) => b.volume - a.volume)
    .slice(0, 5),
);

const watchlistStocks = computed(() =>
  savedCodes.value
    .map((code) => instrumentByCode.value.get(code))
    .filter(Boolean)
    .slice(0, 5),
);

const recentViewedStocks = computed(() =>
  getRecentViewed()
    .map((code) => instrumentByCode.value.get(code) || { scripCode: code, symbol: code })
    .slice(0, 5),
);

const instrumentCount = computed(
  () => visibleStocks.value.length,
);

// Formatting helpers
function formatPrice(value) {
  if (value === null || value === undefined) {
    return "—";
  }

  return `₹${value.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatNumber(value) {
  if (value === null || value === undefined) {
    return "—";
  }

  return value.toLocaleString("en-IN");
}

function formatChange(value) {
  if (value === null || value === undefined) {
    return "—";
  }

  return `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;
}

// Watchlist
function isWatched(scripCode) {
  return savedCodes.value.includes(scripCode);
}

function toggleStock(stock) {
  try {
    savedCodes.value = toggleWatchlist(stock.scripCode);
  } catch (reason) {
    error.value =
      reason instanceof Error
        ? reason.message
        : "Could not update watchlist.";
  }
}

// Find stocks matching the current search.
function getMatchingStocks(value) {
  const query = value.trim().toLowerCase();

  if (!query) return [];

  return instruments.value
    .filter(
      (stock) =>
        exchange.value === "all" ||
        stock.exchange === exchange.value,
    )
    .filter(
      (stock) =>
        (stock.name || "").toLowerCase().includes(query) ||
        (stock.symbol || "").toLowerCase().includes(query) ||
        (stock.scripCode || "").toLowerCase().includes(query),
    );
}

// Fetch quotes and merge them with existing quotes.
async function fetchQuoteCodes(codes, force = false) {
  const uniqueCodes = [...new Set(codes)];

  const codesToFetch = uniqueCodes.filter((code) => {
    if (inFlightCodes.has(code)) {
      return false;
    }

    if (
      !force &&
      loadedQuoteCodes.value.includes(code)
    ) {
      return false;
    }

    return true;
  });

  if (!codesToFetch.length) {
    return;
  }

  // Mark requests as in progress.
  codesToFetch.forEach((code) => {
    inFlightCodes.add(code);
  });

  try {
    const result = await getStockQuotes(codesToFetch);

    // Preserve previously loaded quotes.
    quotes.value = {
      ...quotes.value,
      ...result.quotes,
    };

    // Remember successfully requested instruments.
    loadedQuoteCodes.value = [
      ...new Set([
        ...loadedQuoteCodes.value,
        ...codesToFetch,
      ]),
    ];

    updatedAt.value = result.fetchedAt;
  } finally {
    codesToFetch.forEach((code) => {
      inFlightCodes.delete(code);
    });
  }
}

// Search the server-side instrument index, then load only matching quotes.
async function loadSearchResults(value) {
  const query = value.trim();

  if (!query) {
    return;
  }

  try {
    error.value = "";
    const requestId = ++instrumentRequestId;
    const matchingStocks = await getStockInstruments({
      search: query,
      limit: SEARCH_QUOTE_LIMIT,
    });
    if (requestId !== instrumentRequestId) return;

    instruments.value = matchingStocks;
    quotes.value = {};
    loadedQuoteCodes.value = [];

    const missingCodes = matchingStocks.map((stock) => stock.scripCode);
    if (!missingCodes.length) return;

    await fetchQuoteCodes(missingCodes);
  } catch (reason) {
    error.value =
      reason instanceof Error
        ? reason.message
        : "Unable to load searched stock results.";
  }
}

async function loadInitialInstruments() {
  instruments.value = await getStockInstruments({
    limit: INITIAL_INSTRUMENT_LIMIT,
  });
  quotes.value = {};
  loadedQuoteCodes.value = [];
}

// Main refresh function.
async function refresh() {
  if (loading.value) {
    return;
  }

  loading.value = true;
  error.value = "";

  try {
    await loadInitialInstruments();

    // First 500 instruments.
    const initialCodes = instruments.value
      .slice(0, INITIAL_QUOTE_LIMIT)
      .map((stock) => stock.scripCode);

    const codes = [
      ...new Set([
        ...initialCodes,
      ]),
    ];

    // Refresh these quotes, including previously loaded ones.
    await fetchQuoteCodes(codes, true);

    // If search was entered while instruments were loading,
    // load its additional quotes now.
    if (search.value.trim()) {
      await loadSearchResults(search.value);
    }
  } catch (reason) {
    error.value =
      reason instanceof Error
        ? reason.message
        : "Unable to load real market quotes.";
  } finally {
    loading.value = false;
  }
}

// Search and exchange filtering.
function updateExchange(value) {
  exchange.value = value;
  currentPage.value = 1;
}

watch(
  [search, exchange],
  ([value]) => {
    currentPage.value = 1;

    clearTimeout(searchTimer);

    if (!value.trim()) {
      instrumentRequestId += 1;
      loadInitialInstruments().catch((reason) => {
        error.value = reason instanceof Error ? reason.message : "Unable to load NSE instruments.";
      });
      return;
    }

    searchTimer = setTimeout(() => {
      loadSearchResults(value);
    }, SEARCH_DEBOUNCE_MS);
  },
);

// Open stock details.
function showStock(item) {
  const stock = instrumentByCode.value.get(item.scripCode) || item;
  if (stock?.scripCode) {
    emit("open-stock", {
      ...stock,
      quote: item.quote || (item.livePrice !== undefined ? item : null),
    });
  }
}

// Lifecycle
onMounted(refresh);

onBeforeUnmount(() => {
  clearTimeout(searchTimer);
});
</script>

<template>
  <section class="stock-page">
    <div class="page-intro stock-intro">
      <div>
        <div class="eyebrow">
          <span class="eyebrow-line"></span>
          SECONDARY MARKET
        </div>

        <h2>Stock market</h2>

        <p>
          Quotes load for the first 50 instruments.
          Search additional stocks to load their quotes.
          Prices update when you refresh.
        </p>
      </div>

      <div class="stock-intro-actions">
        <span class="stock-feed-label">
          REST SNAPSHOT
        </span>

        <button
          class="stock-refresh-button"
          type="button"
          :disabled="loading"
          @click="refresh"
        >
          <RefreshCw
            :size="15"
            :class="{ 'stock-spinning': loading }"
          />

          {{ loading ? "Loading" : "Refresh quotes" }}
        </button>
      </div>
    </div>

    <!-- Toolbar -->
    <div class="stock-toolbar">

      <label class="stock-search">
        <Search :size="16" />

        <input
          v-model="search"
          type="search"
          placeholder="Search company or symbol"
          aria-label="Search stocks"
        />
      </label>

      <span class="stock-result-count">
        {{ formatNumber(instrumentCount) }} instruments
      </span>
    </div>

    <!-- Error -->
    <div
      v-if="error"
      class="stock-error"
      role="alert"
    >
      <CircleAlert :size="18" />

      <div>
        <strong>Market data unavailable</strong>
        <span>{{ error }}</span>
      </div>

      <button
        type="button"
        :disabled="loading"
        @click="refresh"
      >
        Retry
      </button>
    </div>

    <!-- Market overview -->
    <div class="stock-overview-grid">
      <!-- Gainers -->
      <article class="stock-overview-card">
        <span class="stock-card-label">
          Gainers · Loaded quotes
        </span>

        <div
          v-if="gainers.length"
          class="stock-mover-list"
        >
          <button
            v-for="item in gainers"
            :key="item.scripCode"
            type="button"
            @click="showStock(item)"
          >
            <span>
              {{
                instrumentByCode.get(item.scripCode)?.symbol ||
                item.scripCode
              }}
            </span>

            <strong class="positive">
              {{ formatChange(item.dayChangePercentage) }}
            </strong>
          </button>
        </div>

        <p v-else class="stock-muted">
          {{ loading ? "Loading market data…" : "No quote data available" }}
        </p>
      </article>

      <!-- Losers -->
      <article class="stock-overview-card">
        <span class="stock-card-label">
          Losers · Loaded quotes
        </span>

        <div
          v-if="losers.length"
          class="stock-mover-list"
        >
          <button
            v-for="item in losers"
            :key="item.scripCode"
            type="button"
            @click="showStock(item)"
          >
            <span>
              {{
                instrumentByCode.get(item.scripCode)?.symbol ||
                item.scripCode
              }}
            </span>

            <strong class="negative">
              {{ formatChange(item.dayChangePercentage) }}
            </strong>
          </button>
        </div>

        <p v-else class="stock-muted">
          {{ loading ? "Loading market data…" : "No quote data available" }}
        </p>
      </article>

      <!-- Indices -->
      <article
        class="stock-overview-card stock-index-card"
      >
        <span class="stock-card-label">
          Indices
        </span>

        <strong>
          Unavailable from REST quotes
        </strong>

        <p>
          NIFTY 50, BANK NIFTY, SENSEX and INDIA VIX
          require a separate indices data integration.
        </p>
      </article>

      <article class="stock-overview-card">
        <span class="stock-card-label">Most active · loaded quotes</span>
        <div v-if="mostActive.length" class="stock-mover-list">
          <button v-for="item in mostActive" :key="item.scripCode" type="button" @click="showStock(item)">
            <span>{{ instrumentByCode.get(item.scripCode)?.symbol || item.scripCode }}</span>
            <strong>{{ formatNumber(item.volume) }}</strong>
          </button>
        </div>
        <p v-else class="stock-muted">No volume data available</p>
      </article>

      <article class="stock-overview-card">
        <span class="stock-card-label">Watchlist</span>
        <div v-if="watchlistStocks.length" class="stock-mover-list">
          <button v-for="item in watchlistStocks" :key="item.scripCode" type="button" @click="showStock({ ...item, quote: quotes[item.scripCode] })">
            <span>{{ item.symbol || item.scripCode }}</span>
            <strong :class="quotes[item.scripCode]?.dayChangePercentage > 0 ? 'positive' : quotes[item.scripCode]?.dayChangePercentage < 0 ? 'negative' : ''">{{ formatChange(quotes[item.scripCode]?.dayChangePercentage) }}</strong>
          </button>
        </div>
        <p v-else class="stock-muted">No NSE stocks saved yet</p>
      </article>

      <article class="stock-overview-card">
        <span class="stock-card-label">Recently viewed</span>
        <div v-if="recentViewedStocks.length" class="stock-mover-list">
          <button v-for="item in recentViewedStocks" :key="item.scripCode" type="button" @click="showStock({ ...item, quote: quotes[item.scripCode] })">
            <span>{{ item.symbol || item.scripCode }}</span>
            <strong>Open</strong>
          </button>
        </div>
        <p v-else class="stock-muted">Stocks you open will appear here</p>
      </article>
    </div>

    <!-- Stocks table -->
    <section class="table-card stock-table-card">
      <div class="table-toolbar">
        <div>
          <div class="table-title-row">
            <h3>Cash-market equities</h3>
          </div>

          <p class="table-subtitle">
            {{
              loading
                ? "Fetching exchange instruments and actual quotes…"
                : updatedAt
                  ? `Snapshot updated ${new Date(updatedAt).toLocaleString("en-IN")}`
                  : "No market snapshot loaded"
            }}
          </p>
        </div>

        <span class="result-count">
          {{ visibleStocks.length.toLocaleString("en-IN") }}
          instruments
        </span>
      </div>

      <!-- Initial loading -->
      <div
        v-if="loading && !instruments.length"
        class="stock-loading"
        aria-live="polite"
      >
        Loading the INDstocks cash-market instrument master…
      </div>

      <!-- Empty state -->
      <div
        v-else-if="
          !loading &&
          !error &&
          !visibleStocks.length
        "
        class="stock-empty"
      >
        No matching instruments were found.
      </div>

      <!-- Table -->
      <div
        v-else
        class="table-scroll"
      >
        <table class="ipo-table stock-table">
          <thead>
            <tr>
              <th>Company / symbol</th>
              <th>Exchange</th>
              <th>Live price</th>
              <th>Day change</th>
              <th>Volume</th>
              <th>Sector</th>
              <th>Watchlist</th>
            </tr>
          </thead>

          <tbody>
            <tr
              v-for="stock in pageStocks"
              :key="stock.scripCode"
              @click="emit('open-stock', stock)"
            >
              <td>
                <strong>
                  {{ stock.name || stock.symbol }}
                </strong>

                <small>
                  {{ stock.symbol }} · {{ stock.scripCode }}
                </small>
              </td>

              <td>
                <span class="exchange-badge">
                  {{ stock.exchange }}
                </span>
              </td>

              <td class="stock-price">
                {{ formatPrice(stock.quote?.livePrice) }}
              </td>

              <td
                :class="
                  stock.quote?.dayChangePercentage > 0
                    ? 'positive'
                    : stock.quote?.dayChangePercentage < 0
                      ? 'negative'
                      : ''
                "
              >
                {{
                  formatChange(
                    stock.quote?.dayChangePercentage,
                  )
                }}
              </td>

              <td>
                {{ formatNumber(stock.quote?.volume) }}
              </td>

              <td>
                <span
                  class="stock-unavailable"
                  title="Sector is not provided in the INDstocks quote or equity master schema"
                >
                  {{ stock.sector || "N/A" }}
                </span>
              </td>

              <td>
                <button
                  class="watchlist-toggle"
                  type="button"
                  :aria-label="
                    isWatched(stock.scripCode)
                      ? 'Remove from watchlist'
                      : 'Add to watchlist'
                  "
                  :aria-pressed="
                    isWatched(stock.scripCode)
                  "
                  @click.stop="toggleStock(stock)"
                >
                  <Star
                    :size="16"
                    :fill="
                      isWatched(stock.scripCode)
                        ? 'currentColor'
                        : 'none'
                    "
                  />
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Pagination -->
      <div
        v-if="visibleStocks.length > pageSize"
        class="stock-pagination"
      >
        <span>
          Page {{ currentPage }} of {{ pageCount }}
        </span>

        <div>
          <button
            type="button"
            :disabled="currentPage <= 1"
            @click="currentPage -= 1"
          >
            Previous
          </button>

          <button
            type="button"
            :disabled="currentPage >= pageCount"
            @click="currentPage += 1"
          >
            Next
          </button>
        </div>
      </div>
    </section>
  </section>
</template>
