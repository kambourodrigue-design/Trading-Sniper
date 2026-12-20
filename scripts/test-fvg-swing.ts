// Tests FVG HTF Swing V4 (inducement + confirmations) : npm run test:swing
import { confirmSwingSetup } from "../src/engine/fvg-swing-confirm";
import { atr as atrSeriesT } from "../src/engine/indicators";

const t0 = 1_700_000_000_000;
const assert = {
  strictEqual: (a: unknown, b: unknown) => { if (typeof a === "number" && typeof b === "number" ? Math.abs(a - b) > 1e-9 : a !== b) throw new Error(`attendu ${JSON.stringify(b)}, obtenu ${JSON.stringify(a)}`); },
  ok: (value: unknown, message = "assertion attendue vraie") => { if (!value) throw new Error(message); },
};
let n = 0; const t = (name: string, f: () => void) => { f(); n++; console.log(`ok  ${name}`); };

// ── FVG HTF Swing V4 : inducement + displacement + CHoCH + Fibo 50 + confirmation ──
const H1T = 3_600_000;
// [o, h, l, c] — BUY : zone 100–101,5 ; inducement = creux 103,5 (idx 22) balayé en idx 26 ; origine 100,6 (idx 31).
const swingBuy: Array<[number, number, number, number]> = [];
for (let i = 0; i < 20; i++) swingBuy.push([105, 105.5, 104.5, 105.1]);
swingBuy.push(
  [105, 105.3, 104.6, 104.8], [104.8, 105.0, 104.2, 104.4], [104.4, 104.6, 103.5, 103.7], [103.7, 104.5, 103.8, 104.4], [104.4, 105.2, 104.0, 104.9],
  [104.9, 105.0, 104.1, 104.2], [104.2, 104.4, 103.2, 103.3], [103.3, 103.35, 102.2, 102.3], [102.3, 102.6, 101.8, 102.5], [102.5, 103.5, 102.3, 102.6],
  [102.6, 102.7, 101.5, 101.6], [101.6, 101.8, 100.6, 100.8],
  [100.8, 102.6, 100.7, 102.5], [102.5, 104.2, 102.4, 104.0], [104.0, 104.6, 103.8, 104.3], [104.3, 104.4, 102.9, 103.0], [103.0, 103.1, 101.8, 101.9],
);
const lastOk: [number, number, number, number] = [101.7, 102.7, 101.3, 102.5];
const mkSwing = (rows: Array<[number, number, number, number]>, flip = false) => rows.map(([o, h, l, c], i) => flip
  ? { t: t0 + i * H1T, o: 200 - o, h: 200 - l, l: 200 - h, c: 200 - c } : { t: t0 + i * H1T, o, h, l, c });
