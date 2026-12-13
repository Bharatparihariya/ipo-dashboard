<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  BarChart3,
  Building2,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Download,
  Filter,
  Layers3,
  Moon,
  RefreshCw,
  Search,
  Sun,
  Settings,
  TrendingUp,
} from "@lucide/vue";
import {
  getIpoData,
  IPO_CATEGORY_LABELS,
} from "../../services/ipoService";
import IpoDetailView from "./IpoDetailView.vue";

const props = defineProps({
  activePage: { type: String, default: "Dashboard" },
  searchQuery: { type: String, default: "" },
  darkMode: { type: Boolean, default: false },
});

const emit = defineEmits([
  "update:searchQuery",
  "updated",
  "data-status",
  "navigate",
  "toggle-theme",
]);

const categoryKeys = Object.keys(IPO_CATEGORY_LABELS);
const emptyCategories = () =>
  Object.fromEntries(categoryKeys.map((category) => [category, []]));
const categories = ref(emptyCategories());
const issues = ref([]);
const fetchedAt = ref(null);
const loading = ref(false);
const error = ref("");
const selectedIpo = ref(null);
const selectedBoard = ref("all");
const selectedStage = ref("all");
const currentPage = ref(1);
const pageSize = ref(20);
const sortKey = ref("bidding_start_date");
const sortDirection = ref("desc");
const toastMessage = ref("");
const toastType = ref("success");
let toastTimeout;

const stageOptions = computed(() =>
  categoryKeys
    .filter((category) => categories.value[category].length > 0)
    .map((category) => ({
      value: category,
      label: IPO_CATEGORY_LABELS[category],
    })),
);

const pageTitle = computed(() => {
  const titles = {
    Dashboard: "Market overview",
    "All IPOs": "All IPOs",
    "Upcoming IPOs": "Upcoming IPOs",
    "Open IPOs": "Open IPOs",
    "Listed IPOs": "Listed IPOs",
    "IPO Calendar": "IPO calendar",
    Settings: "Settings",
  };
  return titles[props.activePage] || "Market overview";
});

const pageDescription = computed(() => {
  if (props.activePage === "Dashboard") {
    return "A clear view of India's primary markets, all in one place.";
  }
  if (props.activePage === "IPO Calendar") {
    return "Upcoming bidding and listing dates from the IndianAPI IPO feed.";
  }
  if (props.activePage === "Settings") {
    return "Personalize your market workspace and data preferences.";
  }
  return `Explore ${props.activePage.toLowerCase()} and compare market performance.`;
});

const totalIpos = computed(() => issues.value.length);
const upcomingCount = computed(
  () => categories.value.upcoming.length,
);
const openCount = computed(
  () => categories.value.active.length,
);
const recentListedCount = computed(() => {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 30);
  cutoff.setHours(0, 0, 0, 0);
  return categories.value.listed.filter((ipo) => {
    const listingDate = parseDate(ipo.listing_date);
    return listingDate && listingDate >= cutoff;
  }).length;
});

const boardOptions = computed(() =>
  [...new Set(issues.value.map(getBoard).filter(Boolean))].sort(),
);

const filteredIssues = computed(() => {
  const search = props.searchQuery.trim().toLowerCase();

  return issues.value.filter((ipo) => {
    const matchesSearch =
      !search ||
      String(ipo.name || "").toLowerCase().includes(search) ||
      String(ipo.symbol || "").toLowerCase().includes(search);
    const matchesBoard =
      selectedBoard.value === "all" || getBoard(ipo) === selectedBoard.value;
    const matchesStage =
      selectedStage.value === "all" ||
      ipo.apiCategory === selectedStage.value;

    return matchesSearch && matchesBoard && matchesStage;
  });
});

const pageFilteredIssues = computed(() => {
  switch (props.activePage) {
    case "Upcoming IPOs":
      return filteredIssues.value.filter(
        (ipo) => ipo.apiCategory === "upcoming",
      );
    case "Open IPOs":
      return filteredIssues.value.filter((ipo) => ipo.apiCategory === "active");
    case "Listed IPOs":
      return filteredIssues.value.filter((ipo) => ipo.apiCategory === "listed");
    default:
      return filteredIssues.value;
  }
});

