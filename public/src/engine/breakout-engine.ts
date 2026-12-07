import type { Candle, Dir, Pivot } from "./types";
import type { SymbolCfg } from "./config";
import { getKillzone } from "./ictcrt";
import { V2_MIN_ROOM_R } from "./config";

export interface BreakoutSetup {
  dir: Dir; score: number; entry: number; sl: number;
  tps: [number, number, number | null]; strategy: string;
  reasons: string[]; passed: boolean; rejection: string;
}

function atr(c: Candle[], period = 14): number {
  if (c.length < period + 1) return 0;
  const tr = c.map((x, i) => i === 0 ? x.h - x.l : Math.max(x.h - x.l, Math.abs(x.h - c[i - 1].c), Math.abs(x.l - c[i - 1].c)));
  let v = tr.slice(1, period + 1).reduce((a, b) => a + b, 0) / period;
  for (let i = period + 1; i < tr.length; i++) v = (v * (period - 1) + tr[i]) / period;
  return v;
}

function pivots(c: Candle[], w = 2): Pivot[] {
  const out: Pivot[] = [];
  for (let i = w; i < c.length - w; i++) {
    let high = true, low = true;
    for (let j = i - w; j <= i + w; j++) if (j !== i) {
      if (c[j].h >= c[i].h) high = false;
      if (c[j].l <= c[i].l) low = false;
    }
    if (high) out.push({ i, t: c[i].t, price: c[i].h, isHigh: true });
    if (low) out.push({ i, t: c[i].t, price: c[i].l, isHigh: false });
  }
  return out;
}

function makeSetup(
  cfg: SymbolCfg, dir: Dir, strategy: string, score: number, entry: number,
  wick: number, a15: number, m15: Candle[], h1: Candle[], now: number,
  newsBlocked: boolean, marketOpen: boolean, detail: string
): BreakoutSetup {
  const buffer = Math.max(a15 * 0.28, atr(h1) * 0.05);
  const rawSl = dir === "BUY" ? wick - buffer : wick + buffer;
  const risk = Math.abs(entry - rawSl), riskAtr = risk / a15;
  const sg = dir === "BUY" ? 1 : -1;
  const lastCandle = m15[m15.length - 1];
  const obstacles = [...pivots(m15, 2), ...pivots(h1, 3)].filter(p => dir === "BUY"
    ? p.isHigh && p.price > lastCandle.h
    : !p.isHigh && p.price < lastCandle.l).map(p => p.price);
  const nearest = obstacles.length ? (dir === "BUY" ? Math.min(...obstacles) : Math.max(...obstacles)) : null;
  const roomR = nearest === null ? Infinity : Math.abs(nearest - entry) / risk;
  const reasons = [detail, `SL derrière l'extrême du setup avec buffer ${buffer.toFixed(5)} (${riskAtr.toFixed(2)} ATR M15)`, nearest === null ? "Aucun obstacle structurel opposé détecté" : `Obstacle structurel à ${roomR.toFixed(1)}R`];
  const kz = getKillzone(now);
  if (kz.active) { score += 5; reasons.push(`Kill Zone ${kz.name} (+5)`); }
  const digits = Math.abs(entry) >= 1000 ? 2 : Math.abs(entry) >= 10 ? 3 : 5;
  const scale = 10 ** digits;
  // Arrondir le stop vers l'extérieur et les objectifs vers l'extérieur évite
  // qu'un arrondi de cotation transforme artificiellement un TP 4R en 3,99R.
  const slRounded = (dir === "BUY" ? Math.floor(rawSl * scale + 1e-9) : Math.ceil(rawSl * scale - 1e-9)) / scale;
  const effectiveRisk = Math.abs(entry - slRounded);
  const target = (multiple: number) => {
    const raw = entry + sg * effectiveRisk * multiple;
    return (dir === "BUY" ? Math.ceil(raw * scale + 1e-6) : Math.floor(raw * scale - 1e-6)) / scale;
  };
  const rounded: [number, number, number | null] = [target(2), target(4), roomR >= 30.8 ? target(30) : roomR >= 8.8 ? target(8) : null];
  const validRisk = effectiveRisk > 0 && effectiveRisk / a15 >= 0.40 && effectiveRisk / a15 <= 2.50 && Number.isFinite(effectiveRisk);
  const rr1 = Math.abs(rounded[0] - entry) / effectiveRisk, rr2 = Math.abs(rounded[1] - entry) / effectiveRisk;
  // Le seuil de score final est appliqué après le bonus/malus macro dans shadow.ts.
  // Ici, on ne valide que la structure, le risque, le RR et les contraintes de marché.
  const passed = validRisk && roomR >= V2_MIN_ROOM_R && !newsBlocked && marketOpen && rr1 + 1e-8 >= 2 && rr2 + 1e-8 >= 4;
  const rejection = [!validRisk ? `SL invalide (${(effectiveRisk / a15).toFixed(2)} ATR M15)` : "", roomR < V2_MIN_ROOM_R ? `espace structurel insuffisant (${roomR.toFixed(1)}R ; TP2 4R + marge 0,25R requis)` : "", rr1 + 1e-8 < 2 || rr2 + 1e-8 < 4 ? `RR après arrondi insuffisant (TP1 ${rr1.toFixed(2)}R / TP2 ${rr2.toFixed(2)}R)` : "", newsBlocked ? "news à fort impact" : "", !marketOpen ? "marché fermé" : ""].filter(Boolean).join(" ; ");
  return { dir, score: Math.min(100, score), entry, sl: slRounded, tps: rounded, strategy, reasons, passed, rejection: rejection || "Setup indépendant validé." };
}

