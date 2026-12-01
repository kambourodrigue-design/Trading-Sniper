import { refreshAdaptiveLearning } from "./adaptive-learning";
import { SYMBOLS, CFG, V2_MIN_SCORE } from "./config";
import { getBundle, getOutcomeCandles } from "../lib/prices";
import { getCalendar, getMacroContext, newsBlock } from "../lib/macro";
import { assessFundamentals } from "./fundamental-engine";
import { isMarketOpen } from "./sessions";
import { evaluateOutcome, Sig } from "./outcome";
import { newId } from "../lib/auth";
import { detectLiquiditySetup } from "./liquidity-engine";
import { cacheGet, cacheSet } from "../lib/cache";
import { tgConfigured, tgSend } from "../lib/telegram";
import { adjustedShadowScore, meetsShadowScoreThreshold, rankShadowCandidates, ShadowCandidate } from "./shadow-selection";

const HOUR = 3_600_000;
const SLOT = 15 * 60_000; // cadence de détection M15
const SHADOW_BATCH_SIZE = 3; // limite les appels marché par invocation Worker
const SHADOW_BATCH_COUNT = Math.ceil(SYMBOLS.length / SHADOW_BATCH_SIZE);

/**
 * V2 Liquidity Intelligence is an independent rule-based detector.
 * It consumes the same market candles as Origin but does not call Origin's evaluate()
 * and writes only to shadow_signals / shadow_runs.
 */
