import { SYMBOLS, SymbolCfg } from "./config";
import { Candle, Dir } from "./types";
import { getBundle, getOutcomeCandles } from "../lib/prices";
import { notify } from "../lib/telegram";
import { newId } from "../lib/auth";
import { observeMarketRegime } from "./regime-observer";
import { evaluateOutcome, Sig } from "./outcome";

const H = 3_600_000, D = 86_400_000;
type Tf = "W1" | "D1" | "H4";
interface FvgZone { tf: Tf; dir: Dir; low: number; high: number; formed: number; key: string }
const fmt = (v: number) => Number(v.toPrecision(7));

// Bougies D1 clôturées, regroupées sur semaines UTC commençant le lundi.
function weeklyFromDaily(d1: Candle[], now: number): Candle[] {
  const buckets = new Map<number, Candle>();
  for (const c of d1) {
    const date = new Date(c.t);
    const day = (date.getUTCDay() + 6) % 7;
    const start = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - day * D;
    const b = buckets.get(start);
    if (!b) buckets.set(start, { t: start, o: c.o, h: c.h, l: c.l, c: c.c });
    else { b.h = Math.max(b.h, c.h); b.l = Math.min(b.l, c.l); b.c = c.c; }
  }
  return [...buckets.values()].sort((a,b)=>a.t-b.t).filter(x => x.t + 7*D <= now);
}
function findZones(candles: Candle[], tf: Tf, now: number): FvgZone[] {
  const out: FvgZone[] = [];
  // Les trois bougies doivent être clôturées ; une FVG ne peut donc pas repeindre.
  for (let i = Math.max(2, candles.length - 90); i < candles.length; i++) {
    const a = candles[i-2], c = candles[i];
    if (c.t >= now) continue;
    if (c.l > a.h) out.push({ tf, dir:"BUY", low:a.h, high:c.l, formed:c.t, key:`${tf}:${c.t}:B` });
    if (c.h < a.l) out.push({ tf, dir:"SELL", low:c.h, high:a.l, formed:c.t, key:`${tf}:${c.t}:S` });
  }
  return out;
}
function overlaps(a: Candle, z: FvgZone): boolean { return a.l <= z.high && a.h >= z.low; }
function zoneStillValid(z: FvgZone, w1: Candle[], d1: Candle[], h4: Candle[]): boolean {
  const source = z.tf === "W1" ? w1 : z.tf === "D1" ? d1 : h4;
  const later = source.filter(c => c.t > z.formed);
  // Une FVG est invalidée si le prix traverse toute la zone après sa formation.
  return !later.some(c => z.dir === "BUY" ? c.l <= z.low : c.h >= z.high);
}
function rangeBlocked(h1: Candle[], h4: Candle[], d1: Candle[]): boolean {
  return observeMarketRegime(h1, h4, d1).regime === "RANGE";
}
function buildCandidate(z: FvgZone, h1: Candle[], h4: Candle[], d1: Candle[], w1: Candle[]): {entry:number; sl:number; tps:[number,number,number]; score:number; reason:string}|null {
  if (h1.length < 30) return null;
  const last = h1[h1.length-1], prev = h1.slice(-13,-1);
  if (!overlaps(last,z)) return null;
  // Le retest ne doit pas avoir déjà traversé complètement la zone.
  if (z.dir === "BUY" ? last.l <= z.low : last.h >= z.high) return null;
  const sweptLow = Math.min(...prev.map(x=>x.l)), sweptHigh = Math.max(...prev.map(x=>x.h));
  const span = last.h-last.l;
  if (span <= 0) return null;
  const body = Math.abs(last.c-last.o)/span;
  const bullish = z.dir === "BUY";
  const sweep = bullish ? last.l < sweptLow : last.h > sweptHigh;
  // Pour les setups Weekly, exiger aussi un sweep confirmé sur une des deux dernières bougies W1 clôturées.
  const weeklyRecent = w1.slice(-6);
  const weeklySweep = weeklyRecent.slice(-2).some((wk, idx) => {
    const prior = weeklyRecent.slice(0, weeklyRecent.length - 2 + idx);
    if (prior.length < 3) return false;
    return bullish ? (wk.l < Math.min(...prior.slice(-4).map(x=>x.l)) && wk.c > wk.o)
      : (wk.h > Math.max(...prior.slice(-4).map(x=>x.h)) && wk.c < wk.o);
  });
  if (z.tf === "W1" && !weeklySweep) return null;
  const rejection = bullish
    ? last.c > last.o && last.c > (z.low+z.high)/2 && (last.c-last.l)/span >= .65
    : last.c < last.o && last.c < (z.low+z.high)/2 && (last.h-last.c)/span >= .65;
  if (!sweep || !rejection || body < .25) return null;
  // W1 requires a more meaningful H1 liquidity sweep; D1/H4 use the same closed-candle confirmation.
  const entry = last.c;
  // ATR H1(14) en True Range : inclut les gaps, contrairement à une simple moyenne High-Low.
  const atrWindow = h1.slice(-14);
  const atr = atrWindow.reduce((sum,c,i)=>{
    const previousClose = i === 0 ? h1[h1.length-15]?.c : atrWindow[i-1].c;
    const trueRange = previousClose === undefined
      ? c.h-c.l
      : Math.max(c.h-c.l,Math.abs(c.h-previousClose),Math.abs(c.l-previousClose));
    return sum+trueRange;
  },0)/14;
  if (!(atr > 0) || !Number.isFinite(atr)) return null;

  // Le sweep est réalisé par la dernière bougie H1 clôturée (condition `sweep` ci-dessus).
  // Le stop se place derrière sa mèche, sans l'étendre automatiquement au bord éloigné du FVG.
  const sweepExtreme = bullish ? last.l : last.h;
  const buffer = Math.max(atr*.20, Math.abs(entry)*.00005);
  const sl = bullish ? sweepExtreme-buffer : sweepExtreme+buffer;
  const risk = Math.abs(entry-sl);
  // On rejette un setup trop large : on ne rapproche jamais artificiellement son stop.
  if (!risk || !Number.isFinite(risk) || (bullish ? sl >= entry : sl <= entry)) return null;
  if (risk/atr > 1.75 || risk/Math.abs(entry) > .035) return null;
  const tps:[number,number,number] = bullish ? [entry+2*risk,entry+4*risk,entry+6*risk] : [entry-2*risk,entry-4*risk,entry-6*risk];
  const score = Math.min(95, 70 + (z.tf === "W1" ? 10 : z.tf === "D1" ? 7 : 3) + (body >= .55 ? 5 : 0));
  const sweepText = z.tf === "W1" ? "sweep de liquidité Weekly et H1 confirmé" : "sweep de liquidité H1 confirmé";
  return {entry:fmt(entry),sl:fmt(sl),tps:tps.map(fmt) as [number,number,number],score,reason:`FVG ${z.tf} ${bullish?"haussier":"baissier"} retesté ; ${sweepText} ; bougie de rejet clôturée. SL derrière la mèche du sweep avec buffer 0,20 ATR H1 ; risque limité à 1,75 ATR. Zone ${fmt(z.low)}–${fmt(z.high)}.`};
}
async function trackFvg(env: Env, now: number): Promise<void> {
  const rows = (await env.DB.prepare("SELECT id,symbol,direction,entry,stop_loss,tp1,tp2,tp3,tp_reached,created_at,progress_at FROM fvg_signals WHERE outcome='open'").all<Sig>()).results;
  const bySymbol = new Map<string,Sig[]>();
  for (const r of rows) bySymbol.set(r.symbol,[...(bySymbol.get(r.symbol)??[]),r]);
  for (const [symbol,sigs] of bySymbol) {
    const cfg = SYMBOLS.find(x=>x.symbol===symbol); if (!cfg) continue;
    try {
      const hist = await getOutcomeCandles(env,cfg,Math.min(...sigs.map(x=>x.created_at))*1000-H,now);
      for (const s of sigs) {
        const r = evaluateOutcome(s,hist.candles,now,hist.candleMs,30*24);
        if (r.outcome !== "open" || r.tp !== s.tp_reached) {
          await env.DB.prepare("UPDATE fvg_signals SET tp_reached=?,outcome=?,progress_at=?,closed_at=CASE WHEN ?='open' THEN NULL ELSE ? END WHERE id=?")
            .bind(r.tp,r.outcome,r.progressAt??s.progress_at??null,r.outcome,Math.floor(now/1000),s.id).run();
          if (r.tp > s.tp_reached) await notify(env,`<b>FVG HTF SWING · OBJECTIF ATTEINT</b>\n${s.symbol} ${s.direction}\nTP${r.tp} atteint · suivi virtuel.`);
          if (r.outcome !== "open") await notify(env,`<b>FVG HTF SWING · RÉSULTAT</b>\n${s.symbol} ${s.direction}\nRésultat : ${r.outcome.toUpperCase()} · TP atteints : ${r.tp}/3`);
        }
      }
    } catch(e) { console.error("FVG tracking",symbol,(e as Error).message); }
  }
}
async function scanOne(env: Env, cfg: SymbolCfg, now: number): Promise<void> {
  const flagsRaw = await env.CACHE.get("admin:assets-enabled:v1");
  if (flagsRaw) { try { const flags=JSON.parse(flagsRaw) as Record<string,boolean>; if (flags[cfg.symbol]===false) return; } catch {} }
  if (cfg.symbol === "USTECH") return; // conserve le statut désactivé par défaut des tests.
  const b = await getBundle(env,cfg,now);
  if (b.h1.length < 30) return;
  if (rangeBlocked(b.h1,b.h4,b.d1)) return;
  const w1 = weeklyFromDaily(b.d1,now);
  const zones = [...findZones(w1,"W1",now),...findZones(b.d1,"D1",now),...findZones(b.h4,"H4",now)]
    .filter(z => now-z.formed < (z.tf==="W1"?180:z.tf==="D1"?90:30)*D)
    .filter(z => zoneStillValid(z,w1,b.d1,b.h4))
    .sort((a,b)=>(({W1:3,D1:2,H4:1}[b.tf] as number)-({W1:3,D1:2,H4:1}[a.tf] as number)) || b.formed-a.formed);
  for (const z of zones) {
    const candidate = buildCandidate(z,b.h1,b.h4,b.d1,w1); if (!candidate) continue;
    const open = await env.DB.prepare("SELECT id FROM fvg_signals WHERE symbol=? AND outcome='open'").bind(cfg.symbol).first();
    if (open) return;
    const id = newId(), created = Math.floor(now/1000);
    try {
      await env.DB.prepare("INSERT INTO fvg_signals (id,symbol,direction,entry,stop_loss,tp1,tp2,tp3,confidence,strategy,timeframe,score,reasoning,outcome,tp_reached,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'open',0,?)")
        .bind(id,cfg.symbol,z.dir,candidate.entry,candidate.sl,...candidate.tps,candidate.score,"FVG HTF Swing",z.tf,candidate.score,candidate.reason,created).run();
    } catch(e) { if (/UNIQUE constraint/i.test(String((e as Error).message))) return; throw e; }
    const rr = `2R / 4R / 6R`;
    await notify(env,`<b>🟣 NOUVEAU SIGNAL · FVG HTF SWING</b>\n<b>${cfg.symbol} · ${z.dir}</b>\nUnité FVG : ${z.tf}\nEntrée : ${candidate.entry}\nSL : ${candidate.sl}\nTP1 : ${candidate.tps[0]}\nTP2 : ${candidate.tps[1]}\nTP3 : ${candidate.tps[2]}\nRR : ${rr}\nScore : ${candidate.score}/100\n\n${candidate.reason}\n\nSuivi virtuel indépendant d’Origin.`);
    return;
  }
}
export async function runFvgSwing(env: Env, now=Date.now(), symbol?: string): Promise<void> {
  // Le réglage admin ne coupe que les nouveaux scans ; les positions ouvertes restent suivies.
  const enabled = await env.CACHE.get("admin:strategy:fvg-swing:enabled");
  // Suivi toutes les 25 minutes : évite de recharger les historiques à chaque cron.
  if (!(await env.CACHE.get("fvg:swing:track"))) {
    await env.CACHE.put("fvg:swing:track","1",{expirationTtl:25*60});
    await trackFvg(env,now);
  }
  // Le scan réutilise le symbole déjà chargé par Origin.
  if (enabled === "false" || !symbol) return;
  const cfg = SYMBOLS.find(x => x.symbol === symbol);
  if (!cfg) return;
  try { await scanOne(env,cfg,now); } catch(e) { console.error("FVG HTF Swing scan",cfg.symbol,(e as Error).message); }
}
