<script setup>
import { computed } from "vue";
import {
  ArrowLeft,
  Building2,
  CalendarDays,
  ChartNoAxesCombined,
  CircleHelp,
  FileText,
  Layers3,
  TrendingUp,
} from "@lucide/vue";
import { IPO_CATEGORY_LABELS } from "../../services/ipoService";

const props = defineProps({
  ipo: { type: Object, required: true },
});

const emit = defineEmits(["back"]);

function formatPrice(value) {
  if (value === null || value === undefined || value === "") return "—";
  const number = Number(value);
  return Number.isFinite(number)
    ? `₹${number.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`
    : String(value);
}

function formatPriceBand(minimum, maximum) {
  const min = formatPrice(minimum);
  const max = formatPrice(maximum);
  if (min === "—") return max;
  if (max === "—" || min === max) return min;
  return `${min} – ${max}`;
}

function formatPercent(value) {
  if (value === null || value === undefined || value === "") return "—";
  const number = Number(String(value).replace(/%$/, ""));
  return Number.isFinite(number)
    ? `${number > 0 ? "+" : ""}${number.toFixed(2)}%`
    : String(value);
}

function formatDate(value) {
  if (!value) return "—";
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
  const date = dateOnly
    ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
    : new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
}

function formatCategory(category) {
  return IPO_CATEGORY_LABELS[category] || category || "Unknown";
}

function getBoard(ipo) {
  const value =
    typeof ipo.is_sme === "string"
      ? ipo.is_sme.trim().toLowerCase()
      : ipo.is_sme;
  if (value === true || value === "true") return "SME";
  if (value === false || value === "false") return "Mainboard";
  return "—";
}

const statusLabel = computed(
  () => props.ipo.status || formatCategory(props.ipo.apiCategory),
);
const statusClass = computed(() => {
  if (props.ipo.apiCategory === "active") return "open";
  if (props.ipo.apiCategory === "pre_apply") return "upcoming";
  return props.ipo.apiCategory || "unknown";
});
const listingGainClass = computed(() => {
  const value = Number(String(props.ipo.listing_gains ?? "").replace(/%$/, ""));
  return value > 0 ? "positive" : value < 0 ? "negative" : "";
});
const documentUrl = computed(() => {
  if (typeof props.ipo.document_url !== "string") return "";
  try {
    const url = new URL(props.ipo.document_url);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.href
      : "";
  } catch {
    return "";
  }
});

function display(value) {
  return value === null || value === undefined || value === "" ? "—" : value;
}
</script>