export async function runShadowEngine(env: Env, opts: { force?: boolean; symbol?: string } = {}) {
  const now = Date.now();
  const cal = await getCalendar(env);
  // Le contexte fondamental est mis en cache par macro.ts ; si les sources sont indisponibles,
  // le moteur conserve une évaluation technique sans inventer de données macro.
  let macroText = "";
  try { macroText = await getMacroContext(env); } catch (e) { console.error("V2 fundamentals unavailable", String(e)); }
  const results: Array<{symbol:string;status:string;score:number;note:string}> = [];
  // Évaluer tous les actifs avant d'ouvrir la position unique : le choix ne dépend
  // plus de l'ordre de SYMBOLS. La contrainte est revérifiée atomiquement à l'INSERT.
  const openAtStart = await env.DB.prepare("SELECT COUNT(*) n FROM shadow_signals WHERE outcome='open'").first<{n:number}>();
  const hasOpenAtStart = (openAtStart?.n ?? 0) > 0;
  // Une invocation ne collecte que trois actifs. Les candidats sont conservés dans
  // shadow_runs jusqu'à ce que tous les actifs du cycle aient été évalués ; le
  // classement reste donc global, sans dépasser le quota de sous-requêtes.
  const batchIndex = Math.floor(now / (2 * 60_000)) % SHADOW_BATCH_COUNT;
  const scanSymbols = opts.symbol
    ? SYMBOLS.filter((s) => s.symbol === opts.symbol)
    : SYMBOLS.filter((_, index) => Math.floor(index / SHADOW_BATCH_SIZE) === batchIndex);
  const bucket = Math.floor(now / SLOT);
  for (const s of scanSymbols) {
    if (!opts.force && !isMarketOpen(s, now)) {
      await env.DB.prepare("INSERT OR IGNORE INTO shadow_runs(symbol,bucket_hour,status,score,created_at,note) VALUES(?,?,'market_closed',0,?,?)")
        .bind(s.symbol,bucket,Math.floor(now/1000),"Marché fermé ; actif exclu du classement de ce cycle.").run();
      continue;
    }
    const seen = await env.DB.prepare("SELECT symbol FROM shadow_runs WHERE symbol=? AND bucket_hour=?").bind(s.symbol,bucket).first();
    if (seen) continue;
    try {
      const maxAge = s.session === "us" ? 9_000_000 : 7_500_000;
      const bundle = await getBundle(env,s,now,maxAge);
      const {m15,h1,h4,d1} = bundle;
      if (!h1.length || !h4.length || !d1.length ||
          h1.length < 60 || h4.length < 60 || d1.length < 60 || m15.length < 50 ||
          now-h1[h1.length-1].t>maxAge || now-m15[m15.length-1].t>30*60_000 ||
          now-h4[h4.length-1].t>12*HOUR || now-d1[d1.length-1].t>48*HOUR) {
        results.push({symbol:s.symbol,status:"stale",score:0,note:"Données de marché trop anciennes ou historique M15 insuffisant."});
        await env.DB.prepare("INSERT OR IGNORE INTO shadow_runs(symbol,bucket_hour,status,score,created_at,note) VALUES(?,?,'stale',0,?,?)").bind(s.symbol,bucket,Math.floor(now/1000),"Données de marché trop anciennes ou historique M15 insuffisant.").run();
        continue;
      }
      const news = cal.ok ? newsBlock(cal.events,s.currencies,now,CFG.newsBeforeMin,CFG.newsAfterMin) : "calendrier économique indisponible : observation suspendue";
      const setup = detectLiquiditySetup(s,m15,h1,h4,d1,now,{
        newsBlocked: news !== null,
        marketOpen: isMarketOpen(s,now),
        hasOpen: hasOpenAtStart,
        macroText,
      });
      const fundamental = setup.passed
        ? assessFundamentals(s.symbol, setup.dir, macroText)
        : null;
      const finalScore = adjustedShadowScore(setup.score, fundamental?.adjustment ?? 0);
      const initialRisk = Math.abs(setup.entry - setup.sl);
      const targetR = setup.tps.map(tp => tp != null && initialRisk > 0
        ? (setup.dir === "BUY" ? tp - setup.entry : setup.entry - tp) / initialRisk
        : 0);
      const rrValid = targetR.length === 3 && targetR[0] >= 2 && targetR[1] >= 4 && (setup.tps[2] == null || targetR[2] >= 8);
      const finalPassed = setup.passed && rrValid && meetsShadowScoreThreshold(finalScore, V2_MIN_SCORE) && !(fundamental?.veto ?? false);
      if (setup.passed && !rrValid) setup.rejection = `Objectifs insuffisants après arrondi : TP1 ${targetR[0]?.toFixed(2)}R / TP2 ${targetR[1]?.toFixed(2)}R${setup.tps[2] == null ? "" : ` / TP3 ${targetR[2]?.toFixed(2)}R`} ; minimum TP1 2R et TP2 4R${setup.tps[2] == null ? "" : " ; TP3 8R à 30R si la structure le permet"}.`;
      if (fundamental) setup.reasons.push(fundamental.summary);
      if (!finalPassed) {
        const note = (fundamental?.veto ? `Veto fondamental : ${fundamental.summary}. ` : "") +
            (setup.passed && !rrValid ? setup.rejection : setup.passed && finalScore < V2_MIN_SCORE ? `Score final ${finalScore}/100 inférieur au seuil V2 ${V2_MIN_SCORE}/100.` : setup.rejection || "Aucun setup V2 validé.");
        const status = "rejected";
        results.push({symbol:s.symbol,status,score:finalScore,note});
        await env.DB.prepare("INSERT OR IGNORE INTO shadow_runs(symbol,bucket_hour,status,score,created_at,note) VALUES(?,?,?,?,?,?)").bind(s.symbol,bucket,status,finalScore,Math.floor(now/1000),note.slice(0,1800)).run();
        continue;
      }
      const candidate: ShadowCandidate = {
        symbol:s.symbol, bucket, dir:setup.dir, entry:setup.entry, sl:setup.sl,
        tp1:setup.tps[0], tp2:setup.tps[1], tp3:setup.tps[2], score:finalScore,
        strategy:setup.strategy, reasoning:setup.reasons.join(" · ").slice(0,1200), rawScore:setup.score
      };
      const pendingNote = JSON.stringify(candidate);
      await env.DB.prepare("INSERT OR IGNORE INTO shadow_runs(symbol,bucket_hour,status,score,created_at,note) VALUES(?,?,'candidate_pending',?,?,?)")
        .bind(s.symbol,bucket,finalScore,Math.floor(now/1000),pendingNote).run();
    } catch(e) {
      const note=String((e as Error).message??e).slice(0,250);
      console.error("V2 shadow",s.symbol,note);
      results.push({symbol:s.symbol,status:"error",score:0,note});
      await env.DB.prepare("INSERT OR IGNORE INTO shadow_runs(symbol,bucket_hour,status,score,created_at,note) VALUES(?,?, 'error',0,?,?)").bind(s.symbol,bucket,Math.floor(now/1000),note).run().catch(()=>{});
      // Le quota est global à l'invocation : arrêter ce lot plutôt que de répéter
      // des fetch voués à échouer sur les actifs suivants.
      if (/Too many subrequests by single Worker invocation/i.test(note)) break;
    }
  }

  // Finaliser uniquement quand chaque actif du cycle possède un résultat (y compris
  // market_closed). Pour un lancement ciblé admin, le classement porte sur cet actif.
  const scanned = opts.symbol
    ? await env.DB.prepare("SELECT COUNT(*) n FROM shadow_runs WHERE symbol=? AND bucket_hour=?").bind(opts.symbol,bucket).first<{n:number}>()
    : await env.DB.prepare("SELECT COUNT(*) n FROM shadow_runs WHERE bucket_hour=?").bind(bucket).first<{n:number}>();
  const scanComplete = opts.symbol ? (scanned?.n ?? 0) >= 1 : (scanned?.n ?? 0) >= SYMBOLS.length;
  if (scanComplete) {
    const pendingRows = opts.symbol
      ? await env.DB.prepare("SELECT symbol,score,note FROM shadow_runs WHERE bucket_hour=? AND symbol=? AND status='candidate_pending'")
          .bind(bucket,opts.symbol).all<{symbol:string;score:number;note:string|null}>()
      : await env.DB.prepare("SELECT symbol,score,note FROM shadow_runs WHERE bucket_hour=? AND status='candidate_pending'")
          .bind(bucket).all<{symbol:string;score:number;note:string|null}>();
    const rankedEligible = rankShadowCandidates((pendingRows.results ?? []).flatMap((row) => {
      try {
        const parsed = JSON.parse(row.note ?? "null") as ShadowCandidate | null;
        return parsed && parsed.symbol === row.symbol ? [parsed] : [];
      } catch { return []; }
    }));
    if (rankedEligible.length) {
      const openNow = await env.DB.prepare("SELECT COUNT(*) n FROM shadow_signals WHERE outcome='open'").first<{n:number}>();
      let selected = -1;
      if ((openNow?.n ?? 0) === 0) {
        const best = rankedEligible[0];
        const inserted = await env.DB.prepare(`INSERT OR IGNORE INTO shadow_signals
          (id,symbol,direction,entry,stop_loss,tp1,tp2,tp3,score,strategy,reasoning,outcome,tp_reached,r_multiple,created_at,bucket_hour,telegram_sent_at)
          SELECT ?,?,?,?,?,?,?,?,?,?,?,'open',0,NULL,?,?,NULL
          WHERE NOT EXISTS (SELECT 1 FROM shadow_signals WHERE outcome='open')`)
          .bind(newId(),best.symbol,best.dir,best.entry,best.sl,best.tp1,best.tp2,best.tp3,best.score,best.strategy,best.reasoning,Math.floor(now/1000),best.bucket).run();
        if (Number(inserted.meta?.changes ?? 0) > 0) selected = 0;
      }
      for (let i=0;i<rankedEligible.length;i++) {
        const item=rankedEligible[i];
        const isSelected = i === selected;
        const status = isSelected ? "candidate" : "blocked_open_position";
        const note = isSelected
          ? "Meilleur setup V2 du cycle, sélectionné après comparaison de tous les actifs ; position Shadow unique ouverte."
          : (openNow?.n ?? 0) > 0
            ? "Candidat valide, mais une position Shadow était déjà ouverte ; limite globale = 1."
            : selected < 0
              ? "Candidat valide, mais un autre cycle a ouvert une position Shadow avant l'insertion ; limite globale = 1."
              : "Candidat valide, mais non sélectionné : un autre actif présente un meilleur score final dans ce cycle.";
        await env.DB.prepare("UPDATE shadow_runs SET status=?,note=? WHERE symbol=? AND bucket_hour=? AND status='candidate_pending'")
          .bind(status,note,item.symbol,item.bucket).run();
        results.push({symbol:item.symbol,status:isSelected?"shadow_candidate":"blocked_open_position",score:item.score,note});
      }
    }
  }

  const lastTrack=Number(await cacheGet(env,"shadow:track:last")??0);
  if (now-lastTrack>=15*60_000) {
    await cacheSet(env,"shadow:track:last",String(now),30*60);
    await trackShadowOutcomes(env,now);
  }
  await refreshAdaptiveLearning(env).catch(e => console.error("V2 adaptive learning", String(e)));
  await flushShadowTelegramNotifications(env, now);
  await flushShadowOutcomeEvents(env);
  return results;
}

