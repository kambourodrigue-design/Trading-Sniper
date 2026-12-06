import type { Analysis } from "./analyze";
import type { Dir, Zone } from "./types";

export interface ObservedDetectorResult {
  state: "confirmed" | "partial" | "absent" | "unavailable";
  detail: string;
  direction: Dir | null;
}

/**
 * Détecteur descriptif Inducement + POI.
 * Il observe un sweep récent, une zone dans le sens du sweep et un retour du prix
 * dans cette zone. Il ne participe jamais à la décision ou aux niveaux d'Origin.
 */
export function detectInducementPoi(an: Analysis, dir: Dir): ObservedDetectorResult {
  if (!an.lastCandles.length || !(an.atr > 0)) {
    return { state: "unavailable", detail: "Historique ou ATR insuffisant", direction: null };
  }

  const sweep = an.sweeps.find(x => x.dir === dir && x.barsAgo <= 5);
  const zones: Zone[] = [...an.zones, ...an.htfZones, ...an.m15.zones]
    .filter(z => z.dir === dir)
    .sort((a, b) => b.t - a.t);
  const price = an.price;
  const tolerance = Math.max(an.atr * 0.25, Math.abs(price) * 0.00001);
  const poi = zones.find(z => price >= z.bottom - tolerance && price <= z.top + tolerance)
    ?? zones.find(z => an.lastCandles.slice(-3).some(c => c.l <= z.top + tolerance && c.h >= z.bottom - tolerance));

  if (sweep && poi) {
    const retest = price >= poi.bottom - tolerance && price <= poi.top + tolerance;
    return {
      state: retest ? "confirmed" : "partial",
      detail: retest
        ? `Sweep ${dir} récent puis prix revenu dans POI ${poi.kind} ${poi.tf} (${poi.bottom.toFixed(2)}–${poi.top.toFixed(2)})`
        : `Sweep ${dir} récent et POI ${poi.kind} ${poi.tf} identifié ; retest actuel non confirmé`,
      direction: dir,
    };
  }
  if (sweep) return { state: "partial", detail: `Sweep ${dir} récent détecté, mais aucun POI ${dir} exploitable à proximité`, direction: dir };
  if (poi) return { state: "partial", detail: `POI ${poi.kind} ${poi.tf} repéré, mais aucun inducement/sweep récent dans le sens ${dir}`, direction: dir };
  return { state: "absent", detail: `Aucune séquence sweep + POI ${dir} suffisamment récente`, direction: null };
}
