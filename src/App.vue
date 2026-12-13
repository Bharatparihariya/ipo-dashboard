<script setup>
import { computed, onMounted, onUnmounted, ref } from "vue";
import {
  BarChart3,
  RefreshCw,
  CalendarDays,
  ChevronRight,
  CircleHelp,
  LayoutDashboard,
  ListFilter,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  Sun,
  TrendingUp,
  Building2,
} from "@lucide/vue";
import DashboardView from "./views/DashboardView.vue";
import StockMarketView from "./views/StockMarketView.vue";
import StockDetailView from "./views/StockDetailView.vue";
import MyWatchlistView from "./views/MyWatchlistView.vue";
import { recordRecentViewed } from "./services/stockService";

const menuItems = [
  { label: "Dashboard", icon: LayoutDashboard },
  { label: "All IPOs", icon: ListFilter },
  { label: "Upcoming IPOs", icon: CalendarDays },
  { label: "Open IPOs", icon: TrendingUp },
  { label: "Listed IPOs", icon: Building2 },
  { label: "IPO Calendar", icon: CalendarDays },
  { label: "Stock Market", icon: TrendingUp },
  { label: "My Watchlist", icon: Building2 },
  { label: "Settings", icon: Settings },
];

const activePage = ref("Dashboard");
const mobileViewport = window.matchMedia("(max-width: 760px)");
const collapsed = ref(mobileViewport.matches);
const searchQuery = ref("");
const searchInput = ref(null);
const lastUpdated = ref(null);
const dashboardRef = ref(null);
const dataStatus = ref("loading");
const darkMode = ref(localStorage.getItem("ipo-theme") === "dark");
const selectedStock = ref(null);
const isIpoPage = computed(() =>
  !["Stock Market", "My Watchlist", "Stock Details"].includes(activePage.value),
);

function navigateTo(page) {
  if (isIpoPage.value) dashboardRef.value?.closeDetails();
  activePage.value = page;
  if (mobileViewport.matches) collapsed.value = true;
}

function openStock(stock) {
  selectedStock.value = stock;
  recordRecentViewed(stock.scripCode);
  navigateTo("Stock Details");
}

function handleViewportChange(event) {
  collapsed.value = event.matches;
}

function toggleTheme() {
  darkMode.value = !darkMode.value;
  localStorage.setItem("ipo-theme", darkMode.value ? "dark" : "light");
}

function handleSearchShortcut(event) {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    searchInput.value?.focus();
  }
}

