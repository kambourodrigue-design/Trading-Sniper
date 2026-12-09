import { Candle } from "./types";

export type MarketRegime = "RANGE" | "TREND" | "EXPANSION" | "REVERSAL" | "TRANSITION" | "EXTREME_VOLATILITY" | "INSUFFICIENT_DATA";

export interface RegimeObservation {
  regime: MarketRegime;
  confidence: number;
  direction: "BUY" | "SELL" | null;
  metrics: {
    atr: number;
    volatilityRatio: number;
    efficiency: number;
    rangeAtr: number;
    h4Trend: "up" | "down" | "mixed";
    d1Trend: "up" | "down" | "mixed";
  };
  reasons: string[];
}

function average(values: number[]): number {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
}

function trueRanges(candles: Candle[]): number[] {
  return candles.map((c, i) => i === 0 ? c.h - c.l : Math.max(c.h - c.l, Math.abs(c.h - candles[i - 1].c), Math.abs(c.l - candles[i - 1].c)));
}

function smaClose(candles: Candle[], period: number): number {
  return average(candles.slice(-period).map(c => c.c));
}

function trendOf(candles: Candle[]): "up" | "down" | "mixed" {
  if (candles.length < 55) return "mixed";
  const close = candles[candles.length - 1].c;
  const fast = smaClose(candles, 20), slow = smaClose(candles, 50);
  if (close > fast && fast > slow) return "up";
  if (close < fast && fast < slow) return "down";
  return "mixed";
}

/**
 * Descriptive classifier only. It must never be used as an Origin gate,
 * score modifier, direction selector, entry/SL/TP input, or Shadow rule.
 * Thresholds are initial heuristics and require historical validation.
 */
export function observeMarketRegime(h1: Candle[], h4: Candle[], d1: Candle[]): RegimeObservation {
  const insufficient: RegimeObservation = {
    regime: "INSUFFICIENT_DATA", confidence: 0, direction: null,
    metrics: { atr: 0, volatilityRatio: 1, efficiency: 0, rangeAtr: 0, h4Trend: "mixed", d1Trend: "mixed" },
    reasons: ["Historique insuffisant pour classifier le régime de façon fiable."],
  };
  if (h1.length < 60 || h4.length < 55 || d1.length < 55) return insufficient;

  const recent = h1.slice(-24);
  const tr = trueRanges(h1);
  const atrSeries: number[] = [];
  for (let i = 13; i < tr.length; i++) atrSeries.push(average(tr.slice(i - 13, i + 1)));
  const atr = atrSeries[atrSeries.length - 1] || 0;
  const baselineAtr = average(atrSeries.slice(-49, -1)) || atr;
  const volatilityRatio = baselineAtr > 0 ? atr / baselineAtr : 1;
  const highs = recent.map(c => c.h), lows = recent.map(c => c.l);
  const range = Math.max(...highs) - Math.min(...lows);
  const rangeAtr = atr > 0 ? range / atr : 0;
  const path = recent.slice(1).reduce((sum, c, i) => sum + Math.abs(c.c - recent[i].c), 0);
  const efficiency = path > 0 ? Math.abs(recent[recent.length - 1].c - recent[0].c) / path : 0;
  const h4Trend = trendOf(h4), d1Trend = trendOf(d1);
  const aligned = h4Trend !== "mixed" && h4Trend === d1Trend;
  const last = h1[h1.length - 1];
  const lastRange = last.h - last.l;
  const bodyRatio = lastRange > 0 ? Math.abs(last.c - last.o) / lastRange : 0;
  const prior = h1.slice(-21, -1);
  const priorHigh = Math.max(...prior.map(c => c.h));
  const priorLow = Math.min(...prior.map(c => c.l));
  const bullishBreak = last.c > priorHigh && last.c > last.o;
  const bearishBreak = last.c < priorLow && last.c < last.o;
  const direction = bullishBreak ? "BUY" : bearishBreak ? "SELL" : (h4Trend === "up" ? "BUY" : h4Trend === "down" ? "SELL" : null);
  const reasons: string[] = [];
  let regime: MarketRegime = "TRANSITION";
  let confidence = 48;

  // Priority order prevents an extreme-volatility event from being mislabeled as a normal trend/range.
  if (volatilityRatio >= 2.0 || (atr > 0 && lastRange / atr >= 2.6)) {
    regime = "EXTREME_VOLATILITY"; confidence = Math.min(95, 65 + Math.round((volatilityRatio - 2) * 15));
    reasons.push(`Volatilité anormalement élevée (ATR relatif ${volatilityRatio.toFixed(2)} ; amplitude dernière bougie ${(atr > 0 ? lastRange / atr : 0).toFixed(2)} ATR).`);
  } else if ((bullishBreak || bearishBreak) && atr > 0 && lastRange / atr >= 1.15 && bodyRatio >= 0.55) {
    regime = "EXPANSION"; confidence = 72;
    reasons.push(`Cassure de la zone des 20 bougies H1 avec impulsion (${(lastRange / atr).toFixed(2)} ATR ; corps ${(bodyRatio * 100).toFixed(0)} %).`);
  } else {
    const last3 = h1.slice(-3);
    const recentDir = last3[last3.length - 1].c > last3[0].o ? "BUY" : "SELL";
    const htfOpposes = (recentDir === "BUY" && h4Trend === "down" && d1Trend !== "up") || (recentDir === "SELL" && h4Trend === "up" && d1Trend !== "down");
    const lastWick = lastRange > 0 ? Math.max(Math.min(last.o, last.c) - last.l, last.h - Math.max(last.o, last.c)) / lastRange : 0;
    if (htfOpposes && efficiency >= 0.32 && (bodyRatio >= 0.55 || lastWick >= 0.55)) {
      regime = "REVERSAL"; confidence = 62;
      reasons.push(`Mouvement H1 opposé au contexte supérieur (${h4Trend} H4 / ${d1Trend} D1), avec impulsion ou rejet.`);
    } else if (aligned && efficiency >= 0.34 && rangeAtr >= 2.2) {
      regime = "TREND"; confidence = 70;
      reasons.push(`H4 et D1 alignés (${h4Trend}) ; déplacement directionnel H1 (efficacité ${efficiency.toFixed(2)}).`);
    } else if (efficiency <= 0.22 && rangeAtr <= 7.0 && (h4Trend === "mixed" || d1Trend === "mixed" || h4Trend === d1Trend)) {
      regime = "RANGE"; confidence = 68;
      reasons.push(`Consolidation probable : efficacité directionnelle faible (${efficiency.toFixed(2)}) et amplitude contenue (${rangeAtr.toFixed(2)} ATR).`);
    } else {
      regime = "TRANSITION"; confidence = 52;
      reasons.push(`Régime non confirmé : alignement H4/D1=${aligned ? "oui" : "non"}, efficacité=${efficiency.toFixed(2)}, amplitude=${rangeAtr.toFixed(2)} ATR.`);
    }
  }
  if (h4Trend === "mixed" || d1Trend === "mixed") reasons.push(`Contexte supérieur partiellement neutre (H4 ${h4Trend}, D1 ${d1Trend}).`);
  return { regime, confidence, direction, metrics: { atr, volatilityRatio, efficiency, rangeAtr, h4Trend, d1Trend }, reasons };
}

export function regimeObservationText(o: RegimeObservation): string {
  const dir = o.direction ? ` · direction indicative ${o.direction}` : "";
  return `RÉGIME OBSERVÉ (informatif uniquement) : ${o.regime} (${o.confidence}/100)${dir} · ${o.reasons.join(" ")}`;
}
