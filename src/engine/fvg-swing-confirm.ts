import { Candle, Dir, Pivot, Zone } from "./types";
import { findPivots } from "./structure";
import { atr as atrSeries } from "./indicators";
import { detectFVG, detectOB } from "./smc";
import { detectPatterns } from "./patterns";

/**
 * FVG HTF Swing V4 — confirmations d'entrée anti-stop-loss.
 *
 * Séquence exigée (toutes les bougies utilisées sont clôturées, rien ne repeint) :
 *   1. INDUCEMENT : un creux (BUY) / sommet (SELL) mineur H1, situé AVANT la zone FVG sur le chemin du prix,
 *      est balayé avant que le prix n'entre dans la zone ;
 *   2. DISPLACEMENT : bougie H1 impulsive qui repart de l'origine du balayage ;
 *   3. CHoCH : clôture au-delà du dernier sommet inférieur (BUY) / creux supérieur (SELL), en H1 ou M15 ;
 *   4. RETOUR sur la FVG HTF ou sur un OB / FVG LTF (H1/M15) créé par le déplacement ;
 *   5. FIBO : retracement du mouvement (origine du balayage → extrême du déplacement) >= 50 % ;
 *   6. BOUGIE DE CONFIRMATION H1 (rejet) ou M15 (englobante / rejet) clôturée ;
 *   7. FIGURE CHARTISTE (facultative) : une figure confirmée CONTRAIRE annule le setup, une figure confirmée
 *      dans le bon sens ajoute des points de score.
 *
 * Toute la logique est écrite pour un BUY. Un SELL est traité en miroir (prix négatifs) : une seule
 * implémentation, donc aucune asymétrie possible entre achat et vente.
 */
export const SWING_CONFIRM = {
  requireChoch: true,
  /** Retracement minimum du mouvement (0,5 = Fibonacci 50 %). */
  fibMin: 0.5,
  /** Ancienneté maximale (en bougies H1) du pivot d'inducement. */
  inducementMaxAgeBars: 72,
  /** Le displacement doit apparaître dans les N bougies H1 qui suivent l'origine du balayage. */
  displacementWindow: 8,
  displacementMinAtr: 0.9,
  displacementBody: 0.55,
  pivotWing: 2,
  /** Un stop plus court que ce multiple d'ATR H1 est du bruit : le setup est rejeté, jamais élargi. */
  minRiskAtr: 0.4,
  h1FreshMs: 90 * 60_000,
  m15FreshMs: 20 * 60_000,
  /** Écart maximal entre le prix actuel (dernier M15) et l'entrée sur clôture H1. */
  driftAtr: 0.35,
};

const H1_MS = 3_600_000, M15_MS = 900_000;

export interface SwingZone { dir: Dir; low: number; high: number; /** Clôture de la 3e bougie de la FVG (ms). */ readyAt: number }
export interface SwingConfirmInput { zone: SwingZone; h1: Candle[]; m15: Candle[]; atr: number; now: number }
export interface SwingConfirmation {
  ok: true;
  entry: number;
  /** Extrême réel du balayage (BUY : plus bas ; SELL : plus haut) — ancrage du stop. */
  stopExtreme: number;
  trigger: "H1" | "M15";
  inducementLevel: number;
  fib: number;
  choch: "H1" | "M15" | "H1+M15" | null;
  ltfPoi: string | null;
  pattern: string | null;
  /** Points de score supplémentaires (0–11). */
  bonus: number;
  checks: string[];
}
export interface SwingReject { ok: false; stage: number; reason: string }

/** Sommets locaux bruts (sans alternance forcée) : l'alternance de findPivots peut absorber un sommet inférieur utile au CHoCH. */
function rawPivotHighs(c: Candle[], w: number): { i: number; price: number }[] {
  const out: { i: number; price: number }[] = [];
  for (let i = w; i < c.length - w; i++) {
    let ok = true;
    for (let j = i - w; j <= i + w && ok; j++) if (j !== i && c[j].h >= c[i].h) ok = false;
    if (ok) out.push({ i, price: c[i].h });
  }
  return out;
}
const mirror = (c: Candle): Candle => ({ t: c.t, o: -c.o, h: -c.l, l: -c.h, c: -c.c });
const fail = (stage: number, reason: string): SwingReject => ({ ok: false, stage, reason });
const f = (v: number) => Number(v.toPrecision(7));

