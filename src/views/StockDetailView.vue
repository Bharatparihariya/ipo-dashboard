<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { ChevronLeft, CircleAlert, RefreshCw, Star } from "@lucide/vue";
import { getStockHistory, getStockQuotes, getWatchlist, toggleWatchlist } from "../services/stockService";
import StockPriceChart from "../components/StockPriceChart.vue";
import { calculateIndicators } from "../../services/technicalIndicators.js";
import { subscribeToQuote } from "../services/marketDataEngine";

const props = defineProps({
  stock: { type: Object, required: true },
});
const emit = defineEmits(["back", "toggle-watchlist"]);
const quote = ref(props.stock.quote || null);
const loading = ref(false);
const error = ref("");
const updatedAt = ref(null);
const watched = ref(getWatchlist().includes(props.stock.scripCode));
const history = ref([]);
const historyLoading = ref(false);
const historyError = ref("");
const historyRange = ref("1D");
const indicators = computed(() => calculateIndicators(history.value));

function latestIndicator(values) {
  if (!Array.isArray(values)) return null;
  return [...values].reverse().find((value) => value !== null && value !== undefined) ?? null;
}

function formatIndicator(value) {
  if (value === null || value === undefined) return "—";
  if (typeof value === "object") return `₹${Number(value.middle).toFixed(2)}`;
  return Number(value).toFixed(2);
}
let unsubscribeQuote;

