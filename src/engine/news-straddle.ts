import { SYMBOLS, type SymbolCfg } from "./config";
import type { Candle } from "./types";
import { getCalendar, type CalEvent } from "../lib/macro";
import { biquoteCandles, yahooCandles } from "../lib/prices";
import { notify, tgConfigured } from "../lib/telegram";

const KEY_ENABLED = "admin:strategy:news-straddle:enabled";
const LOOKAHEAD_MS = 12 * 60_000;
const PENDING_EXPIRY_AFTER_M15_MS = 20 * 60_000;
const MAX_ACTIVE_HOURS = 6;
const MAX_NEW_SETUPS_PER_RUN = 2;
const MAX_ACTIVE_MONITORS_PER_RUN = 3;
const fmt = (v: number) => v.toFixed(v >= 100 ? 2 : v >= 10 ? 3 : 5);
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

interface NewsTradeRow {
  id: string; event_key: string; event_title: string; currency: string; event_at: number; symbol: string;
  buy_entry: number; sell_entry: number; buy_sl: number; sell_sl: number; atr: number; range_high: number; range_low: number;
  status: "pending" | "buy" | "sell" | "expired" | "stopped" | "time_exit" | "ambiguous";
  direction: string | null; entry: number | null; stop: number | null; initial_risk: number | null; max_fav: number | null;
  last_bar: number; expires_at: number; created_at: number; updated_at: number;
}

async function candlesFor(symbol: SymbolCfg, now: number): Promise<Candle[]> {
  const errors: string[] = [];
  for (const src of symbol.sources) {
    try {
      const from = now - 3 * 86_400_000;
      const bars = src.p === "biquote"
        ? await biquoteCandles(src, "15m", from, now + 15 * 60_000)
        : await yahooCandles(src, "15m", from, now + 15 * 60_000);
      const closed = bars.filter(b => b.t + 15 * 60_000 <= now).sort((a,b) => a.t-b.t);
      if (closed.length < 20) throw new Error(`M15 insuffisant (${closed.length}/20)`);
      const last = closed[closed.length - 1];
      if (now - (last.t + 15 * 60_000) > 25 * 60_000) throw new Error("M15 trop ancien");
      return closed;
    } catch (e) { errors.push(`${src.p}: ${(e as Error).message}`); }
  }
  throw new Error(errors.join(" ; ") || "Prix indisponibles");
}

function atrM15(bars: Candle[], period = 14): number {
  const sample = bars.slice(-(period + 1));
  const trs = sample.slice(1).map((b, i) => Math.max(b.h - b.l, Math.abs(b.h - sample[i].c), Math.abs(b.l - sample[i].c)));
  return trs.length ? trs.reduce((a,b)=>a+b,0)/trs.length : 0;
}

function relevant(symbol: SymbolCfg, currency: string): boolean {
  return symbol.currencies.includes(currency) || ((symbol.symbol === "BTC/USD" || symbol.symbol === "ETH/USD" || symbol.symbol === "USTECH" || symbol.symbol === "XAU/USD") && currency === "USD");
}

function eventKey(e: CalEvent): string {
  return `${e.id || `${e.country}:${e.t}:${e.title}`}`.slice(0, 180);
}