async function flushShadowTelegramNotifications(env: Env, now: number): Promise<void> {
  if (env.TELEGRAM_V2_ENABLED === "false" || !tgConfigured(env)) return;
  const minScore = V2_MIN_SCORE; // seuil Shadow/Telegram unifié à 70/100
  const pending = await env.DB.prepare(
    "SELECT id,symbol,direction,entry,stop_loss,tp1,tp2,tp3,score,strategy,reasoning,created_at FROM shadow_signals WHERE telegram_sent_at IS NULL AND score>=? AND created_at>=? ORDER BY created_at ASC LIMIT 10"
  ).bind(minScore, Math.floor(now / 1000) - 86400).all<{
    id:string;symbol:string;direction:string;entry:number;stop_loss:number;tp1:number;tp2:number|null;tp3:number|null;
    score:number;strategy:string|null;reasoning:string|null;created_at:number;
  }>();
  const esc = (v: string) => v.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
  const price = (v:number|null) => v == null ? "—" : String(v);
  const rr = (entry:number, sl:number, target:number|null, direction:string) => {
    if (target == null) return "—";
    const risk = Math.abs(entry - sl);
    if (!(risk > 0)) return "—";
    const reward = direction === "BUY" ? target - entry : entry - target;
    return `${(reward / risk).toFixed(2)}R`;
  };
  for (const s of pending.results) {
    const reasons = (s.reasoning ?? "").split(" · ").map(x => x.trim()).filter(Boolean);
    const technical = reasons.filter(x => /sweep|liquidit|MSS|CHoCH|displacement|FVG|premium|discount|range|borne|rejet|breakout|cassure|kill zone|asiatique|mèche|ATR|obstacle|structure|biais H/i.test(x));
    const fundamental = reasons.filter(x => /fondamental|macro|USD|EUR|GBP|JPY|news|actualité|calendrier|taux|CFTC|VIX/i.test(x) && !technical.includes(x));
    const other = reasons.filter(x => !technical.includes(x) && !fundamental.includes(x));
    const date = new Date(s.created_at * 1000).toLocaleString("fr-FR", { timeZone: "Africa/Ouagadougou", dateStyle: "medium", timeStyle: "short" });
    const lines = [
      "🧪 <b>LUCIDE SNIPER V2</b>",
      "<b>ALERTE DE SETUP — MODE SHADOW</b>",
      "━━━━━━━━━━━━━━━━━━",
      "<b>1. IDENTIFICATION</b>",
      `• Actif : <b>${esc(s.symbol)}</b>`,
      `• Direction : <b>${s.direction === "BUY" ? "🟢 ACHAT (BUY)" : "🔴 VENTE (SELL)"}</b>`,
      `• Score de sélection : <b>${s.score}/100</b>`,
      `• Stratégie : <b>${esc(s.strategy ?? "ICT / SMC")}</b>`,
      "",
      "<b>2. PLAN DE TRADE</b>",
      `• Entrée : <code>${price(s.entry)}</code>`,
      `• Stop Loss : <code>${price(s.stop_loss)}</code>`,
      `• Risque initial : <b>1R</b>`,
      "",
      "<b>3. OBJECTIFS &amp; RENDEMENT</b>",
      `• TP1 : <code>${price(s.tp1)}</code> — <b>${rr(s.entry,s.stop_loss,s.tp1,s.direction)}</b>`,
      `• TP2 : <code>${price(s.tp2)}</code> — <b>${rr(s.entry,s.stop_loss,s.tp2,s.direction)}</b>`,
      `• TP3 : <code>${price(s.tp3)}</code> — <b>${s.tp3 == null ? "non disponible — extension non validée" : rr(s.entry,s.stop_loss,s.tp3,s.direction)}</b>`,
      "• Extension : <b>jusqu’à 30R</b> si la liquidité et la structure le permettent ; non garantie.",
      "",
      "<b>4. CONFIRMATIONS TECHNIQUES</b>",
      ...(technical.length ? technical.slice(0,7).map(x => `• ${esc(x.slice(0,180))}`) : ["• Détails techniques non fournis."]),
      "",
      "<b>5. CONTEXTE FONDAMENTAL</b>",
      ...(fundamental.length ? fundamental.slice(0,3).map(x => `• ${esc(x.slice(0,180))}`) : ["• Aucun élément fondamental distinct enregistré dans ce signal."]),
      ...(other.length ? ["", "<b>6. NOTES DU MOTEUR</b>", ...other.slice(0,2).map(x => `• ${esc(x.slice(0,160))}`)] : []),
      "",
      "<b>7. STATUT &amp; HORODATAGE</b>",
      "• Statut : <b>VIRTUEL — SHADOW</b>",
      `• Détecté : ${esc(date)} (UTC)`,
      "• Moteur Origin : inchangé ; aucune position réelle ouverte.",
      "━━━━━━━━━━━━━━━━━━",
      "⚠️ <i>Signal expérimental de V2. Les objectifs sont des projections, pas des gains garantis. Vérifier spread, exécution et risque avant toute décision.</i>"
    ];
    const sent = await tgSend(env, lines.join("\n"));
    if (sent.ok) {
      await env.DB.prepare("UPDATE shadow_signals SET telegram_sent_at=? WHERE id=? AND telegram_sent_at IS NULL")
        .bind(Math.floor(now/1000), s.id).run();
    } else {
      console.error("telegram V2 setup", s.id, sent.errors.join(" | "));
    }
  }
}