function formatPrice(value) {
  if (value === null || value === undefined) return "—";
  return `₹${value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatNumber(value) {
  return value === null || value === undefined ? "—" : value.toLocaleString("en-IN");
}

async function refresh() {
  loading.value = true;
  error.value = "";
  try {
    const result = await getStockQuotes([props.stock.scripCode]);
    quote.value = result.quotes[props.stock.scripCode] || null;
    updatedAt.value = result.fetchedAt;
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : "Unable to load this quote.";
  } finally {
    loading.value = false;
  }
}

async function refreshHistory(range = historyRange.value) {
  historyRange.value = range;
  historyLoading.value = true;
  historyError.value = "";
  try {
    const result = await getStockHistory(props.stock.scripCode, range);
    history.value = Array.isArray(result.candles?.[props.stock.scripCode])
      ? result.candles[props.stock.scripCode]
      : [];
  } catch (reason) {
    history.value = [];
    historyError.value = reason instanceof Error ? reason.message : "Historical data is unavailable.";
  } finally {
    historyLoading.value = false;
  }
}

function startQuoteSubscription() {
  unsubscribeQuote?.();
  unsubscribeQuote = subscribeToQuote(props.stock.scripCode, ({ quote: nextQuote, fetchedAt, error: nextError }) => {
    if (nextError) {
      error.value = nextError instanceof Error ? nextError.message : "Unable to update this quote.";
      return;
    }
    quote.value = nextQuote;
    updatedAt.value = fetchedAt;
  });
}

function toggleSaved() {
  try {
    toggleWatchlist(props.stock.scripCode);
    watched.value = getWatchlist().includes(props.stock.scripCode);
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : "Could not update watchlist.";
  }
}

watch(() => props.stock.scripCode, () => {
  quote.value = props.stock.quote || null;
  updatedAt.value = null;
  watched.value = getWatchlist().includes(props.stock.scripCode);
  startQuoteSubscription();
  refreshHistory();
});
onMounted(() => {
  startQuoteSubscription();
  refreshHistory();
});
onBeforeUnmount(() => unsubscribeQuote?.());
</script>

<template>
  <section class="stock-page">
    <button class="stock-back-button" type="button" @click="emit('back')">
      <ChevronLeft :size="17" /> Back to market
    </button>
    <div class="page-intro stock-intro">
      <div>
        <div class="eyebrow"><span class="eyebrow-line"></span> {{ stock.exchange }} CASH EQUITY</div>
        <h2>{{ stock.name || stock.symbol }}</h2>
        <p>{{ stock.symbol }} · {{ stock.scripCode }} · REST snapshot, not a streaming feed</p>
      </div>
      <div class="stock-intro-actions">
        <button class="watchlist-action" type="button" :aria-pressed="watched" @click="toggleSaved">
          <Star :size="16" :fill="watched ? 'currentColor' : 'none'" />
          {{ watched ? "In watchlist" : "Add to watchlist" }}
        </button>
        <button class="stock-refresh-button" type="button" :disabled="loading" @click="refresh">
          <RefreshCw :size="15" /> {{ loading ? "Refreshing" : "Refresh" }}
        </button>
      </div>
    </div>
    <div v-if="error" class="stock-error" role="alert">
      <CircleAlert :size="18" /><div><strong>Quote unavailable</strong><span>{{ error }}</span></div>
    </div>
    <section class="stock-detail-card">
      <div class="stock-detail-price">
        <span>Latest provider price</span>
        <strong>{{ formatPrice(quote?.livePrice) }}</strong>
        <span :class="quote?.dayChangePercentage > 0 ? 'positive' : quote?.dayChangePercentage < 0 ? 'negative' : ''">
          {{ quote?.dayChange == null ? "—" : `${quote.dayChange > 0 ? "+" : ""}${formatPrice(quote.dayChange)}` }}
          ({{ quote?.dayChangePercentage == null ? "—" : `${quote.dayChangePercentage > 0 ? "+" : ""}${quote.dayChangePercentage.toFixed(2)}%` }})
        </span>
      </div>
      <div class="stock-detail-grid">
        <div><span>Open</span><strong>{{ formatPrice(quote?.open) }}</strong></div>
        <div><span>Previous close</span><strong>{{ formatPrice(quote?.previousClose) }}</strong></div>
        <div><span>Day high</span><strong>{{ formatPrice(quote?.dayHigh) }}</strong></div>
        <div><span>Day low</span><strong>{{ formatPrice(quote?.dayLow) }}</strong></div>
        <div><span>Volume</span><strong>{{ formatNumber(quote?.volume) }}</strong></div>
        <div><span>52-week high</span><strong>{{ formatPrice(quote?.week52High) }}</strong></div>
        <div><span>52-week low</span><strong>{{ formatPrice(quote?.week52Low) }}</strong></div>
        <div><span>Traded value</span><strong>{{ formatNumber(quote?.tradedValue) }}</strong></div>
        <div><span>Market status</span><strong>{{ quote?.marketStatus || "Unavailable" }}</strong></div>
        <div><span>Sector</span><strong>Not provided by INDstocks</strong></div>
        <div><span>Market cap</span><strong>Not provided by INDstocks</strong></div>
      </div>
      <p class="stock-snapshot-note">
        {{ updatedAt ? `REST quote snapshot received ${new Date(updatedAt).toLocaleString("en-IN")}.` : "Quote values are live REST snapshots and may be unavailable outside exchange hours." }}
        Historical prices are not available from the current INDstocks REST quote contract; no history is inferred from this snapshot.
      </p>
    </section>
    <StockPriceChart :history="history" :loading="historyLoading" :error="historyError" @range-change="refreshHistory" />
    <section class="stock-detail-card technical-card">
      <div class="stock-chart-header">
        <div><span class="stock-card-label">TECHNICAL ANALYSIS</span><h3>Indicator snapshot</h3></div>
        <span class="stock-snapshot-note">Calculated from returned OHLCV candles</span>
      </div>
      <div v-if="!history.length" class="stock-snapshot-note">Indicators require historical candles for the selected range.</div>
      <div v-else class="stock-detail-grid technical-grid">
        <div><span>SMA 20</span><strong>{{ formatIndicator(latestIndicator(indicators.sma20)) }}</strong></div>
        <div><span>SMA 50</span><strong>{{ formatIndicator(latestIndicator(indicators.sma50)) }}</strong></div>
        <div><span>EMA 9</span><strong>{{ formatIndicator(latestIndicator(indicators.ema9)) }}</strong></div>
        <div><span>EMA 21</span><strong>{{ formatIndicator(latestIndicator(indicators.ema21)) }}</strong></div>
        <div><span>RSI 14</span><strong>{{ formatIndicator(latestIndicator(indicators.rsi14)) }}</strong></div>
        <div><span>VWAP</span><strong>{{ formatIndicator(latestIndicator(indicators.vwap)) }}</strong></div>
        <div><span>Bollinger mid</span><strong>{{ formatIndicator(latestIndicator(indicators.bollinger)) }}</strong></div>
        <div><span>MACD</span><strong>{{ formatIndicator(latestIndicator(indicators.macd.line)) }}</strong></div>
      </div>
    </section>
  </section>
</template>
