import { SYMBOLS, CFG, SymbolCfg, PROFILES, Profile } from "./config";
import { Candle, Dir, Evaluation } from "./types";
import { Analysis, buildAnalysis, evaluate, roundP } from "./analyze";
import { getBundle, getOutcomeCandles } from "../lib/prices";
import { isMarketOpen } from "./sessions";
import { evaluateOutcome, Sig } from "./outcome";
import { getCalendar, getMacroContext, newsBlock, upcomingEvents, fundamentalBias, CalEvent } from "../lib/macro";
import { askAIs, askSecondOpinion, configuredAIs, consensus } from "../lib/ai";
import { getIntermarket } from "../lib/intermarket";
import { observeDxy, dxyObservationText } from "../lib/dxy-observer";
import { cacheGet, cacheSet, cachePurge } from "../lib/cache";
import { newId } from "../lib/auth";
import { notify, signalMessage, outcomeMessage } from "../lib/telegram";
import { captureSetup, ensureLearningRecord, recordLearningOutcome } from "./learning";
import { refreshAdaptiveLearning } from "./adaptive-learning";
import { detectSetupConfirmations, confirmationsText } from "./confirmations";
import { observeMarketRegime, regimeObservationText } from "./regime-observer";
import { notifyRegimeChange } from "./regime-notifications";
import { validateEntryMaturity } from "./entry-validation";

export interface RunResult { symbol: string; status: string; score: number; note: string }

const HOUR = 3_600_000;
const isUnique = (e: unknown) => /UNIQUE constraint/i.test(String((e as Error)?.message ?? e));

export { isMarketOpen, evaluateOutcome };

export function getProfile(env: Env): Profile {
  const p = PROFILES[(env.PROFILE ?? "adaptive").toLowerCase()] ?? PROFILES.adaptive;
  const ms = Number(env.MIN_SCORE);
  return Number.isFinite(ms) && ms > 0 ? { ...p, minScore: ms } : p;
}

/** Profil recalculé par direction : l'adaptativité ne peut jamais lever les filtres
 * de news, marché ouvert, signal déjà ouvert ou risque maximal. */
export function adaptiveProfile(an: Analysis, dir: Dir, base: Profile = PROFILES.adaptive): Profile {
  if (base.name !== "adaptive") return base;
  const wanted = dir === "BUY" ? "up" : "down";
  const opposite = dir === "BUY" ? "down" : "up";
  const h4 = an.h4.trend, d1 = an.d1.trend;
  const bothAligned = h4 === wanted && d1 === wanted;
  const h4Aligned = h4 === wanted && d1 !== opposite;
  const bothMixed = h4 === "mixed" && d1 === "mixed";
  // Ratio ATR H1 / (ATR H4 ramené à une heure) : mesure simple du régime de volatilité.
  const volRatio = an.h4.atr > 0 ? an.atr / (an.h4.atr / 2) : 1;
  const highVol = volRatio > 1.45, lowVol = volRatio < 0.70;
  let next: Profile;
  if (bothAligned) next = { ...base, minScore: Math.max(base.minScore, 46), poiTolAtr: 0.60, poiRecentBars: 3, htfD1Only: true, minRoomR: 1.4 };
  else if (h4Aligned) next = { ...base, minScore: Math.max(base.minScore, 51), poiTolAtr: 0.50, poiRecentBars: 2, htfD1Only: true, minRoomR: 1.6 };
  else if (bothMixed) next = { ...base, minScore: Math.max(base.minScore, 57), poiTolAtr: 0.35, poiRecentBars: 1, htfD1Only: false, minRoomR: 1.8 };
  else next = { ...base, minScore: Math.max(base.minScore, 64), poiTolAtr: 0.25, poiRecentBars: 0, htfD1Only: false, minRoomR: 2.0 };
  // Volatilité extrême : plus de marge et de confluence exigées. Marché très calme : légère prudence.
  if (highVol) return { ...next, minScore: Math.min(90, next.minScore + 4), minRoomR: next.minRoomR + 0.2 };
  if (lowVol) return { ...next, minScore: Math.min(90, next.minScore + 2), minRoomR: next.minRoomR + 0.1 };
  return next;
}

