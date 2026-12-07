import type { Analysis } from "./analyze";
import type { Candle, Dir } from "./types";
import { detectInducementPoi } from "./inducement-poi";
import { detectQml } from "./qml-detector";

export type ConfirmationState = "confirmed" | "partial" | "absent" | "unavailable";
export interface ConfirmationItem { key: string; label: string; state: ConfirmationState; detail: string; direction?: Dir | null }
export interface SetupConfirmations { version: 1; direction: Dir; grade: "A+" | "A" | "B" | "C"; confirmed: number; partial: number; totalEvaluable: number; items: ConfirmationItem[]; note: string }

function adx(candles: Candle[], period = 14): number | null {
  if (candles.length < period * 2 + 1) return null;
  const tr: number[] = [], plus: number[] = [], minus: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const prev = candles[i - 1], cur = candles[i];
    tr.push(Math.max(cur.h - cur.l, Math.abs(cur.h - prev.c), Math.abs(cur.l - prev.c)));
    const up = cur.h - prev.h, down = prev.l - cur.l;
    plus.push(up > down && up > 0 ? up : 0);
    minus.push(down > up && down > 0 ? down : 0);
  }
  const dx: number[] = [];
  for (let i = period - 1; i < tr.length; i++) {
    const sumTr = tr.slice(i - period + 1, i + 1).reduce((a, b) => a + b, 0);
    if (!(sumTr > 0)) continue;
    const p = plus.slice(i - period + 1, i + 1).reduce((a, b) => a + b, 0) / sumTr * 100;
    const m = minus.slice(i - period + 1, i + 1).reduce((a, b) => a + b, 0) / sumTr * 100;
    dx.push(p + m > 0 ? Math.abs(p - m) / (p + m) * 100 : 0);
  }
  return dx.length >= period ? dx.slice(-period).reduce((a, b) => a + b, 0) / period : null;
}

/** Observation complémentaire seulement : ne participe jamais à evaluate() ni aux gates Origin. */
export function detectSetupConfirmations(an: Analysis, dir: Dir): SetupConfirmations {
  const items: ConfirmationItem[] = [];
  const add = (key: string, label: string, state: ConfirmationState, detail: string, direction?: Dir | null) => items.push({ key, label, state, detail, direction });
  const recentSweep = an.sweeps.find(x => x.dir === dir && x.barsAgo <= 5);
  add("liquidity_sweep", "Sweep BSL/SSL", recentSweep ? "confirmed" : an.sweeps.length ? "partial" : "absent", recentSweep ? `Balayage et réintégration dans le sens ${dir} (${recentSweep.barsAgo} bougie(s))` : an.sweeps.length ? "Sweep détecté, mais pas dans le sens du setup ou trop ancien" : "Aucun sweep récent détecté", recentSweep?.dir ?? null);

  const event = an.structure.event;
  add("market_structure", "BOS / CHoCH / MSS", event ? event.dir === dir ? "confirmed" : "partial" : "absent", event ? `${event.type} ${event.dir}, ${event.barsAgo} bougie(s)` : "Aucun événement structurel récent", event?.dir ?? null);

  const displacement = an.m15.displacement;
  add("displacement", "Displacement M15", displacement ? displacement.dir === dir ? "confirmed" : "partial" : "absent", displacement ? `Impulsion ${displacement.dir}, force ${displacement.strength.toFixed(2)}, ${displacement.barsAgo} bougie(s)` : "Aucun displacement M15 détecté", displacement?.dir ?? null);

  const allZones = [...an.zones, ...an.m15.zones];
  const fvg = allZones.filter(z => z.kind === "FVG" && z.dir === dir).sort((a, b) => b.i - a.i)[0];
  const fvgOpp = allZones.some(z => z.kind === "FVG" && z.dir !== dir);
  add("fvg", "Fair Value Gap", fvg ? "confirmed" : fvgOpp ? "partial" : "absent", fvg ? `FVG ${dir} présent (${fvg.tf}), ${fvg.touches} retest(s)` : fvgOpp ? "FVG détecté dans le sens opposé" : "Aucun FVG non comblé détecté", fvg?.dir ?? null);

  const ob = allZones.filter(z => z.kind === "OB" && z.dir === dir).sort((a, b) => b.i - a.i)[0];
  const obOpp = allZones.some(z => z.kind === "OB" && z.dir !== dir);
  add("order_block", "Order Block", ob ? "confirmed" : obOpp ? "partial" : "absent", ob ? `OB ${dir} présent (${ob.tf}), ${ob.touches} retest(s)` : obOpp ? "OB détecté dans le sens opposé" : "Aucun OB actif détecté", ob?.dir ?? null);

  const adxValue = adx(an.confirmationCandles, 14);
  const volatilityState: ConfirmationState = an.atr > 0 && adxValue !== null ? (adxValue >= 18 ? "confirmed" : "partial") : "unavailable";
  add("volatility", "Volatilité ATR / ADX", volatilityState, adxValue === null ? "ATR/ADX non évaluables : historique insuffisant" : `ATR H1 ${an.atr.toFixed(5)} · ADX ${adxValue.toFixed(1)} (${adxValue >= 18 ? "activité directionnelle" : "marché peu directionnel"})`);

  add("killzone", "Killzone", an.killzone.active ? "confirmed" : "partial", an.killzone.active ? `${an.killzone.name} (${an.killzone.localTime})` : "Hors Killzone London / New York");

  // Détecteurs complémentaires indépendants : observation seulement, aucun effet sur Origin.
  const inducementPoi = detectInducementPoi(an, dir);
  add("inducement_poi", "Inducement + POI", inducementPoi.state, inducementPoi.detail, inducementPoi.direction);

  const qml = detectQml(an, dir);
  add("qml", "QML / Quasimodo", qml.state, qml.detail, qml.direction);

  // Le SMT nécessite les bougies synchronisées d'un actif corrélé. Le module n'en télécharge pas : pas de requête marché supplémentaire.
  add("smt", "SMT Divergence", "unavailable", "Non évaluable : les séries synchronisées d'un actif corrélé ne sont pas présentes dans le bundle courant. Le DXY reste affiché dans son bloc indépendant.");

  const evaluable = items.filter(x => x.state !== "unavailable");
  const confirmed = evaluable.filter(x => x.state === "confirmed").length;
  const partial = evaluable.filter(x => x.state === "partial").length;
  const ratio = evaluable.length ? (confirmed + partial * 0.35) / evaluable.length : 0;
  const grade: SetupConfirmations["grade"] = ratio >= 0.78 && confirmed >= 4 ? "A+" : ratio >= 0.60 && confirmed >= 3 ? "A" : ratio >= 0.38 && confirmed >= 2 ? "B" : "C";
  return { version: 1, direction: dir, grade, confirmed, partial, totalEvaluable: evaluable.length, items, note: "Classement descriptif indépendant (incluant Inducement + POI et QML) : aucune incidence sur le signal, le score, les filtres ou les niveaux Origin." };
}

export function confirmationsText(result: SetupConfirmations): string {
  const state = (s: ConfirmationState) => s === "confirmed" ? "CONFIRMÉE" : s === "partial" ? "PARTIELLE" : s === "absent" ? "ABSENTE" : "NON ÉVALUABLE";
  return `CONFIRMATIONS OBSERVATION [${result.grade}] : ${result.items.map(x => `${x.label}=${state(x.state)} (${x.detail})`).join(" ; ")}. ${result.note}`;
}
