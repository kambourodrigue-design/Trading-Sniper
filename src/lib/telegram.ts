// Notifications Telegram (usage personnel) : nouveaux signaux + résultats (TP1/TP2/TP3/SL/clôture).
// Secrets : TELEGRAM_BOT_TOKEN (de @BotFather) et TELEGRAM_CHAT_ID (ton chat ou canal ; plusieurs possibles, séparés par des virgules).

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const n = (x: number | null | undefined) => (x == null ? "—" : String(x));
import { getFxUsdRates } from "./prices";
import { summarizeCounts } from "../engine/metrics";
import type { FxUsdRates } from "./prices";
import type { DxyObservation } from "./dxy-observer";

const DISCLAIMER = "⚠️ Aide à la décision, pas un conseil financier. Risque de perte en capital.";

export const tgConfigured = (env: Env) => !!(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID);

export async function tgSend(env: Env, html: string): Promise<{ ok: boolean; sent: number; errors: string[] }> {
  if (!tgConfigured(env)) return { ok: false, sent: 0, errors: ["TELEGRAM_BOT_TOKEN et TELEGRAM_CHAT_ID ne sont pas configurés"] };
  const errors: string[] = [];
  let sent = 0;
  for (const id of env.TELEGRAM_CHAT_ID!.split(",").map((x) => x.trim()).filter(Boolean)) {
    try {
      const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chat_id: id, text: html.slice(0, 4000), parse_mode: "HTML", disable_web_page_preview: true, protect_content: true }),
        signal: AbortSignal.timeout(15_000),
      });
      const j = (await res.json()) as { ok?: boolean; description?: string };
      if (j.ok) sent++; else errors.push(`${id} : ${j.description ?? `HTTP ${res.status}`}`);
    } catch (e) { errors.push(`${id} : ${(e as Error).message}`); }
  }
  return { ok: sent > 0 && errors.length === 0, sent, errors };
}

// Ne lève jamais d'erreur : un souci Telegram ne doit jamais bloquer le moteur.
export async function notify(env: Env, html: string): Promise<void> {
  if (!tgConfigured(env)) return;
  try {
    const r = await tgSend(env, html);
    if (r.errors.length) console.error("telegram", r.errors.join(" | "));
  } catch (e) { console.error("telegram", (e as Error).message); }
}

export interface SigInfo {
  symbol: string; direction: string; entry: number | null; stop_loss: number | null; tp1: number | null; tp2: number | null; tp3: number | null;
  confidence?: number | null; rr_ratio?: string | null; strategy?: string | null; reasoning?: string | null; source?: string;
  votes?: Array<{ provider: string; confidence: number; reasoning?: string }>;
  dxy?: DxyObservation;
}
const AI_NAME: Record<string, string> = { openai: "GPT-6", deepseek: "DeepSeek", gemini: "Gemini", claude: "Claude" };
const directionEmoji = (direction: string) => direction === "BUY" ? "🟢📈" : direction === "SELL" ? "🔴📉" : "⚪";
const sourceLabel = (source?: string) => source === "ai" ? "Analyse IA indépendante" : source === "manual" ? "Signal manuel" : "Moteur autonome + validation IA";

