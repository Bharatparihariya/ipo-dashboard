const test = require("node:test");
const assert = require("node:assert/strict");
const {
  isValidScripCode,
  normalizeQuote,
  normalizeScripCodes,
  parseEquityInstrumentCsv,
  normalizeHistoricalCandle,
  validateHistoricalRequest,
} = require("../services/indstocksMarketService");

test("validates exchange-specific NSE and BSE cash scrip-code formats", () => {
  assert.equal(isValidScripCode("NSE_2885"), true);
  assert.equal(isValidScripCode("BSE_500325"), true);
  assert.equal(isValidScripCode("NFO_51011"), false);
  assert.equal(isValidScripCode("NSE_RELIANCE"), false);
  assert.throws(() => normalizeScripCodes(["NSE_1", "BFO_2"]), {
    code: "INVALID_SCRIP_CODES",
  });
});

test("normalizes the documented quote fields and leaves unavailable fields null", () => {
  assert.deepEqual(normalizeQuote("NSE_2885", {
    live_price: 1426.5,
    day_change: 2.5,
    day_change_percentage: 0.18,
    volume: "1200",
    prev_close: 1424,
    day_high: 1430,
    day_low: 1418,
  }), {
    scripCode: "NSE_2885",
    exchange: "NSE",
    livePrice: 1426.5,
    dayChange: 2.5,
    dayChangePercentage: 0.18,
    open: null,
    volume: 1200,
    previousClose: 1424,
    dayHigh: 1430,
    dayLow: 1418,
    week52High: null,
    week52Low: null,
    tradedValue: null,
    marketStatus: null,
    sector: null,
    marketCap: null,
  });
  assert.equal(normalizeQuote("BSE_500325", {}).livePrice, null);
});

test("derives missing change values from the live price and previous close", () => {
  const quote = normalizeQuote("NSE_2885", { live_price: 105, prev_close: 100 });
  assert.equal(quote.dayChange, 5);
  assert.equal(quote.dayChangePercentage, 5);
});

test("normalizes the documented INDstocks full-quote field names", () => {
  const quote = normalizeQuote("NSE_2885", {
    live_price: 100,
    prev_close: 99,
    day_open: 98,
    day_high: 101,
    day_low: 97,
    "52week_high": 140,
    "52week_low": 80,
  });
  assert.equal(quote.open, 98);
  assert.equal(quote.week52High, 140);
  assert.equal(quote.week52Low, 80);
});

test("parses cash equities only and keeps exchange-specific instruments distinct", () => {
  const csv = [
    "EXCH,SEGMENT,SECURITY_ID,INSTRUMENT_NAME,TRADING_SYMBOL,CUSTOM_SYMBOL,SERIES,ISIN",
    'NSE,E,2885,EQUITY,RELIANCE,"Reliance Industries, Ltd.",EQ,INE002A01018',
    "BSE,E,500325,EQUITY,RELIANCE,Reliance Industries,EQ,INE002A01018",
    "NSE,FNO,51011,OPTSTK,RELIANCE,RELIANCE,EQ,",
    "NSE,E,10,INDEX,NIFTY,NIFTY,,",
  ].join("\n");

  const instruments = parseEquityInstrumentCsv(csv);
  assert.deepEqual(instruments.map((item) => item.scripCode), ["NSE_2885", "BSE_500325"]);
  assert.equal(instruments[0].name, "Reliance Industries, Ltd.");
  assert.equal(instruments[0].sector, null);
});

test("normalizes provider historical OHLCV candles from seconds to milliseconds", () => {
  assert.deepEqual(normalizeHistoricalCandle({ ts: 1750000000, o: 100, h: 105, l: 99, c: 103, v: 5000 }), {
    timestamp: 1750000000000,
    open: 100,
    high: 105,
    low: 99,
    close: 103,
    volume: 5000,
  });
  assert.equal(normalizeHistoricalCandle({ ts: 1, o: 10 }), null);
});

test("validates historical instrument, interval, and time ordering", () => {
  assert.deepEqual(validateHistoricalRequest({
    scripCodes: ["NSE_2885"],
    interval: "1day",
    startTime: 1000,
    endTime: 2000,
  }), ["NSE_2885"]);
  assert.throws(() => validateHistoricalRequest({ scripCodes: ["NSE_2885"], interval: "bad", startTime: 1000, endTime: 2000 }), { code: "HISTORY_INVALID_INTERVAL" });
  assert.throws(() => validateHistoricalRequest({ scripCodes: ["NSE_2885"], interval: "1day", startTime: 2000, endTime: 1000 }), { code: "HISTORY_INVALID_RANGE" });
  assert.throws(() => validateHistoricalRequest({ scripCodes: ["NSE_1", "NSE_2", "NSE_3", "NSE_4", "NSE_5", "NSE_6"], interval: "1day", startTime: 1000, endTime: 2000 }), { code: "HISTORY_TOO_MANY_CODES" });
});
