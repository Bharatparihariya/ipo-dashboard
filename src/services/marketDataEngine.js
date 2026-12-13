import { getStockQuotes } from "./stockService";

const DEFAULT_INTERVAL_MS = 30_000;
const subscriptions = new Map();

function ensureSubscription(scripCode, intervalMs) {
  let entry = subscriptions.get(scripCode);
  if (entry) return entry;

  entry = {
    listeners: new Set(),
    timer: null,
    inFlight: false,
    intervalMs,
  };
  subscriptions.set(scripCode, entry);

  const poll = async () => {
    if (entry.inFlight || !entry.listeners.size) return;
    entry.inFlight = true;
    try {
      const result = await getStockQuotes([scripCode]);
      const quote = result.quotes[scripCode] || null;
      for (const listener of entry.listeners) listener({ quote, fetchedAt: result.fetchedAt, error: null });
    } catch (error) {
      for (const listener of entry.listeners) listener({ quote: null, fetchedAt: null, error });
    } finally {
      entry.inFlight = false;
    }
  };

  entry.poll = poll;
  entry.timer = window.setInterval(poll, intervalMs);
  poll();
  return entry;
}

export function subscribeToQuote(scripCode, listener, intervalMs = DEFAULT_INTERVAL_MS) {
  const entry = ensureSubscription(scripCode, intervalMs);
  entry.listeners.add(listener);
  entry.poll();
  return () => {
    entry.listeners.delete(listener);
    if (entry.listeners.size) return;
    window.clearInterval(entry.timer);
    subscriptions.delete(scripCode);
  };
}

export { DEFAULT_INTERVAL_MS };
