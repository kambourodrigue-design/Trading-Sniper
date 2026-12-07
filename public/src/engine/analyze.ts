import { Candle, Dir, Evaluation, Gate, PatternInfo, Pivot, Structure, Sweep, WyckoffInfo, Zone } from "./types";
import { atr, lastOf, rsi, sma } from "./indicators";
import { findPivots, marketStructure } from "./structure";
import { detectFVG, detectOB, detectSweeps, detectPoolSweeps, equalLevels, premiumDiscount } from "./smc";
import { detectSD } from "./zones";
import { detectBreakerBlocks, detectCRT, getKillzone, CRTSetup, KillzoneInfo } from "./ictcrt";
import { detectWyckoff } from "./wyckoff";
import { detectPatterns } from "./patterns";
import { CFG, Profile } from "./config";
import { normalizeUstechLevels } from "./ustech-levels";

export interface TfStat { close: number; sma50: number; smaSlow: number; slowPeriod: 100 | 200; trend: "up" | "down" | "mixed"; rsi: number; atr: number }
export interface Analysis {
  symbol: string; price: number; atr: number; time: number;
  m15: { available: boolean; close: number | null; structure: Structure; displacement: { dir: Dir | null; strength: number; barsAgo: number } | null; crt: CRTSetup | null; zones: Zone[] };
  h1: TfStat; h4: TfStat; d1: TfStat;
  structure: Structure; zones: Zone[]; htfZones: Zone[]; sweeps: Sweep[]; wyckoff: WyckoffInfo; patterns: PatternInfo[];
  pd: { hi: number; lo: number; eq: number; pos: number }; eq: { highs: number[]; lows: number[] };
  crt: CRTSetup | null; killzone: KillzoneInfo;
  pivotsH4: Pivot[]; rejection: Dir | null; lastCandles: Candle[]; confirmationCandles: Candle[];
}
export interface EvalCtx { newsBlock: string | null; marketOpen: boolean; hasOpen: boolean; p: Profile; inter?: number } // inter : biais intermarchés (−1 … +1, > 0 = favorable à une hausse de l'actif)

export function tfStat(c: Candle[], slowPeriod: 100 | 200): TfStat {
  const cl = c.map((x) => x.c);
  const close = lastOf(cl), s50 = lastOf(sma(cl, 50)), slow = lastOf(sma(cl, slowPeriod));
  const trend = close > s50 && s50 > slow ? "up" : close < s50 && s50 < slow ? "down" : "mixed";
  return { close, sma50: s50, smaSlow: slow, slowPeriod, trend, rsi: lastOf(rsi(cl)), atr: lastOf(atr(c)) };
}

function rejectionCandle(c: Candle[]): Dir | null {
  for (const k of [1, 2]) {
    const x = c[c.length - k], p = c[c.length - k - 1];
    if (!x || !p) continue;
    const body = Math.abs(x.c - x.o) || 1e-9, range = x.h - x.l;
    if (range <= 0) continue;
    const lw = Math.min(x.o, x.c) - x.l, uw = x.h - Math.max(x.o, x.c);
    if ((lw >= 1.5 * body && lw >= 0.5 * range && x.c >= x.o) || (x.c > x.o && p.c < p.o && x.c > p.o && x.o <= p.c)) return "BUY";
    if ((uw >= 1.5 * body && uw >= 0.5 * range && x.c <= x.o) || (x.c < x.o && p.c > p.o && x.c < p.o && x.o >= p.c)) return "SELL";
  }
  return null;
}

