import type { Candle, Dir } from "./types";
import type { RegimeObservation } from "./regime-observer";

export interface EntryValidation {
  allowed: boolean;
  reason: string;
  path: "SWEEP_SHIFT" | "FRESH_MSS_IMPULSE" | "NONE";
  diagnostics: string[];
}

function mean(values: number[]): number {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function trueRange(candles: Candle[], index: number): number {
  const c = candles[index];
  const previous = candles[index - 1];
  return previous
    ? Math.max(c.h - c.l, Math.abs(c.h - previous.c), Math.abs(c.l - previous.c))
    : c.h - c.l;
}

function atr(candles: Candle[], end: number, period = 14): number {
  const start = Math.max(1, end - period + 1);
  const values: number[] = [];
  for (let i = start; i <= end; i++) values.push(trueRange(candles, i));
  return mean(values);
}

function candleImpulse(c: Candle, averageAtr: number, dir: Dir): boolean {
  const range = c.h - c.l;
  if (!(range > 0) || !(averageAtr > 0)) return false;
  const body = Math.abs(c.c - c.o);
  const closeAgainstEdge = dir === "BUY" ? (c.h - c.c) / range : (c.c - c.l) / range;
  const aligned = dir === "BUY" ? c.c > c.o : c.c < c.o;
  return aligned && body >= 0.55 * averageAtr && body / range >= 0.58 && closeAgainstEdge <= 0.25;
}

function sweepThenShift(candles: Candle[], dir: Dir): boolean {
  // La bougie de sweep doit être clôturée et suivie d'une impulsion puis d'une
  // cassure structurelle dans le même sens. La dernière bougie seule ne suffit pas.
  const n = candles.length;
  const first = Math.max(8, n - 7);
  for (let i = first; i < n - 2; i++) {
    const prior = candles.slice(Math.max(0, i - 8), i);
    if (prior.length < 6) continue;
    const priorHigh = Math.max(...prior.map(c => c.h));
    const priorLow = Math.min(...prior.map(c => c.l));
    const swept = dir === "BUY"
      ? candles[i].l < priorLow && candles[i].c > priorLow
      : candles[i].h > priorHigh && candles[i].c < priorHigh;
    if (!swept) continue;

    for (let j = i + 1; j < n; j++) {
      const a = atr(candles, j);
      if (!candleImpulse(candles[j], a, dir)) continue;
      const preImpulse = candles.slice(Math.max(i + 1, j - 4), j);
      if (preImpulse.length < 2) continue;
      const level = dir === "BUY"
        ? Math.max(...preImpulse.map(c => c.h))
        : Math.min(...preImpulse.map(c => c.l));
      const shifted = dir === "BUY" ? candles[j].c > level : candles[j].c < level;
      if (shifted) return true;
    }
  }
  return false;
}

function freshStructureAndImpulse(
  candles: Candle[], dir: Dir,
  structure: { dir: Dir | null; barsAgo: number } | null,
  displacement: { dir: Dir | null; barsAgo: number } | null,
): boolean {
  if (!structure || !displacement) return false;
  if (structure.dir !== dir || displacement.dir !== dir) return false;
  if (structure.barsAgo > 3 || displacement.barsAgo > 2) return false;
  // Le shift doit suivre l'impulsion ou lui être très proche : on évite de
  // combiner deux confirmations anciennes appartenant à des mouvements distincts.
  if (structure.barsAgo > displacement.barsAgo || displacement.barsAgo - structure.barsAgo > 2) return false;
  const lastIndex = candles.length - 1;
  const impulseIndex = lastIndex - displacement.barsAgo;
  if (impulseIndex < 1 || impulseIndex >= candles.length) return false;
  return candleImpulse(candles[impulseIndex], atr(candles, impulseIndex), dir);
}


type CandlePattern = "BULLISH_PIN_BAR" | "BEARISH_PIN_BAR" | "BULLISH_ENGULFING" | "BEARISH_ENGULFING";

function detectM15Confirmation(candles: Candle[], dir: Dir): CandlePattern | null {
  if (candles.length < 2) return null;
  const current = candles[candles.length - 1];
  const previous = candles[candles.length - 2];
  const range = current.h - current.l;
  const body = Math.abs(current.c - current.o);
  if (!(range > 0) || !(body > 0)) return null;
  const upperWick = current.h - Math.max(current.o, current.c);
  const lowerWick = Math.min(current.o, current.c) - current.l;

  // Pin Bar : rejet net, corps réduit et clôture dans le tiers opposé à la mèche.
  const bullishPin = dir === "BUY" && lowerWick >= 2 * body && upperWick <= body &&
    (current.h - current.c) / range <= 0.30;
  const bearishPin = dir === "SELL" && upperWick >= 2 * body && lowerWick <= body &&
    (current.c - current.l) / range <= 0.30;
  if (bullishPin) return "BULLISH_PIN_BAR";
  if (bearishPin) return "BEARISH_PIN_BAR";

  // Englobante : le corps réel courant englobe entièrement le corps précédent.
  const previousBodyHigh = Math.max(previous.o, previous.c);
  const previousBodyLow = Math.min(previous.o, previous.c);
  const currentBodyHigh = Math.max(current.o, current.c);
  const currentBodyLow = Math.min(current.o, current.c);
  const bullishEngulfing = dir === "BUY" && current.c > current.o && previous.c < previous.o &&
    currentBodyHigh >= previousBodyHigh && currentBodyLow <= previousBodyLow;
  const bearishEngulfing = dir === "SELL" && current.c < current.o && previous.c > previous.o &&
    currentBodyHigh >= previousBodyHigh && currentBodyLow <= previousBodyLow;
  if (bullishEngulfing) return "BULLISH_ENGULFING";
  if (bearishEngulfing) return "BEARISH_ENGULFING";
  return null;
}

function abnormalWickStress(candles: Candle[]): boolean {
  const n = candles.length;
  if (n < 20) return false;
  const last = candles[n - 1];
  const range = last.h - last.l;
  const averageAtr = atr(candles, n - 1);
  if (!(range > 0) || !(averageAtr > 0)) return false;
  const body = Math.abs(last.c - last.o);
  const wickRatio = 1 - body / range;
  // Proxy OHLC d'un choc/rejet désordonné. Ce n'est pas une mesure du spread.
  return range >= 1.8 * averageAtr && wickRatio >= 0.68;
}

export function validateEntryMaturity(
  candles: Candle[], dir: Dir, regime: RegimeObservation,
  m15Structure: { dir: Dir | null; barsAgo: number } | null,
  displacement: { dir: Dir | null; barsAgo: number } | null,
  now: number,
): EntryValidation {
  const diagnostics: string[] = [];
  const reject = (reason: string): EntryValidation => ({ allowed: false, reason, path: "NONE", diagnostics });

  if (regime.regime === "RANGE") return reject(`RANGE détecté (${regime.confidence}/100) : nouvelles entrées suspendues`);
  if (regime.regime === "INSUFFICIENT_DATA") return reject("régime non évaluable : validation suspendue par sécurité");
  // Les timestamps M15 sont des heures d'ouverture : on exclut systématiquement la bougie encore en formation.
  const closedCandles = candles.filter(c => c.t + 15 * 60_000 <= now);
  if (closedCandles.length < 40) return reject("historique M15 clôturé insuffisant pour confirmer la maturité du mouvement");
  if (abnormalWickStress(closedCandles)) return reject("mèche/amplitude M15 anormale : attendre la normalisation après le mouvement brusque");

  const pattern = detectM15Confirmation(closedCandles, dir);
  if (!pattern) return reject("aucun Pin Bar ou Englobante M15 clôturé dans le sens du signal");
  diagnostics.push(`Confirmation bougie M15 : ${pattern}`);

  const sweepShift = sweepThenShift(closedCandles, dir);
  const freshMss = freshStructureAndImpulse(closedCandles, dir, m15Structure, displacement);
  if (sweepShift) diagnostics.push("Sweep M15 réintégré, suivi d'une impulsion et d'une cassure dans le même sens");
  if (freshMss) diagnostics.push("Structure M15 et displacement directionnels récents");

  let path: EntryValidation["path"] = sweepShift ? "SWEEP_SHIFT" : freshMss ? "FRESH_MSS_IMPULSE" : "NONE";
  if (path === "NONE") return reject("mouvement pas assez mûr : sweep confirmé suivi d'un shift, ou MSS + displacement M15 récent, requis");

  if (regime.regime === "REVERSAL" && !sweepShift)
    return reject("régime de retournement : un sweep-réintégration suivi d'un shift M15 est obligatoire");
  if (regime.regime === "TRANSITION" && !sweepShift)
    return reject("régime de transition : confirmation renforcée par sweep et shift M15 requise");
  if (regime.regime === "EXTREME_VOLATILITY" && (!sweepShift || regime.confidence < 70))
    return reject("volatilité extrême : validation suspendue, attendre un sweep confirmé et une stabilisation");

  diagnostics.push(`Régime ${regime.regime} accepté pour contrôle final`);
  return { allowed: true, reason: `validation indépendante réussie avec ${pattern}`, path, diagnostics };
}