type ShadowTelegramEvent = {
  id: string; signal_id: string; event_type: string; symbol: string;
  status: string; r_multiple: number | null; message: string | null; created_at: number;
};

async function queueShadowTelegramEvent(env: Env, signalId: string, symbol: string, eventType: string, payload: Record<string, unknown>, now: number): Promise<void> {
  // Schéma D1 déjà présent en production : id, signal_id, event_type, symbol,
  // status, r_multiple, message, created_at, sent_at.
  // La contrainte UNIQUE(signal_id,event_type) assure la déduplication.
  const rMultiple = typeof payload.r_multiple === "number" ? payload.r_multiple : null;
  await env.DB.prepare(`INSERT OR IGNORE INTO shadow_telegram_events
    (id,signal_id,event_type,symbol,status,r_multiple,message,created_at,sent_at)
    VALUES (?,?,?,?, 'pending',?,?,?,NULL)`)
    .bind(newId(), signalId, eventType, symbol, rMultiple, JSON.stringify(payload), Math.floor(now / 1000)).run();
}

async function flushShadowOutcomeEvents(env: Env): Promise<void> {
  if (env.TELEGRAM_V2_ENABLED === "false" || !tgConfigured(env)) return;
  const pending = await env.DB.prepare(`SELECT e.id,e.signal_id,e.event_type,e.symbol,e.status,e.r_multiple,e.message,e.created_at,
      s.direction,s.entry,s.stop_loss,s.tp1,s.tp2,s.tp3,s.score,s.strategy,s.r_multiple AS signal_r_multiple,s.outcome
    FROM shadow_telegram_events e JOIN shadow_signals s ON s.id=e.signal_id
    WHERE e.status='pending' AND e.sent_at IS NULL ORDER BY e.created_at ASC LIMIT 25`).all<ShadowTelegramEvent & {
      symbol:string;direction:string;entry:number;stop_loss:number;tp1:number;tp2:number|null;tp3:number|null;
      score:number;strategy:string|null;r_multiple:number|null;outcome:string;
    }>();
  const esc = (v: string) => v.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
  for (const e of pending.results) {
    let details: Record<string, unknown> = {};
    try { details = e.message ? JSON.parse(e.message) as Record<string, unknown> : {}; } catch { /* payload optionnel */ }
    const labels: Record<string,string> = {
      tp1:"🎯 TP1 ATTEINT", tp2:"🎯 TP2 ATTEINT", tp3:"🏆 TP3 ATTEINT",
      sl:"🛑 STOP LOSS ATTEINT", trailing_sl:"🛡️ STOP DE PROTECTION TOUCHÉ",
      expired:"⌛ SIGNAL EXPIRÉ / INVALIDÉ"
    };
    const eventTitle = labels[e.event_type] ?? "📍 MISE À JOUR DU SIGNAL";
    const eventR = typeof details.r_multiple === "number" ? `${details.r_multiple.toFixed(2)}R` : "—";
    const exitLabel = typeof details.exit_label === "string" ? details.exit_label : "";
    const date = new Date(e.created_at * 1000).toLocaleString("fr-FR", {timeZone:"Africa/Ouagadougou",dateStyle:"medium",timeStyle:"short"});
    const lines = [
      "🧪 <b>LUCIDE SNIPER V2 — SUIVI</b>",
      `<b>${eventTitle}</b>`,
      "━━━━━━━━━━━━━━━━━━",
      `• Signal : <code>${esc(e.signal_id)}</code>`,
      `• Actif : <b>${esc(e.symbol)}</b>`,
      `• Direction : <b>${e.direction === "BUY" ? "🟢 BUY" : "🔴 SELL"}</b>`,
      `• Score initial : <b>${e.score}/100</b>`,
      `• Stratégie : <b>${esc(e.strategy ?? "ICT / SMC")}</b>`,
      `• Niveau atteint : <b>${esc(String(details.level ?? "—"))}</b>`,
      `• Résultat / progression : <b>${eventR}</b>`,
      ...(exitLabel ? [`• Sortie : <b>${esc(exitLabel)}</b>`] : []),
      `• Statut : <b>VIRTUEL — SHADOW</b>`,
      `• Heure : ${esc(date)} UTC`,
      "━━━━━━━━━━━━━━━━━━",
      "<i>Suivi simulé par Lucide Sniper V2. Aucune position réelle n'est ouverte.</i>"
    ];
    const sent = await tgSend(env, lines.join("\n"));
    if (sent.ok) {
      await env.DB.prepare("UPDATE shadow_telegram_events SET status='sent',sent_at=? WHERE id=? AND sent_at IS NULL")
        .bind(Math.floor(Date.now()/1000), e.id).run();
    } else {
      console.error("telegram V2 outcome", e.id, sent.errors.join(" | "));
    }
  }
}

