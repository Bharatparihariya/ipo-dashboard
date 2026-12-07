<script setup>
import { computed, onMounted, ref } from "vue";
import {
  ArrowDown,
  ArrowUp,
  CircleAlert,
  RefreshCw,
  Search,
  Star,
} from "@lucide/vue";
import {
  getStockInstruments,
  getStockQuotes,
  getWatchlist,
  toggleWatchlist,
} from "../services/stockService";

const emit = defineEmits(["open-stock"]);
const instruments = ref([]);
const quotes = ref({});
const exchange = ref("all");
const search = ref("");
const loading = ref(false);
const error = ref("");
const savedCodes = ref(getWatchlist());
const updatedAt = ref(null);
const currentPage = ref(1);
const pageSize = 25;

const instrumentByCode = computed(
  () => new Map(instruments.value.map((stock) => [stock.scripCode, stock])),
);
const visibleStocks = computed(() => {
  const query = search.value.trim().toLowerCase();
  return instruments.value
    .filter((stock) => exchange.value === "all" || stock.exchange === exchange.value)
    .filter((stock) =>
      !query ||
      stock.name.toLowerCase().includes(query) ||
      stock.symbol.toLowerCase().includes(query) ||
      stock.scripCode.toLowerCase().includes(query),
    )
    .map((stock) => ({ ...stock, quote: quotes.value[stock.scripCode] || null }));
});
const pageCount = computed(() => Math.max(1, Math.ceil(visibleStocks.value.length / pageSize)));
const pageStocks = computed(() =>
  visibleStocks.value.slice((currentPage.value - 1) * pageSize, currentPage.value * pageSize),
);
const movers = computed(() =>
  Object.values(quotes.value)
    .filter((quote) => Number.isFinite(quote.dayChangePercentage))
    .sort((a, b) => b.dayChangePercentage - a.dayChangePercentage),
);
const gainers = computed(() => movers.value.slice(0, 3));
const losers = computed(() => [...movers.value].reverse().slice(0, 3));
const instrumentCount = computed(() => visibleStocks.value.length);

function formatPrice(value) {
  if (value === null || value === undefined) return "—";
  return `₹${value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatNumber(value) {
  if (value === null || value === undefined) return "—";
  return value.toLocaleString("en-IN");
}

function formatChange(value) {
  if (value === null || value === undefined) return "—";
  return `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;
}

function isWatched(scripCode) {
  return savedCodes.value.includes(scripCode);
}

function toggleStock(stock) {
  try {
    savedCodes.value = toggleWatchlist(stock.scripCode);
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : "Could not update watchlist.";
  }
}

async function refresh() {
  if (loading.value) return;
  loading.value = true;
  error.value = "";
  try {
    if (!instruments.value.length) {
      instruments.value = await getStockInstruments();
    }
    const result = await getStockQuotes(instruments.value.map((stock) => stock.scripCode));
    quotes.value = result.quotes;
    updatedAt.value = result.fetchedAt;
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : "Unable to load real market quotes.";
  } finally {
    loading.value = false;
  }
}

function showStock(quote) {
  const stock = instrumentByCode.value.get(quote.scripCode);
  if (stock) emit("open-stock", { ...stock, quote });
}

function updateExchange(value) {
  exchange.value = value;
  currentPage.value = 1;
}

onMounted(refresh);
</script>

