import type { Analysis } from "./analyze";
import type { Candle, Dir, Zone } from "./types";

export interface ObservedDetectorResult {
  state: "confirmed" | "partial" | "absent" | "unavailable";
  detail: string;
  direction: Dir | null;
}

interface SweepEvent { index: number; level: number; wick: number; time: number }
interface DisplacementEvent { index: number; time: number; strength: number }

function trueRange(candles: Candle[], index: number): number {
  const c = candles[index], prev = candles[index - 1];
  return prev ? Math.max(c.h - c.l, Math.abs(c.h - prev.c), Math.abs(c.l - prev.c)) : c.h - c.l;
}

function atrAt(candles: Candle[], index: number, period = 14): number {
  const start = Math.max(1, index - period + 1);
  const values: number[] = [];
  for (let i = start; i <= index; i++) values.push(trueRange(candles, i));
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
}

/**
 * Cherche une prise de liquidité interne (swing local), puis un déplacement opposé
 * au balayage, et enfin un POI créé après ce déplacement. Les indices de temps
 * servent à vérifier la chronologie entre les zones de différents timeframes.
 */
function findInternalSweep(candles: Candle[], dir: Dir): SweepEvent | null {
  const n = candles.length;
  const firstSweep = Math.max(4, n - 9);
  for (let k = n - 1; k >= firstSweep; k--) {
    const atrNow = atrAt(candles, k);
    if (!(atrNow > 0)) continue;
    // Le niveau doit être un pivot local confirmé avant le sweep, pas le dernier prix.
    for (let p = Math.max(2, k - 24); p <= k - 2; p++) {
      const left = candles[p - 1], mid = candles[p], right = candles[p + 1];
      if (!left || !mid || !right) continue;
      if (dir === "BUY") {
        const pivotLow = mid.l < left.l && mid.l <= right.l;
        if (!pivotLow || candles[k].l >= mid.l - 0.05 * atrNow || candles[k].c <= mid.l) continue;
        // Évite de confondre le niveau interne avec le plus bas extrême de la fenêtre.
        const priorLow = Math.min(...candles.slice(Math.max(0, k - 30), k).map(x => x.l));
        if (mid.l <= priorLow + 0.02 * atrNow) continue;
        return { index: k, level: mid.l, wick: candles[k].l, time: candles[k].t };
      }
      const pivotHigh = mid.h > left.h && mid.h >= right.h;
      if (!pivotHigh || candles[k].h <= mid.h + 0.05 * atrNow || candles[k].c >= mid.h) continue;
      const priorHigh = Math.max(...candles.slice(Math.max(0, k - 30), k).map(x => x.h));
      if (mid.h >= priorHigh - 0.02 * atrNow) continue;
      return { index: k, level: mid.h, wick: candles[k].h, time: candles[k].t };
    }
  }
  return null;
}

function findDisplacement(candles: Candle[], sweep: SweepEvent, dir: Dir): DisplacementEvent | null {
  const end = Math.min(candles.length - 1, sweep.index + 6);
  for (let i = sweep.index + 1; i <= end; i++) {
    const c = candles[i], range = c.h - c.l, body = Math.abs(c.c - c.o), av = atrAt(candles, i);
    if (!(range > 0 && av > 0)) continue;
    const directional = dir === "BUY" ? c.c > c.o : c.c < c.o;
    const closeNearExtreme = dir === "BUY" ? (c.h - c.c) / range <= 0.25 : (c.c - c.l) / range <= 0.25;
    if (directional && range >= 0.8 * av && body >= 0.55 * range && closeNearExtreme) {
      return { index: i, time: c.t, strength: range / av * (body / range) };
    }
  }
  return null;
}

function overlaps(c: Candle, z: Zone, tolerance: number): boolean {
  return c.l <= z.top + tolerance && c.h >= z.bottom - tolerance;
}

function reaction(candles: Candle[], dir: Dir): boolean {
  for (const c of candles.slice(-2)) {
    const range = c.h - c.l, body = Math.abs(c.c - c.o);
    if (!(range > 0)) continue;
    const lowerWick = Math.min(c.o, c.c) - c.l;
    const upperWick = c.h - Math.max(c.o, c.c);
    if (dir === "BUY" && c.c > c.o && (lowerWick >= Math.max(body, range * 0.30) || c.c >= c.l + range * 0.70)) return true;
    if (dir === "SELL" && c.c < c.o && (upperWick >= Math.max(body, range * 0.30) || c.c <= c.l + range * 0.30)) return true;
  }
  return false;
}