// Un trade reste « ouvert » (et bloque l'actif) tant qu'il n'a pas atteint son résultat : SL, TP3, stop suiveur ou expiration.
async function trackOutcomes(env: Env, now: number): Promise<boolean> {
  // Répare toute ligne manquante (y compris un signal déjà clôturé) sans modifier les lignes existantes.
  await ensureLearningRecord(env).catch(e => console.error("learning coverage recovery", e));
  const rows = (await env.DB.prepare(
    "SELECT id, symbol, direction, entry, stop_loss, tp1, tp2, tp3, tp_reached, progress_at, created_at FROM signals WHERE outcome = 'open' AND entry IS NOT NULL AND stop_loss IS NOT NULL AND tp1 IS NOT NULL"
  ).all<Sig>()).results;
  const bySymbol = new Map<string, Sig[]>();
  for (const r of rows) bySymbol.set(r.symbol, [...(bySymbol.get(r.symbol) ?? []), r]);
  let changed = false;
  let learningChanged = false;
  for (const [symbol, sigs] of bySymbol) {
    const cfg = SYMBOLS.find((x) => x.symbol === symbol);
    if (!cfg) continue;
    const oldest = Math.min(...sigs.map((x) => x.created_at)) * 1000;
    let history: { candles: Candle[]; candleMs: number };
    try { history = await getOutcomeCandles(env, cfg, oldest - HOUR, now); } catch (e) { console.error("suivi", symbol, (e as Error).message); continue; }
    for (const s of sigs) {
      // Répare une capture manquante sans interrompre le suivi du trade.
      await ensureLearningRecord(env, s.id).catch(e => console.error("learning recovery", s.id, e));
      const r = evaluateOutcome(s, history.candles, now, history.candleMs);
      if (r.outcome !== "open" || r.tp !== s.tp_reached) {
        await env.DB.prepare("UPDATE signals SET tp_reached = ?, outcome = ?, progress_at = ?, closed_at = CASE WHEN ? = 'open' THEN NULL ELSE ? END WHERE id = ?")
          .bind(r.tp, r.outcome, r.progressAt ?? s.progress_at ?? null, r.outcome, Math.floor(now / 1000), s.id).run();
        await recordLearningOutcome(env, s.id, r.outcome, r.tp, r.outcome === "open" ? null : Math.floor(now / 1000)).catch(e => console.error("learning outcome", e));
        if (r.outcome === "sl" || r.outcome === "tp1" || r.outcome === "tp2" || r.outcome === "tp3") learningChanged = true;
        changed = true;
        const msg = await outcomeMessage(env, s, s.tp_reached, r);
        if (msg) await notify(env, msg);
      }
    }
  }
  // Un seul recalcul D1 après le lot de clôtures : pas de scan ni de requête marché supplémentaire.
  if (learningChanged) await refreshAdaptiveLearning(env).catch(e => console.error("Origin adaptive learning refresh", e));
  return changed;
}

// ---------- Prompts soumis aux IA ----------
const ts = (s: Analysis["h1"]) => `clôture ${s.close.toFixed(2)}, MM50 ${s.sma50.toFixed(2)}, MM${s.slowPeriod} ${s.smaSlow.toFixed(2)}, tendance ${s.trend}, RSI ${s.rsi.toFixed(0)}`;