async function createSetup(env: Env, event: CalEvent, symbol: SymbolCfg, now: number): Promise<boolean> {
  const key = eventKey(event);
  const exists = await env.DB.prepare("SELECT id FROM news_straddle_signals WHERE event_key = ? AND symbol = ? LIMIT 1").bind(key, symbol.symbol).first();
  if (exists) return false;
  const alreadyActive = await env.DB.prepare("SELECT id FROM news_straddle_signals WHERE symbol = ? AND status IN ('pending','buy','sell') LIMIT 1").bind(symbol.symbol).first();
  if (alreadyActive) return false;
  const bars = await candlesFor(symbol, now);
  const atr = atrM15(bars);
  if (!(atr > 0)) throw new Error("ATR M15 invalide");
  const sample = bars.slice(-9, -1); // huit bougies closes avant la bougie la plus récente
  if (sample.length < 7) throw new Error("Range pré-news insuffisant");
  const high = Math.max(...sample.map(b=>b.h));
  const low = Math.min(...sample.map(b=>b.l));
  const width = high - low;
  const last = bars[bars.length - 1];
  const lastRange = last.h - last.l;
  if (width < 0.45 * atr || width > 3.0 * atr) throw new Error("Consolidation pré-news hors plage de sécurité");
  if (lastRange > 1.5 * atr) throw new Error("Volatilité déjà excessive avant l'annonce");
  if (last.c < low || last.c > high) throw new Error("Prix déjà sorti du range pré-news");
  const buffer = Math.max(0.15 * atr, last.c * 0.00005);
  const buyEntry = high + buffer;
  const sellEntry = low - buffer;
  const buySl = low - 0.15 * atr;
  const sellSl = high + 0.15 * atr;
  const riskBuy = buyEntry - buySl, riskSell = sellSl - sellEntry;
  if (riskBuy > 2.8 * atr || riskSell > 2.8 * atr || riskBuy <= 0 || riskSell <= 0) throw new Error("Risque initial trop large");
  const id = crypto.randomUUID();
  const created = Math.floor(now / 1000);
  const firstFullM15Start = Math.ceil(event.t / (15 * 60_000)) * (15 * 60_000);
  const expires = Math.floor((firstFullM15Start + PENDING_EXPIRY_AFTER_M15_MS) / 1000);
  await env.DB.prepare(`INSERT OR IGNORE INTO news_straddle_signals
    (id,event_key,event_title,currency,event_at,symbol,buy_entry,sell_entry,buy_sl,sell_sl,atr,range_high,range_low,status,direction,entry,stop,initial_risk,max_fav,last_bar,expires_at,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,'pending',NULL,NULL,NULL,NULL,NULL,?,?,?,?)`)
    .bind(id,key,event.title,event.country,Math.floor(event.t/1000),symbol.symbol,buyEntry,sellEntry,buySl,sellSl,atr,high,low,last.t,expires,created,created).run();
  const eventTime = new Date(event.t).toISOString().replace("T"," ").slice(0,16);
  await notify(env, [
    "📰 <b>ORIGIN NEWS STRADDLE — ORDRES À PRÉPARER</b>",
    `📌 ${esc(event.country)} · ${esc(event.title)} · ${eventTime} UTC`,
    `💹 ${esc(symbol.symbol)} · range M15 : ${fmt(low)} – ${fmt(high)} · ATR : ${fmt(atr)}`,
    `🟢 <b>BUY STOP</b> : ${fmt(buyEntry)} · SL : ${fmt(buySl)}`,
    `🔴 <b>SELL STOP</b> : ${fmt(sellEntry)} · SL : ${fmt(sellSl)}`,
    `⏳ Expiration : ${new Date(expires*1000).toISOString().slice(11,16)} UTC (après la première bougie M15 complète suivant l'annonce + 5 min). OCO : annuler l'ordre opposé dès qu'un côté est exécuté.`,
    "🧲 Gestion indicative : à +1R, SL au break-even ; à +1,5R, trailing à 1 ATR du meilleur prix, puis ajustement progressif.",
    "⚠️ Signaux manuels uniquement : vérifier spread, slippage et exécution chez le courtier. Ne pas placer les deux ordres si le spread est anormal."
  ].join("\n"));
  return true;
}