<template>
  <section class="stock-page">
    <div class="page-intro stock-intro">
      <div>
        <div class="eyebrow"><span class="eyebrow-line"></span> SECONDARY MARKET</div>
        <h2>Stock market</h2>
        <p>REST quote snapshots from INDstocks. Prices update when you refresh.</p>
      </div>
      <div class="stock-intro-actions">
        <span class="stock-feed-label">REST SNAPSHOT</span>
        <button class="stock-refresh-button" type="button" :disabled="loading" @click="refresh">
          <RefreshCw :size="15" :class="{ 'stock-spinning': loading }" />
          {{ loading ? "Loading" : "Refresh quotes" }}
        </button>
      </div>
    </div>

    <div class="stock-toolbar">
      <div class="exchange-switch" role="group" aria-label="Exchange">
        <button
          v-for="option in [{ value: 'all', label: 'All' }, { value: 'NSE', label: 'NSE' }, { value: 'BSE', label: 'BSE' }]"
          :key="option.value"
          type="button"
          :class="{ selected: exchange === option.value }"
          @click="updateExchange(option.value)"
        >
          {{ option.label }}
        </button>
      </div>
      <label class="stock-search">
        <Search :size="16" />
        <input v-model="search" type="search" placeholder="Search company or symbol" aria-label="Search stocks" @input="currentPage = 1" />
      </label>
      <span class="stock-result-count">{{ formatNumber(instrumentCount) }} instruments</span>
    </div>

    <div v-if="error" class="stock-error" role="alert">
      <CircleAlert :size="18" />
      <div><strong>Market data unavailable</strong><span>{{ error }}</span></div>
      <button type="button" @click="refresh">Retry</button>
    </div>

    <div class="stock-overview-grid">
      <article class="stock-overview-card">
        <span class="stock-card-label">Gainers</span>
        <div v-if="gainers.length" class="stock-mover-list">
          <button v-for="item in gainers" :key="item.scripCode" type="button" @click="showStock(item)">
            <span>{{ instrumentByCode.get(item.scripCode)?.symbol || item.scripCode }}</span>
            <strong class="positive">{{ formatChange(item.dayChangePercentage) }}</strong>
          </button>
        </div>
        <p v-else class="stock-muted">{{ loading ? "Loading live data…" : "No quote data available" }}</p>
      </article>
      <article class="stock-overview-card">
        <span class="stock-card-label">Losers</span>
        <div v-if="losers.length" class="stock-mover-list">
          <button v-for="item in losers" :key="item.scripCode" type="button" @click="showStock(item)">
            <span>{{ instrumentByCode.get(item.scripCode)?.symbol || item.scripCode }}</span>
            <strong class="negative">{{ formatChange(item.dayChangePercentage) }}</strong>
          </button>
        </div>
        <p v-else class="stock-muted">{{ loading ? "Loading live data…" : "No quote data available" }}</p>
      </article>
      <article class="stock-overview-card stock-index-card">
        <span class="stock-card-label">Indices</span>
        <strong>Unavailable from REST quotes</strong>
        <p>NIFTY 50, BANK NIFTY, SENSEX and INDIA VIX are not listed as REST quote instruments in the provider documentation.</p>
      </article>
    </div>

    <section class="table-card stock-table-card">
      <div class="table-toolbar">
        <div>
          <div class="table-title-row"><h3>Cash-market equities</h3></div>
          <p class="table-subtitle">
            {{ loading ? "Fetching exchange instruments and actual quotes…" : updatedAt ? `Snapshot updated ${new Date(updatedAt).toLocaleString("en-IN")}` : "No market snapshot loaded" }}
          </p>
        </div>
        <span class="result-count">{{ visibleStocks.length.toLocaleString("en-IN") }} instruments</span>
      </div>

      <div v-if="loading && !instruments.length" class="stock-loading" aria-live="polite">
        Loading the INDstocks cash-market instrument master…
      </div>
      <div v-else-if="!loading && !error && !visibleStocks.length" class="stock-empty">
        No matching instruments were found.
      </div>
      <div v-else class="table-scroll">
        <table class="ipo-table stock-table">
          <thead>
            <tr><th>Company / symbol</th><th>Exchange</th><th>Live price</th><th>Day change</th><th>Volume</th><th>Sector</th><th>Watchlist</th></tr>
          </thead>
          <tbody>
            <tr v-for="stock in pageStocks" :key="stock.scripCode" @click="emit('open-stock', stock)">
              <td><strong>{{ stock.name || stock.symbol }}</strong><small>{{ stock.symbol }} · {{ stock.scripCode }}</small></td>
              <td><span class="exchange-badge">{{ stock.exchange }}</span></td>
              <td class="stock-price">{{ formatPrice(stock.quote?.livePrice) }}</td>
              <td :class="stock.quote?.dayChangePercentage > 0 ? 'positive' : stock.quote?.dayChangePercentage < 0 ? 'negative' : ''">
                {{ formatChange(stock.quote?.dayChangePercentage) }}
              </td>
              <td>{{ formatNumber(stock.quote?.volume) }}</td>
              <td><span class="stock-unavailable" title="Sector is not provided in the INDstocks quote or equity master schema">Not provided</span></td>
              <td>
                <button class="watchlist-toggle" type="button" :aria-label="isWatched(stock.scripCode) ? 'Remove from watchlist' : 'Add to watchlist'" :aria-pressed="isWatched(stock.scripCode)" @click.stop="toggleStock(stock)">
                  <Star :size="16" :fill="isWatched(stock.scripCode) ? 'currentColor' : 'none'" />
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="visibleStocks.length > pageSize" class="stock-pagination">
        <span>Page {{ currentPage }} of {{ pageCount }}</span>
        <div>
          <button type="button" :disabled="currentPage <= 1" @click="currentPage -= 1">Previous</button>
          <button type="button" :disabled="currentPage >= pageCount" @click="currentPage += 1">Next</button>
        </div>
      </div>
    </section>
  </section>
</template>
