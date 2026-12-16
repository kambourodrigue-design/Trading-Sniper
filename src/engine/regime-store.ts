import type { RegimeObservation } from "./regime-observer";

/**
 * Persistance descriptive du régime de marché.
 * N'intervient jamais dans les décisions Origin ou Shadow.
 */
export async function recordRegimeObservation(env: Env, symbol: string, observation: RegimeObservation, now = Math.floor(Date.now() / 1000)): Promise<void> {
  try {
    const previous = await env.DB.prepare(
      "SELECT regime FROM market_regime_current WHERE symbol = ?"
    ).bind(symbol).first<{ regime: string }>();

    const changed = !previous || previous.regime !== observation.regime;
    const metrics = JSON.stringify(observation.metrics);
    const reasons = JSON.stringify(observation.reasons);

    await env.DB.prepare(
      `INSERT INTO market_regime_current
       (symbol, regime, confidence, direction, metrics_json, reasons_json, observed_at, previous_regime, changed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(symbol) DO UPDATE SET
         regime=excluded.regime, confidence=excluded.confidence, direction=excluded.direction,
         metrics_json=excluded.metrics_json, reasons_json=excluded.reasons_json,
         observed_at=excluded.observed_at,
         previous_regime=CASE WHEN excluded.regime <> market_regime_current.regime THEN market_regime_current.regime ELSE market_regime_current.previous_regime END,
         changed_at=CASE WHEN excluded.regime <> market_regime_current.regime THEN excluded.changed_at ELSE market_regime_current.changed_at END`
    ).bind(symbol, observation.regime, observation.confidence, observation.direction, metrics, reasons, now, previous?.regime ?? null, changed ? now : null).run();

    if (changed) {
      await env.DB.prepare(
        `INSERT INTO market_regime_history
         (symbol, previous_regime, regime, confidence, direction, metrics_json, reasons_json, observed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(symbol, previous?.regime ?? null, observation.regime, observation.confidence, observation.direction, metrics, reasons, now).run();
    }
  } catch (error) {
    // Le dashboard est auxiliaire : une erreur de journalisation ne doit jamais interrompre le moteur.
    console.error("market regime dashboard persistence", (error as Error).message);
  }
}