async function monitor(env: Env, row: NewsTradeRow, now: number): Promise<void> {
  let status = row.status, direction = row.direction, entry = row.entry, stop = row.stop;
  let risk = row.initial_risk, maxFav = row.max_fav, lastBar = row.last_bar;
  if (status === "pending" && now >= row.expires_at * 1000) {
    status = "expired";
    await notify(env, `⌛ <b>NEWS STRADDLE EXPIRÉ</b>\n${esc(row.symbol)} : les ordres Buy Stop / Sell Stop doivent être annulés.`);
    await env.DB.prepare("UPDATE news_straddle_signals SET status=?,updated_at=? WHERE id=?").bind(status,Math.floor(now/1000),row.id).run();
    return;
  }
  if ((status === "buy" || status === "sell") && now - row.event_at * 1000 >= MAX_ACTIVE_HOURS * 3600_000) {
    status = "time_exit";
    await notify(env, `⏱️ <b>NEWS STRADDLE — FIN DE SUIVI</b>\n${esc(row.symbol)} : durée maximale de suivi atteinte (${MAX_ACTIVE_HOURS} h). Vérifier et clôturer manuellement si nécessaire.`);
    await env.DB.prepare("UPDATE news_straddle_signals SET status=?,updated_at=? WHERE id=?").bind(status,Math.floor(now/1000),row.id).run();
    return;
  }
  // Une bougie M15 ne peut être contrôlée qu'après sa clôture : évite les appels réseau toutes les 2 minutes.
  if (now < row.last_bar + 30 * 60_000 || now - row.updated_at * 1000 < 10 * 60_000) return;
  const cfg = SYMBOLS.find(s=>s.symbol===row.symbol);
  if (!cfg) return;
  const bars = await candlesFor(cfg, now);
  const fresh = bars.filter(b=>b.t > row.last_bar);
  if (!fresh.length) {
    await env.DB.prepare("UPDATE news_straddle_signals SET updated_at=? WHERE id=?").bind(Math.floor(now/1000),row.id).run();
    return;
  }
  for (const b of fresh) {
    lastBar = b.t;
    if (status === "pending") {
      const firstFullM15Start = Math.ceil((row.event_at * 1000) / (15 * 60_000)) * (15 * 60_000);
      if (b.t < firstFullM15Start) continue;
      const buyHit = b.h >= row.buy_entry;
      const sellHit = b.l <= row.sell_entry;
      const buyStopSameBar = buyHit && b.l <= row.buy_sl;
      const sellStopSameBar = sellHit && b.h >= row.sell_sl;
      if ((buyHit && sellHit) || buyStopSameBar || sellStopSameBar) {
        status = "ambiguous";
        await notify(env, `⚠️ <b>NEWS STRADDLE — ${esc(row.symbol)}</b>\nL'entrée et/ou les deux côtés du straddle ont été touchés dans la même bougie M15. Séquence inconnue : annuler les ordres restants et ne pas considérer ce setup comme exécuté.`);
        break;
      }
      if (buyHit || sellHit) {
        direction = buyHit ? "BUY" : "SELL";
        entry = buyHit ? row.buy_entry : row.sell_entry;
        stop = buyHit ? row.buy_sl : row.sell_sl;
        risk = Math.abs(entry - stop); maxFav = direction === "BUY" ? b.h : b.l;
        status = direction === "BUY" ? "buy" : "sell";
        await notify(env, `🚀 <b>NEWS STRADDLE DÉCLENCHÉ — ${esc(row.symbol)}</b>\n${direction === "BUY" ? "🟢 BUY" : "🔴 SELL"} · entrée théorique ${fmt(entry!)} · SL initial ${fmt(stop!)}\nOCO : annuler immédiatement l'ordre opposé. Le suivi du trailing commence.`);
      }
    } else if (status === "buy" || status === "sell") {
      const buy = status === "buy";
      const oldStop = stop!;
      const stopHit = buy ? b.l <= oldStop : b.h >= oldStop;
      if (stopHit) {
        status = "stopped";
        await notify(env, `🛑 <b>NEWS STRADDLE — STOP TOUCHÉ</b>\n${esc(row.symbol)} ${buy ? "BUY" : "SELL"} · niveau suivi ${fmt(oldStop)}. Vérifier le prix réel d'exécution chez le courtier.`);
        break;
      }
      maxFav = buy ? Math.max(maxFav ?? entry!, b.h) : Math.min(maxFav ?? entry!, b.l);
      const favourable = buy ? maxFav - entry! : entry! - maxFav;
      const r = favourable / risk!;
      let nextStop = oldStop;
      if (r >= 1) nextStop = buy ? Math.max(nextStop, entry!) : Math.min(nextStop, entry!);
      if (r >= 1.5) {
        const trail = buy ? maxFav - row.atr : maxFav + row.atr;
        nextStop = buy ? Math.max(nextStop, trail) : Math.min(nextStop, trail);
      }
      const improved = buy ? nextStop - oldStop >= 0.25 * row.atr : oldStop - nextStop >= 0.25 * row.atr;
      if (improved) {
        stop = nextStop;
        await notify(env, `🧲 <b>NEWS STRADDLE — TRAILING MIS À JOUR</b>\n${esc(row.symbol)} ${buy ? "BUY" : "SELL"} · progression ${r.toFixed(2)}R\nNouveau SL de suivi : <b>${fmt(nextStop)}</b>${r >= 1 ? " · break-even sécurisé" : ""}`);
      }
    }
  }
  await env.DB.prepare(`UPDATE news_straddle_signals SET status=?,direction=?,entry=?,stop=?,initial_risk=?,max_fav=?,last_bar=?,updated_at=? WHERE id=?`)
    .bind(status,direction,entry,stop,risk,maxFav,lastBar,Math.floor(now/1000),row.id).run();
}