/** Réduit le raisonnement brut en points lisibles sans inventer d'argument. */
function reasoningHighlights(reasoning?: string | null): Array<{ label: string; text: string }> {
  if (!reasoning) return [];
  const items = reasoning.split("\n")
    .filter(line => line.trim() && !/^DXY OBSERVATION/i.test(line.trim()) && !/^CONFIRMATIONS OBSERVATION/i.test(line.trim()))
    .flatMap(line => line.split(/\s+·\s+/))
    .map(x => x.trim())
    .filter(x => x && !/^publication par moteur/i.test(x) && !/^avis IA indisponible/i.test(x) && !/^confirmation bougie M15/i.test(x));
  const out: Array<{ label: string; text: string }> = [];
  const seen = new Set<string>();
  for (const item of items) {
    const lower = item.toLowerCase();
    const label = /fondamental|macro|actualité|news/.test(lower) ? "FONDAMENTAL" :
      /intermarché|corrélation|dxy/.test(lower) ? "INTERMARCHÉ" :
      /second avis|validation|ia :/.test(lower) ? "AVIS IA" :
      /biais|h4|d1|htf/.test(lower) ? "TENDANCE HTF" :
      /sweep|liquidité|ssl|bsl/.test(lower) ? "LIQUIDITÉ" :
      /mss|choch|bos|structure/.test(lower) ? "STRUCTURE" :
      /displacement|fvg|order block|ob /.test(lower) ? "CONFIRMATION" :
      /range|support|résistance|borne/.test(lower) ? "ZONE DE PRIX" : "SIGNAL TECHNIQUE";
    const key = `${label}:${item.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ label, text: item.slice(0, 155) });
    if (out.length >= 5) break;
  }
  return out;
}

export async function signalMessage(env: Env, s: SigInfo): Promise<string> {
  const rates = await getFxUsdRates(env);
  const head = `${directionEmoji(s.direction)} <b>${esc(s.direction)}</b>${s.confidence != null ? ` · confiance <b>${s.confidence}%</b>` : ""}${s.rr_ratio ? ` · R/R <b>${esc(s.rr_ratio)}</b>` : ""}`;
  const lines = [
    `🚨 <b>NOUVEAU SIGNAL — ${esc(s.symbol)}</b>`, head, "",
    `🎯 Entrée : <b>${n(s.entry)}</b>`, `🛡️ Stop Loss : <b>${n(s.stop_loss)}</b>`,
    `🏁 Objectifs : TP1 <b>${n(s.tp1)}</b> · TP2 <b>${n(s.tp2)}</b> · TP3 <b>${n(s.tp3)}</b>`,
  ];
  if (s.entry != null) {
    const levels = [["SL", s.stop_loss], ["TP1", s.tp1], ["TP2", s.tp2], ["TP3", s.tp3]] as const;
    lines.push("", s.symbol === "USTECH"
      ? "📐 <b>Distances en points — P/L USD non estimé</b>"
      : `📐 <b>Estimation des résultats — ${referenceLot(s.symbol).toFixed(2)} lot</b>`);
    for (const [label, level] of levels) if (level != null) {
      const result = formatMove(s.symbol, s.direction, s.entry, level, rates);
      lines.push(`${label === "SL" ? "🔻" : "🔹"} ${label} : ${result}`);
    }
  }
  // La bougie de confirmation est une condition obligatoire de la validation indépendante.
  // On l'affiche séparément pour ne pas la confondre avec les confirmations descriptives A+/A/B/C.
  const candleConfirmation = String(s.reasoning ?? "").split("\n")
    .flatMap(line => line.split(/\s+;\s+/))
    .find(item => /^Confirmation bougie M15\s*:/i.test(item.trim()));
  if (candleConfirmation) {
    const rawPattern = candleConfirmation.split(":").slice(1).join(":").trim().toUpperCase();
    const patternLabels: Record<string, string> = {
      BULLISH_PIN_BAR: "Pin Bar haussière",
      BEARISH_PIN_BAR: "Pin Bar baissière",
      BULLISH_ENGULFING: "Englobante haussière",
      BEARISH_ENGULFING: "Englobante baissière",
    };
    const patternLabel = patternLabels[rawPattern] ?? rawPattern;
    lines.push("", "🕯️ <b>CONFIRMATION DE LA BOUGIE — M15</b>",
      `✅ <b>${esc(patternLabel)}</b> détectée sur une bougie clôturée.`,
      "🔒 Confirmation obligatoire validée avant publication du signal.");
  }
  const confirmationLine = String(s.reasoning ?? "").split("\n").find(line => /^CONFIRMATIONS OBSERVATION/i.test(line.trim()));
  if (confirmationLine) {
    const grade = (confirmationLine.match(/\[([A-C][+]?)\]/) ?? [])[1] ?? "—";
    const body = confirmationLine.replace(/^CONFIRMATIONS OBSERVATION \[[^\]]+\]\s*: ?\s*/i, "").replace(/\. Classement descriptif.*$/i, "");
    lines.push("", `🧩 <b>CONFIRMATIONS INDÉPENDANTES — SETUP ${esc(grade)}</b>`, ...body.split(" ; ").slice(0, 8).map(item => `• ${esc(item)}`), "ℹ️ Observation seulement : aucune incidence sur les décisions Origin.");
  }
  if (s.dxy) {
    const d = s.dxy;
    const corr = d.correlation == null ? "n/d" : `${d.correlation >= 0 ? "+" : ""}${d.correlation.toFixed(2)}`;
    const score = d.score > 0 ? `+${d.score}` : String(d.score);
    const verdict = d.verdict === "confirmation" ? "🟢 CONFIRME" : d.verdict === "contradiction" ? "🟠 CONTREDIT" : d.verdict === "indisponible" ? "⚪ INDISPONIBLE" : "⚪ NEUTRE";
    lines.push("", "💵 <b>DXY INTERMARKET — MODE OBSERVATION</b>", `Score expérimental : <b>${score}/10</b> · ${verdict}`, `Tendance : H1 ${esc(d.h1)} · H4 ${esc(d.h4)} · D1 ${esc(d.d1)}`, `Corrélation glissante actif/DXY : <b>${corr}</b> (${d.samples} observations)`, `Divergence : <b>${esc(d.divergence)}</b>`, `<i>${esc(d.detail)}</i>`, "ℹ️ Score DXY indépendant : aucun effet sur le score officiel, les filtres ou les SL/TP d'Origin.");
  }
  if (s.strategy) lines.push("", `🧠 <b>STRATÉGIE</b> · ${esc(s.strategy)}`);
  const highlights = reasoningHighlights(s.reasoning);
  if (highlights.length) lines.push("", "🔎 <b>POURQUOI CE SETUP ?</b>", ...highlights.map(x => `• <b>${x.label}</b> — ${esc(x.text)}`));
  if (s.votes?.length) lines.push("", "🤖 <b>AVIS IA</b>", ...s.votes.slice(0, 2).map((v) => `• <b>${esc(AI_NAME[v.provider] ?? v.provider)} · ${v.confidence}%</b>${v.reasoning ? ` — ${esc(v.reasoning.slice(0, 115))}` : ""}`));
  lines.push("", `⚙️ Origine : ${sourceLabel(s.source)}`, "📌 Suivi automatique des TP, du stop et de la clôture.", "", DISCLAIMER);
  return lines.join("\n");
}

// Spécifications Exness documentées pour les symboles suivis (compte USD).
// Forex : 100 000 unités/lot ; XAUUSD : 100 oz/lot ; BTCUSD et ETHUSD : 1 coin/lot.
// Pip sizes Exness : Forex 0.0001 (JPY 0.01), XAUUSD 0.01, BTCUSD/ETHUSD 0.1.
// Volumes de référence : 0.01 lot, sauf ETHUSD (minimum Exness : 0.10 lot).
export const REFERENCE_LOT = 0.01;
const referenceLot = (symbol: string): number => symbol === "ETH/USD" ? 0.1 : REFERENCE_LOT;
const CONTRACT_SIZE = 1; // BTC ou ETH par lot pour BTCUSD / ETHUSD
const FOREX = new Set([
  "EUR/USD", "GBP/USD", "USD/JPY", "USD/CAD", "USD/CHF", "AUD/USD",
  "NZD/USD", "EUR/GBP", "EUR/JPY", "EUR/CAD", "GBP/JPY", "GBP/CAD",
]);
export const pipUnit = (symbol: string): number | null => {
  if (FOREX.has(symbol)) return symbol.endsWith("JPY") ? 0.01 : 0.0001;
  if (symbol === "BTC/USD" || symbol === "ETH/USD") return 0.1;
  if (symbol === "XAU/USD") return 0.01;
  return null;
};
const signed = (v: number, digits = 1) => `${v > 0 ? "+" : ""}${v.toFixed(digits)}`;
const priceMove = (direction: string, entry: number, exit: number) => (direction === "BUY" ? exit - entry : entry - exit);
export function estimatedUsd(symbol: string, move: number, rates: FxUsdRates = {}, entryPrice?: number): number | null {
  if (!Number.isFinite(move)) return null;
  if (FOREX.has(symbol)) {
    const pips = move / (symbol.endsWith("JPY") ? 0.01 : 0.0001);
    const quote = symbol.split("/")[1];
    let usdPerPip: number | null = null;
    if (quote === "USD") usdPerPip = 0.10;
    else if (quote === "JPY") {
      const rate = symbol === "USD/JPY" ? entryPrice : rates.USDJPY;
      // 0,01 lot génère 10 JPY/pip ; conversion JPY -> USD = 1 / USDJPY.
      if (rate && rate > 0) usdPerPip = 10 / rate;
    } else if (quote === "CAD") {
      const rate = symbol === "USD/CAD" ? entryPrice : rates.USDCAD;
      if (rate && rate > 0) usdPerPip = 0.1 / rate;
    } else if (quote === "CHF") {
      const rate = symbol === "USD/CHF" ? entryPrice : rates.USDCHF;
      if (rate && rate > 0) usdPerPip = 0.1 / rate;
    } else if (quote === "GBP") {
      if (rates.GBPUSD && rates.GBPUSD > 0) usdPerPip = 0.10 * rates.GBPUSD;
    }
    return usdPerPip == null ? null : pips * usdPerPip;
  }
  if (symbol === "XAU/USD") return move * 100 * REFERENCE_LOT; // 100 oz/lot, volume de référence 0,01 lot
  if (symbol === "BTC/USD" || symbol === "ETH/USD") return move * CONTRACT_SIZE * referenceLot(symbol);
  return null;
}
const formatMove = (symbol: string, direction: string, entry: number, exit: number, rates: FxUsdRates = {}) => {
  const move = priceMove(direction, entry, exit);
  if (symbol === "USTECH") return `${signed(move, 2)} points · P/L $ non estimé (valeur du point BiQuote non vérifiée)`;
  const pip = pipUnit(symbol);
  const usd = estimatedUsd(symbol, move, rates, entry);
  const pips = pip == null ? null : move / pip;
  const lot = referenceLot(symbol);
  return `${pips == null ? `variation ${signed(move, 2)} $` : `${signed(pips)} pips`} · ${usd == null ? "P/L $ non estimé" : `${signed(usd, 2)} $ estimés (${lot.toFixed(2)} lot)`}`;
};

// Message envoyé à chaque changement d'étape ; les montants sont des estimations selon la convention 0,01 lot.
export async function outcomeMessage(
  env: Env, s: { symbol: string; direction: string; entry: number; stop_loss: number; tp1: number | null; tp2?: number | null; tp3?: number | null },
  prevTp: number,
  r: { tp: number; outcome: string },
): Promise<string | null> {
  const rates = await getFxUsdRates(env);
  const who = `<b>${esc(s.symbol)} ${esc(s.direction)}</b>`;
  const fmt = (exit: number | null | undefined) => exit == null ? "" : `\n📊 Résultat estimé : <b>${formatMove(s.symbol, s.direction, s.entry, exit, rates)}</b>`;
  if (r.outcome === "sl") return `🛑 ${who} — Stop Loss touché, position clôturée.${fmt(s.stop_loss)}`;
  if (r.outcome === "tp3") return `🏆 ${who} — TP3 atteint ! Objectif final réalisé, trade clôturé.${fmt(s.tp3)}`;
  if (r.outcome === "expired") return `⏳ ${who} — durée maximale atteinte. ${r.tp > 0 ? `TP${r.tp} atteint(s), puis expiration sans nouveau stop touché` : "Aucun objectif atteint"}. Trade clôturé, résultat classé neutre.`;
  if (r.outcome.startsWith("tp")) {
    const exit = r.tp >= 2 ? s.tp1 : s.entry;
    const resultText = r.tp === 1
      ? "TP1 atteint, puis retour au break-even (BE). Trade clôturé sans TP2."
      : `TP${r.tp} atteint, puis retour sur le stop suiveur placé à TP${r.tp - 1}. Trade clôturé.`;
    return `🔐 ${who} — ${resultText}${fmt(exit)}`;
  }
  if (r.outcome === "open" && r.tp > prevTp) {
    const target = r.tp === 1 ? s.tp1 : r.tp === 2 ? s.tp2 : s.tp3;
    const moved = r.tp === 1 ? `SL déplacé à l'entrée (${s.entry})` : `SL déplacé à TP1 (${n(s.tp1)})`;
    const progress = target == null ? "" : `\n🎯 Niveau TP${r.tp} : <b>${formatMove(s.symbol, s.direction, s.entry, target, rates)}</b>`;
    const secured = r.tp >= 2 && s.tp1 != null ? `\n🔒 Gain protégé au SL suiveur : <b>${formatMove(s.symbol, s.direction, s.entry, s.tp1, rates)}</b>` : "\n🔒 Protection au break-even : 0,00 $";
    return `✅ ${who} — TP${r.tp} atteint ! ${moved}.${progress}${secured}\n⏳ Position toujours suivie.`;
  }
  return null;
}

