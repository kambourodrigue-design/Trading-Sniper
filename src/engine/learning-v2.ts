import { adaptiveLearningReport } from "./adaptive-learning";
/** Lucide Sniper V2: apprentissage passif à partir des signaux Origin. */
export interface LearningV2Row {
  symbol: string; strategy: string | null; trades: number; wins: number;
  losses: number; avg_r: number | null; win_rate?: number | null;
}
export interface LearningV2Recommendation extends LearningV2Row {
  status: "insufficient_data" | "promising" | "underperforming" | "neutral";
  confidence: "low" | "medium" | "high";
  rationale: string;
  recommendation_stage?: "observation" | "preliminary" | "validation_candidate";
}
const MIN_PRELIMINARY_TRADES = 15;
const MIN_VALIDATED_TRADES = 30;
function wilsonLower(wins: number, n: number): number {
  if (!n) return 0;
  const z = 1.96, p = wins / n, z2 = z * z;
  return (p + z2 / (2 * n) - z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n)) / (1 + z2 / n);
}
export async function learningV2Report(env: Env) {
  const result = await env.DB.prepare(`
    SELECT symbol, COALESCE(NULLIF(strategy,''),'Non classé') strategy,
      COUNT(*) trades,
      SUM(CASE WHEN outcome IN ('tp1','tp2','tp3') THEN 1 ELSE 0 END) wins,
      SUM(CASE WHEN outcome='sl' THEN 1 ELSE 0 END) losses,
      ROUND(AVG(r_multiple),3) avg_r
    FROM signal_learning
    WHERE outcome IN ('tp1','tp2','tp3','sl') AND r_multiple IS NOT NULL
    GROUP BY symbol, COALESCE(NULLIF(strategy,''),'Non classé')
    ORDER BY symbol, trades DESC
  `).all<LearningV2Row>();
  const recommendations: LearningV2Recommendation[] = (result.results ?? []).map(row => {
    const n = Number(row.trades), wins = Number(row.wins), avgR = Number(row.avg_r ?? 0);
    const lower = wilsonLower(wins, n);
    let status: LearningV2Recommendation["status"] = "neutral";
    let rationale = "Échantillon suffisant, mais aucun avantage statistique clair n'est établi.";
    if (n < MIN_PRELIMINARY_TRADES) {
      status = "insufficient_data";
      rationale = `Seulement ${n}/${MIN_PRELIMINARY_TRADES} trades clôturés : continuer l'observation.`;
    } else if (avgR >= 0.15 && lower >= 0.35) {
      status = "promising";
      rationale = `Espérance moyenne positive (${avgR.toFixed(2)}R) et borne prudente du taux de réussite à ${(lower * 100).toFixed(1)}%.`;
    } else if (avgR <= -0.10) {
      status = "underperforming";
      rationale = `Espérance moyenne négative (${avgR.toFixed(2)}R) : configuration à surveiller, pas à supprimer automatiquement.`;
    }
    const preliminary = n >= MIN_PRELIMINARY_TRADES && n < MIN_VALIDATED_TRADES;
    if (preliminary) rationale = `PRÉLIMINAIRE — ${n}/${MIN_VALIDATED_TRADES} trades : ${rationale} Confiance faible ; confirmer avec 30 trades et au moins 10 observations de validation chronologique.`;
    return { ...row, trades: n, wins, losses: Number(row.losses), avg_r: row.avg_r === null ? null : avgR,
      win_rate: n ? Math.round(wins / n * 1000) / 10 : null, status,
      confidence: n >= 100 ? "high" : n >= MIN_VALIDATED_TRADES ? "medium" : "low", rationale,
      recommendation_stage: n >= MIN_VALIDATED_TRADES ? "validation_candidate" : n >= MIN_PRELIMINARY_TRADES ? "preliminary" : "observation" };
  });
  const totals = await env.DB.prepare(`
    SELECT COUNT(*) trades,
      SUM(CASE WHEN outcome IN ('tp1','tp2','tp3') THEN 1 ELSE 0 END) wins,
      SUM(CASE WHEN outcome='sl' THEN 1 ELSE 0 END) losses,
      ROUND(AVG(r_multiple),3) avg_r
    FROM signal_learning WHERE outcome IN ('tp1','tp2','tp3','sl') AND r_multiple IS NOT NULL
  `).first();
  const adaptive = await adaptiveLearningReport(env);
  // Analyse descriptive des confirmations enregistrées à la création des setups.
  // Les lignes récupérées en mode minimal sont exclues car elles ne contiennent pas ces données.
  const confirmationRows = await env.DB.prepare(`SELECT symbol,setup_json,outcome,r_multiple FROM signal_learning
    WHERE outcome IN ('tp1','tp2','tp3','sl') ORDER BY created_at DESC LIMIT 1000`).all<{ symbol: string; setup_json: string; outcome: string; r_multiple: number | null }>();
  const confirmationBuckets = new Map<string, { symbol: string; confirmation: string; trades: number; wins: number; avg_r_sum: number; avg_r_count: number }>();
  for (const row of confirmationRows.results ?? []) {
    try {
      const setup = JSON.parse(row.setup_json || "{}");
      const items = (setup.confirmations?.items ?? []).filter((item: any) => item.key && ["confirmed", "partial", "absent"].includes(item.state));
      const record = (key: string, label: string) => {
        const bucket = confirmationBuckets.get(key) ?? { symbol: row.symbol, confirmation: label, trades: 0, wins: 0, avg_r_sum: 0, avg_r_count: 0 };
        bucket.trades++;
        if (["tp1", "tp2", "tp3"].includes(row.outcome)) bucket.wins++;
        if (typeof row.r_multiple === "number" && Number.isFinite(row.r_multiple)) { bucket.avg_r_sum += row.r_multiple; bucket.avg_r_count++; }
        confirmationBuckets.set(key, bucket);
      };
      for (const item of items) record(`${row.symbol}::${item.key}::${item.state}`, `${item.label ?? item.key} (${item.state})`);
      // Les associations de confirmations sont aussi observées, sans en faire des filtres.
      const confirmed = items.filter((item: any) => item.state === "confirmed").slice(0, 8).sort((a: any, b: any) => String(a.key).localeCompare(String(b.key)));
      for (let i = 0; i < confirmed.length; i++) for (let j = i + 1; j < confirmed.length; j++) {
        const a = confirmed[i], b = confirmed[j];
        record(`${row.symbol}::combo::${a.key}+${b.key}`, `Combinaison : ${a.label ?? a.key} + ${b.label ?? b.key}`);
      }
    } catch { /* capture ancienne ou JSON incomplet : ignorée */ }
  }
  const confirmationLearning = [...confirmationBuckets.values()].map(x => ({
    symbol: x.symbol, confirmation: x.confirmation, trades: x.trades, wins: x.wins,
    win_rate: x.trades ? Math.round(x.wins / x.trades * 1000) / 10 : null,
    avg_r: x.avg_r_count ? Math.round(x.avg_r_sum / x.avg_r_count * 1000) / 1000 : null,
    status: x.trades < 15 ? "observation" : x.trades < 30 ? "preliminary" : "validation_candidate",
  })).sort((a, b) => b.trades - a.trades);
  return { version: 2, mode: "origin_learning_only", source: "signal_learning", live_parameters_modified: false, adaptive,
    confirmation_learning: { mode: "passive_observation", sample_limit: 1000, buckets: confirmationLearning,
      note: "Les confirmations sont comparées aux résultats clôturés. Aucune recommandation ne modifie automatiquement Origin." },
    minimum_trades_per_bucket: MIN_PRELIMINARY_TRADES,
    preliminary_recommendation_minimum: MIN_PRELIMINARY_TRADES,
    validated_recommendation_minimum: MIN_VALIDATED_TRADES,
    safety: ["Source exclusive : signaux et résultats du moteur Origin", "Résultats clôturés uniquement",
      "Recommandations préliminaires à partir de 15 trades par actif/configuration", "Validation renforcée à partir de 30 trades et au moins 10 trades hors-échantillon", "Aucune activation ou modification automatique d’Origin"],
    totals, recommendations };
}
