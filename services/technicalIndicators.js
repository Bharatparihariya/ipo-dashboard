function finite(value) {
  return Number.isFinite(Number(value)) ? Number(value) : null;
}

export function sma(values, period) {
  if (!Number.isInteger(period) || period < 1) throw new Error("Indicator period must be a positive integer.");
  const output = Array(values.length).fill(null);
  for (let index = period - 1; index < values.length; index += 1) {
    const window = values.slice(index - period + 1, index + 1).map(finite);
    if (window.some((value) => value === null)) continue;
    output[index] = window.reduce((sum, value) => sum + value, 0) / period;
  }
  return output;
}

export function ema(values, period) {
  if (!Number.isInteger(period) || period < 1) throw new Error("Indicator period must be a positive integer.");
  const output = Array(values.length).fill(null);
  const seed = sma(values, period).findIndex((value) => value !== null);
  if (seed < 0) return output;
  output[seed] = sma(values, period)[seed];
  const multiplier = 2 / (period + 1);
  for (let index = seed + 1; index < values.length; index += 1) {
    const value = finite(values[index]);
    if (value === null || output[index - 1] === null) continue;
    output[index] = (value - output[index - 1]) * multiplier + output[index - 1];
  }
  return output;
}

export function rsi(values, period = 14) {
  if (!Number.isInteger(period) || period < 1) throw new Error("Indicator period must be a positive integer.");
  const output = Array(values.length).fill(null);
  if (values.length <= period) return output;
  let gains = 0;
  let losses = 0;
  for (let index = 1; index <= period; index += 1) {
    const change = Number(values[index]) - Number(values[index - 1]);
    if (change >= 0) gains += change;
    else losses -= change;
  }
  const calculate = () => losses === 0 ? 100 : 100 - (100 / (1 + gains / losses));
  output[period] = calculate();
  for (let index = period + 1; index < values.length; index += 1) {
    const change = Number(values[index]) - Number(values[index - 1]);
    gains = (gains * (period - 1) + Math.max(change, 0)) / period;
    losses = (losses * (period - 1) + Math.max(-change, 0)) / period;
    output[index] = calculate();
  }
  return output;
}

export function macd(values, fast = 12, slow = 26, signal = 9) {
  const fastEma = ema(values, fast);
  const slowEma = ema(values, slow);
  const line = values.map((_, index) => fastEma[index] === null || slowEma[index] === null ? null : fastEma[index] - slowEma[index]);
  const signalLine = ema(line, signal);
  return { line, signal: signalLine, histogram: line.map((value, index) => value === null || signalLine[index] === null ? null : value - signalLine[index]) };
}

export function bollingerBands(values, period = 20, deviations = 2) {
  const output = Array(values.length).fill(null);
  for (let index = period - 1; index < values.length; index += 1) {
    const window = values.slice(index - period + 1, index + 1).map(finite);
    if (window.some((value) => value === null)) continue;
    const middle = window.reduce((sum, value) => sum + value, 0) / period;
    const variance = window.reduce((sum, value) => sum + ((value - middle) ** 2), 0) / period;
    const width = Math.sqrt(variance) * deviations;
    output[index] = { middle, upper: middle + width, lower: middle - width };
  }
  return output;
}

export function vwap(candles) {
  const output = [];
  let cumulativePriceVolume = 0;
  let cumulativeVolume = 0;
  for (const candle of candles) {
    const high = finite(candle.high);
    const low = finite(candle.low);
    const close = finite(candle.close);
    const volume = finite(candle.volume);
    if ([high, low, close, volume].some((value) => value === null)) {
      output.push(null);
      continue;
    }
    cumulativePriceVolume += ((high + low + close) / 3) * volume;
    cumulativeVolume += volume;
    output.push(cumulativeVolume ? cumulativePriceVolume / cumulativeVolume : null);
  }
  return output;
}

export function calculateIndicators(candles) {
  const closes = candles.map((candle) => candle.close);
  return {
    sma20: sma(closes, 20),
    sma50: sma(closes, 50),
    sma200: sma(closes, 200),
    ema9: ema(closes, 9),
    ema21: ema(closes, 21),
    ema50: ema(closes, 50),
    rsi14: rsi(closes, 14),
    macd: macd(closes),
    bollinger: bollingerBands(closes),
    vwap: vwap(candles),
  };
}