export const closedMessage = (symbol: string, direction: string) => `🔒 <b>${esc(symbol)} ${esc(direction)}</b> — trade clôturé manuellement. Résultat non comptabilisé faute de prix de sortie.`;

interface DailyTrade {
  symbol: string; direction: string; entry: number | null; stop_loss: number | null; tp1: number | null; tp2: number | null; tp3: number | null;
  outcome: string; source: string; strategy: string | null; created_at: number; closed_at: number | null;
}

/** Envoie une synthèse quotidienne UTC (Burkina Faso = UTC) une seule fois, sans migration D1. */
export async function sendDailySummary(env: Env, now = Date.now()): Promise<void> {
  if (!tgConfigured(env)) return;
  const d = new Date(now);
  // Le cron actuel passe toutes les 2 minutes : envoyer à 20:00 UTC (tolérance jusqu’à 20:02).
  // La clé quotidienne empêche tout doublon si le cron repasse pendant cette fenêtre.
  if (d.getUTCHours() !== 20 || d.getUTCMinutes() > 2) return;
  const rates = await getFxUsdRates(env, now);
  const day = d.toISOString().slice(0, 10);
  const key = `telegram:daily:${day}`;
  if (await env.CACHE.get(key)) return;
  const start = Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 1000);
  const end = start + 86400;
  const created = await env.DB.prepare(
    "SELECT COUNT(*) n FROM signals WHERE user_id IS NULL AND status = 'published' AND created_at >= ? AND created_at < ?"
  ).bind(start, end).first<{ n: number }>();
  const open = await env.DB.prepare(
    "SELECT COUNT(*) n FROM signals WHERE user_id IS NULL AND outcome = 'open' AND created_at < ?"
  ).bind(end).first<{ n: number }>();
  const rows = (await env.DB.prepare(
    "SELECT symbol, direction, entry, stop_loss, tp1, tp2, tp3, outcome, source, strategy, created_at, closed_at FROM signals WHERE user_id IS NULL AND status = 'published' AND closed_at >= ? AND closed_at < ? ORDER BY closed_at DESC"
  ).bind(start, end).all<DailyTrade>()).results;

  const counts: Record<string, number> = {};
  let fxPips = 0, fxCount = 0, goldMove = 0, goldPips = 0, goldCount = 0, cryptoMove = 0, cryptoPips = 0, cryptoCount = 0, estimatedTotalUsd = 0, estimatedUsdCount = 0;
  let grossWinUsd = 0, grossLossUsd = 0, bestPips: number | null = null, worstPips: number | null = null;
  let measuredWins = 0, measuredLosses = 0, neutral = 0;
  const closedDetails: string[] = [];
  const perSymbol = new Map<string, { n: number; wins: number; losses: number; pips: number; measured: number; priceMove: number; priceCount: number; usd: number; usdCount: number }>();
  for (const t of rows) {
    counts[t.outcome] = (counts[t.outcome] ?? 0) + 1;
    if (t.outcome === "tp1" || t.outcome === "tp2" || t.outcome === "tp3") measuredWins++;
    else if (t.outcome === "sl") measuredLosses++;
    else neutral++;
    const stats = perSymbol.get(t.symbol) ?? { n: 0, wins: 0, losses: 0, pips: 0, measured: 0, priceMove: 0, priceCount: 0, usd: 0, usdCount: 0 };
    stats.n++;
    if (t.outcome === "tp1" || t.outcome === "tp2" || t.outcome === "tp3") stats.wins++;
    if (t.outcome === "sl") stats.losses++;
    let exit: number | null = null;
    if (t.outcome === "sl") exit = t.stop_loss;
    else if (t.outcome === "tp1") exit = t.entry; // TP1 puis stop au break-even
    else if (t.outcome === "tp2") exit = t.tp1; // TP2 puis stop suiveur à TP1
    else if (t.outcome === "tp3") exit = t.tp3;
    if (exit != null && t.entry != null) {
      const move = priceMove(t.direction, t.entry, exit);
      const usd = estimatedUsd(t.symbol, move, rates, t.entry ?? undefined);
      if (usd != null) { estimatedTotalUsd += usd; estimatedUsdCount++; stats.usd += usd; stats.usdCount++; }
      const pip = pipUnit(t.symbol);
      if (FOREX.has(t.symbol) && pip) {
        const p = move / pip; fxPips += p; fxCount++; stats.pips += p; stats.measured++;
        if (usd != null) { if (usd > 0) grossWinUsd += usd; else if (usd < 0) grossLossUsd += Math.abs(usd); }
        bestPips = bestPips == null ? p : Math.max(bestPips, p); worstPips = worstPips == null ? p : Math.min(worstPips, p);
      }
      else if (t.symbol === "XAU/USD" && pip) { goldMove += move; goldPips += move / pip; goldCount++; stats.pips += move / pip; stats.measured++; }
      else if ((t.symbol === "BTC/USD" || t.symbol === "ETH/USD") && pip) { cryptoMove += move; cryptoCount++; const p = move / pip; cryptoPips += p; stats.pips += p; stats.measured++; }
    }
    perSymbol.set(t.symbol, stats);
    const icon = t.outcome === "sl" ? "🔴" : t.outcome === "tp3" ? "🏆" : t.outcome === "tp2" ? "🟢" : "🟡";
    const label = t.outcome === "sl" ? "SL" : t.outcome === "tp3" ? "TP3" : t.outcome === "tp2" ? "TP2 puis stop suiveur" : t.outcome === "tp1" ? "TP1 / break-even" : t.outcome === "expired" ? "Expiration" : "Clôture manuelle";
    let detail = `${icon} ${esc(t.symbol)} ${esc(t.direction)} — ${label}`;
    if (exit != null && t.entry != null) {
      const move = priceMove(t.direction, t.entry, exit);
      detail += ` : <b>${formatMove(t.symbol, t.direction, t.entry, exit, rates)}</b>`;
    }
    closedDetails.push(detail);
  }
  const closed = rows.length;
  const winRate = summarizeCounts(counts).win_rate; // définition unique du site (TP1+ atteint, break-even compté gagnant)
  const lines = [
    `📊 <b>BILAN TRADING DU ${day} (UTC)</b>`, "",
    `📨 Nouveaux signaux publiés : <b>${created?.n ?? 0}</b>`,
    `🔒 Positions clôturées aujourd'hui : <b>${closed}</b>`,
    `🟢 Gagnants (TP1/TP2/TP3) : <b>${measuredWins}</b>`,
    `🔴 Perdants (SL) : <b>${measuredLosses}</b>`,
    `🟡 Neutres (expiration ou clôture manuelle) : <b>${neutral}</b>`,
    `📈 Taux de réussite* : <b>${winRate == null ? "—" : `${winRate}%`}</b>`,
    `⏳ Positions encore ouvertes : <b>${open?.n ?? 0}</b>`,
    "", "<b>📏 PERFORMANCE MESURÉE</b>",
    `💵 P/L estimé total (volumes de référence) : <b>${estimatedUsdCount ? `${signed(estimatedTotalUsd, 2)} $` : "—"}</b>`,
    `💱 Forex : <b>${fxCount ? `${signed(fxPips)} pips` : "aucun trade clôturé avec sortie mesurable"}</b>`,
    `📐 Moyenne Forex/trade : <b>${fxCount ? `${signed(fxPips / fxCount)} pips` : "—"}</b>`,
    `⚖️ Profit factor Forex (USD estimés) : <b>${grossLossUsd > 0 ? (grossWinUsd / grossLossUsd).toFixed(2) : grossWinUsd > 0 ? "∞" : "—"}</b>`,
    `🥇 Meilleur / pire trade Forex : <b>${bestPips == null ? "—" : `${signed(bestPips)} / ${signed(worstPips ?? 0)} pips`}</b>`,
    `🥇 Or : <b>${goldCount ? `${signed(goldPips)} pips · ${signed(goldMove, 2)} $ de variation (${goldCount} trade(s))` : "—"}</b>`,
    `₿ Crypto : <b>${cryptoCount ? `${signed(cryptoPips)} pips · ${signed(cryptoMove, 2)} $ de variation (${cryptoCount} trade(s))` : "—"}</b>`,
  ];
  if (closedDetails.length) {
    lines.push("", "<b>🧾 DÉTAIL DES CLÔTURES</b>", ...closedDetails.slice(0, 10));
    if (closedDetails.length > 10) lines.push(`<i>… et ${closedDetails.length - 10} autre(s) clôture(s)</i>`);
  }
  if (perSymbol.size) {
    lines.push("", "<b>🔎 DÉTAIL PAR ACTIF</b>");
    for (const [symbol, st] of [...perSymbol.entries()].sort((a, b) => b[1].n - a[1].n)) {
      const unit = pipUnit(symbol);
      const performance = unit && st.measured ? ` · ${signed(st.pips)} pips` : st.priceCount ? ` · ${signed(st.priceMove, 2)} ${symbol === "USTECH" ? "points" : "$ de mouvement"}` : "";
      const usdPerformance = st.usdCount ? ` · ${signed(st.usd, 2)} $ estimés` : "";
      lines.push(`• ${esc(symbol)} : ${st.n} clôture(s), ${st.wins} gagnant(s), ${st.losses} SL${performance}${usdPerformance}`);
    }
  }
  const strategies = [...new Set(rows.map((r) => r.strategy).filter((x): x is string => !!x))];
  lines.push("", "<b>🧠 STRATÉGIES UTILISÉES</b>", strategies.length ? strategies.slice(0, 6).map((x) => `• ${esc(x.slice(0, 120))}`).join("\n") : "Aucune position clôturée aujourd'hui.");
  lines.push("", "<i>*P/L estimé sur les volumes de référence : 0,01 lot (Forex, XAUUSD, BTCUSD) et 0,10 lot (ETHUSD, minimum Exness). Compte de référence USD. Forex : 100 000 unités/lot ; pip 0,0001 ou 0,01 pour JPY ; conversion des devises de cotation non USD avec les taux récents (cache 5 min). XAUUSD : contrat 100 oz/lot, pip 0,01. BTCUSD et ETHUSD : contrat 1 coin/lot, pip 0,10. Montants estimés hors commissions, spread, swaps et slippage ; ils ne remplacent pas le P/L affiché par Exness. Les niveaux de prix et la logique SL/TP d'Origin ne sont pas modifiés.</i>", DISCLAIMER);
  const result = await tgSend(env, lines.join("\n"));
  if (result.ok) await env.CACHE.put(key, "sent", { expirationTtl: 3 * 86400 });
  else console.error("telegram daily summary", result.errors.join(" | "));
}