export function buildAnalysis(symbol: string, h1: Candle[], h4: Candle[], d1: Candle[], now = lastOf(h1).t, m15: Candle[] = []): Analysis {
  if (h1.length < 105 || h4.length < 105 || d1.length < 205) throw new Error(`Pas assez de bougies (H1 ${h1.length}/105 pour MM100, H4 ${h4.length}/105 pour MM100, D1 ${d1.length}/205 pour MM200)`);
  const m15Available = m15.length >= 40;
  const a15 = atr(m15), a1 = atr(h1), a4 = atr(h4);
  const piv15 = m15Available ? findPivots(m15, 2) : [];
  const m15Structure = m15Available ? marketStructure(m15, piv15, 2, 8) : { trend: "range" as const, event: null };
  let displacement: Analysis["m15"]["displacement"] = null;
  for (let k = m15.length - 1; m15Available && k >= Math.max(0, m15.length - 3); k--) {
    const av = a15[k], bar = m15[k], range = bar.h - bar.l, body = Math.abs(bar.c - bar.o);
    if (!(av > 0) || !(range > 0)) continue;
    const dir: Dir = bar.c > bar.o ? "BUY" : "SELL";
    const closeLocation = dir === "BUY" ? (bar.h - bar.c) / range : (bar.c - bar.l) / range;
    const strength = (range / av) * (body / range);
    if (range >= 0.8 * av && body >= 0.55 * range && closeLocation <= 0.25) {
      displacement = { dir, strength, barsAgo: m15.length - 1 - k }; break;
    }
  }
  const piv1 = findPivots(h1, 3), piv4 = findPivots(h4, 3);
  const A = lastOf(a1);
  return {
    symbol, price: lastOf(h1).c, atr: A, time: lastOf(h1).t,
    m15: { available: m15Available, close: m15Available ? m15[m15.length - 1].c : null, structure: m15Structure, displacement, crt: m15Available ? detectCRT(m15, 8, 3) : null, zones: m15Available ? [...detectOB(m15, a15, "M15", 48), ...detectFVG(m15, a15, "M15", 48)] : [] },
    h1: tfStat(h1, 100), h4: tfStat(h4, 100), d1: tfStat(d1, 200),
    structure: marketStructure(h1, piv1, 3, 12),
    zones: [...detectOB(h1, a1, "H1"), ...detectFVG(h1, a1, "H1"), ...detectSD(h1, a1, "H1"), ...detectBreakerBlocks(h1, a1, "H1")],
    htfZones: [...detectOB(h4, a4, "H4"), ...detectSD(h4, a4, "H4"), ...detectBreakerBlocks(h4, a4, "H4")],
    sweeps: [...detectSweeps(h1, a1, piv1, 10, 3), ...detectPoolSweeps(h1, a1, piv1, 10)].sort((x, y) => x.barsAgo - y.barsAgo),
    wyckoff: detectWyckoff(h1, a1),
    patterns: detectPatterns(h1, a1, piv1),
    pd: premiumDiscount(h1, 60), eq: equalLevels(piv1, A), crt: detectCRT(h1), killzone: getKillzone(now),
    pivotsH4: piv4, rejection: rejectionCandle(h1), lastCandles: h1.slice(-12), confirmationCandles: h1.slice(-40),
  };
}

export const roundP = (x: number, ref: number) => Number(x.toFixed(ref >= 10 ? (ref >= 1000 ? 2 : 3) : 5));

/** Choisit l'invalidation structurelle valide la plus proche du prix, puis ajoute un buffer ATR.
 * Les zones du mauvais côté du prix sont ignorées ; le sweep n'élargit le stop que s'il est cohérent.
 */
export function structuralStop(price: number, atrNow: number, dir: Dir, zones: Zone[], sweep: Sweep | undefined, crtSweepExtreme?: number | null) {
  const buy = dir === "BUY";
  const levels = zones
    .filter((z) => z.dir === dir)
    .map((z) => buy ? z.bottom : z.top)
    .filter((level) => Number.isFinite(level) && (buy ? level < price : level > price));
  const nearest = levels.length ? (buy ? Math.max(...levels) : Math.min(...levels)) : (buy ? price - 1.2 * atrNow : price + 1.2 * atrNow);
  const validSweep = sweep && (buy ? sweep.wick < price : sweep.wick > price) ? sweep.wick : null;
  const validCrtExtreme = Number.isFinite(crtSweepExtreme) && (buy ? Number(crtSweepExtreme) < price : Number(crtSweepExtreme) > price) ? Number(crtSweepExtreme) : null;
  const invalidations = [nearest, validSweep, validCrtExtreme].filter((x): x is number => x !== null);
  const invalidation = buy ? Math.min(...invalidations) : Math.max(...invalidations);
  const sl = buy ? invalidation - 0.25 * atrNow : invalidation + 0.25 * atrNow;
  return { sl, riskAtr: Math.abs(price - sl) / atrNow, reference: invalidation };
}

