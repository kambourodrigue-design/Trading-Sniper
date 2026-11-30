import type { Candle, Dir, Pivot } from "./types";
import type { SymbolCfg } from "./config";
import { V2_MIN_SCORE } from "./config";
import { detectCRT, getAsianRange, getKillzone, sweptAsianRange } from "./ictcrt";
import { assessFundamentals } from "./fundamental-engine";
import { detectRangeSetups, rangeRegimeDiagnostic } from "./range-engine";
import { detectBreakoutRetest, detectFalseBreakout } from "./breakout-engine";
import { adjustedShadowScore, meetsShadowScoreThreshold } from "./shadow-selection";

export interface LiquiditySetup {
  dir: Dir;
  score: number;
  entry: number;
  sl: number;
  tps: [number, number, number | null];
  strategy: string;
  reasons: string[];
  passed: boolean;
  rejection: string;
}

type Bias = Dir | "NEUTRAL";

function atr(c: Candle[], period = 14): number {
  if (c.length < period + 1) return 0;
  const tr = c.map((x, i) => i === 0 ? x.h - x.l : Math.max(x.h - x.l, Math.abs(x.h - c[i - 1].c), Math.abs(x.l - c[i - 1].c)));
  let v = tr.slice(1, period + 1).reduce((a, b) => a + b, 0) / period;
  for (let i = period + 1; i < tr.length; i++) v = (v * (period - 1) + tr[i]) / period;
  return v;
}

function smaClose(c: Candle[], period: number): number {
  if (c.length < period) return NaN;
  return c.slice(-period).reduce((sum, x) => sum + x.c, 0) / period;
}

function pivots(c: Candle[], w = 2): Pivot[] {
  const out: Pivot[] = [];
  for (let i = w; i < c.length - w; i++) {
    let high = true, low = true;
    for (let j = i - w; j <= i + w; j++) {
      if (j === i) continue;
      if (c[j].h >= c[i].h) high = false;
      if (c[j].l <= c[i].l) low = false;
    }
    if (high) out.push({ i, t: c[i].t, price: c[i].h, isHigh: true });
    if (low) out.push({ i, t: c[i].t, price: c[i].l, isHigh: false });
  }
  return out.sort((a, b) => a.i - b.i);
}

function structureBias(c: Candle[]): Bias {
  const p = pivots(c, 3);
  const highs = p.filter(x => x.isHigh), lows = p.filter(x => !x.isHigh);
  if (highs.length < 2 || lows.length < 2) return "NEUTRAL";
  const up = highs[highs.length - 1].price > highs[highs.length - 2].price && lows[lows.length - 1].price > lows[lows.length - 2].price;
  const down = highs[highs.length - 1].price < highs[highs.length - 2].price && lows[lows.length - 1].price < lows[lows.length - 2].price;
  const close = c[c.length - 1].c, ma = smaClose(c, 50);
  if (up && close > ma) return "BUY";
  if (down && close < ma) return "SELL";
  return "NEUTRAL";
}

export function htfBias(h4: Candle[], d1: Candle[]): Bias {
  const a = structureBias(h4), b = structureBias(d1);
  if (a !== "NEUTRAL" && b !== "NEUTRAL") return a === b ? a : "NEUTRAL";
  return a !== "NEUTRAL" ? a : b;
}

function latestSweep(c: Candle[], p: Pivot[], a: number): { dir: Dir; level: number; wick: number; index: number } | null {
  const start = Math.max(1, c.length - 8);
  for (let k = c.length - 1; k >= start; k--) {
    const known = p.filter(x => x.i + 2 <= k && x.i < k - 1);
    const highs = known.filter(x => x.isHigh);
    const lows = known.filter(x => !x.isHigh);
    const high = highs[highs.length - 1], low = lows[lows.length - 1];
    const lowIntact = low && !c.slice(low.i + 1, k).some(x => x.l < low.price);
    const highIntact = high && !c.slice(high.i + 1, k).some(x => x.h > high.price);
    if (low && lowIntact && c[k].l < low.price - 0.04 * a && c[k].c > low.price) {
      return { dir: "BUY", level: low.price, wick: c[k].l, index: k };
    }
    if (high && highIntact && c[k].h > high.price + 0.04 * a && c[k].c < high.price) {
      return { dir: "SELL", level: high.price, wick: c[k].h, index: k };
    }
  }
  return null;
}