const runSwing = (rows: Array<[number, number, number, number]>, flip = false) => {
  const h1 = mkSwing(rows, flip), A = atrSeriesT(h1, 14)[h1.length - 1];
  const zone = flip ? { dir: "SELL" as const, low: 98.5, high: 100, readyAt: t0 - 1 } : { dir: "BUY" as const, low: 100, high: 101.5, readyAt: t0 - 1 };
  return confirmSwingSetup({ zone, h1, m15: [], atr: A, now: t0 + rows.length * H1T + 600_000 });
};
t("Swing V4 BUY : inducement + displacement + CHoCH + Fibo ≥ 50 % + rejet H1 → confirmé", () => {
  const r = runSwing([...swingBuy, lastOk]);
  assert.ok(r.ok, r.ok ? "" : r.reason);
  if (r.ok) { assert.strictEqual(r.entry, 102.5); assert.strictEqual(r.stopExtreme, 100.6); assert.strictEqual(r.inducementLevel, 103.5); assert.ok(r.fib >= 0.5); assert.strictEqual(r.trigger, "H1"); }
});
t("Swing V4 SELL : même séquence en miroir → confirmée, stop derrière le plus haut du balayage", () => {
  const r = runSwing([...swingBuy, lastOk], true);
  assert.ok(r.ok, r.ok ? "" : r.reason);
  if (r.ok) { assert.strictEqual(r.entry, 97.5); assert.strictEqual(r.stopExtreme, 99.4); assert.strictEqual(r.inducementLevel, 96.5); }
});
t("Swing V4 : sans inducement (aucun creux mineur avant la zone) → rejeté", () => {
  const rows = swingBuy.map((x, i) => (i >= 20 && i <= 25 ? [105, 105.5, 104.5, 105.1] : x) as [number, number, number, number]);
  const r = runSwing([...rows, lastOk]);
  assert.ok(!r.ok && /inducement/.test(r.reason), JSON.stringify(r));
});
t("Swing V4 : retracement < Fibo 50 % → rejeté", () => {
  const r = runSwing([...swingBuy, [101.9, 103.4, 101.3, 103.2]]);
  assert.ok(!r.ok && /Fibo/.test(r.reason), JSON.stringify(r));
});
t("Swing V4 : displacement sans CHoCH → rejeté", () => {
  const rows = swingBuy.map((x, i) => (i === 33 ? [102.5, 103.4, 102.4, 103.3] : i === 34 ? [103.3, 103.4, 103.0, 103.3] : x) as [number, number, number, number]);
  const r = runSwing([...rows, lastOk]);
  assert.ok(!r.ok && /CHoCH/.test(r.reason), JSON.stringify(r));
});
t("Swing V4 : bougie baissière sur la zone (pas de confirmation) → rejeté", () => {
  const r = runSwing([...swingBuy, [102.4, 102.6, 101.3, 101.6]]);
  assert.ok(!r.ok && /confirmation/.test(r.reason), JSON.stringify(r));
});
t("Swing V4 : bougie de confirmation périmée (> 90 min) → rejeté", () => {
  const h1 = mkSwing([...swingBuy, lastOk]), A = atrSeriesT(h1, 14)[h1.length - 1];
  const r = confirmSwingSetup({ zone: { dir: "BUY", low: 100, high: 101.5, readyAt: t0 - 1 }, h1, m15: [], atr: A, now: t0 + h1.length * H1T + 3 * H1T });
  assert.ok(!r.ok, "doit être rejeté");
});
t("Swing V4 : une ancienne M15 valide suivie d'une M15 invalide ne déclenche pas d'entrée rétroactive", () => {
  const h1 = mkSwing(swingBuy), A = atrSeriesT(h1, 14)[h1.length - 1], tm = t0 + h1.length * H1T;
  const m = (k: number, o: number, h: number, l: number, c: number) => ({ t: tm + k * 900_000, o, h, l, c });
  const m15 = [
    m(0, 101.9, 102.0, 101.6, 101.7),
    m(1, 101.7, 102.0, 101.35, 101.95), // bougie haussière de confirmation, désormais ancienne
    m(2, 101.95, 102.0, 101.4, 101.5), // dernière clôture baissière : aucun signal
  ];
  const r = confirmSwingSetup({ zone: { dir: "BUY", low: 100, high: 101.5, readyAt: t0 - 1 }, h1, m15, atr: A, now: tm + 3 * 900_000 + 300_000 });
  assert.ok(!r.ok && /confirmation/.test(r.reason), JSON.stringify(r));
});

t("Swing V4 : confirmation M15 (englobante sur la zone après le displacement) → entrée sur le dernier M15", () => {
  const h1 = mkSwing(swingBuy), A = atrSeriesT(h1, 14)[h1.length - 1], tm = t0 + h1.length * H1T;
  const m = (k: number, o: number, h: number, l: number, c: number) => ({ t: tm + k * 900_000, o, h, l, c });
  const m15 = [m(0, 101.9, 102.0, 101.6, 101.7), m(1, 101.7, 101.8, 101.35, 101.4), m(2, 101.4, 102.0, 101.3, 101.95)];
  const r = confirmSwingSetup({ zone: { dir: "BUY", low: 100, high: 101.5, readyAt: t0 - 1 }, h1, m15, atr: A, now: tm + 3 * 900_000 + 300_000 });
  assert.ok(r.ok, r.ok ? "" : r.reason);
  if (r.ok) { assert.strictEqual(r.trigger, "M15"); assert.strictEqual(r.entry, 101.95); assert.ok(r.fib >= 0.5); }
});

console.log(`\n${n} tests Swing V4 réussis`);
