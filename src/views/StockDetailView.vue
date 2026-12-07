<script setup>
import { onMounted, ref, watch } from "vue";
import { ChevronLeft, CircleAlert, RefreshCw, Star } from "@lucide/vue";
import { getStockQuotes, getWatchlist, toggleWatchlist } from "../services/stockService";

const props = defineProps({
  stock: { type: Object, required: true },
});
const emit = defineEmits(["back", "toggle-watchlist"]);
const quote = ref(props.stock.quote || null);
const loading = ref(false);
const error = ref("");
const updatedAt = ref(null);
const watched = ref(getWatchlist().includes(props.stock.scripCode));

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
  refresh();
});
onMounted(refresh);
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
        <div><span>Previous close</span><strong>{{ formatPrice(quote?.previousClose) }}</strong></div>
        <div><span>Day high</span><strong>{{ formatPrice(quote?.dayHigh) }}</strong></div>
        <div><span>Day low</span><strong>{{ formatPrice(quote?.dayLow) }}</strong></div>
        <div><span>Volume</span><strong>{{ formatNumber(quote?.volume) }}</strong></div>
        <div><span>Sector</span><strong>Not provided by INDstocks</strong></div>
        <div><span>Market cap</span><strong>Not provided by INDstocks</strong></div>
      </div>
      <p class="stock-snapshot-note">
        {{ updatedAt ? `REST quote snapshot received ${new Date(updatedAt).toLocaleString("en-IN")}.` : "Quote values are live REST snapshots and may be unavailable outside exchange hours." }}
        Historical prices and charts are not available here; no history is inferred from this quote.
      </p>
    </section>
  </section>
</template>