function mssAfterSweep(c: Candle[], p: Pivot[], sweep: { dir: Dir; index: number }): { ok: boolean; level: number | null } {
  const dir = sweep.dir;
  for (let k = c.length - 1; k > sweep.index && k >= c.length - 6; k--) {
    const known = p.filter(x => x.i + 2 <= k - 1 && x.i > sweep.index && x.i < k);
    const opposing = known.filter(x => dir === "BUY" ? x.isHigh : !x.isHigh);
    const level = opposing[opposing.length - 1];
    if (!level) continue;
    const body = Math.abs(c[k].c - c[k].o);
    const avgRange = c.slice(Math.max(0, k - 10), k).reduce((s, x) => s + (x.h - x.l), 0) / Math.max(1, Math.min(10, k));
    const broke = dir === "BUY" ? c[k].c > level.price : c[k].c < level.price;
    if (broke && body >= 0.35 * avgRange) return { ok: true, level: level.price };
  }
  return { ok: false, level: null };
}

function displacement(c: Candle[], dir: Dir, after: number, a: number): boolean {
  for (let k = c.length - 1; k >= Math.max(after + 1, c.length - 3); k--) {
    const x = c[k], range = x.h - x.l, body = Math.abs(x.c - x.o);
    if (!(range > 0) || body < 0.60 * a || body / range < 0.62) continue;
    const aligned = dir === "BUY" ? x.c > x.o && (x.h - x.c) / range <= 0.22 : x.c < x.o && (x.c - x.l) / range <= 0.22;
    if (aligned) return true;
  }
  return false;
}

function fvgRetest(c: Candle[], dir: Dir, after: number, price: number, a: number): { ok: boolean; top: number; bottom: number } | null {
  for (let i = c.length - 2; i >= Math.max(2, c.length - 14); i--) {
    if (i < after) continue;
    const bull = dir === "BUY" && c[i + 1].l > c[i - 1].h;
    const bear = dir === "SELL" && c[i + 1].h < c[i - 1].l;
    if (!bull && !bear) continue;
    const bottom = bull ? c[i - 1].h : c[i + 1].h;
    const top = bull ? c[i + 1].l : c[i - 1].l;
    if (top - bottom < 0.12 * a) continue;
    const touched = price >= bottom - 0.20 * a && price <= top + 0.20 * a;
    if (touched) return { ok: true, top, bottom };
  }
  return null;
}

function roundLevel(price: number, atrH1: number): { level: number; step: number; near: boolean } {
  // Pas adaptatif à la volatilité et à l'ordre de grandeur : même règle pour FX, métaux et crypto.
  const step = Math.max(atrH1 * 2, Math.abs(price) * 0.005);
  const level = Math.round(price / step) * step;
  return { level, step, near: Math.abs(price - level) <= Math.max(atrH1 * 0.20, step * 0.12) };
}

function fmt(n: number, price: number): string {
  const digits = Math.abs(price) >= 1000 ? 2 : Math.abs(price) >= 10 ? 3 : 5;
  return n.toFixed(digits);
}

/**
 * Stratégie indépendante de continuation : tendance HTF, pullback vers SMA20
 * puis bougie de reprise M15. Elle ne requiert ni sweep ni FVG.
 * Les filtres communs (news, score, RR et position unique) restent appliqués.
 */
