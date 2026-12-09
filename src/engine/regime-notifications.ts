import { cacheGet, cacheSet } from "../lib/cache";
import { tgConfigured, tgSend } from "../lib/telegram";
import type { RegimeObservation, MarketRegime } from "./regime-observer";

interface RegimeNotificationState {
  confirmedRegime: MarketRegime;
  candidateRegime: MarketRegime | null;
  candidateCount: number;
  candidateSlot?: number;
}

const STATE_TTL_SECONDS = 90 * 24 * 60 * 60;
const CONFIRMATION_COUNT = 2;
const esc = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const REGIME_LABEL: Record<MarketRegime, string> = {
  RANGE: "Consolidation / range",
  TREND: "Tendance",
  EXPANSION: "Expansion / cassure",
  REVERSAL: "Retournement potentiel",
  TRANSITION: "Transition",
  EXTREME_VOLATILITY: "Volatilité extrême",
  INSUFFICIENT_DATA: "Données insuffisantes",
};

const TREND_LABEL = { up: "haussier", down: "baissier", mixed: "mixte" } as const;

function buildMessage(symbol: string, previous: MarketRegime, observation: RegimeObservation): string {
  const direction = observation.direction === "BUY" ? "haussière indicative" : observation.direction === "SELL" ? "baissière indicative" : "non définie";
  const reasons = observation.reasons.slice(0, 3).map(reason => `• ${esc(reason)}`);
  return [
    `🔔 <b>LUCIDE — CHANGEMENT DE RÉGIME</b>`,
    `📊 Actif : <b>${esc(symbol)}</b>`,
    `↪️ Ancien régime : ${esc(REGIME_LABEL[previous])}`,
    `🆕 Nouveau régime : <b>${esc(REGIME_LABEL[observation.regime])}</b>`,
    `🎯 Confiance heuristique : <b>${observation.confidence}/100</b>`,
    `🧭 Direction indicative : ${direction}`,
    `📈 Contexte H4 : ${TREND_LABEL[observation.metrics.h4Trend]} · D1 : ${TREND_LABEL[observation.metrics.d1Trend]}`,
    `🌡️ Volatilité relative : ${observation.metrics.volatilityRatio.toFixed(2)} · efficacité : ${observation.metrics.efficiency.toFixed(2)}`,
    ...(reasons.length ? ["", "🔎 <b>Éléments observés</b>", ...reasons] : []),
    "",
    "ℹ️ Alerte informative uniquement : aucune incidence sur les décisions, filtres, scores, entrées, SL/TP d’Origin ou les règles Shadow.",
  ].join("\n");
}

/**
 * Envoie une alerte uniquement après deux analyses consécutives du même nouveau régime.
 * Le premier régime observé sert de référence et ne déclenche pas de notification.
 * Toute erreur est absorbée : cette observation ne doit jamais interrompre Origin.
 */
export async function notifyRegimeChange(env: Env, symbol: string, observation: RegimeObservation): Promise<void> {
  try {
    if (!tgConfigured(env) || observation.regime === "INSUFFICIENT_DATA" || observation.confidence < 50) return;

    const key = `regime:notify:v1:${symbol}`;
    const raw = await cacheGet(env, key);
    let state: RegimeNotificationState | null = null;
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as Partial<RegimeNotificationState>;
        if (parsed.confirmedRegime && typeof parsed.candidateCount === "number") {
          state = {
            confirmedRegime: parsed.confirmedRegime,
            candidateRegime: parsed.candidateRegime ?? null,
            candidateCount: parsed.candidateCount,
            candidateSlot: typeof parsed.candidateSlot === "number" ? parsed.candidateSlot : undefined,
          };
        }
      } catch { /* état invalide : réinitialisation sans bloquer l'analyse */ }
    }

    if (!state) {
      await cacheSet(env, key, JSON.stringify({ confirmedRegime: observation.regime, candidateRegime: null, candidateCount: 0, candidateSlot: undefined }), STATE_TTL_SECONDS);
      return;
    }

    if (observation.regime === state.confirmedRegime) {
      if (state.candidateRegime !== null || state.candidateCount !== 0) {
        await cacheSet(env, key, JSON.stringify({ ...state, candidateRegime: null, candidateCount: 0, candidateSlot: undefined }), STATE_TTL_SECONDS);
      }
      return;
    }

    const currentSlot = Math.floor(Date.now() / 3_600_000);
    if (state.candidateRegime === observation.regime && state.candidateSlot === currentSlot) return;
    const candidateCount = state.candidateRegime === observation.regime ? state.candidateCount + 1 : 1;
    const pending: RegimeNotificationState = { ...state, candidateRegime: observation.regime, candidateCount, candidateSlot: currentSlot };
    if (candidateCount < CONFIRMATION_COUNT) {
      await cacheSet(env, key, JSON.stringify(pending), STATE_TTL_SECONDS);
      return;
    }

    const result = await tgSend(env, buildMessage(symbol, state.confirmedRegime, observation));
    if (result.ok) {
      await cacheSet(env, key, JSON.stringify({ confirmedRegime: observation.regime, candidateRegime: null, candidateCount: 0, candidateSlot: undefined }), STATE_TTL_SECONDS);
    } else {
      // Garder le changement en attente permet une nouvelle tentative au prochain cycle.
      await cacheSet(env, key, JSON.stringify(pending), STATE_TTL_SECONDS);
      if (result.errors.length) console.error("telegram regime notification", result.errors.join(" | "));
    }
  } catch (error) {
    console.error("regime notification", (error as Error).message);
  }
}