export function confirmSwingSetup(a: SwingConfirmInput): SwingConfirmation | SwingReject {
  const cfg = SWING_CONFIRM, { zone, h1, m15, atr: A, now } = a;
  const n = h1.length;
  if (n < 30 || !(A > 0) || !Number.isFinite(A)) return fail(0, "historique H1 insuffisant");

  const sell = zone.dir === "SELL";
  const real = (v: number) => (sell ? -v : v);
  const H = sell ? h1.map(mirror) : h1;
  const M = sell ? m15.map(mirror) : m15;
  const lo = sell ? -zone.high : zone.low, hi = sell ? -zone.low : zone.high, mid = (lo + hi) / 2;
  const w = cfg.pivotWing;
  const piv = findPivots(H, w);
  const atrH = atrSeries(H, 14);
  const atrAt = (i: number) => (atrH[i] > 0 ? atrH[i] : A);
  const lastH = H[n - 1], lastClose = lastH.t + H1_MS;

  // Bougies M15 postérieures à la dernière clôture H1 : elles prolongent le mouvement sans appartenir au H1.
  const tail = M.filter(x => x.t >= lastClose);
  const tailLow = tail.length ? Math.min(...tail.map(x => x.l)) : Infinity;
  const tailHigh = tail.length ? Math.max(...tail.map(x => x.h)) : -Infinity;

  // ── 1. INDUCEMENT : creux mineur au-dessus de la zone, balayé avant l'entrée dans la zone ──
  const cands: { p: Pivot; s: number }[] = [];
  for (const p of piv) {
    if (p.isHigh || p.t < zone.readyAt || p.i < n - cfg.inducementMaxAgeBars) continue;
    if (p.price <= hi + 0.05 * A) continue; // doit se situer clairement AVANT la zone, pas dedans
    let s = -1;
    for (let j = p.i + w + 1; j < n; j++) {
      if (H[j].l < p.price - 0.02 * A) { s = j; break; }
    }
    // Vérification explicite : le sweep doit précéder ou coïncider avec le premier contact HTF.
    let firstTouch = -1;
    for (let j = p.i + w + 1; j < n; j++) {
      if (H[j].l <= hi && H[j].h >= lo) { firstTouch = j; break; }
    }
    if (s >= 0 && firstTouch >= 0 && s <= firstTouch) cands.push({ p, s });
  }
  if (!cands.length) return fail(1, "aucun inducement balayé avant la zone FVG");
  cands.sort((x, y) => y.s - x.s);

  const bestFail: { r: SwingReject | null } = { r: null };
  const keep = (r: SwingReject) => { if (!bestFail.r || r.stage > bestFail.r.stage) bestFail.r = r; };

  for (const { p, s } of cands) {
    // ── origine du balayage = plus bas depuis le balayage de l'inducement ──
    let o = s;
    for (let j = s; j < n; j++) if (H[j].l < H[o].l) o = j;
    const origin = H[o].l;
    if (tailLow < origin) { keep(fail(2, "nouveau plus bas M15 sous l'origine du balayage : attendre la clôture H1")); continue; }
    if (origin > hi + 0.1 * A) { keep(fail(2, "la zone FVG n'a pas été atteinte après l'inducement")); continue; }
    if (origin <= lo) { keep(fail(2, "la zone FVG a été traversée par une mèche H1")); continue; }

    // ── 2. DISPLACEMENT ──
    let d = -1;
    for (let i = o + 1; i <= Math.min(n - 1, o + cfg.displacementWindow); i++) {
      const x = H[i], rng = x.h - x.l, body = x.c - x.o;
      if (rng >= cfg.displacementMinAtr * atrAt(i) && body > 0 && body >= cfg.displacementBody * rng && (x.h - x.c) / rng <= 0.25) { d = i; break; }
    }
    if (d < 0) { keep(fail(3, "aucun displacement impulsif après le balayage")); continue; }

    // ── 3. CHoCH : il doit impérativement être postérieur au displacement ──
    const refPiv = rawPivotHighs(H, w).filter(q => q.i < o && q.i >= o - 24).pop();
    const refSeg = H.slice(Math.max(0, o - 6), o);
    const refHigh = refPiv ? refPiv.price : refSeg.length ? Math.max(...refSeg.map(x => x.h)) : null;
    const chochH1 = refHigh !== null && H.slice(d + 1).some(x => x.c > refHigh);
    let chochM15 = false;
    const afterDisplacement = M.filter(x => x.t >= H[d].t + H1_MS && x.t + M15_MS <= now);
    if (refHigh !== null && afterDisplacement.length) {
      chochM15 = afterDisplacement.some(x => x.c > refHigh);
    }
    if (cfg.requireChoch && !chochH1 && !chochM15) { keep(fail(4, "pas de CHoCH confirmé après le displacement (H1/M15)")); continue; }

    // ── POI LTF (OB / FVG H1 et M15) créés par le déplacement, imbriqués dans la zone HTF ──
    const near = 0.25 * A;
    const ltf: Zone[] = [
      ...detectFVG(H, atrH, "H1", Math.min(n, 80)), ...detectOB(H, atrH, "H1", Math.min(n, 80)),
      ...(M.length >= 30 ? [...detectFVG(M, atrSeries(M, 14), "M15", Math.min(M.length, 120)), ...detectOB(M, atrSeries(M, 14), "M15", Math.min(M.length, 120))] : []),
    ].filter(z => z.dir === "BUY" && z.t >= H[o].t - H1_MS && z.bottom <= hi + near && z.top >= lo - near);
    const touchesZone = (x: Candle) => x.l <= hi && x.h >= lo && x.l > lo;
    const touchedPoi = (x: Candle) => ltf.find(z => x.l <= z.top && x.h >= z.bottom && x.l > lo);

    // ── 6. CONFIRMATION : uniquement la dernière M15 clôturée ; entrée sur SA clôture ──
    let trigger: "H1" | "M15" | null = null, entry = NaN, poiHit: Zone | undefined;
    const closedM = M.filter(x => x.t + M15_MS <= now);
    const cur = closedM.length ? closedM[closedM.length - 1] : undefined;
    if (cur && now - (cur.t + M15_MS) <= cfg.m15FreshMs && cur.t >= H[d].t + H1_MS) {
      const prev = closedM.length >= 2 ? closedM[closedM.length - 2] : undefined;
      const rng = cur.h - cur.l;
      if (prev && rng > 0 && cur.c > cur.o) {
        const engulf = prev.c < prev.o && cur.c >= prev.o && cur.o <= prev.c;
        const reject = (Math.min(cur.o, cur.c) - cur.l) / rng >= 0.5 && (cur.h - cur.c) / rng <= 0.4;
        const hit = touchesZone(cur) || touchedPoi(cur);
        if ((engulf || reject) && hit && cur.c > lo) {
          trigger = "M15"; entry = cur.c; poiHit = touchedPoi(cur);
        }
      }
    }
    if (!trigger && n - 1 > d && now - lastClose <= cfg.h1FreshMs) {
      const span = lastH.h - lastH.l;
      const rej = span > 0 && lastH.c > lastH.o && lastH.c > mid && (lastH.c - lastH.l) / span >= 0.65 && (lastH.c - lastH.o) / span >= 0.25;
      if (rej && (touchesZone(lastH) || touchedPoi(lastH))) {
        const latestClosedM = cur?.c ?? lastH.c;
        if (Math.abs(latestClosedM - lastH.c) <= cfg.driftAtr * A && latestClosedM > lo) {
          trigger = "H1"; entry = lastH.c; poiHit = touchedPoi(lastH);
        }
      }
    }
    if (!trigger) { keep(fail(5, "pas de confirmation fraîche sur la dernière M15 clôturée ou la dernière H1 clôturée")); continue; }

    // ── 5. FIBO : retracement >= 50 % du mouvement origine → extrême ──
    // Jambe impulsive calculée uniquement avec les bougies disponibles au moment du signal.
    // Aucun high postérieur à la bougie qui déclenche l'entrée n'est autorisé.
    const triggerTime = trigger === "M15" ? cur!.t : lastH.t;
    const legH1 = H.filter(x => x.t > H[o].t && x.t <= triggerTime);
    const legM15 = trigger === "M15" ? closedM.filter(x => x.t > H[o].t && x.t <= triggerTime) : [];
    const highs = [...legH1.map(x => x.h), ...legM15.map(x => x.h)];
    if (!highs.length) { keep(fail(6, "jambe impulsive insuffisante pour calculer le Fibonacci")); continue; }
    const legHigh = Math.max(...highs);
    const leg = legHigh - origin;
    const fib = leg > 0 ? (legHigh - entry) / leg : -1;
    if (!(fib >= cfg.fibMin)) { keep(fail(6, `retracement ${Number.isFinite(fib) ? fib.toFixed(2) : "n/a"} < ${cfg.fibMin} (Fibo 50 % non atteint)`)); continue; }

    // ── risque minimum (le stop n'est jamais élargi ni resserré artificiellement) ──
    const buffer = Math.max(A * 0.2, Math.abs(entry) * 0.00005);
    if (entry - (origin - buffer) < cfg.minRiskAtr * A) { keep(fail(6, "stop trop proche de l'entrée (bruit de marché)")); continue; }

    // ── 7. FIGURE CHARTISTE : contraire = veto, alignée = bonus ──
    let pattern: string | null = null;
    try {
      const pats = detectPatterns(h1, atrSeries(h1, 14), findPivots(h1)).filter(x => x.confirmed);
      const against = pats.find(x => x.dir !== zone.dir);
      if (against) { keep(fail(7, `figure chartiste contraire confirmée (${against.name})`)); continue; }
      const aligned = pats.find(x => x.dir === zone.dir);
      if (aligned) pattern = aligned.name;
    } catch { /* la figure est facultative */ }

    const ltfPoi = poiHit ? `${poiHit.kind} ${poiHit.tf} ${f(Math.min(real(poiHit.bottom), real(poiHit.top)))}–${f(Math.max(real(poiHit.bottom), real(poiHit.top)))}` : null;
    const choch: SwingConfirmation["choch"] = chochH1 && chochM15 ? "H1+M15" : chochH1 ? "H1" : chochM15 ? "M15" : null;
    const bonus = (poiHit ? 3 : 0) + (pattern ? 4 : 0) + (fib >= 0.618 ? 2 : 0) + (chochH1 && chochM15 ? 2 : 0);
    const checks = [
      `inducement ${sell ? "haut" : "bas"} ${f(real(p.price))} balayé avant la zone`,
      `displacement H1 depuis ${f(real(origin))}`,
      choch ? `CHoCH ${choch}` : "CHoCH non exigé",
      poiHit ? `retour sur ${ltfPoi}` : "retour sur la FVG HTF",
      `Fibo ${(fib * 100).toFixed(0)} %`,
      trigger === "M15" ? "bougie de confirmation M15" : "bougie de confirmation H1",
      pattern ? `figure ${pattern}` : "aucune figure contraire",
    ];
    return {
      ok: true, entry: f(real(entry)), stopExtreme: f(real(origin)), trigger, inducementLevel: f(real(p.price)),
      fib: Number(fib.toFixed(3)), choch, ltfPoi, pattern, bonus, checks,
    };
  }
  return bestFail.r ?? fail(1, "séquence inducement → displacement incomplète");
}