export function detectTrendContinuation(
  cfg: SymbolCfg, m15: Candle[], h1: Candle[], h4: Candle[], d1: Candle[], now: number,
  context: { newsBlocked: boolean; marketOpen: boolean }
): LiquiditySetup | null {
  const price = m15[m15.length - 1]?.c ?? h1[h1.length - 1]?.c ?? 0;
  const strategy = "Trend Continuation + SMA20 Pullback + M15 Reclaim";
  let score = 0;
  let direction: Dir = "BUY";
  const reasons: string[] = [];
  const fail = (reason: string): LiquiditySetup => ({
    dir: direction, score, entry: price, sl: 0, tps: [0, 0, 0], strategy,
    reasons: [...reasons, `Continuation non validée : ${reason}`], passed: false, rejection: reason
  });
  if (m15.length < 55 || h1.length < 60 || h4.length < 60 || d1.length < 60) return fail("historique insuffisant pour M15/H1/H4/D1");
  const last = m15[m15.length - 1];
  const a15 = atr(m15);
  if (!(a15 > 0) || !(price > 0)) return fail("ATR M15 ou prix invalide");
  const bias = htfBias(h4, d1);
  if (bias === "NEUTRAL") return fail("biais H4/D1 neutre ou contradictoire");
  const dir: Dir = bias;
  direction = dir;
  score = 20;
  reasons.push(`Biais HTF H4/D1 aligné ${dir} (+20)`);
  const ma20 = smaClose(m15, 20), ma50 = smaClose(m15, 50);
  if (!Number.isFinite(ma20) || !Number.isFinite(ma50)) return fail("moyennes SMA20/SMA50 indisponibles");
  const trendAligned = dir === "BUY" ? ma20 > ma50 && price > ma50 : ma20 < ma50 && price < ma50;
  if (!trendAligned) return fail("tendance M15 non alignée avec le biais H4/D1 et les SMA20/SMA50");
  score += 20;
  reasons.push("Tendance M15 alignée SMA20/SMA50 (+20)");

  const recent = m15.slice(-7, -1);
  const pullback = dir === "BUY"
    ? recent.some(x => x.l <= ma20 + 0.25 * a15 && x.l >= ma50 - 0.35 * a15) && last.c > ma20
    : recent.some(x => x.h >= ma20 - 0.25 * a15 && x.h <= ma50 + 0.35 * a15) && last.c < ma20;
  if (!pullback) return fail("pullback M15 vers SMA20 non confirmé");
  score += 20;
  reasons.push("Pullback contrôlé vers SMA20 puis reprise (+20)");

  const candleRange = last.h - last.l;
  const body = Math.abs(last.c - last.o);
  const confirmation = candleRange > 0 && body >= 0.35 * a15 && body / candleRange >= 0.55 &&
    (dir === "BUY" ? last.c > last.o && (last.h - last.c) / candleRange <= 0.30
      : last.c < last.o && (last.c - last.l) / candleRange <= 0.30);
  if (!confirmation) return fail("bougie de reprise M15 non confirmée");
  score += 15;
  reasons.push(`Bougie de confirmation directionnelle (${(body / a15).toFixed(2)} ATR ; +15)`);

  if (dir === "BUY" ? price > ma20 && ma20 > ma50 : price < ma20 && ma20 < ma50) {
    score += 10;
    reasons.push("Prix et moyennes en empilement directionnel (+10)");
  }
  const kz = getKillzone(now);
  if (kz.active) { score += 5; reasons.push(`Kill Zone ${kz.name} : bonus contextuel (+5)`); }
  if (!context.newsBlocked) { score += 5; reasons.push("Aucune fenêtre de news bloquante (+5)"); }
  if (context.marketOpen) { score += 5; reasons.push("Marché ouvert (+5)"); }

  const swing = m15.slice(-7, -1);
  const extreme = dir === "BUY" ? Math.min(...swing.map(x => x.l)) : Math.max(...swing.map(x => x.h));
  const buffer = Math.max(0.20 * a15, 0.04 * atr(h1));
  const rawSl = dir === "BUY" ? extreme - buffer : extreme + buffer;
  const risk = Math.abs(price - rawSl);
  const riskAtr = risk / a15;
  if (!(risk > 0) || riskAtr < 0.40 || riskAtr > 2.50 || !Number.isFinite(riskAtr))
    return fail(`distance SL invalide (${Number.isFinite(riskAtr) ? riskAtr.toFixed(2) : "non calculable"} ATR M15)`);

  const p15 = pivots(m15, 2);
  const obstacles = [...p15, ...pivots(h1, 3)].filter(p => dir === "BUY" ? p.isHigh && p.price > price : !p.isHigh && p.price < price).map(p => p.price);
  const nearest = obstacles.length ? (dir === "BUY" ? Math.min(...obstacles) : Math.max(...obstacles)) : null;
  const roomR = nearest === null ? Infinity : Math.abs(nearest - price) / risk;
  if (roomR >= 5.5) reasons.push(nearest === null ? "Aucun obstacle structurel proche" : `Espace libre jusqu'à ${nearest.toFixed(5)} (${roomR.toFixed(1)}R)`);
  else reasons.push(`Obstacle structurel trop proche pour TP2 (${roomR.toFixed(1)}R)`);
  reasons.push(`SL structurel derrière le swing M15 ; buffer ${buffer.toFixed(5)} ; risque ${riskAtr.toFixed(2)} ATR`);

  const round = (v:number) => Number(v.toFixed(Math.abs(price) >= 1000 ? 2 : Math.abs(price) >= 10 ? 3 : 5));
  const sg = dir === "BUY" ? 1 : -1;
  const tps: [number, number, number | null] = [round(price + sg * risk * 2), round(price + sg * risk * 5), (roomR >= 30.8 ? round(price + sg * risk * 30) : roomR >= 8.8 ? round(price + sg * risk * 8) : null)];
  // Le score minimal est vérifié après ajustement fondamental dans le moteur Shadow.
  const passed = roomR >= 5.5 && !context.newsBlocked && context.marketOpen;
  const rejection = [roomR < 5.5 ? `espace libre insuffisant pour TP2 ≥ 5R (${roomR.toFixed(1)}R)` : "", context.newsBlocked ? "fenêtre de news bloquante" : "", !context.marketOpen ? "marché fermé" : ""].filter(Boolean).join(" ; ");
  return { dir, score: Math.min(100, score), entry: price, sl: round(rawSl), tps, strategy, reasons, passed, rejection: rejection || "Continuation validée." };
}