async function trackShadowOutcomes(env: Env, now: number): Promise<void> {
  const rows=(await env.DB.prepare("SELECT id,symbol,direction,entry,stop_loss,tp1,tp2,tp3,tp_reached,created_at,progress_at FROM shadow_signals WHERE outcome='open' AND entry IS NOT NULL AND stop_loss IS NOT NULL AND tp1 IS NOT NULL").all<Sig>()).results;
  const grouped=new Map<string,Sig[]>();
  for(const row of rows) grouped.set(row.symbol,[...(grouped.get(row.symbol)??[]),row]);
  for(const [symbol,sigs] of grouped) {
    const cfg=SYMBOLS.find(x=>x.symbol===symbol); if(!cfg) continue;
    try {
      const history=await getOutcomeCandles(env,cfg,Math.min(...sigs.map(x=>x.created_at))*1000-HOUR,now);
      for(const sig of sigs) {
        const result=evaluateOutcome(sig,history.candles,now,history.candleMs);
        if(result.outcome!=="open" || result.tp!==sig.tp_reached) {
          const risk=Math.abs(sig.entry-sig.stop_loss);
          const targets=[sig.tp1,sig.tp2,sig.tp3];
          // Enregistrer chaque palier nouvellement franchi, même si plusieurs sont atteints entre deux scans.
          for(let level=sig.tp_reached+1; level<=result.tp && level<=3; level++) {
            const target=targets[level-1];
            const r=target==null || !risk ? null : (sig.direction==="BUY" ? target-sig.entry : sig.entry-target)/risk;
            await queueShadowTelegramEvent(env,sig.id,sig.symbol,`tp${level}`,{level:`TP${level}`,r_multiple:r},now);
          }
          const target=result.tp>=3 ? sig.tp3 : result.tp===2 ? sig.tp2 : result.tp===1 ? sig.tp1 : null;
          const signedReward=target==null || !risk ? null : (sig.direction==="BUY" ? target-sig.entry : sig.entry-target)/risk;
          const r=result.outcome==="sl" ? (result.tp===0 ? -1 : 0) : result.outcome==="tp1" || result.outcome==="tp2" || result.outcome==="tp3" ? signedReward : null;
          await env.DB.prepare("UPDATE shadow_signals SET tp_reached=?,outcome=?,progress_at=?,closed_at=CASE WHEN ?='open' THEN NULL ELSE ? END,r_multiple=CASE WHEN ?='open' THEN NULL ELSE ? END WHERE id=?")
            .bind(result.tp,result.outcome,result.progressAt??sig.progress_at??null,result.outcome,Math.floor(now/1000),result.outcome,r,sig.id).run();
          if(result.outcome==="sl") {
            await queueShadowTelegramEvent(env,sig.id,sig.symbol,"sl",{level:"SL initial",r_multiple:-1,exit_label:"Stop Loss initial"},now);
          } else if(result.outcome==="tp3") {
            await queueShadowTelegramEvent(env,sig.id,sig.symbol,"tp3",{level:"TP3",r_multiple:signedReward,exit_label:"Objectif final atteint"},now);
          } else if(result.exitReason==="expired") {
            await queueShadowTelegramEvent(env,sig.id,sig.symbol,"expired",{level:`TP${result.tp} maximum`,r_multiple:r,exit_label:"Durée maximale du setup dépassée"},now);
          } else if(result.exitReason==="trailing_sl" && result.tp>0) {
            // Le moteur applique un stop suiveur à l'entrée après TP1, puis à TP1 après TP2.
            await queueShadowTelegramEvent(env,sig.id,sig.symbol,"trailing_sl",{level:`Protection après TP${result.tp}`,r_multiple:signedReward,exit_label:"Stop suiveur déclenché"},now);
          }
        }
      }
    } catch(e) { console.error("V2 shadow outcome",symbol,(e as Error).message); }
  }
}

