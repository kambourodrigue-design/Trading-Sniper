import type { Analysis } from "./analyze";
import type { Dir, Pivot } from "./types";
import { findPivots } from "./structure";

export interface QmlObservation {
  state: "confirmed" | "partial" | "absent" | "unavailable";
  detail: string;
  direction: Dir | null;
}

/**
 * Détection QML simplifiée et causale sur les bougies H1 disponibles :
 * BUY : High -> Lower Low -> cassure haussière du High -> retest de ce niveau.
 * SELL : Low -> Higher High -> cassure baissière du Low -> retest de ce niveau.
 * Le résultat est uniquement descriptif et n'intervient pas dans Origin.
 */
export function detectQml(an: Analysis, dir: Dir): QmlObservation {
  const candles = an.confirmationCandles;
  if (candles.length < 18 || !(an.atr > 0)) {
    return { state: "unavailable", detail: "Historique H1 insuffisant pour évaluer le QML", direction: null };
  }

  const pivots: Pivot[] = findPivots(candles, 2);
  if (pivots.length < 3) return { state: "absent", detail: "Pas assez de swings confirmés pour former un QML", direction: null };
  const last = candles[candles.length - 1];
  const tol = Math.max(an.atr * 0.20, Math.abs(last.c) * 0.00001);
  const seq = pivots.slice(-4);
  if (seq.length < 4) return { state: "absent", detail: "Pas assez de swings alternés pour former un QML", direction: null };
  const [p0, p1, p2, p3] = seq;

  if (dir === "BUY" && !p0.isHigh && p1.isHigh && !p2.isHigh && p3.isHigh && p2.price < p0.price && p3.price > p1.price) {
    const level = p1.price;
    const breakIndex = candles.findIndex((c, i) => i > p3.i && c.c > level);
    if (breakIndex >= 0) {
      const retested = candles.slice(breakIndex + 1).some(c => c.l <= level + tol && c.h >= level - tol);
      if (retested) return { state: "confirmed", detail: `QML haussier : nouveau creux, cassure de ${level.toFixed(2)} puis retest observé`, direction: "BUY" };
      return { state: "partial", detail: `Structure QML haussière et cassure de ${level.toFixed(2)} détectées ; retest non observé`, direction: "BUY" };
    }
  }

  if (dir === "SELL" && p0.isHigh && !p1.isHigh && p2.isHigh && !p3.isHigh && p2.price > p0.price && p3.price < p1.price) {
    const level = p1.price;
    const breakIndex = candles.findIndex((c, i) => i > p3.i && c.c < level);
    if (breakIndex >= 0) {
      const retested = candles.slice(breakIndex + 1).some(c => c.h >= level - tol && c.l <= level + tol);
      if (retested) return { state: "confirmed", detail: `QML baissier : nouveau sommet, cassure de ${level.toFixed(2)} puis retest observé`, direction: "SELL" };
      return { state: "partial", detail: `Structure QML baissière et cassure de ${level.toFixed(2)} détectées ; retest non observé`, direction: "SELL" };
    }
  }

  return { state: "absent", detail: `Aucune séquence QML ${dir} complète dans les swings H1 récents`, direction: null };
}