/** Breakout + Retest autonome : la cassure d'un swing H1/M15 suffit, aucun range qualifié requis. */
export function detectBreakoutRetest(
  cfg: SymbolCfg, m15: Candle[], h1: Candle[], now: number,
  context: { newsBlocked: boolean; marketOpen: boolean }
): BreakoutSetup | null {
  if (m15.length < 45 || h1.length < 35) return null;
  const entry = m15[m15.length - 1].c, a15 = atr(m15);
  if (!(entry > 0) || !(a15 > 0)) return null;
  const prior = h1.slice(-31, -1);
  const high = Math.max(...prior.map(x => x.h)), low = Math.min(...prior.map(x => x.l));
  const levels: Array<{dir: Dir; level: number}> = [{dir:"BUY", level:high},{dir:"SELL",level:low}];
  const recent = m15.slice(-13, -1);
  for (const item of levels) {
    const crossed = recent.map((c,i)=>({c,i})).filter(({c}) => item.dir === "BUY" ? c.c > item.level + 0.06 * atr(h1) : c.c < item.level - 0.06 * atr(h1));
    if (!crossed.length) continue;
    const lastBreak = crossed[0]; // première clôture de cassure : les clôtures du retest au-dessus du niveau ne doivent pas écraser le signal initial.
    const after = recent.slice(lastBreak.i + 1);
    if (!after.length) continue;
    const retestCandles = after.filter(c => item.dir === "BUY"
      ? c.l <= item.level + 0.20 * a15 && c.c > item.level
      : c.h >= item.level - 0.20 * a15 && c.c < item.level);
    const retest = retestCandles.length > 0;
    const confirm = m15[m15.length - 1];
    const range = confirm.h - confirm.l, body = Math.abs(confirm.c - confirm.o);
    const directional = range > 0 && body >= 0.30 * a15 && body / range >= 0.52 && (item.dir === "BUY" ? confirm.c > confirm.o && (confirm.h-confirm.c)/range <= 0.32 : confirm.c < confirm.o && (confirm.c-confirm.l)/range <= 0.32);
    if (!retest || !directional) continue;
    const wick = item.dir === "BUY" ? Math.min(...retestCandles.map(x=>x.l)) : Math.max(...retestCandles.map(x=>x.h));
    let score = 70;
    const h1Dir = h1[h1.length-1].c >= h1[h1.length-1].o ? "BUY" : "SELL";
    if (h1Dir === item.dir) score += 5;
    return makeSetup(cfg,item.dir,"Breakout + Retest indépendant",score,entry,wick,a15,m15,h1,now,context.newsBlocked,context.marketOpen,`Cassure du swing H1 ${item.dir} à ${item.level.toFixed(5)}, retest M15 puis bougie de reprise confirmée`);
  }
  return null;
}

/** False Breakout autonome : sweep d'un extrême H1 puis clôture M15 de réintégration. */
export function detectFalseBreakout(
  cfg: SymbolCfg, m15: Candle[], h1: Candle[], now: number,
  context: { newsBlocked: boolean; marketOpen: boolean }
): BreakoutSetup | null {
  if (m15.length < 35 || h1.length < 30) return null;
  const entry = m15[m15.length - 1].c, a15 = atr(m15);
  if (!(entry > 0) || !(a15 > 0)) return null;
  const prior = h1.slice(-25, -1);
  const high = Math.max(...prior.map(x=>x.h)), low = Math.min(...prior.map(x=>x.l));
  const window = m15.slice(-5);
  for (let i = window.length - 1; i >= 0; i--) {
    const c = window[i], range = c.h-c.l, body = Math.abs(c.c-c.o);
    const buy = c.l < low - 0.06*a15 && c.c > low && c.c > c.o && range > 0 && (Math.min(c.o,c.c)-c.l) >= Math.max(body*0.45, range*0.28);
    const sell = c.h > high + 0.06*a15 && c.c < high && c.c < c.o && range > 0 && (c.h-Math.max(c.o,c.c)) >= Math.max(body*0.45, range*0.28);
    if (!buy && !sell) continue;
    const dir: Dir = buy ? "BUY" : "SELL";
    const follow = window.slice(i+1);
    const confirmed = i === window.length-1 || follow.some(x => dir === "BUY" ? x.c > c.c : x.c < c.c);
    if (!confirmed) continue;
    const wick = dir === "BUY" ? c.l : c.h;
    const score = 72 + (follow.length ? 5 : 0);
    return makeSetup(cfg,dir,"False Breakout + Sweep + Reclaim indépendant",score,entry,wick,a15,m15,h1,now,context.newsBlocked,context.marketOpen,`Fausse cassure autonome de l'extrême H1 ${dir === "BUY" ? "bas" : "haut"} (${(dir === "BUY" ? low : high).toFixed(5)}), clôture M15 de réintégration${follow.length ? " puis confirmation" : ""}`);
  }
  return null;
}