/**
 * Candle Range Theory indépendante : sweep d'une bougie de référence puis clôture
 * de réintégration. Le setup est soumis aux mêmes exigences de risque, d'espace et
 * de contexte que les autres familles ; CRT n'est jamais un simple signal de mèche.
 */
function detectCRTSetup(
  m15: Candle[], h1: Candle[], h4: Candle[], d1: Candle[], now: number,
  context: { newsBlocked: boolean; marketOpen: boolean }
): LiquiditySetup | null {
  if (m15.length < 25 || h1.length < 20) return null;
  const price = m15[m15.length - 1].c;
  const a15 = atr(m15);
  const crt = detectCRT(m15, 8, 3);
  if (!crt || !(a15 > 0) || !(price > 0)) return null;
  const dir = crt.dir;
  const bias = htfBias(h4, d1);
  const reasons = [`CRT confirmé : sweep puis réintégration de la bougie de référence (${crt.barsAgo} bougie(s) avant la clôture actuelle)`,
    `Range de référence ${fmt(crt.low, price)}–${fmt(crt.high, price)} ; extrême balayé ${fmt(crt.sweepExtreme, price)}`];
  let score = 35;
  if (bias === dir) { score += 15; reasons.push(`Biais H4/D1 aligné ${dir} (+15)`); }
  else if (bias === "NEUTRAL") { score += 7; reasons.push("Biais H4/D1 neutre : CRT évalué comme retournement (+7)"); }
  else reasons.push(`Biais H4/D1 opposé (${bias})`);

  const last = m15[m15.length - 1];
  const candleRange = last.h - last.l;
  const body = Math.abs(last.c - last.o);
  const reclaim = candleRange > 0 && body >= 0.20 * a15 &&
    (dir === "BUY" ? last.c > last.o : last.c < last.o);
  if (reclaim) { score += 10; reasons.push("Clôture M15 de réintégration confirmée (+10)"); }
  const kz = getKillzone(now);
  if (kz.active) { score += 5; reasons.push(`Kill Zone ${kz.name} (+5)`); }
  if (!context.newsBlocked) { score += 5; reasons.push("Aucune fenêtre de news bloquante (+5)"); }
  if (context.marketOpen) { score += 5; reasons.push("Marché ouvert (+5)"); }

  const buffer = Math.max(0.25 * a15, 0.05 * atr(h1));
  const sl = dir === "BUY" ? crt.sweepExtreme - buffer : crt.sweepExtreme + buffer;
  const risk = Math.abs(price - sl);
  const riskAtr = risk / a15;
  if (!(risk > 0) || riskAtr < 0.40 || riskAtr > 2.50 || !Number.isFinite(riskAtr)) {
    return { dir, score, entry: price, sl, tps: [0, 0, 0], strategy: "ICT CRT Sweep + Reclaim", reasons,
      passed: false, rejection: `CRT : distance SL invalide (${Number.isFinite(riskAtr) ? riskAtr.toFixed(2) : "non calculable"} ATR M15)` };
  }
  const obstacles = [...pivots(m15, 2), ...pivots(h1, 3)].filter(p => dir === "BUY" ? p.isHigh && p.price > price : !p.isHigh && p.price < price).map(p => p.price);
  const nearest = obstacles.length ? (dir === "BUY" ? Math.min(...obstacles) : Math.max(...obstacles)) : null;
  const roomR = nearest === null ? Infinity : Math.abs(nearest - price) / risk;
  if (roomR >= 5.5) reasons.push(`Espace structurel disponible ${roomR === Infinity ? "sans obstacle proche" : `${roomR.toFixed(1)}R`} (+5)`);
  else reasons.push(`Obstacle structurel trop proche : ${roomR.toFixed(1)}R`);
  if (roomR >= 5.5) score += 5;
  const sg = dir === "BUY" ? 1 : -1;
  const round = (v: number) => Number(v.toFixed(Math.abs(price) >= 1000 ? 2 : Math.abs(price) >= 10 ? 3 : 5));
  const tps: [number, number, number | null] = [round(price + sg * risk * 2), round(price + sg * risk * 5), (roomR >= 30.8 ? round(price + sg * risk * 30) : roomR >= 8.8 ? round(price + sg * risk * 8) : null)];
  const gates = [roomR >= 5.5, !context.newsBlocked, context.marketOpen, bias !== (dir === "BUY" ? "SELL" : "BUY"), reclaim];
  const rejection = [roomR < 5.5 ? `espace insuffisant pour TP2 ≥ 5R (${roomR.toFixed(1)}R)` : "",
    context.newsBlocked ? "news bloquante" : "", !context.marketOpen ? "marché fermé" : "", bias === (dir === "BUY" ? "SELL" : "BUY") ? "biais HTF opposé" : "", !reclaim ? "réintégration M15 non confirmée" : ""].filter(Boolean).join(" ; ");
  reasons.push(`SL derrière l'extrême CRT avec buffer ${buffer.toFixed(5)} ; risque ${riskAtr.toFixed(2)} ATR M15`);
  return { dir, score: Math.min(100, score), entry: price, sl: round(sl), tps, strategy: "ICT CRT Sweep + Reclaim", reasons,
    passed: gates.every(Boolean), rejection: rejection || "CRT validé : sweep, réintégration et espace structurel conformes." };
}