/** Confirmation descriptive indépendante : aucune incidence sur evaluate(), gates ou niveaux Origin. */
export function detectInducementPoi(an: Analysis, dir: Dir): ObservedDetectorResult {
  const candles = an.confirmationCandles;
  if (candles.length < 25 || !(an.atr > 0) || !Number.isFinite(an.price)) {
    return { state: "unavailable", detail: "Historique H1 insuffisant pour confirmer une séquence Inducement + POI", direction: null };
  }

  const sweep = findInternalSweep(candles, dir);
  if (!sweep) {
    return { state: "absent", detail: `Aucune prise récente de liquidité secondaire (swing interne) dans le sens ${dir}`, direction: null };
  }

  const displacement = findDisplacement(candles, sweep, dir);
  if (!displacement) {
    return { state: "partial", detail: `Liquidité interne balayée vers ${dir} au niveau ${sweep.level.toFixed(2)}, mais aucun displacement directionnel détecté dans les 6 bougies suivantes`, direction: dir };
  }

  // L'OB est généralement la dernière bougie opposée AVANT le déplacement ;
  // le FVG peut également être horodaté une bougie avant son achèvement.
  // On rattache donc les POI à la séquence entre le sweep et la fin du déplacement,
  // avec une marge de 4 h pour les zones M15/H1/H4.
  const poiWindowEnd = displacement.time + 4 * 60 * 60 * 1000;
  const zones: Zone[] = [...an.zones, ...an.htfZones, ...an.m15.zones]
    .filter(z => z.dir === dir && z.t > sweep.time && z.t <= poiWindowEnd && z.t <= an.time)
    .filter(z => z.kind === "OB" || z.kind === "FVG" || z.kind === "BREAKER")
    .sort((a, b) => b.t - a.t);
  if (!zones.length) {
    return { state: "partial", detail: `Sweep interne et displacement ${dir} détectés, mais aucun OB/FVG/Breaker postérieur au déplacement n'a été identifié`, direction: dir };
  }

  const tolerance = Math.max(an.atr * 0.10, Math.abs(an.price) * 0.000005);
  const recentCandles = candles.slice(-4);
  const poi = zones.find(z => an.price >= z.bottom - tolerance && an.price <= z.top + tolerance)
    ?? zones.find(z => recentCandles.some(c => c.t >= z.t && overlaps(c, z, tolerance)));
  if (!poi) {
    const nearest = zones[0];
    return { state: "partial", detail: `Séquence sweep → displacement validée ; POI ${nearest.kind} ${nearest.tf} identifié (${nearest.bottom.toFixed(2)}–${nearest.top.toFixed(2)}), retest pas encore observé`, direction: dir };
  }

  const currentInside = an.price >= poi.bottom - tolerance && an.price <= poi.top + tolerance;
  let touchIndex = -1;
  for (let i = recentCandles.length - 1; i >= 0; i--) {
    if (recentCandles[i].t >= poi.t && overlaps(recentCandles[i], poi, tolerance)) { touchIndex = i; break; }
  }
  const retest = currentInside || touchIndex >= 0;
  const candlesAfterTouch = touchIndex >= 0 ? recentCandles.slice(touchIndex) : recentCandles;
  const reacted = reaction(candlesAfterTouch, dir) || (an.m15.displacement?.dir === dir && an.m15.displacement.barsAgo <= 2);
  if (retest && reacted) {
    return { state: "confirmed", detail: `Séquence validée : sweep de liquidité interne → displacement ${dir} → POI ${poi.kind} ${poi.tf} (${poi.bottom.toFixed(2)}–${poi.top.toFixed(2)}) → retest avec réaction directionnelle`, direction: dir };
  }
  return {
    state: "partial",
    detail: retest
      ? `Prix revenu dans le POI ${poi.kind} ${poi.tf}, mais réaction directionnelle non confirmée`
      : `POI ${poi.kind} ${poi.tf} touché récemment ; le prix n'est plus dans la zone et la réaction doit être confirmée`,
    direction: dir,
  };
}
