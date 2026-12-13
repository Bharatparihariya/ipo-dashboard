<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { BarController, BarElement, CategoryScale, Chart, Filler, LinearScale, LineController, LineElement, PointElement, Tooltip } from "chart.js";

Chart.register(BarController, BarElement, LineController, LineElement, PointElement, LinearScale, CategoryScale, Tooltip, Filler);

const props = defineProps({
  history: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false },
  error: { type: String, default: "" },
});
const emit = defineEmits(["range-change"]);

const ranges = ["1D", "1W", "1M", "3M", "6M", "1Y", "5Y"];
const selectedRange = ref("1D");
const canvas = ref(null);
let chart;

function formatTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

function updateChart() {
  if (!chart) return;
  const points = props.history.filter((point) => Number.isFinite(Number(point.close ?? point.price)));
  chart.data.labels = points.map((point) => formatTime(point.timestamp));
  chart.data.datasets[0].data = points.map((point) => Number(point.close ?? point.price));
  chart.data.datasets[1].data = points.map((point) => Number(point.volume || 0));
  chart.update("none");
}

function createChart() {
  if (!canvas.value) return;
  chart = new Chart(canvas.value, {
    type: "line",
    data: {
      labels: [],
      datasets: [
        { label: "Close", data: [], borderColor: "#68b890", backgroundColor: "rgba(104, 184, 144, 0.12)", fill: true, pointRadius: 0, borderWidth: 2, tension: 0.22, yAxisID: "price" },
        { type: "bar", label: "Volume", data: [], backgroundColor: "rgba(132, 144, 155, 0.22)", borderWidth: 0, yAxisID: "volume", barPercentage: 0.8 },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "nearest", intersect: false },
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: (context) => context.dataset.yAxisID === "volume" ? `Volume ${Number(context.parsed.y).toLocaleString("en-IN")}` : `₹${Number(context.parsed.y).toLocaleString("en-IN", { maximumFractionDigits: 2 })}` } } },
      scales: {
        x: { grid: { display: false }, ticks: { color: "#84909b", maxTicksLimit: 6 } },
        price: { position: "left", grid: { color: "rgba(132, 144, 155, 0.14)" }, ticks: { color: "#84909b" } },
        volume: { position: "right", display: false, grid: { display: false } },
      },
    },
  });
  updateChart();
}

onMounted(createChart);

watch(() => props.history, async () => {
  if (!chart && props.history.length) {
    await nextTick();
    createChart();
    return;
  }
  updateChart();
}, { deep: true });
onBeforeUnmount(() => {
  chart?.destroy();
  chart = undefined;
});
</script>

<template>
  <section class="stock-chart-card">
    <div class="stock-chart-header">
      <div>
        <span class="stock-card-label">PRICE HISTORY</span>
        <h3>Historical chart</h3>
      </div>
      <div class="stock-chart-ranges" role="group" aria-label="Chart range">
        <button v-for="range in ranges" :key="range" type="button" :class="{ active: selectedRange === range }" :disabled="loading" @click="selectedRange = range; emit('range-change', range)">{{ range }}</button>
      </div>
    </div>
    <div v-if="loading" class="stock-chart-message">Loading historical data…</div>
    <div v-else-if="error" class="stock-chart-message stock-chart-error">{{ error }}</div>
    <div v-else-if="!history.length" class="stock-chart-message">Historical candles are unavailable from the current INDstocks REST integration.</div>
    <div v-else class="stock-chart-canvas"><canvas ref="canvas" aria-label="Stock price history"></canvas></div>
  </section>
</template>

<style scoped>
.stock-chart-card { margin-top: 16px; padding: 20px; background: var(--surface); border: 1px solid var(--border); border-radius: 14px; }
.stock-chart-header { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.stock-chart-header h3 { margin: 5px 0 0; font-size: 16px; }
.stock-chart-ranges { display: flex; gap: 4px; flex-wrap: wrap; }
.stock-chart-ranges button { padding: 6px 8px; color: var(--text-secondary); background: transparent; border: 0; border-radius: 6px; font-size: 11px; }
.stock-chart-ranges button.active { color: var(--text); background: var(--surface-hover); font-weight: 700; }
.stock-chart-message { min-height: 220px; display: grid; place-items: center; padding: 24px; color: var(--text-muted); text-align: center; }
.stock-chart-error { color: var(--red); }
.stock-chart-canvas { height: 260px; margin-top: 18px; }
@media (max-width: 640px) { .stock-chart-header { align-items: flex-start; flex-direction: column; } }
</style>