export function detectLiquiditySetup(
  cfg: SymbolCfg,
  m15: Candle[],
  h1: Candle[],
  h4: Candle[],
  d1: Candle[],
  now: number,
  context: { newsBlocked: boolean; marketOpen: boolean; hasOpen: boolean; macroText?: string }
): LiquiditySetup {
  const price = m15[m15.length - 1]?.c ?? h1[h1.length - 1]?.c ?? 0;
  const fail = (dir: Dir, score: number, reasons: string[], rejection: string): LiquiditySetup => ({
    dir, score, entry: price, sl: 0, tps: [0, 0, 0], strategy: "V2 Liquidity Intelligence",
    reasons, passed: false, rejection
  });
  if (m15.length < 50 || h1.length < 60 || h4.length < 60 || d1.length < 60) {
    return fail("BUY", 0, [], "Historique insuffisant (M15/H1/H4/D1).");
  }
  const a15 = atr(m15), aH1 = atr(h1);
  if (!(a15 > 0) || !(aH1 > 0) || !(price > 0)) return fail("BUY", 0, [], "ATR ou prix invalide.");

  // Chaque famille est évaluée indépendamment. Les rejets de Range et Continuation
  // sont conservés, même lorsqu'aucun candidat n'est validé, pour éviter un faux
  // diagnostic global « sweep absent » qui masquerait les autres filtres.
  const rangeSetups = detectRangeSetups(cfg, m15, h1, now, context);
  const independentCandidates: LiquiditySetup[] = [];
  const independentDiagnostics: string[] = [];
  const rangeNames = new Set<string>();
  for (const candidate of rangeSetups) {
    rangeNames.add(candidate.strategy);
    if (candidate.passed) {
      independentCandidates.push(candidate);
      independentDiagnostics.push(`EVAL[${candidate.strategy}] : candidat technique valide (score ${candidate.score}/100).`);
    } else independentDiagnostics.push(`EVAL[${candidate.strategy}] : rejet — ${candidate.rejection}`);
  }
  if (!rangeNames.has("Range Boundary Rejection")) independentDiagnostics.push(`EVAL[Range Boundary Rejection] : Range : non déclenché — ${rangeRegimeDiagnostic(h1)}`);
  if (!rangeNames.has("Range Breakout + Retest")) independentDiagnostics.push(`EVAL[Range Breakout + Retest] : variante Range non déclenchée — ${rangeRegimeDiagnostic(h1)}`);
  if (!rangeNames.has("Range Fakeout + Sweep + Reclaim")) independentDiagnostics.push(`EVAL[Range False Breakout] : variante Range non déclenchée — ${rangeRegimeDiagnostic(h1)}`);
  // Deux moteurs autonomes : aucun ne dépend de la qualification préalable d'un range.
  const breakout = detectBreakoutRetest(cfg, m15, h1, now, context);
  if (breakout) {
    if (breakout.passed) independentCandidates.push(breakout);
    else independentDiagnostics.push(`EVAL[Breakout + Retest indépendant] : rejet — ${breakout.rejection}`);
  } else independentDiagnostics.push("EVAL[Breakout + Retest indépendant] : aucune cassure d'un swing H1 suivie d'un retest et d'une confirmation M15.");
  const falseBreakout = detectFalseBreakout(cfg, m15, h1, now, context);
  if (falseBreakout) {
    if (falseBreakout.passed) independentCandidates.push(falseBreakout);
    else independentDiagnostics.push(`EVAL[False Breakout indépendant] : rejet — ${falseBreakout.rejection}`);
  } else independentDiagnostics.push("EVAL[False Breakout indépendant] : aucun sweep d'extrême H1 suivi d'une réintégration M15 confirmée.");

  // Continuation de tendance sans obligation de sweep/MSS/FVG.
  const continuation = detectTrendContinuation(cfg, m15, h1, h4, d1, now, context);
  if (continuation?.passed) {
    independentCandidates.push(continuation);
    independentDiagnostics.push(`EVAL[Trend Continuation] : candidat technique valide (score ${continuation.score}/100).`);
  } else if (continuation) independentDiagnostics.push(`EVAL[Trend Continuation] : Continuation : rejet — ${continuation.rejection}`);

  // CRT est une famille autonome : elle peut fournir un candidat sans exiger le
  // sweep de pivot/MSS propre à la famille ICT Liquidity Sweep.
  const crtSetup = detectCRTSetup(m15, h1, h4, d1, now, context);
  if (crtSetup?.passed) {
    independentCandidates.push(crtSetup);
    independentDiagnostics.push(`EVAL[ICT CRT] : candidat technique valide (score ${crtSetup.score}/100).`);
  } else if (crtSetup) independentDiagnostics.push(`EVAL[ICT CRT] : rejet — ${crtSetup.rejection}`);
  else independentDiagnostics.push("EVAL[ICT CRT] : aucun sweep/réintégration CRT valide détecté.");

  const bias = htfBias(h4, d1);
  const p15 = pivots(m15, 2);
  const sweep = latestSweep(m15, p15, a15);
  const rankCandidates = (items: LiquiditySetup[]) => items
    .map(candidate => {
      const fundamental = context.macroText ? assessFundamentals(cfg.symbol, candidate.dir, context.macroText) : null;
      const risk = Math.abs(candidate.entry - candidate.sl);
      const rr = candidate.tps.map(tp => tp == null || !(risk > 0) ? null :
        (candidate.dir === "BUY" ? tp - candidate.entry : candidate.entry - tp) / risk);
      const rrValid = rr[0] !== null && rr[0] >= 2 && rr[1] !== null && rr[1] >= 5 &&
        (rr[2] === null || rr[2] >= 8);
      return { candidate, fundamental, finalScore: adjustedShadowScore(candidate.score, fundamental?.adjustment ?? 0), rrValid };
    })
    .filter(x => {
      if (!x.rrValid) independentDiagnostics.push(`EVAL[${x.candidate.strategy}] : rejet commun — TP1/TP2 ne respectent pas 2R/5R après arrondi.`);
      if (x.fundamental?.veto) independentDiagnostics.push(`EVAL[${x.candidate.strategy}] : veto macro — ${x.fundamental.summary}`);
      if (x.finalScore < V2_MIN_SCORE) independentDiagnostics.push(`EVAL[${x.candidate.strategy}] : score final ${x.finalScore}/100 inférieur au seuil ${V2_MIN_SCORE}/100 après ajustement macro (score technique ${x.candidate.score}/100 ; ajustement ${x.fundamental?.adjustment ?? 0}).`);
      return x.candidate.passed && x.rrValid && !x.fundamental?.veto && meetsShadowScoreThreshold(x.finalScore, V2_MIN_SCORE);
    })
    .sort((a, b) => b.finalScore - a.finalScore || b.candidate.score - a.candidate.score)
    .map(x => x.candidate);
  if (!sweep) {
    if (independentCandidates.length) {
      const rankedIndependent = rankCandidates(independentCandidates);
      if (rankedIndependent.length) {
        rankedIndependent[0].reasons.push(...independentDiagnostics.slice(0, 8));
        return rankedIndependent[0];
      }
      independentDiagnostics.push("Candidats Range/Continuation/CRT détectés, mais aucun ne passe les filtres macro, score final et RR minimum.");
    }
    const bestScore = Math.max(...rangeSetups.map(x => x.score), continuation?.score ?? 0, crtSetup?.score ?? 0);
    independentDiagnostics.push("EVAL[ICT Sweep / Liquidity] : ICT Sweep : aucun sweep récent confirmé.");
    return fail(bias === "SELL" ? "SELL" : "BUY", bestScore, independentDiagnostics, independentDiagnostics.join(" ; ").slice(0, 1800));
  }
  const dir = sweep.dir;
  const reasons: string[] = [];
  let score = 0;

  if (bias === dir) { score += 15; reasons.push(`Biais H4/D1 aligné ${dir}`); }
  else if (bias === "NEUTRAL") { score += 7; reasons.push("Biais HTF neutre : setup de retournement surveillé"); }
  else reasons.push(`Biais HTF opposé (${bias})`);

  score += 20;
  reasons.push(`Sweep ${dir === "BUY" ? "SSL / creux" : "BSL / sommets"} à ${fmt(sweep.level, price)} ; mèche ${fmt(sweep.wick, price)} et clôture de réintégration`);

  const mss = mssAfterSweep(m15, p15, sweep);
  if (mss.ok) { score += 15; reasons.push(`MSS confirmé après le sweep au niveau ${fmt(mss.level!, price)}`); }
  const disp = displacement(m15, dir, sweep.index, a15);
  if (disp) { score += 15; reasons.push("Displacement M15 : corps impulsif et clôture proche de l'extrême"); }

  const fvg = fvgRetest(m15, dir, sweep.index, price, a15);
  if (fvg) { score += 15; reasons.push(`Retour dans FVG ${dir} ${fmt(fvg.bottom, price)}–${fmt(fvg.top, price)}`); }

  const range = h1.slice(-48);
  const hi = Math.max(...range.map(x => x.h)), lo = Math.min(...range.map(x => x.l));
  const pos = hi > lo ? (price - lo) / (hi - lo) : 0.5;
  const pdOk = dir === "BUY" ? pos <= 0.5 : pos >= 0.5;
  if (pdOk) { score += 5; reasons.push(`${dir === "BUY" ? "Discount" : "Premium"} du dealing range H1 (${Math.round(pos * 100)} %)`); }

  const kz = getKillzone(now);
  // Bonus contextuel uniquement : hors Kill Zone, aucun point n'est retiré et aucun setup n'est bloqué.
  if (kz.active) { score += 5; reasons.push(`Contexte temporel favorable : Kill Zone ${kz.name}`); }
  const asia = getAsianRange(m15, now);
  if (sweptAsianRange(m15.slice(0, sweep.index + 1), asia, dir)) {
    score += 5;
    reasons.push(`Balayage de la liquidité asiatique (${dir === "BUY" ? "SSL / bas" : "BSL / haut"}) puis réintégration`);
  } else if (asia) {
    reasons.push(`Repères de session asiatique suivis : H ${fmt(asia.high, price)} / B ${fmt(asia.low, price)} (sans confirmation de sweep)`);
  }

  const rn = roundLevel(price, aH1);
  if (rn.near) { score += 5; reasons.push(`Confluence chiffre psychologique ${fmt(rn.level, price)} (pas ${fmt(rn.step, price)})`); }

  // SL derrière l'extrême du sweep avec une marge qui tient compte de M15 et H1.
  // Un SL ICT invalide ne doit JAMAIS interrompre l'évaluation des familles
  // indépendantes Range et Continuation déjà calculées au-dessus.
  const sweepBuffer = Math.max(0.25 * a15, 0.05 * aH1);
  const sl = dir === "BUY" ? sweep.wick - sweepBuffer : sweep.wick + sweepBuffer;
  const risk = Math.abs(price - sl);
  const riskAtr = risk / a15;
  let liquidityCandidate: LiquiditySetup | null = null;

  if (!(risk > 0) || riskAtr < 0.40 || riskAtr > 2.50 || !Number.isFinite(riskAtr)) {
    independentDiagnostics.push(`EVAL[ICT Sweep / Liquidity] : rejet — distance SL invalide (${Number.isFinite(riskAtr) ? riskAtr.toFixed(2) : "non calculable"} ATR M15)`);
  } else {
    reasons.push(`SL derrière le sweep avec marge ${sweepBuffer.toFixed(5)} ; risque ${riskAtr.toFixed(2)} ATR M15`);
    const sg = dir === "BUY" ? 1 : -1;
    const obstacles: number[] = [];
    for (const p of [...p15, ...pivots(h1, 3)]) {
      if (dir === "BUY" ? p.isHigh && p.price > price : !p.isHigh && p.price < price) obstacles.push(p.price);
    }
    const nearest = obstacles.length ? (dir === "BUY" ? Math.min(...obstacles) : Math.max(...obstacles)) : null;
    const roomR = nearest === null ? Infinity : Math.abs(nearest - price) / risk;
    if (roomR >= 2) { score += 5; reasons.push(nearest === null ? "Aucun obstacle structurel proche" : `Espace libre jusqu'à ${fmt(nearest, price)} (${roomR.toFixed(1)}R)`); }
    else reasons.push(`Liquidité opposée trop proche (${roomR.toFixed(1)}R)`);

    // Le sweep reste une famille de setup : TP1/TP2 requis, TP3 facultatif.
    const gates = [
      { ok: mss.ok, label: "MSS après sweep" },
      { ok: disp || !!fvg, label: "Displacement M15 ou FVG retest" },
      { ok: riskAtr >= 0.40 && riskAtr <= 2.50, label: "SL/risque" },
      { ok: roomR >= 5.5, label: "espace libre suffisant pour TP2 ≥ 5R" },
      { ok: !context.newsBlocked, label: "actualité" },
      { ok: context.marketOpen, label: "marché ouvert" },
      { ok: bias !== (dir === "BUY" ? "SELL" : "BUY"), label: "biais HTF non contradictoire" },
    ];
    if (context.newsBlocked) reasons.push("Entrée suspendue : fenêtre de news à fort impact.");
    if (!context.marketOpen) reasons.push("Marché fermé.");
    const rejection = gates.filter(g => !g.ok).map(g => g.label).join(", ");
    const round = (v:number) => Number(v.toFixed(Math.abs(price) >= 1000 ? 2 : Math.abs(price) >= 10 ? 3 : 5));
    const tps: [number, number, number | null] = [round(price + sg * risk * 2), round(price + sg * risk * 5), (roomR >= 30.8 ? round(price + sg * risk * 30) : roomR >= 8.8 ? round(price + sg * risk * 8) : null)];
    liquidityCandidate = {
      dir, score: Math.min(100, score), entry: price, sl: round(sl), tps,
      strategy: "Liquidity Sweep + MSS + confirmation displacement/FVG",
      reasons, passed: gates.every(g => g.ok), rejection: rejection || "Setup V2 validé."
    };
    if (liquidityCandidate.passed) independentDiagnostics.push(`EVAL[ICT Sweep / Liquidity] : candidat technique valide (score ${liquidityCandidate.score}/100).`);
  }

  const candidates = [...independentCandidates, ...(liquidityCandidate?.passed ? [liquidityCandidate] : [])];
  if (candidates.length) {
    const ranked = rankCandidates(candidates);
    if (ranked.length) {
      ranked[0].reasons.push(...independentDiagnostics.slice(0, 8));
      return ranked[0];
    }
    independentDiagnostics.push("Candidats techniques détectés mais aucun ne respecte simultanément le score final, le filtre macro et TP1 ≥ 2R / TP2 ≥ 5R.");
  }

  const ictDiagnostic = liquidityCandidate?.rejection ? `EVAL[ICT Sweep / Liquidity] : ${liquidityCandidate.rejection}` : independentDiagnostics.find(x => x.startsWith("EVAL[ICT Sweep / Liquidity]")) || "EVAL[ICT Sweep / Liquidity] : setup non validé";
  const allDiagnostics = [...independentDiagnostics.filter(x => !x.startsWith("EVAL[ICT Sweep / Liquidity]")), ictDiagnostic];
  if (liquidityCandidate) {
    liquidityCandidate.reasons.push(...independentDiagnostics);
    liquidityCandidate.rejection = allDiagnostics.join(" ; ").slice(0, 1800);
    return liquidityCandidate;
  }
  const bestScore = Math.max(...rangeSetups.map(x => x.score), continuation?.score ?? 0, crtSetup?.score ?? 0, score);
  return fail(dir, bestScore, [...reasons, ...independentDiagnostics], allDiagnostics.join(" ; ").slice(0, 1800));
}