<template>
  <section class="detail-page">
    <button class="back-button" type="button" @click="emit('back')">
      <ArrowLeft :size="16" /> Back to market
    </button>

    <div class="detail-hero">
      <div class="detail-identity">
        <div class="detail-company-mark"><Building2 :size="24" /></div>
        <div>
          <div class="detail-kicker">
            {{ ipo.symbol || "IPO ISSUE" }}
            <span class="detail-separator">·</span>
            {{ getBoard(ipo) }}
          </div>
          <h2>{{ ipo.name || "Company details" }}</h2>
          <p>{{ formatCategory(ipo.apiCategory) }} IPO</p>
        </div>
      </div>
      <span class="stage-badge detail-status" :class="statusClass">
        <span class="stage-dot"></span>{{ statusLabel }}
      </span>
    </div>

    <div class="detail-overview">
      <div class="detail-price-panel">
        <span class="detail-label">Issue price</span>
        <strong class="detail-price">{{ formatPrice(ipo.issue_price) }}</strong>
        <span class="detail-band">
          Price band <b>{{ formatPriceBand(ipo.min_price, ipo.max_price) }}</b>
        </span>
      </div>
      <div class="detail-market-stat">
        <span class="detail-label">Listing price</span>
        <strong>{{ formatPrice(ipo.listing_price) }}</strong>
        <small>As provided by IndianAPI</small>
      </div>
      <div class="detail-market-stat">
        <span class="detail-label">Listing gains</span>
        <strong :class="listingGainClass">{{ formatPercent(ipo.listing_gains) }}</strong>
        <small>As provided by IndianAPI</small>
      </div>
      <div class="detail-market-stat">
        <span class="detail-label">Lot size</span>
        <strong>{{ ipo.lot_size ?? "—" }}</strong>
        <small>Shares per lot</small>
      </div>
    </div>

    <div class="detail-columns">
      <section class="detail-section">
        <div class="detail-section-heading">
          <span class="section-title-icon"><Layers3 :size="17" /></span>
          <div>
            <h3>Issue overview</h3>
            <p>Key details from the IPO response</p>
          </div>
        </div>
        <div class="detail-grid">
          <div class="detail-field">
            <span>Minimum price</span><strong>{{ formatPrice(ipo.min_price) }}</strong>
          </div>
          <div class="detail-field">
            <span>Maximum price</span><strong>{{ formatPrice(ipo.max_price) }}</strong>
          </div>
          <div class="detail-field">
            <span>Board</span><strong>{{ getBoard(ipo) }}</strong>
          </div>
          <div class="detail-field">
            <span>Category</span><strong>{{ formatCategory(ipo.apiCategory) }}</strong>
          </div>
          <div class="detail-field">
            <span>Symbol</span><strong>{{ ipo.symbol || "—" }}</strong>
          </div>
          <div class="detail-field">
            <span>Issue status</span><strong class="capitalize">{{ statusLabel }}</strong>
          </div>
          <div class="detail-field">
            <span>Issue size</span><strong>{{ display(ipo.issue_size || ipo.issueSize) }}</strong>
          </div>
          <div class="detail-field">
            <span>GMP (unofficial)</span><strong>{{ display(ipo.gmp) }}</strong>
          </div>
          <div class="detail-field">
            <span>Subscription</span><strong>{{ display(ipo.gmpSubscription || ipo.subscription) }}</strong>
          </div>
        </div>
      </section>

      <section class="detail-section">
        <div class="detail-section-heading">
          <span class="section-title-icon"><CalendarDays :size="17" /></span>
          <div>
            <h3>Important dates</h3>
            <p>Bidding and listing schedule</p>
          </div>
        </div>
        <div class="timeline">
          <div class="timeline-item">
            <span class="timeline-marker"><TrendingUp :size="13" /></span>
            <div>
              <small>Bidding starts</small>
              <strong>{{ formatDate(ipo.bidding_start_date) }}</strong>
            </div>
          </div>
          <div class="timeline-item">
            <span class="timeline-marker"><CalendarDays :size="13" /></span>
            <div>
              <small>Bidding ends</small>
              <strong>{{ formatDate(ipo.bidding_end_date) }}</strong>
            </div>
          </div>
          <div class="timeline-item">
            <span class="timeline-marker"><ChartNoAxesCombined :size="13" /></span>
            <div>
              <small>Listing date</small>
              <strong>{{ formatDate(ipo.listing_date) }}</strong>
            </div>
          </div>
          <div class="timeline-item">
            <span class="timeline-marker"><CalendarDays :size="13" /></span>
            <div>
              <small>Allotment date</small>
              <strong>{{ formatDate(ipo.allotment_date || ipo.allotmentDate) }}</strong>
            </div>
          </div>
        </div>
      </section>
    </div>

    <section class="detail-section company-info">
      <div class="detail-section-heading">
        <span class="section-title-icon"><Building2 :size="17" /></span>
        <div>
          <h3>Additional information</h3>
          <p>Company details and documents supplied with the IPO data</p>
        </div>
      </div>
      <p v-if="ipo.additional_text" class="company-note">
        {{ ipo.additional_text }}
      </p>
      <div v-else class="company-note unavailable-note">
        <CircleHelp :size="17" />
        <span>No additional company information is available for this IPO.</span>
      </div>
      <a
        v-if="documentUrl"
        class="detail-data-link"
        :href="documentUrl"
        target="_blank"
        rel="noopener noreferrer"
      >
        <FileText :size="15" />
        Open RHP / Prospectus
      </a>
    </section>
  </section>
</template>