function formatUpdated(value) {
  if (!value) return "Waiting for data";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Updated recently";
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

onMounted(() => {
  window.addEventListener("keydown", handleSearchShortcut);
  mobileViewport.addEventListener("change", handleViewportChange);
});
onUnmounted(() => {
  window.removeEventListener("keydown", handleSearchShortcut);
  mobileViewport.removeEventListener("change", handleViewportChange);
});
</script>

<template>
  <div class="app-layout" :class="{ 'theme-dark': darkMode }">
    <aside class="sidebar" :class="{ 'sidebar-collapsed': collapsed }">
      <a
        class="brand"
        href="#dashboard"
        aria-label="IPO Market Intelligence home"
        @click.prevent="navigateTo('Dashboard')"
      >
        <span class="brand-mark"><BarChart3 :size="19" /></span>
        <span v-if="!collapsed" class="brand-copy">
          <strong>IPO<span>desk</span></strong>
          <small>MARKET INTELLIGENCE</small>
        </span>
      </a>

      <button
        class="collapse-button"
        type="button"
        :aria-label="collapsed ? 'Expand sidebar' : 'Collapse sidebar'"
        :title="collapsed ? 'Expand sidebar' : 'Collapse sidebar'"
        @click="collapsed = !collapsed"
      >
        <PanelLeftOpen v-if="collapsed" :size="17" />
        <PanelLeftClose v-else :size="17" />
      </button>

      <p v-if="!collapsed" class="nav-caption">WORKSPACE</p>
      <nav class="sidebar-nav" aria-label="Main navigation">
        <button
          v-for="item in menuItems"
          :key="item.label"
          class="nav-button"
          :class="{ active: activePage === item.label }"
          type="button"
          :title="item.label"
          :aria-label="item.label"
          :aria-current="activePage === item.label ? 'page' : undefined"
          @click="navigateTo(item.label)"
        >
          <component :is="item.icon" :size="18" :stroke-width="1.8" />
          <span v-if="!collapsed">{{ item.label }}</span>
          <span v-if="!collapsed && item.label === 'All IPOs'" class="nav-count">
            LIVE
          </span>
        </button>
      </nav>

      <div class="sidebar-bottom">
        <div
          class="source-status"
          :class="`source-status-${dataStatus}`"
          aria-hidden="true"
        >
          <span class="status-pulse"></span>
        </div>
        <template v-if="!collapsed">
          <span class="source-copy">
            <strong>Market feed</strong>
            <small>
              {{
                dataStatus === "loading"
                  ? "Updating IPO data"
                  : dataStatus === "error"
                    ? "Connection unavailable"
                    : dataStatus === "cached"
                      ? "Using cached IPO data"
                      : "Connected to IPO data"
              }}
            </small>
          </span>
          <CircleHelp
            :size="16"
            class="source-help"
            :title="
              dataStatus === 'error'
                ? 'IPO data connection unavailable'
                : dataStatus === 'cached'
                  ? 'Cached IPO data'
                  : 'Live data feed'
            "
          />
        </template>
      </div>
    </aside>

    <main class="main-content">
      <header class="topbar">
        <div class="topbar-title">
          <button
            type="button"
            class="mobile-menu"
            aria-label="Toggle sidebar"
            @click="collapsed = !collapsed"
          >
            <Menu :size="19" />
          </button>
          <div>
            <div class="breadcrumbs">
              <span>Workspace</span>
              <ChevronRight :size="13" />
              <strong>{{ activePage }}</strong>
            </div>
            <h1>{{ activePage }}</h1>
          </div>
        </div>

        <div class="topbar-actions">
          <label v-if="isIpoPage" class="global-search">
            <Search :size="17" />
            <input
              ref="searchInput"
              v-model="searchQuery"
              type="search"
              placeholder="Search companies, symbols..."
              aria-label="Search IPOs by company or symbol"
            />
            <kbd>Ctrl K</kbd>
          </label>

          <div v-if="isIpoPage" class="updated-label">
            <span class="updated-dot"></span>
            <span>
              <small>DATA UPDATED</small>
              <strong>{{ formatUpdated(lastUpdated) }}</strong>
            </span>
          </div>

          <button
            v-if="isIpoPage"
            type="button"
            class="icon-button refresh-icon"
            :aria-label="'Refresh IPO data'"
            :disabled="dataStatus === 'loading'"
            :aria-busy="dataStatus === 'loading'"
            title="Refresh data"
            @click="dashboardRef?.refresh()"
          >
            <RefreshCw :size="17" />
          </button>
          <button
            type="button"
            class="icon-button theme-button"
            :aria-label="darkMode ? 'Switch to light mode' : 'Switch to dark mode'"
            :title="darkMode ? 'Switch to light mode' : 'Switch to dark mode'"
            @click="toggleTheme"
          >
            <Sun v-if="darkMode" :size="18" />
            <Moon v-else :size="18" />
          </button>
          <div class="avatar" title="IPOdesk account">ID</div>
        </div>
      </header>

      <DashboardView
        v-show="isIpoPage"
        ref="dashboardRef"
        v-model:search-query="searchQuery"
        :active-page="activePage"
        :dark-mode="darkMode"
        @updated="lastUpdated = $event"
        @data-status="dataStatus = $event"
        @navigate="navigateTo"
        @toggle-theme="toggleTheme"
      />
      <StockMarketView
        v-if="activePage === 'Stock Market'"
        @open-stock="openStock"
      />
      <MyWatchlistView
        v-if="activePage === 'My Watchlist'"
        @open-stock="openStock"
      />
      <StockDetailView
        v-if="activePage === 'Stock Details' && selectedStock"
        :stock="selectedStock"
        @back="navigateTo('Stock Market')"
        @toggle-watchlist="navigateTo('My Watchlist')"
      />
    </main>
  </div>
</template>