const sortedIssues = computed(() => {
  const numericKeys = new Set([
    "min_price",
    "max_price",
    "issue_price",
    "listing_gains",
    "listing_price",
    "lot_size",
    "gmp",
    "gmpPercentage",
    "gmpSubscription",
  ]);
  const dateKeys = new Set([
    "bidding_start_date",
    "bidding_end_date",
    "listing_date",
  ]);
  const direction = sortDirection.value === "asc" ? 1 : -1;

  return [...pageFilteredIssues.value].sort((a, b) => {
    const first = getSortValue(a, sortKey.value);
    const second = getSortValue(b, sortKey.value);
    const firstMissing = first === null || first === undefined || first === "";
    const secondMissing =
      second === null || second === undefined || second === "";
    if (firstMissing || secondMissing) {
      if (firstMissing && secondMissing) return 0;
      return firstMissing ? 1 : -1;
    }
    let comparison = 0;

    if (numericKeys.has(sortKey.value)) {
      const firstNumber = Number(String(first).replace(/%$/, ""));
      const secondNumber = Number(String(second).replace(/%$/, ""));
      if (!Number.isFinite(firstNumber)) return 1;
      if (!Number.isFinite(secondNumber)) return -1;
      comparison = firstNumber - secondNumber;
    } else if (dateKeys.has(sortKey.value)) {
      comparison = String(first || "").localeCompare(String(second || ""));
    } else {
      comparison = String(first || "").localeCompare(String(second || ""), "en", {
        sensitivity: "base",
      });
    }

    return comparison * direction;
  });
});

const totalPages = computed(() =>
  Math.ceil(sortedIssues.value.length / pageSize.value),
);
const visibleIssues = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value;
  return sortedIssues.value.slice(start, start + pageSize.value);
});
const visibleFrom = computed(() =>
  sortedIssues.value.length ? (currentPage.value - 1) * pageSize.value + 1 : 0,
);
const visibleTo = computed(() =>
  Math.min(currentPage.value * pageSize.value, sortedIssues.value.length),
);

const upcomingEvents = computed(() => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const events = [];
  const dateTypes = [
    { key: "bidding_start_date", label: "Bidding starts" },
    { key: "bidding_end_date", label: "Bidding ends" },
    { key: "listing_date", label: "Listing date" },
  ];

  for (const ipo of issues.value) {
    for (const dateType of dateTypes) {
      const date = parseDate(ipo[dateType.key]);
      if (date && date >= today) {
        events.push({
          date,
          label: dateType.label,
          ipo,
          key: `${ipo.symbol || ipo.name || "ipo"}-${dateType.key}-${events.length}`,
        });
      }
    }
  }

  return events
    .sort((a, b) => a.date - b.date)
    .slice(0, 32);
});

const activeFilterCount = computed(
  () =>
    Number(selectedBoard.value !== "all") +
    Number(selectedStage.value !== "all"),
);

function parseDate(value) {
  if (!value) return null;
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
  const date = dateOnly
    ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
    : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function getBoard(ipo) {
  const value =
    typeof ipo.is_sme === "string"
      ? ipo.is_sme.trim().toLowerCase()
      : ipo.is_sme;
  if (value === true || value === "true") return "sme";
  if (value === false || value === "false") return "mainboard";
  return null;
}

function getSortValue(ipo, key) {
  if (key === "board") return getBoard(ipo);
  if (key === "status") return ipo.status || ipo.apiCategory;
  return ipo[key];
}

function formatGmp(value) {
  if (value === null || value === undefined || value === "") return "—";
  const text = String(value).trim();
  if (/^(not yet|na|n\/a|-)$/i.test(text)) return "—";
  return /^[-+]?₹?/.test(text) ? (text.includes("₹") ? text : `₹${text}`) : text;
}

function formatPrice(value) {
  if (value === null || value === undefined || value === "") return "—";
  const number = Number(value);
  return Number.isFinite(number)
    ? `₹${number.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`
    : String(value);
}

function formatPriceBand(ipo) {
  const minimum = formatPrice(ipo.min_price);
  const maximum = formatPrice(ipo.max_price);
  if (minimum === "—") return maximum;
  if (maximum === "—" || minimum === maximum) return minimum;
  return `${minimum} – ${maximum}`;
}

function formatGain(value) {
  if (value === null || value === undefined || value === "") return "—";
  const number = Number(String(value).replace(/%$/, ""));
  if (!Number.isFinite(number)) return String(value);
  return `${number > 0 ? "+" : ""}${number.toFixed(2)}%`;
}

function formatDate(value, options = {}) {
  const date = parseDate(value);
  if (!date) return "—";
  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: options.year === false ? undefined : "numeric",
  });
}

