<script setup>
import { computed, onMounted, ref } from "vue";
import { CircleAlert, RefreshCw, Star } from "@lucide/vue";
import {
  getStockInstruments,
  getStockQuotes,
  getWatchlist,
  setWatchlist,
} from "../services/stockService";

const emit = defineEmits(["open-stock"]);
const codes = ref(getWatchlist());
const instruments = ref([]);
const quotes = ref({});
const loading = ref(false);
const error = ref("");
const updatedAt = ref(null);
const stocks = computed(() => {
  const byCode = new Map(instruments.value.map((stock) => [stock.scripCode, stock]));
  return codes.value.map((scripCode) => ({
    ...(byCode.get(scripCode) || {
      scripCode,
      exchange: scripCode.startsWith("NSE_") ? "NSE" : "BSE",
      symbol: scripCode,
      name: scripCode,
    }),
    quote: quotes.value[scripCode] || null,
  }));
});

function formatPrice(value) {
  if (value === null || value === undefined) return "—";
  return `₹${value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

async function refresh() {
  if (loading.value) return;
  loading.value = true;
  error.value = "";
  codes.value = getWatchlist();
  if (!codes.value.length) {
    instruments.value = [];
    quotes.value = {};
    updatedAt.value = null;
    loading.value = false;
    return;
  }
  try {
    const [allInstruments, quoteResult] = await Promise.all([
      getStockInstruments({ scripCodes: codes.value, limit: Math.min(250, codes.value.length) }),
      getStockQuotes(codes.value),
    ]);
    instruments.value = allInstruments;
    quotes.value = quoteResult.quotes;
    updatedAt.value = quoteResult.fetchedAt;
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : "Unable to load watchlist quotes.";
  } finally {
    loading.value = false;
  }
}

function remove(stock) {
  codes.value = setWatchlist(codes.value.filter((code) => code !== stock.scripCode));
  delete quotes.value[stock.scripCode];
}

onMounted(refresh);
</script>

<template>
  <section class="stock-page">
    <div class="page-intro stock-intro">
      <div>
        <div class="eyebrow"><span class="eyebrow-line"></span> PERSONAL LIST</div>
        <h2>My watchlist</h2>
        <p>Your NSE and BSE selections are stored locally in this browser.</p>
      </div>
      <button class="stock-refresh-button" type="button" :disabled="loading || !codes.length" @click="refresh">
        <RefreshCw :size="15" />
        {{ loading ? "Loading" : "Refresh quotes" }}
      </button>
    </div>
    <div v-if="error" class="stock-error" role="alert">
      <CircleAlert :size="18" /><div><strong>Watchlist quotes unavailable</strong><span>{{ error }}</span></div>
    </div>
    <section class="table-card stock-table-card">
      <div class="table-toolbar">
        <div><div class="table-title-row"><h3>Saved instruments</h3></div>
          <p class="table-subtitle">{{ updatedAt ? `REST snapshot · ${new Date(updatedAt).toLocaleString("en-IN")}` : "Exchange-specific scrip codes stay separate." }}</p>
        </div>
        <span class="result-count">{{ codes.length }} stocks</span>
      </div>
      <div v-if="loading && codes.length" class="stock-loading">Loading saved instruments and quotes…</div>
      <div v-else-if="!codes.length" class="stock-empty">
        <Star :size="20" /><strong>Your watchlist is empty</strong>
        <span>Use the star beside an NSE or BSE instrument in Stock Market to add it.</span>
      </div>
      <div v-else class="table-scroll">
        <table class="ipo-table stock-table">
          <thead><tr><th>Company / symbol</th><th>Exchange</th><th>Live price</th><th>Day change</th><th>Previous close</th><th>Volume</th><th>Remove</th></tr></thead>
          <tbody>
            <tr v-for="stock in stocks" :key="stock.scripCode" @click="emit('open-stock', stock)">
              <td><strong>{{ stock.name }}</strong><small>{{ stock.symbol }} · {{ stock.scripCode }}</small></td>
              <td><span class="exchange-badge">{{ stock.exchange }}</span></td>
              <td class="stock-price">{{ formatPrice(stock.quote?.livePrice) }}</td>
              <td :class="stock.quote?.dayChangePercentage > 0 ? 'positive' : stock.quote?.dayChangePercentage < 0 ? 'negative' : ''">
                {{ stock.quote?.dayChangePercentage == null ? "—" : `${stock.quote.dayChangePercentage > 0 ? "+" : ""}${stock.quote.dayChangePercentage.toFixed(2)}%` }}
              </td>
              <td>{{ formatPrice(stock.quote?.previousClose) }}</td>
              <td>{{ stock.quote?.volume == null ? "—" : stock.quote.volume.toLocaleString("en-IN") }}</td>
              <td><button class="watchlist-toggle watched" type="button" aria-label="Remove from watchlist" @click.stop="remove(stock)"><Star :size="16" fill="currentColor" /></button></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </section>
</template>