function buildPrompt(s: SymbolCfg, an: Analysis, ev: Evaluation, macro: string, cal: CalEvent[], now: number, losses: string): string {
  const candles = an.lastCandles.map((c) => `${new Date(c.t).toISOString().slice(5, 13)}h O${c.o} H${c.h} L${c.l} C${c.c}`).join("\n");
  return `ACTIF : ${s.symbol} (${s.label}) — prix ${an.price} — ATR H1 ${an.atr.toFixed(2)}
SETUP CANDIDAT : ${ev.dir} | entrée ${ev.entry} | SL ${ev.sl} | TP1 ${ev.tps[0]} / TP2 ${ev.tps[1]} / TP3 ${ev.tps[2]} | score moteur ${ev.score}/100
CONFLUENCES DÉTECTÉES : ${ev.reasons.join(" ; ")}
TENDANCE : H1 (${ts(an.h1)}) | H4 (${ts(an.h4)}) | D1 (${ts(an.d1)})
STRUCTURE H1 : ${an.structure.trend}${an.structure.event ? `, ${an.structure.event.type} ${an.structure.event.dir} il y a ${an.structure.event.barsAgo} bougies` : ""} | Wyckoff : ${an.wyckoff.phase}${an.wyckoff.event ? ` (${an.wyckoff.event})` : ""} | Position dans le range : ${Math.round(an.pd.pos * 100)} %
FIGURES : ${an.patterns.length ? an.patterns.map((p) => `${p.name} ${p.dir}${p.confirmed ? " confirmé" : " en formation"}`).join(", ") : "aucune"}
ICT/SMC/CRT : ${an.structure.event ? `${an.structure.event.type} ${an.structure.event.dir} @ ${an.structure.event.level}` : "pas de cassure récente"} ; BSL=${an.eq.highs.join(",") || "—"} ; SSL=${an.eq.lows.join(",") || "—"} ; CRT=${an.crt ? `${an.crt.dir} range ${an.crt.low}-${an.crt.high}, sweep ${an.crt.sweepExtreme}` : "aucun"} ; Killzone=${an.killzone.active ? an.killzone.name : "inactive"} ; dealing range ${an.pd.lo}-${an.pd.hi}, EQ=${an.pd.eq}, position=${Math.round(an.pd.pos * 100)} %.
Zones H1 : ${an.zones.slice(-12).map(z => `${z.kind} ${z.dir} ${z.bottom}-${z.top} (${z.touches} retest(s))`).join(" ; ") || "aucune"}
BOUGIES H1 RÉCENTES :\n${candles}
NEWS ÉCONOMIQUES (devises ${s.currencies.join("/")}) :\n${upcomingEvents(cal, s.currencies, now)}
CONTEXTE MACRO & GÉOPOLITIQUE :\n${macro}
${losses}Confirme ou rejette ce setup ${ev.dir}. Réponds uniquement en JSON.`;
}


async function recentLosses(env: Env, symbol: string): Promise<string> {
  const rows = (await env.DB.prepare("SELECT direction, entry, reasoning FROM signals WHERE symbol = ? AND outcome = 'sl' ORDER BY created_at DESC LIMIT 3").bind(symbol).all<{ direction: string; entry: number; reasoning: string | null }>()).results;
  return rows.length ? `ERREURS RÉCENTES À ÉVITER (setups stoppés) :\n${rows.map((r) => `- ${r.direction} à ${r.entry} : ${(r.reasoning ?? "").split("\n")[0].slice(0, 160)}`).join("\n")}\n\n` : "";
}

const SOLO = " (validé par une seule IA disponible : seuil de confiance relevé)";

