import assert from "node:assert/strict";
import test from "node:test";
import { bollingerBands, ema, rsi, sma, vwap } from "../services/technicalIndicators.js";

test("calculates simple and exponential moving averages", () => {
  assert.deepEqual(sma([1, 2, 3, 4, 5], 3), [null, null, 2, 3, 4]);
  assert.deepEqual(ema([1, 2, 3, 4, 5], 3), [null, null, 2, 3, 4]);
});

test("calculates RSI with Wilder smoothing", () => {
  const values = rsi([1, 2, 3, 2, 2, 3], 3);
  assert.equal(values.slice(0, 3).every((value) => value === null), true);
  assert.ok(Math.abs(values[3] - 66.66666666666667) < 1e-12);
});

test("calculates Bollinger bands and VWAP from candles", () => {
  const bands = bollingerBands([10, 11, 12], 3, 2)[2];
  assert.equal(bands.middle, 11);
  assert.equal(Number(bands.upper.toFixed(6)), 12.632993);
  assert.deepEqual(vwap([
    { high: 11, low: 9, close: 10, volume: 100 },
    { high: 13, low: 11, close: 12, volume: 100 },
  ]).map((value) => Number(value.toFixed(2))), [10, 11]);
});