function formatCategory(category) {
  return IPO_CATEGORY_LABELS[category] || category || "Unknown";
}

function formatStatus(ipo) {
  return ipo.status || formatCategory(ipo.apiCategory);
}

function stageClass(ipo) {
  if (ipo.apiCategory === "active") return "open";
  if (ipo.apiCategory === "pre_apply") return "upcoming";
  return ipo.apiCategory || "unknown";
}

function gainClass(value) {
  const number = Number(String(value ?? "").replace(/%$/, ""));
  return number > 0 ? "positive" : number < 0 ? "negative" : "";
}

function changeSort(key) {
  if (sortKey.value === key) {
    sortDirection.value = sortDirection.value === "asc" ? "desc" : "asc";
  } else {
    sortKey.value = key;
    sortDirection.value = "asc";
  }
}

function resetPage() {
  currentPage.value = 1;
}

watch(
  [
    () => props.searchQuery,
    selectedBoard,
    selectedStage,
    pageSize,
    () => props.activePage,
  ],
  resetPage,
);

watch(totalPages, (pages) => {
  if (currentPage.value > pages) currentPage.value = Math.max(1, pages);
});

function notify(message, type = "success") {
  toastMessage.value = message;
  toastType.value = type;
  window.clearTimeout(toastTimeout);
  toastTimeout = window.setTimeout(() => {
    toastMessage.value = "";
  }, 3200);
}

async function loadData({ notifyOnSuccess = false } = {}) {
  if (loading.value) return;
  loading.value = true;
  error.value = "";
  emit("data-status", "loading");
  try {
    const result = await getIpoData({ forceRefresh: notifyOnSuccess });
    categories.value = result.categories;
    issues.value = result.issues;
    fetchedAt.value = result.fetchedAt;
    emit("updated", fetchedAt.value);
    emit("data-status", result.fromCache ? "cached" : "connected");
    if (notifyOnSuccess) {
      notify("IPO and GMP market data refreshed");
    }
  } catch (err) {
    error.value =
      err instanceof Error
        ? err.message
        : "Something went wrong while loading IPO data.";
    emit("data-status", "error");
    if (notifyOnSuccess) {
      notify(`Unable to refresh IPO data: ${error.value}`, "error");
    }
  } finally {
    loading.value = false;
  }
}

function refresh() {
  return loadData({ notifyOnSuccess: true });
}

function closeDetails() {
  selectedIpo.value = null;
}

function clearFilters() {
  emit("update:searchQuery", "");
  selectedBoard.value = "all";
  selectedStage.value = "all";
  pageSize.value = 20;
  resetPage();
}

function openIpo(ipo) {
  selectedIpo.value = ipo;
}