export async function shadowReport(env: Env) {
  const totals=await env.DB.prepare("SELECT COUNT(*) total,SUM(CASE WHEN outcome='open' THEN 1 ELSE 0 END) open,SUM(CASE WHEN outcome IN ('tp1','tp2','tp3') THEN 1 ELSE 0 END) wins,SUM(CASE WHEN outcome='sl' THEN 1 ELSE 0 END) losses,ROUND(AVG(r_multiple),3) avg_r FROM shadow_signals").first();
  const bySymbol=await env.DB.prepare("SELECT symbol,COUNT(*) total,SUM(CASE WHEN outcome='open' THEN 1 ELSE 0 END) open,SUM(CASE WHEN outcome IN ('tp1','tp2','tp3') THEN 1 ELSE 0 END) wins,SUM(CASE WHEN outcome='sl' THEN 1 ELSE 0 END) losses,ROUND(AVG(r_multiple),3) avg_r FROM shadow_signals GROUP BY symbol ORDER BY symbol").all();
  const recent=await env.DB.prepare("SELECT id,symbol,direction,entry,stop_loss,tp1,tp2,tp3,score,strategy,outcome,tp_reached,r_multiple,created_at,closed_at FROM shadow_signals ORDER BY created_at DESC LIMIT 50").all();
  const runs=await env.DB.prepare("SELECT status,COUNT(*) total FROM shadow_runs GROUP BY status ORDER BY status").all();
  return {version:2,mode:"shadow_only",algorithm:"liquidity_intelligence_ict_smc",live_engine:"origin",live_signals_modified:false,notifications_enabled:env.TELEGRAM_V2_ENABLED !== "false" && tgConfigured(env),telegram_min_score:V2_MIN_SCORE,totals,bySymbol:bySymbol.results,recent:recent.results,runs:runs.results};
}