// Évalue un sens (BUY/SELL) : conditions obligatoires (gates) + score de confluence.
export function evaluate(an: Analysis, dir: Dir, ctx: EvalCtx): Evaluation {
  const crtM15Candidate = an.m15.crt?.dir === dir ? an.m15.crt : null;
  const crtM15Confirmed = !!crtM15Candidate && an.m15.close !== null && (dir === "BUY"
    ? an.m15.close > crtM15Candidate.midpoint && an.m15.close < crtM15Candidate.high
    : an.m15.close < crtM15Candidate.midpoint && an.m15.close > crtM15Candidate.low);
  const buy = dir === "BUY", sg = buy ? 1 : -1, A = an.atr, P = crtM15Confirmed ? an.m15.close! : an.price;
  const upT = buy ? "up" : "down", oppT = buy ? "down" : "up";
  const reasons: string[] = [], tags = new Set<string>(["MM50/MM100 H1-H4 + MM200 D1"]), gates: Gate[] = [];
  let score = 0;
  const gate = (name: string, ok: boolean, detail: string) => gates.push({ name, ok, detail });
  const dirFr = buy ? "haussier" : "baissier";

  // 1. Tendance multi-timeframe : MM50/MM100 sur H1-H4 ; MM50/MM200 sur D1
  const part = (s: { close: number; smaSlow: number }) => (buy ? s.close > s.smaSlow : s.close < s.smaSlow);
  const h4Full = an.h4.trend === upT, d1Full = an.d1.trend === upT;
  score += h4Full ? 12 : part(an.h4) ? 4 : 0;
  score += d1Full ? 8 : part(an.d1) ? 3 : 0;
  if (h4Full) reasons.push(`H4 ${dirFr} (prix ${buy ? ">" : "<"} MM50 ${buy ? ">" : "<"} MM${an.h4.slowPeriod})`);
  if (d1Full) reasons.push(`D1 ${dirFr} (MM50/MM200 alignées)`);
  if (an.h1.trend === upT) { score += 8; reasons.push(`H1 aligné sur les MM50/100`); }
  else if (part(an.h1)) score += 3;
  if (Math.abs(P - an.h1.sma50) <= A) { score += 2; reasons.push("pullback sur la MM50 H1"); }

  // 2. Structure de marché
  const ev = an.structure.event, evAligned = !!ev && ev.dir === dir;
  if (an.structure.trend === upT) score += 6;
  if (evAligned) { score += 8; tags.add("SMC"); reasons.push(`${ev!.type} ${dirFr} il y a ${ev!.barsAgo} bougies (niveau ${roundP(ev!.level, P)})`); }
  // H4 aligné, ou D1 aligné avec H4 neutre (profils équilibré/actif) ou avec H4 neutre + cassure H1 alignée (profil strict)
  const htfOk = (h4Full || (d1Full && an.h4.trend === "mixed" && (evAligned || ctx.p.htfD1Only))) && an.d1.trend !== oppT;
  gate("Tendance HTF", htfOk, `H4 ${an.h4.trend}, D1 ${an.d1.trend} (requis : H4 ${upT}, ou D1 ${upT} avec H4 neutre${ctx.p.htfD1Only ? "" : " + cassure H1 alignée"})`);

  // 3. Zones d'intérêt (POI) à proximité du prix
  const tol = ctx.p.poiTolAtr * A;
  // Zone « au prix » : le prix est dedans/à proximité, ou la zone vient d'être touchée (dernières bougies) et le prix réagit sans s'en être éloigné de plus de 1 ATR
  const recent = an.lastCandles.slice(-Math.max(1, ctx.p.poiRecentBars));
  const near = (z: Zone) => z.dir === dir && ((P <= z.top + tol && P >= z.bottom - tol) ||
    (ctx.p.poiRecentBars > 0 && recent.some((k) => k.l <= z.top && k.h >= z.bottom) && (buy ? P <= z.top + A && P >= z.bottom - tol : P >= z.bottom - A && P <= z.top + tol)));
  const poi = an.zones.filter(near), htfPoi = an.htfZones.filter(near);
  let poiScore = 0;
  for (const k of ["OB", "SD", "FVG", "BREAKER"] as const) {
    const z = poi.find((x) => x.kind === k);
    if (!z) continue;
    poiScore += k === "FVG" ? 5 : 8;
    tags.add(k === "SD" ? "Offre/Demande" : "SMC");
    const nm = k === "OB" ? "Order Block" : k === "FVG" ? "FVG" : k === "BREAKER" ? "Breaker Block" : buy ? "Zone de demande" : "Zone d'offre";
    reasons.push(`${nm} ${dirFr} ${roundP(z.bottom, P)}–${roundP(z.top, P)} (${z.touches} test${z.touches > 1 ? "s" : ""})`);
  }
  if (htfPoi.length) { poiScore += 4; tags.add("Offre/Demande"); reasons.push(`zone H4 confluente (${htfPoi[0].kind})`); }
  score += Math.min(poiScore, 20);
  gate("Zone d'intérêt", poi.length + htfPoi.length > 0, poi.length + htfPoi.length > 0 ? `${poi.length} zone(s) H1, ${htfPoi.length} zone(s) H4 au prix` : "prix hors de toute zone OB/FVG/Breaker/offre-demande non mitigée");

  // 4. Déclencheurs
  const sweep = an.sweeps.find((s) => s.dir === dir);
  if (sweep) { score += 10; tags.add("SMC"); reasons.push(`liquidity sweep ${buy ? "des creux" : "des sommets"} ${roundP(sweep.level, P)} (il y a ${sweep.barsAgo} bougies)`); }
  const bslLevel = an.eq.highs.length ? [...an.eq.highs].sort((x, y) => Math.abs(x - P) - Math.abs(y - P))[0] : null;
  const sslLevel = an.eq.lows.length ? [...an.eq.lows].sort((x, y) => Math.abs(x - P) - Math.abs(y - P))[0] : null;
  if (bslLevel !== null || sslLevel !== null) {
    tags.add("BSL/SSL");
    if (bslLevel !== null) reasons.push(`BSL (buy-side liquidity) : égalités de sommets les plus proches vers ${roundP(bslLevel, P)}`);
    if (sslLevel !== null) reasons.push(`SSL (sell-side liquidity) : égalités de creux les plus proches vers ${roundP(sslLevel, P)}`);
  }
  const wy = an.wyckoff.bias === dir ? an.wyckoff : null;
  if (wy) { score += 8; tags.add("Wyckoff"); reasons.push(`Wyckoff : ${wy.event} (${wy.phase})`); }
  const pat = an.patterns.find((p) => p.dir === dir && p.confirmed);
  const patPending = an.patterns.find((p) => p.dir === dir && !p.confirmed);
  if (pat) { score += 8; tags.add("Figure"); reasons.push(`figure : ${pat.name} confirmé(e) (niveau ${roundP(pat.level, P)})`); }
  else if (patPending) { score += 2; reasons.push(`figure en formation : ${patPending.name}`); }
  const rej = an.rejection === dir;
  if (rej) { score += 3; reasons.push("bougie de rejet sur la zone"); }
  const crtM15 = crtM15Candidate;
  const crtM15Reclaim = crtM15Confirmed;
  const crtAligned = an.crt?.dir === dir || crtM15Confirmed;
  if (an.crt?.dir === dir) { score += 10; tags.add("CRT"); reasons.push(`CRT H1 ${dirFr} : sweep puis réintégration de la range ${roundP(an.crt.low, P)}–${roundP(an.crt.high, P)} (bougie de référence)`); }
  if (crtM15 && crtM15Reclaim) {
    score += 10; tags.add("ICT CRT Sweep + Reclaim M15"); tags.add("CRT");
    reasons.push(`ICT CRT Sweep + Reclaim M15 confirmé : range ${roundP(crtM15.low, P)}–${roundP(crtM15.high, P)}, extrême balayé ${roundP(crtM15.sweepExtreme, P)}, réintégration et maintien au-delà du midpoint`);
  }
  if (an.killzone.active) { score += 2; tags.add(`ICT Killzone ${an.killzone.name}`); reasons.push(`ICT Kill Zone ${an.killzone.name} active (${an.killzone.localTime})`); }
  const trig = !!sweep || evAligned || !!wy || !!pat || rej || crtAligned;
  gate("Déclencheur", trig, trig ? "au moins une confirmation (sweep, BOS/CHoCH/MSS, CRT, Wyckoff, figure ou rejet)" : "aucune confirmation (sweep, BOS/CHoCH/MSS, CRT, Wyckoff, figure, rejet)");

  // Confirmation d'entrée M15 : cassure de structure récente + déplacement impulsif dans le même sens.
  const m15Event = an.m15.structure.event;
  const m15CrtConfirmed = crtM15Confirmed;
  const m15StructureOk = !an.m15.available || (!!m15Event && m15Event.dir === dir && m15Event.barsAgo <= 4) || m15CrtConfirmed;
  const m15DisplacementOk = !an.m15.available || (an.m15.displacement?.dir === dir && an.m15.displacement.barsAgo <= 2) || m15CrtConfirmed;
  if (an.m15.available && m15StructureOk) { if (m15CrtConfirmed) reasons.push("confirmation de structure M15 fournie par le sweep/reclaim CRT"); else { score += 6; tags.add("M15"); reasons.push(`structure M15 ${m15Event!.type} confirmée (${m15Event!.barsAgo} bougie(s))`); } }
  if (an.m15.available && m15DisplacementOk) { if (m15CrtConfirmed) reasons.push("confirmation directionnelle M15 fournie par la réintégration CRT"); else { score += 8; tags.add("Displacement M15"); reasons.push(`déplacement M15 ${dirFr} (force ${an.m15.displacement!.strength.toFixed(2)} ATR pondéré)`); } }
  const m15Zones = an.m15.available ? an.m15.zones.filter((z) => z.dir === dir && P >= z.bottom - 0.15 * A && P <= z.top + 0.15 * A) : [];
  if (m15Zones.length) { score += 3; tags.add("POI M15"); reasons.push(`retour dans une zone ${m15Zones[0].kind} M15`); }
  gate("Structure M15", m15StructureOk, !an.m15.available ? "non évaluée : historique M15 absent (backtest H1/H4/D1)" : m15CrtConfirmed ? "sweep/reclaim CRT M15 confirmé" : m15StructureOk ? `${m15Event!.type} ${dirFr} récent` : "pas de BOS/CHoCH/MSS M15 récent dans le sens du signal");
  gate("Déplacement M15", m15DisplacementOk, !an.m15.available ? "non évalué : historique M15 absent (backtest H1/H4/D1)" : m15CrtConfirmed ? "réintégration CRT et maintien du midpoint confirmés" : m15DisplacementOk ? `impulsion ${dirFr}, clôture proche de l'extrême` : "pas de bougie impulsive M15 confirmée dans le sens du signal");

  // 5. Premium / discount, RSI
  const inGood = buy ? an.pd.pos <= 0.5 : an.pd.pos >= 0.5;
  if (inGood) { score += 4; tags.add("Premium/Discount"); reasons.push(`${buy ? "discount" : "premium"} (${Math.round(an.pd.pos * 100)} % du dealing range ; EQ ${roundP(an.pd.eq, P)})`); }
  else if (buy ? an.pd.pos > 0.7 : an.pd.pos < 0.3) score -= 4;
  if (buy ? an.h1.rsi > 75 : an.h1.rsi < 25) { score -= 8; reasons.push(`RSI H1 extrême (${an.h1.rsi.toFixed(0)}) : risque de poursuite`); }

  // 6. Niveaux : SL structurel, TP en multiples de R
  const allPoi = [...poi, ...htfPoi];
  const stop = structuralStop(P, A, dir, allPoi, sweep, m15CrtConfirmed ? crtM15!.sweepExtreme : null);
  const sl = roundP(stop.sl, P);
  const risk = Math.abs(P - sl);
  gate("Risque / SL", stop.riskAtr <= CFG.maxRiskAtr, `SL structurel à ${stop.riskAtr.toFixed(2)} ATR (max ${CFG.maxRiskAtr}) ; buffer 0,25 ATR ; aucune extension artificielle à 0,8 ATR`);
  const tps = CFG.tpRR.map((r) => roundP(P + sg * risk * r, P)) as [number, number, number];

  // 7. Espace libre vers l'obstacle (pivots H4 + zones opposées)
  const obst: number[] = [];
  for (const p of an.pivotsH4) if (buy ? p.isHigh && p.price > P : !p.isHigh && p.price < P) obst.push(p.price);
  for (const z of an.htfZones) if (z.dir !== dir && (buy ? z.bottom > P : z.top < P)) obst.push(buy ? z.bottom : z.top); // obstacles = H4 uniquement (les zones H1 proches servent de cibles, pas de blocage)
  const nearest = obst.length ? (buy ? Math.min(...obst) : Math.max(...obst)) : null;
  const room = nearest === null ? Infinity : Math.abs(nearest - P) / risk;
  gate(`Espace ≥ ${ctx.p.minRoomR}R`, room >= ctx.p.minRoomR, nearest === null ? "aucun obstacle H4 en vue" : `obstacle à ${roundP(nearest, P)} = ${room.toFixed(1)}R`);

  // 8. Contexte
  gate("Actualités", ctx.newsBlock === null, ctx.newsBlock ?? "aucune news à fort impact proche");
  gate("Marché ouvert", ctx.marketOpen, ctx.marketOpen ? "ok" : "marché fermé");
  gate("Pas de signal ouvert", !ctx.hasOpen, ctx.hasOpen ? "un signal est déjà ouvert sur cet actif" : "ok");

  // Intermarchés (proxy EUR/USD pour le dollar + surprises macro) : ajustement de score de ± 6 points au plus.
  if (ctx.inter) {
    const adj = Math.round(ctx.inter * sg * 6);
    if (adj !== 0) { score += adj; if (Math.abs(adj) >= 2) { tags.add("Intermarchés"); reasons.push(`intermarchés ${adj > 0 ? "favorables" : "défavorables"} (${adj > 0 ? "+" : ""}${adj} pts : proxy USD et surprises macro récentes)`); } }
  }
  score = Math.max(0, Math.min(100, Math.round(score)));
  gate(`Score ≥ ${ctx.p.minScore}`, score >= ctx.p.minScore, `score ${score}`);
  const levels = an.symbol === "USTECH"
    ? normalizeUstechLevels(dir, roundP(P, P), roundP(sl, P), tps)
    : { entry: roundP(P, P), sl: roundP(sl, P), tps };
  return { dir, gates, score, reasons, tags: [...tags], entry: levels.entry, sl: levels.sl, tps: levels.tps, rr: `1:${CFG.tpRR[1]}`, passed: gates.every((g) => g.ok) };
}