export async function runNewsStraddle(env: Env, now = Date.now()): Promise<void> {
  const active = await env.DB.prepare(`SELECT * FROM news_straddle_signals WHERE status IN ('pending','buy','sell') ORDER BY updated_at ASC LIMIT ${MAX_ACTIVE_MONITORS_PER_RUN}`).all<NewsTradeRow>();
  for (const row of active.results ?? []) {
    try { await monitor(env,row,now); } catch (e) {
      console.error("News Straddle monitor",row.symbol,(e as Error).message);
      await env.DB.prepare("UPDATE news_straddle_signals SET updated_at=? WHERE id=?").bind(Math.floor(now/1000),row.id).run().catch(()=>undefined);
    }
  }
  // La désactivation bloque les nouveaux setups, mais ne coupe jamais le suivi/trailing des setups déjà publiés.
  if ((await env.CACHE.get(KEY_ENABLED).catch(()=>null)) !== "true") return;
  if (!tgConfigured(env)) { console.error("News Straddle: Telegram non configuré, aucun nouveau setup créé."); return; }
  const calendar = await getCalendar(env);
  if (!calendar.ok) return; // fail-closed : aucun ordre préparé sans calendrier fiable
  const events = calendar.events.filter(e => e.impact === "High" && e.t > now && e.t <= now + LOOKAHEAD_MS)
    .sort((a,b)=>a.t-b.t);
  if (!events.length) return;
  let created = 0;
  const rawFlags = await env.CACHE.get("admin:assets-enabled:v1");
  let flags: Record<string,boolean> = {};
  try { if(rawFlags) flags = JSON.parse(rawFlags) as Record<string,boolean>; } catch { flags = {}; }
  for (const event of events) {
    const candidates = SYMBOLS.filter(s => (Object.prototype.hasOwnProperty.call(flags,s.symbol) ? flags[s.symbol] !== false : s.symbol !== "USTECH") && relevant(s,event.country));
    for (const symbol of candidates) {
      if (created >= MAX_NEW_SETUPS_PER_RUN) return;
      try { if (await createSetup(env,event,symbol,now)) created++; }
      catch (e) { console.log("News Straddle skip",symbol.symbol,event.title,(e as Error).message); }
    }
  }
}
