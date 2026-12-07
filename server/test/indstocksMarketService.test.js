const test = require("node:test");
const assert = require("node:assert/strict");
const {
  isValidScripCode,
  normalizeQuote,
  normalizeScripCodes,
  parseEquityInstrumentCsv,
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
    volume: 1200,
    previousClose: 1424,
    dayHigh: 1430,
    dayLow: 1418,
    sector: null,
    marketCap: null,
  });
  assert.equal(normalizeQuote("BSE_500325", {}).livePrice, null);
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