function exportCsv() {
  const columns = [
    ["Company", "name"],
    ["Symbol", "symbol"],
    ["Category", "apiCategory"],
    ["Status", "status"],
    ["SME", "is_sme"],
    ["Minimum Price", "min_price"],
    ["Maximum Price", "max_price"],
    ["Issue Price", "issue_price"],
    ["Listing Price", "listing_price"],
    ["Listing Gain", "listing_gains"],
    ["GMP", "gmp"],
    ["GMP Percentage", "gmpPercentage"],
    ["Subscription", "gmpSubscription"],
    ["Bidding Start Date", "bidding_start_date"],
    ["Bidding End Date", "bidding_end_date"],
    ["Listing Date", "listing_date"],
    ["Lot Size", "lot_size"],
    ["Additional Text", "additional_text"],
    ["Document URL", "document_url"],
  ];
  const escapeCell = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;
  const rows = [
    columns.map(([label]) => escapeCell(label)).join(","),
    ...sortedIssues.value.map((ipo) =>
      columns.map(([, key]) => escapeCell(ipo[key])).join(","),
    ),
  ];
  const blob = new Blob([`\uFEFF${rows.join("\r\n")}`], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `ipodesk-ipo-data-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
  notify("CSV export downloaded");
}

function goToPage(page) {
  emit("navigate", page);
  selectedIpo.value = null;
}

onMounted(() => loadData());
onUnmounted(() => window.clearTimeout(toastTimeout));

defineExpose({ refresh, closeDetails });
</script>

<template>
  <IpoDetailView
    v-if="selectedIpo"
    :ipo="selectedIpo"
    @back="selectedIpo = null"
  />

  <section v-else class="dashboard">
    <div class="page-intro">
      <div>
        <div class="eyebrow"><span class="eyebrow-line"></span> PRIMARY MARKET</div>
        <h2>{{ pageTitle }}</h2>
        <p>{{ pageDescription }}</p>
      </div>
      <div v-if="activePage !== 'Settings'" class="intro-meta">
        <span class="intro-icon"><BarChart3 :size="18" /></span>
        <span>
          <strong>India IPO market</strong>
          <small>Live issue intelligence</small>
        </span>
      </div>
    </div>

    <template v-if="activePage === 'Settings'">
      <section class="settings-panel">
        <div class="section-title">
          <div class="section-title-icon"><Settings :size="18" /></div>
          <div>
            <h3>Workspace preferences</h3>
            <p>Adjust how IPOdesk looks and displays market data.</p>
          </div>
        </div>
        <div class="settings-row">
          <div>
            <strong>Appearance</strong>
            <small>Choose a light or dark workspace.</small>
          </div>
          <button
            type="button"
            class="setting-control theme-select"
            @click="emit('toggle-theme')"
          >
            <Moon v-if="!darkMode" :size="15" />
            <Sun v-else :size="15" />
            {{ darkMode ? "Dark mode" : "Light mode" }}
          </button>
        </div>
        <div class="settings-row">
          <div>
            <strong>Rows per page</strong>
            <small>Set the number of IPO records in each table view.</small>
          </div>
          <select
            v-model.number="pageSize"
            class="setting-control"
            aria-label="Default IPO records per page"
          >
            <option :value="10">10 rows</option>
            <option :value="20">20 rows</option>
            <option :value="50">50 rows</option>
            <option :value="100">100 rows</option>
          </select>
        </div>
        <div class="settings-row">
          <div>
            <strong>Market data source</strong>
            <small>IndianAPI IPO feed across all available categories.</small>
          </div>
          <span class="source-chip" :class="`source-chip-${dataStatus}`">
            <span class="status-pulse"></span>
            {{
              dataStatus === "loading"
                ? "Updating"
                : dataStatus === "error"
                  ? "Unavailable"
                  : dataStatus === "cached"
                    ? "Cached"
                    : "Connected"
            }}
          </span>
        </div>
      </section>
    </template>

    <template v-else-if="activePage === 'IPO Calendar'">
      <section class="calendar-panel">
        <div class="table-toolbar">
          <div>
            <div class="table-title-row">
              <span class="section-title-icon"><CalendarDays :size="17" /></span>
              <h3>Next market dates</h3>
            </div>
            <p class="table-subtitle">The next scheduled bidding and listing dates</p>
          </div>
          <span class="result-count">{{ upcomingEvents.length }} upcoming events</span>
        </div>
        <div v-if="loading && !issues.length" class="calendar-skeletons">
          <div v-for="index in 5" :key="index" class="calendar-skeleton"></div>
        </div>
        <div v-else-if="error && !issues.length" class="message error-state">
          <span class="empty-icon error-icon"><CircleAlert :size="22" /></span>
          <h3>Calendar data unavailable</h3>
          <p>{{ error }}</p>
          <button
            class="primary-button"
            type="button"
            :disabled="loading"
            @click="refresh"
          >
            <RefreshCw :size="15" /> Retry
          </button>
        </div>
        <div v-else-if="!upcomingEvents.length" class="message">
          <span class="empty-icon"><CalendarDays :size="22" /></span>
          <h3>No upcoming IPO dates</h3>
          <p>New dates will appear here as soon as they are announced.</p>
        </div>
        <div v-else class="calendar-list">
          <button
            v-for="event in upcomingEvents"
            :key="event.key"
            class="calendar-event"
            type="button"
            @click="openIpo(event.ipo)"
          >
            <span class="calendar-date">
              <strong>{{ event.date.toLocaleDateString("en-IN", { day: "2-digit", month: "short" }) }}</strong>
              <small>{{ event.date.getFullYear() }}</small>
            </span>
            <span class="calendar-event-copy">
              <strong>{{ event.ipo.name || "IPO" }}</strong>
              <small>{{ event.label }}<span v-if="event.ipo.symbol"> · {{ event.ipo.symbol }}</span></small>
            </span>
            <span class="calendar-board">{{ getBoard(event.ipo) || "IPO" }}</span>
            <ArrowRight :size="16" class="calendar-arrow" />
          </button>
        </div>
      </section>
    </template>

    <template v-else>
      <section v-if="(activePage === 'Dashboard' || activePage === 'All IPOs') && !(loading && !issues.length)" class="stats-grid">
        <button class="stat-card stat-blue" type="button" @click="goToPage('All IPOs')">
          <span class="stat-top">
            <span class="stat-label">Total IPOs</span>
            <span class="stat-icon"><Layers3 :size="18" /></span>
          </span>
          <strong class="stat-value">{{ totalIpos.toLocaleString("en-IN") }}</strong>
          <span class="stat-note">Across all available records <ArrowRight :size="13" /></span>
        </button>
        <button class="stat-card stat-violet" type="button" @click="goToPage('Upcoming IPOs')">
          <span class="stat-top">
            <span class="stat-label">Upcoming IPOs</span>
            <span class="stat-icon"><CalendarDays :size="18" /></span>
          </span>
          <strong class="stat-value">{{ upcomingCount.toLocaleString("en-IN") }}</strong>
          <span class="stat-note">Upcoming category <ArrowRight :size="13" /></span>
        </button>
        <button class="stat-card stat-amber" type="button" @click="goToPage('Open IPOs')">
          <span class="stat-top">
            <span class="stat-label">Currently open</span>
            <span class="stat-icon"><TrendingUp :size="18" /></span>
          </span>
          <strong class="stat-value">{{ openCount.toLocaleString("en-IN") }}</strong>
          <span class="stat-note">Accepting applications <ArrowRight :size="13" /></span>
        </button>
        <button class="stat-card stat-green" type="button" @click="goToPage('Listed IPOs')">
          <span class="stat-top">
            <span class="stat-label">Recently listed</span>
            <span class="stat-icon"><Building2 :size="18" /></span>
          </span>
          <strong class="stat-value">{{ recentListedCount.toLocaleString("en-IN") }}</strong>
          <span class="stat-note">Listed in the past 30 days <ArrowRight :size="13" /></span>
        </button>
      </section>

      <section v-if="loading && !issues.length" class="stats-grid">
        <div v-for="index in 4" :key="index" class="stat-skeleton"></div>
      </section>

      <section class="table-card">
        <div class="table-toolbar">
          <div>
            <div class="table-title-row">
              <span class="section-title-icon"><TrendingUp :size="17" /></span>
              <h3>IPO listings</h3>
              <span class="live-pill"><span class="status-pulse"></span> LIVE DATA</span>
            </div>
            <p class="table-subtitle">
              {{ sortedIssues.length.toLocaleString("en-IN") }} IPO
              {{ sortedIssues.length === 1 ? "issue" : "issues" }}
              <span v-if="activeFilterCount"> · {{ activeFilterCount }} active filters</span>
            </p>
          </div>
          <div class="table-actions">
            <button type="button" class="secondary-button" @click="exportCsv">
              <Download :size="15" /> <span>Export CSV</span>
            </button>
          </div>
        </div>

        <div class="filter-bar">
          <label class="table-search">
            <Search :size="16" />
            <input
              :value="searchQuery"
              type="search"
              placeholder="Filter companies or symbols"
              aria-label="Filter companies or symbols"
              @input="emit('update:searchQuery', $event.target.value)"
            />
          </label>
          <label class="select-filter">
            <Filter :size="15" />
            <select v-model="selectedStage" aria-label="Filter by IPO status">
              <option value="all">All statuses</option>
              <option v-for="stage in stageOptions" :key="stage.value" :value="stage.value">
                {{ stage.label }}
              </option>
            </select>
            <ChevronDown :size="14" />
          </label>
          <label class="select-filter">
            <Building2 :size="15" />
            <select v-model="selectedBoard" aria-label="Filter by exchange board">
              <option value="all">All boards</option>
              <option v-for="board in boardOptions" :key="board" :value="board">
                {{ board.toUpperCase() }}
              </option>
            </select>
            <ChevronDown :size="14" />
          </label>
          <button
            v-if="searchQuery || activeFilterCount"
            class="text-button clear-filter"
            type="button"
            @click="clearFilters"
          >
            Clear filters
          </button>
        </div>

        <div v-if="loading && !issues.length" class="table-skeleton">
          <div class="skeleton-header"></div>
          <div v-for="index in 7" :key="index" class="skeleton-row">
            <span v-for="column in 8" :key="column"></span>
          </div>
        </div>

        <div v-else-if="error && !issues.length" class="message error-state">
          <span class="empty-icon error-icon"><CircleAlert :size="22" /></span>
          <h3>We couldn’t load IPO data</h3>
          <p>{{ error }}</p>
          <button
            class="primary-button"
            type="button"
            :disabled="loading"
            @click="refresh"
          >
            <RefreshCw :size="15" /> Try again
          </button>
        </div>

        <div v-else-if="!visibleIssues.length" class="message empty-state">
          <span class="empty-icon"><Search :size="22" /></span>
          <h3>
            {{ issues.length ? "No IPOs match your filters" : "No IPO records available" }}
          </h3>
          <p>
            {{
              issues.length
                ? "Try a different search or clear the selected filters."
                : "IndianAPI returned no records for the available IPO categories."
            }}
          </p>
          <button
            v-if="issues.length"
            class="text-button"
            type="button"
            @click="clearFilters"
          >
            Clear all filters <ArrowRight :size="14" />
          </button>
        </div>

        <div v-else class="table-scroll">
          <table>
            <thead>
              <tr>
                <th><button class="sort-button" type="button" @click="changeSort('name')">Company <component :is="sortKey === 'name' && sortDirection === 'asc' ? ArrowUp : sortKey === 'name' ? ArrowDown : ChevronDown" :size="13" /></button></th>
                <th><button class="sort-button" type="button" @click="changeSort('symbol')">Symbol <component :is="sortKey === 'symbol' && sortDirection === 'asc' ? ArrowUp : sortKey === 'symbol' ? ArrowDown : ChevronDown" :size="13" /></button></th>
                <th><button class="sort-button" type="button" @click="changeSort('board')">Board <component :is="sortKey === 'board' && sortDirection === 'asc' ? ArrowUp : sortKey === 'board' ? ArrowDown : ChevronDown" :size="13" /></button></th>
                <th><button class="sort-button" type="button" @click="changeSort('min_price')">Price band <component :is="sortKey === 'min_price' && sortDirection === 'asc' ? ArrowUp : sortKey === 'min_price' ? ArrowDown : ChevronDown" :size="13" /></button></th>
                <th><button class="sort-button" type="button" @click="changeSort('issue_price')">Issue price <component :is="sortKey === 'issue_price' && sortDirection === 'asc' ? ArrowUp : sortKey === 'issue_price' ? ArrowDown : ChevronDown" :size="13" /></button></th>
                <th><button class="sort-button" type="button" @click="changeSort('listing_price')">Listing price <component :is="sortKey === 'listing_price' && sortDirection === 'asc' ? ArrowUp : sortKey === 'listing_price' ? ArrowDown : ChevronDown" :size="13" /></button></th>
                <th><button class="sort-button" type="button" @click="changeSort('listing_gains')">Listing gain <component :is="sortKey === 'listing_gains' && sortDirection === 'asc' ? ArrowUp : sortKey === 'listing_gains' ? ArrowDown : ChevronDown" :size="13" /></button></th>
                <th><button class="sort-button" type="button" @click="changeSort('gmp')">GMP <component :is="sortKey === 'gmp' && sortDirection === 'asc' ? ArrowUp : sortKey === 'gmp' ? ArrowDown : ChevronDown" :size="13" /></button></th>
                <th><button class="sort-button" type="button" @click="changeSort('gmpSubscription')">Subscription <component :is="sortKey === 'gmpSubscription' && sortDirection === 'asc' ? ArrowUp : sortKey === 'gmpSubscription' ? ArrowDown : ChevronDown" :size="13" /></button></th>
                <th><button class="sort-button" type="button" @click="changeSort('lot_size')">Lot size <component :is="sortKey === 'lot_size' && sortDirection === 'asc' ? ArrowUp : sortKey === 'lot_size' ? ArrowDown : ChevronDown" :size="13" /></button></th>
                <th><button class="sort-button" type="button" @click="changeSort('bidding_start_date')">Bidding starts <component :is="sortKey === 'bidding_start_date' && sortDirection === 'asc' ? ArrowUp : sortKey === 'bidding_start_date' ? ArrowDown : ChevronDown" :size="13" /></button></th>
                <th><button class="sort-button" type="button" @click="changeSort('bidding_end_date')">Bidding ends <component :is="sortKey === 'bidding_end_date' && sortDirection === 'asc' ? ArrowUp : sortKey === 'bidding_end_date' ? ArrowDown : ChevronDown" :size="13" /></button></th>
                <th><button class="sort-button" type="button" @click="changeSort('listing_date')">Listing date <component :is="sortKey === 'listing_date' && sortDirection === 'asc' ? ArrowUp : sortKey === 'listing_date' ? ArrowDown : ChevronDown" :size="13" /></button></th>
                <th><button class="sort-button" type="button" @click="changeSort('status')">Status <component :is="sortKey === 'status' && sortDirection === 'asc' ? ArrowUp : sortKey === 'status' ? ArrowDown : ChevronDown" :size="13" /></button></th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(ipo, index) in visibleIssues"
                :key="`${ipo.apiCategory}-${ipo.symbol || ipo.name || 'ipo'}-${index}`"
              >
                <td class="company-cell">
                  <button type="button" class="company-link" @click="openIpo(ipo)">
                    {{ ipo.name || "Unnamed company" }}
                    <ArrowUpRight :size="13" />
                  </button>
                </td>
                <td class="symbol-cell">{{ ipo.symbol || "—" }}</td>
                <td>
                  <span class="board-chip">
                    {{ getBoard(ipo) ? getBoard(ipo).toUpperCase() : "—" }}
                  </span>
                </td>
                <td class="numeric-cell">{{ formatPriceBand(ipo) }}</td>
                <td class="numeric-cell">{{ formatPrice(ipo.issue_price) }}</td>
                <td class="numeric-cell">{{ formatPrice(ipo.listing_price) }}</td>
                <td
                  :class="gainClass(ipo.listing_gains)"
                >
                  {{ formatGain(ipo.listing_gains) }}
                </td>
                <td class="numeric-cell" :class="gainClass(ipo.gmp)">
                  {{ formatGmp(ipo.gmp) }}
                  <small v-if="ipo.gmpPercentage"> ({{ formatGain(ipo.gmpPercentage) }})</small>
                </td>
                <td class="numeric-cell">{{ ipo.gmpSubscription ?? "—" }}</td>
                <td>{{ ipo.lot_size ?? "—" }}</td>
                <td>{{ formatDate(ipo.bidding_start_date) }}</td>
                <td>{{ formatDate(ipo.bidding_end_date) }}</td>
                <td>{{ formatDate(ipo.listing_date) }}</td>
                <td>
                  <span class="stage-badge" :class="stageClass(ipo)">
                    <span class="stage-dot"></span>{{ formatStatus(ipo) }}
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div v-if="sortedIssues.length && !loading" class="table-footer">
          <span class="result-summary">
            Showing <strong>{{ visibleFrom }}–{{ visibleTo }}</strong> of
            <strong>{{ sortedIssues.length.toLocaleString("en-IN") }}</strong> results
          </span>
          <div class="pagination">
            <label>
              Rows
              <select v-model.number="pageSize" aria-label="Rows per page">
                <option :value="10">10</option>
                <option :value="20">20</option>
                <option :value="50">50</option>
                <option :value="100">100</option>
              </select>
            </label>
            <button
              type="button"
              class="page-button"
              aria-label="Previous page"
              :disabled="currentPage <= 1"
              @click="currentPage--"
            >
              <ChevronLeft :size="16" />
            </button>
            <span class="page-number">{{ currentPage }} <i>/</i> {{ totalPages }}</span>
            <button
              type="button"
              class="page-button"
              aria-label="Next page"
              :disabled="currentPage >= totalPages"
              @click="currentPage++"
            >
              <ChevronRight :size="16" />
            </button>
          </div>
        </div>
        <div class="data-footnote">
          <span>Sources: IndianAPI (IPO details) · Investorgain (GMP / subscription)</span>
          <span v-if="fetchedAt">
            IPO data {{ formatDate(fetchedAt.slice(0, 10)) }}
          </span>
          <span>GMP is supplied by the unified backend aggregation.</span>
        </div>
      </section>
    </template>

    <Transition name="toast">
      <div v-if="toastMessage" class="toast-message" :class="`toast-${toastType}`" role="status">
        <Check v-if="toastType === 'success'" :size="16" />
        <CircleAlert v-else :size="16" />
        {{ toastMessage }}
      </div>
    </Transition>
  </section>
</template>