// ---------- Analyse d'un actif ----------
async function analyzeOne(env: Env, s0: SymbolCfg, now: number, cal: { ok: boolean; events: CalEvent[] }, newsFilterEnabled = true): Promise<RunResult | null> {
  const s = s0;
  // La dernière bougie H1 clôturée doit être celle de l'heure précédente : son heure d'OUVERTURE a 60 à 119 min d'âge selon la minute courante.
  // (l'ancien seuil de 75 min rejetait toute analyse lancée après la 15e minute de l'heure, ex. « Analyser maintenant »)
  const maxAge = s.session === "us" ? 9_000_000 : 7_500_000;
  const bundle = await getBundle(env, s, now, maxAge);
  const { m15, h1, h4, d1 } = bundle;
  if (h1.length === 0 || now - h1[h1.length - 1].t > maxAge || m15.length < 40 || now - m15[m15.length - 1].t > 30 * 60_000) {
    const k = `try:${s.symbol}:${Math.floor(now / HOUR)}`;
    const n = Number(await cacheGet(env, k) ?? 0) + 1;
    await cacheSet(env, k, String(n), 7200);
    if (n < 3) return null; // données pas encore publiées : on réessaie au prochain passage (sans marquer l'heure comme analysée)
    const note = "données H1 ou M15 non à jour après 3 essais (jour férié ? flux en retard ?) : actif ignoré jusqu'à l'heure suivante";
    await env.DB.prepare("INSERT INTO analysis_log (symbol, ts, status, dir, score, gates, ai, note) VALUES (?, ?, 'stale', NULL, 0, '[]', NULL, ?)").bind(s.symbol, Math.floor(now / 1000), note).run();
    await env.DB.prepare("INSERT INTO analysis_state (symbol, last_hour) VALUES (?, ?) ON CONFLICT(symbol) DO UPDATE SET last_hour = excluded.last_hour").bind(s.symbol, Math.floor(now / HOUR)).run();
    return { symbol: s.symbol, status: "stale", score: 0, note };
  }
  const an = buildAnalysis(s.symbol, h1, h4, d1, now, m15);
  // Observation indépendante : informative uniquement, sans effet sur Origin ou Shadow.
  const observedRegime = observeMarketRegime(h1, h4, d1);
  const regimeObservation = regimeObservationText(observedRegime);
  // Notification Telegram indépendante : réglage administrateur, sans incidence sur Origin/Shadow.
  // Par défaut activé pour préserver le comportement existant ; désactivable depuis Admin.
  const regimeNotificationsEnabled = await env.CACHE.get("admin:notifications:regime:enabled");
  if (regimeNotificationsEnabled !== "false") {
    await notifyRegimeChange(env, s.symbol, observedRegime);
  }
  // Règle : 1 seul trade par actif, suivi jusqu'à son résultat (SL / TP / stop suiveur / expiration) avant tout nouveau signal.
  const open = await env.DB.prepare("SELECT COUNT(*) n FROM signals WHERE symbol = ? AND outcome = 'open' AND user_id IS NULL").bind(s.symbol).first<{ n: number }>();
  const inter = await getIntermarket(env, s, now);
  const fundamental = fundamentalBias(cal.events, s.symbol, now);
  const combinedBias = Math.max(-1, Math.min(1, 0.5 * inter.bias + 0.5 * fundamental.bias));
  const ctx = {
    inter: combinedBias,
    // Filtre News indépendant, pilotable depuis Admin. Activé : fail-closed si calendrier indisponible.
    // Désactivé : aucune barrière temporelle News ; le contexte fondamental disponible reste calculé.
    newsBlock: !newsFilterEnabled ? null : cal.ok ? newsBlock(cal.events, s.currencies, now, CFG.newsBeforeMin, CFG.newsAfterMin) : "calendrier économique indisponible : publication suspendue",
    marketOpen: isMarketOpen(s, now), hasOpen: (open?.n ?? 0) > 0, p: getProfile(env),
  };
  const baseProfile = getProfile(env);
  const evals = (["BUY", "SELL"] as Dir[]).map((d) => evaluate(an, d, { ...ctx, p: adaptiveProfile(an, d, baseProfile) })).sort((a, b) => Number(b.passed) - Number(a.passed) || b.score - a.score);
  const best = evals[0];
  const dxyFinal = await observeDxy(env, bundle.d1, best.dir, now);
  const dxyText = dxyObservationText(dxyFinal);
  // Module descriptif indépendant : ne touche jamais aux évaluations/gates Origin.
  const setupConfirmations = detectSetupConfirmations(an, best.dir);
  const confirmationsObservation = confirmationsText(setupConfirmations);
  // Couche indépendante avant publication : ne modifie ni evaluate()/Origin ni Shadow.
  const entryValidation = validateEntryMaturity(
    m15, best.dir, observedRegime,
    an.m15.structure.event ? { dir: an.m15.structure.event.dir, barsAgo: an.m15.structure.event.barsAgo } : null,
    an.m15.displacement ? { dir: an.m15.displacement.dir, barsAgo: an.m15.displacement.barsAgo } : null,
    now,
  );
  let status = "rejected", note = best.gates.filter((g) => !g.ok).map((g) => g.name).join(", ") || "—";
  if (best.passed) note = `Origin validé ; confirmation indépendante : ${entryValidation.reason}`;
  let aiLog: Record<string, unknown> | null = null;

  // Chemin 1 : setup détecté par les règles, validé par les IA
  if (best.passed) {
    if (env.AUTONOMOUS_ONLY === "true" || env.HYBRID_GPT === "true" || configuredAIs(env).length === 0) {
      // Mode autonome ou hybride : les règles gardent la main ; l’IA configurée ne fournit qu’un second avis facultatif.
      try {
        let reasoning = `${best.reasons.join(" · ")}\nVALIDATION INDÉPENDANTE : ${entryValidation.reason} (${entryValidation.path})\n${entryValidation.diagnostics.join(" ; ")}\n${confirmationsObservation}\n${dxyText}\nFondamental : ${fundamental.detail}\nIntermarchés : ${inter.text}\nPublication par moteur autonome ; le second avis IA est complémentaire et ne bloque jamais le signal.`;
        let hybridVerdict: Awaited<ReturnType<typeof askSecondOpinion>>["verdict"] = null;
        let hybridError: string | null = null;
        if (env.HYBRID_GPT === "true" && (env.OPENAI_API_KEY || env.DEEPSEEK_API_KEY)) {
          const macro = `${await getMacroContext(env)}\n\n${inter.text}\n\n${fundamental.detail}`;
          const gpt = await askSecondOpinion(env, buildPrompt(s, an, best, macro, cal.events, now, await recentLosses(env, s.symbol)));
          hybridVerdict = gpt.verdict; hybridError = gpt.error;
          if (hybridVerdict) reasoning += `\nSecond avis IA (${hybridVerdict.provider.split(":")[0]} : ${hybridVerdict.decision}, confiance ${hybridVerdict.confidence}/100) : ${hybridVerdict.reasoning}`;
          else reasoning += `\nAvis IA indisponible : ${hybridError ?? "erreur inconnue"}. Le moteur autonome reste prioritaire.`;
        }
        const signalId = newId();
        await env.DB.prepare(
          `INSERT INTO signals (id, symbol, direction, entry, stop_loss, tp1, tp2, tp3, confidence, strategy, rr_ratio, source, user_id, status, timeframe, score, reasoning, ai_votes, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'auto', NULL, 'published', 'H1', ?, ?, ?, ?)`
        ).bind(signalId, s.symbol, best.dir, best.entry, best.sl, best.tps[0], best.tps[1], best.tps[2], best.score, best.tags.join(" + "), best.rr,
          best.score, reasoning, JSON.stringify(hybridVerdict ? [{ provider: hybridVerdict.provider.split(":")[0], decision: hybridVerdict.decision, confidence: hybridVerdict.confidence, macro: hybridVerdict.macro, reasoning: hybridVerdict.reasoning, risks: hybridVerdict.risks }] : []), Math.floor(now / 1000)).run();
        await captureSetup(env, signalId, "auto", best.tags.join(" + "), best.score, best.score, best, an, Math.floor(now / 1000)).catch(async e => { console.error("learning capture", e); await ensureLearningRecord(env, signalId).catch(recovery => console.error("learning fallback", recovery)); });
        status = "published"; note = hybridVerdict ? `moteur autonome + second avis IA (${hybridVerdict.provider.split(":")[0]} : ${hybridVerdict.decision})` : hybridError ? `moteur autonome ; second avis IA indisponible (${hybridError})` : "setup validé par le moteur autonome gratuit";
        await notify(env, await signalMessage(env, { votes: hybridVerdict ? [{ provider: hybridVerdict.provider.split(":")[0], confidence: hybridVerdict.confidence, reasoning: `${hybridVerdict.decision} — ${hybridVerdict.reasoning}` }] : [], symbol: s.symbol, direction: best.dir, entry: best.entry, stop_loss: best.sl, tp1: best.tps[0], tp2: best.tps[1], tp3: best.tps[2], confidence: best.score, rr_ratio: best.rr, strategy: best.tags.join(" + "), reasoning, dxy: dxyFinal, source: "auto" }));
      } catch (e) {
        if (!isUnique(e)) throw e;
        status = "rejected"; note = "un trade est déjà ouvert sur cet actif";
      }
    } else {
      const macro = `${await getMacroContext(env)}\n\n${inter.text}\n\n${fundamental.detail}`;
      const { verdicts, errors } = await askAIs(env, buildPrompt(s, an, best, macro, cal.events, now, await recentLosses(env, s.symbol)));
      const cons = consensus(verdicts, best.dir);
      aiLog = { verdicts, errors, consensus: cons.reason };
      if (cons.ok) {
        const avg = cons.agree.reduce((a, v) => a + v.confidence, 0) / cons.agree.length;
        const conf = Math.min(99, Math.round(0.5 * best.score + 0.5 * avg));
        const top = [...cons.agree].sort((a, b) => b.confidence - a.confidence)[0];
        try {
          const signalId = newId();
          await env.DB.prepare(
            `INSERT INTO signals (id, symbol, direction, entry, stop_loss, tp1, tp2, tp3, confidence, strategy, rr_ratio, source, user_id, status, timeframe, score, reasoning, ai_votes, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'auto', NULL, 'published', 'H1', ?, ?, ?, ?)`
          ).bind(signalId, s.symbol, best.dir, best.entry, best.sl, best.tps[0], best.tps[1], best.tps[2], conf, best.tags.join(" + "), best.rr,
            best.score, `${best.reasons.join(" · ")}\nVALIDATION INDÉPENDANTE : ${entryValidation.reason} (${entryValidation.path})\n${entryValidation.diagnostics.join(" ; ")}\n${confirmationsObservation}\n${dxyText}\nIA : ${top.reasoning}${verdicts.length === 1 ? SOLO : ""}`,
            JSON.stringify(cons.agree.map((v) => ({ provider: v.provider.split(":")[0], decision: v.decision, confidence: v.confidence, reasoning: v.reasoning.slice(0, 400) }))), Math.floor(now / 1000)).run();
          await captureSetup(env, signalId, "auto", best.tags.join(" + "), best.score, conf, best, an, Math.floor(now / 1000)).catch(async e => { console.error("learning capture", e); await ensureLearningRecord(env, signalId).catch(recovery => console.error("learning fallback", recovery)); });
          status = "published"; note = cons.reason;
          await notify(env, await signalMessage(env, { votes: cons.agree.map((v) => ({ provider: v.provider.split(":")[0], confidence: v.confidence, reasoning: v.reasoning })), symbol: s.symbol, direction: best.dir, entry: best.entry, stop_loss: best.sl, tp1: best.tps[0], tp2: best.tps[1], tp3: best.tps[2], confidence: conf, rr_ratio: best.rr, strategy: best.tags.join(" + "), reasoning: `${best.reasons.join(" · ")}\nVALIDATION INDÉPENDANTE : ${entryValidation.reason} (${entryValidation.path})\n${entryValidation.diagnostics.join(" ; ")}\n${confirmationsObservation}\n${dxyText}\nIA : ${top.reasoning}`, dxy: dxyFinal, source: "auto" }));
        } catch (e) {
          if (!isUnique(e)) throw e;
          status = "rejected"; note = "un trade est déjà ouvert sur cet actif";
        }
      } else { status = "ai_rejected"; note = cons.reason; }
    }
  }

  // Aucun canal de signaux IA indépendant : Origin reste l'unique moteur de production.
  // Le second avis IA facultatif du chemin hybride ci-dessus reste intégré à Origin.

  await env.DB.prepare("INSERT INTO analysis_log (symbol, ts, status, dir, score, gates, ai, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(s.symbol, Math.floor(now / 1000), status, best.dir, best.score, JSON.stringify([...best.gates, { name: "observation anti-faux-mouvement (non bloquante)", ok: true, detail: `${entryValidation.allowed ? "confirmation positive" : "alerte / confirmation absente"} : ${entryValidation.reason}` }]), aiLog ? JSON.stringify(aiLog) : null, `${note} · confirmation indépendante : ${entryValidation.reason} · voie : ${entryValidation.path} · ${regimeObservation} · données : ${bundle.source} · ${dxyText}`.slice(0, 900)).run();
  await env.DB.prepare("INSERT INTO analysis_state (symbol, last_hour) VALUES (?, ?) ON CONFLICT(symbol) DO UPDATE SET last_hour = excluded.last_hour")
    .bind(s.symbol, Math.floor(now / HOUR)).run();
  return { symbol: s.symbol, status, score: best.score, note };
}

// ---------- Point d'entrée Origin (cron + administration) ----------
async function runEngineCore(env: Env, opts: { force?: boolean; symbol?: string } = {}): Promise<RunResult[]> {
  const now = Date.now(), hour = Math.floor(now / HOUR), minute = new Date(now).getUTCMinutes();
  const results: RunResult[] = [];
  let changed = false;
  await cachePurge(env);
  if (minute < 5) await env.DB.prepare("DELETE FROM analysis_log WHERE ts < ?").bind(Math.floor(now / 1000) - 7 * 86400).run();

  // Suivi des résultats : au plus toutes les 25 min (économise les crédits de données)
  if (opts.force || !(await cacheGet(env, "trk:last"))) {
    await cacheSet(env, "trk:last", "1", 25 * 60);
    changed = await trackOutcomes(env, now).catch((e) => { console.error("suivi des résultats", e); return false; });
  }
  if (await cacheGet(env, "data:pause")) {
    if (changed) await env.CACHE.delete("signals:latest");
    if (opts.symbol) results.push({ symbol: opts.symbol, status: "skipped", score: 0, note: "fournisseur de données en pause (quota/erreur) — réessayer plus tard" });
    return results;
  } // quota de données épuisé // quota de données épuisé
  const cal = await getCalendar(env);
  // Activé par défaut pour préserver le comportement actuel.
  const newsFilterEnabled = (await env.CACHE.get("admin:trading:news-filter:enabled").catch(() => null)) !== "false";

  const due: Array<{ s: SymbolCfg; last: number }> = [];
  // Les réglages sont écrits dans KV par l'onglet Actifs (admin.ts) : les lire au même endroit.
  // (Avant : lecture dans le cache D1, donc l'interrupteur n'avait aucun effet sur le moteur.)
  const assetFlagsRaw = await env.CACHE.get("admin:assets-enabled:v1").catch(() => null) ?? await cacheGet(env, "admin:assets-enabled:v1");
  let assetFlags: Record<string, boolean> = {};
  if (assetFlagsRaw) { try { assetFlags = JSON.parse(assetFlagsRaw) as Record<string, boolean>; } catch { assetFlags = {}; } }
  for (const s of SYMBOLS) {
    if (opts.symbol && s.symbol !== opts.symbol) continue;
    // Contrôle opérationnel uniquement : ne change ni les règles d'Origin ni le Shadow.
    // Les actifs existants restent activés par défaut ; USTECH reste désactivé pour les tests.
    const enabled = Object.prototype.hasOwnProperty.call(assetFlags, s.symbol)
      ? assetFlags[s.symbol] !== false
      : s.symbol !== "USTECH";
    // Analyse manuelle d'un actif précis (bouton « Analyser maintenant ») : on la laisse passer même si
    // l'actif est désactivé pour le cron (ex. USTECH, désactivé par défaut pour les tests).
    const manualPick = Boolean(opts.force && opts.symbol);
    if (!enabled && !manualPick) {
      if (opts.symbol) results.push({ symbol: s.symbol, status: "skipped", score: 0, note: "actif désactivé (onglet Actifs)" });
      continue;
    }
    if (!opts.force && !isMarketOpen(s, now)) continue;
    if (!opts.force && await cacheGet(env, `dis:${s.symbol}`)) continue; // actif désactivé (formule de données insuffisante)
    const st = await env.DB.prepare("SELECT last_hour FROM analysis_state WHERE symbol = ?").bind(s.symbol).first<{ last_hour: number }>();
    if (opts.force || ((!st || st.last_hour < hour) && minute >= 1)) due.push({ s, last: st?.last_hour ?? 0 });
  }
  due.sort((a, b) => a.last - b.last);
  const max = opts.force ? due.length : Number(env.MAX_PER_RUN) || CFG.maxPerRun;
  for (const { s } of due.slice(0, max)) {
    try {
      const r = await analyzeOne(env, s, now, cal, newsFilterEnabled);
      if (r) { results.push(r); if (r.status === "published" || r.status === "ai_signal") changed = true; }
    } catch (e) {
      const msg = String((e as Error).message).slice(0, 300);
      console.error("analyse", s.symbol, msg);
      const planErr = /plan-required|market-not-in-plan|plan-ended|key-withheld|account-required|key-unknown|key-missing|source de données indisponible/i.test(msg);
      // Plan de données insuffisant : 12 h. Panne passagère (429, blocage, réseau) : 30 min, pour ne pas marteler les fournisseurs.
      await cacheSet(env, `dis:${s.symbol}`, msg, planErr ? 12 * 3600 : 1800);
      await env.DB.prepare("INSERT INTO analysis_log (symbol, ts, status, dir, score, gates, ai, note) VALUES (?, ?, 'error', NULL, 0, '[]', NULL, ?)")
        .bind(s.symbol, Math.floor(now / 1000), `actif en pause ${planErr ? "12 h" : "30 min"} — ${msg}`.slice(0, 400)).run();
      if (/allowance-exhausted/i.test(msg)) await cacheSet(env, "data:pause", msg, 3600);
      results.push({ symbol: s.symbol, status: "error", score: 0, note: msg });
    }
  }
  if (opts.symbol && !results.length) {
    const known = SYMBOLS.some((s) => s.symbol === opts.symbol);
    results.push({ symbol: opts.symbol, status: "skipped", score: 0, note: known ? "aucune analyse lancée (actif non éligible)" : "actif inconnu" });
  }
  if (changed) await env.CACHE.delete("signals:latest"); // le flux public n'est invalidé que s'il a changé (économise les écritures KV)
  return results;
}


/** Origin est l'unique moteur d'analyse et de production. Shadow V2 n'est jamais lancé
 * dans le cycle marché ; son apprentissage passif est recalculé uniquement après clôture. */
export async function runEngine(env: Env, opts: { force?: boolean; symbol?: string } = {}): Promise<RunResult[]> {
  return runEngineCore(env, opts);
}
