import { Candle } from "../engine/types";
import { cacheGet, cacheSet } from "./cache";

const H = 3_600_000, D = 86_400_000;
export interface DxyObservation {
  available: boolean;
  score: number; // score expérimental relatif au sens du signal, de -10 à +10 ; ne modifie jamais Origin
  direction: "haussière" | "baissière" | "neutre";
  h1: string; h4: string; d1: string;
  correlation: number | null;
  samples: number;
  divergence: "détectée" | "absente" | "non évaluable";
  verdict: "confirmation" | "contradiction" | "neutre" | "indisponible";
  detail: string;
}

function parseChart(body: any): Candle[] {
  const result = body?.chart?.result?.[0];
  if (!result || body?.chart?.error) throw new Error(body?.chart?.error?.description ?? "réponse Yahoo DXY vide");
  const ts: unknown[] = result.timestamp ?? [];
  const q = result.indicators?.quote?.[0] ?? {};
  const rows: Candle[] = [];
  for (let i = 0; i < ts.length; i++) {
    const t = Number(ts[i]) * 1000;
    const o = Number(q.open?.[i]), h = Number(q.high?.[i]), l = Number(q.low?.[i]), c = Number(q.close?.[i]);
    if (Number.isFinite(t) && [o, h, l, c].every(Number.isFinite) && h >= l && h >= Math.max(o, c) && l <= Math.min(o, c)) rows.push({ t, o, h, l, c });
  }
  return rows.sort((a, b) => a.t - b.t);
}

async function yahooDxySymbol(symbol: string, interval: "1h" | "1d", range: string): Promise<Candle[]> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${interval}&range=${range}`;
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; LucideSniper/1.0)" }, signal: AbortSignal.timeout(12_000) });
  if (!res.ok) throw new Error(`Yahoo ${symbol} HTTP ${res.status}`);
  const rows = parseChart(await res.json());
  if (rows.length < 20) throw new Error(`Yahoo ${symbol} : historique ${interval} insuffisant (${rows.length} bougies)`);
  return rows;
}

async function fetchDxyHistory(): Promise<{ h1: Candle[]; d1: Candle[]; source: string }> {
  // Yahoo expose l'indice cash sous DX-Y.NYB ; DX=F reste un repli futures.
  const symbols = ["DX-Y.NYB", "DX=F"];
  const errors: string[] = [];
  for (const symbol of symbols) {
    try {
      const [h1, d1] = await Promise.all([
        yahooDxySymbol(symbol, "1h", "30d"),
        yahooDxySymbol(symbol, "1d", "6mo"),
      ]);
      return { h1, d1, source: symbol };
    } catch (e) {
      errors.push((e as Error).message.slice(0, 100));
    }
  }
  throw new Error(`Sources Yahoo DXY indisponibles : ${errors.join(" ; ")}`);
}

function aggregate4h(rows: Candle[], now: number): Candle[] {
  const out: Candle[] = [];
  let cur: Candle | null = null, bucket = -1;
  for (const x of rows) {
    const b = Math.floor(x.t / (4 * H));
    if (b !== bucket) { if (cur) out.push(cur); cur = { t: b * 4 * H, o: x.o, h: x.h, l: x.l, c: x.c }; bucket = b; }
    else if (cur) { cur.h = Math.max(cur.h, x.h); cur.l = Math.min(cur.l, x.l); cur.c = x.c; }
  }
  if (cur) out.push(cur);
  return out.filter(x => x.t + 4 * H <= now);
}

function trend(rows: Candle[], period: number, duration: number, now: number): "haussière" | "baissière" | "neutre" {
  const closed = rows.filter(x => x.t + duration <= now);
  if (closed.length < period + 1) return "neutre";
  const last = closed[closed.length - 1].c;
  const sma = closed.slice(-period).reduce((a, x) => a + x.c, 0) / period;
  const prev = closed[closed.length - 1 - Math.min(5, closed.length - 1)].c;
  if (last > sma && last > prev) return "haussière";
  if (last < sma && last < prev) return "baissière";
  return "neutre";
}

function pearsonReturns(asset: Candle[], dxy: Candle[], now: number): { value: number | null; samples: number } {
  const a = asset.filter(x => x.t + D <= now), d = dxy.filter(x => x.t + D <= now);
  const dm = new Map(d.map(x => [Math.floor(x.t / D), x.c]));
  const pairs: Array<[number, number]> = [];
  for (let i = 1; i < a.length; i++) {
    const day = Math.floor(a[i].t / D), prevDay = Math.floor(a[i - 1].t / D);
    const dc = dm.get(day), dp = dm.get(prevDay);
    if (dc && dp && dp !== 0 && a[i - 1].c !== 0) pairs.push([a[i].c / a[i - 1].c - 1, dc / dp - 1]);
  }
  const p = pairs.slice(-60), n = p.length;
  if (n < 20) return { value: null, samples: n };
  const mx = p.reduce((s, x) => s + x[0], 0) / n, my = p.reduce((s, x) => s + x[1], 0) / n;
  let cov = 0, vx = 0, vy = 0;
  for (const [x, y] of p) { cov += (x - mx) * (y - my); vx += (x - mx) ** 2; vy += (y - my) ** 2; }
  return { value: vx > 0 && vy > 0 ? cov / Math.sqrt(vx * vy) : null, samples: n };
}

const unavailable = (detail: string): DxyObservation => ({ available: false, score: 0, direction: "neutre", h1: "n/d", h4: "n/d", d1: "n/d", correlation: null, samples: 0, divergence: "non évaluable", verdict: "indisponible", detail });

export async function observeDxy(env: Env, assetD1: Candle[], signalDirection: "BUY" | "SELL", now: number): Promise<DxyObservation> {
  try {
    const key = "dxy:observer:yahoo:v2";
    let data: { h1: Candle[]; d1: Candle[]; error?: string } | null = null;
    const cached = await cacheGet(env, key);
    if (cached) { try { data = JSON.parse(cached) as { h1: Candle[]; d1: Candle[] }; } catch { data = null; } }
    if (data?.error) return unavailable(data.error);
    if (!data) {
      const history = await fetchDxyHistory();
      const h1 = history.h1.filter(x => x.t + H <= now);
      const d1 = history.d1.filter(x => x.t + D <= now);
      if (h1.length < 20 || d1.length < 21) throw new Error(`${history.source} : bougies clôturées insuffisantes (H1=${h1.length}, D1=${d1.length})`);
      const latestH1 = h1[h1.length - 1].t + H;
      const latestD1 = d1[d1.length - 1].t + D;
      if (now - latestH1 > 96 * H) throw new Error(`${history.source} : dernières données H1 trop anciennes`);
      if (now - latestD1 > 6 * D) throw new Error(`${history.source} : dernières données D1 trop anciennes`);
      data = { h1, d1 };
      await cacheSet(env, key, JSON.stringify(data), 1800);
    }
    const h1 = trend(data.h1, 20, H, now), h4 = trend(aggregate4h(data.h1, now), 20, 4 * H, now), d1 = trend(data.d1, 20, D, now);
    const corr = pearsonReturns(assetD1, data.d1, now);
    const votes = [h1, h4, d1].filter(x => x !== "neutre");
    const direction = votes.length >= 2 && votes.filter(x => x === votes[0]).length >= 2 ? votes[0] : "neutre";
    if (direction === "neutre" || corr.value === null || Math.abs(corr.value) < 0.25) {
      return { available: true, score: 0, direction, h1, h4, d1, correlation: corr.value, samples: corr.samples, divergence: "non évaluable", verdict: "neutre", detail: corr.value === null ? "Corrélation non exploitable : historique synchronisé insuffisant." : Math.abs(corr.value) < 0.25 ? "Corrélation faible : DXY non directionnel pour cet actif." : "Tendance DXY H1/H4/D1 non suffisamment alignée." };
    }
    const corrSign = Math.sign(corr.value);
    const assetClosed = assetD1.filter(x => x.t + D <= now);
    const dxyClosed = data.d1.filter(x => x.t + D <= now);
    const assetMove = assetClosed.length >= 11 ? assetClosed[assetClosed.length - 1].c / assetClosed[assetClosed.length - 11].c - 1 : 0;
    const dxyMove = dxyClosed.length >= 11 ? dxyClosed[dxyClosed.length - 1].c / dxyClosed[dxyClosed.length - 11].c - 1 : 0;
    const divergence = Math.abs(assetMove) < 0.0001 || Math.abs(dxyMove) < 0.0001 ? "non évaluable" : (Math.sign(assetMove) === corrSign * Math.sign(dxyMove) ? "absente" : "détectée");
    const dxySign = direction === "haussière" ? 1 : -1;
    const expectedAssetSign = corrSign * dxySign;
    const signalSign = signalDirection === "BUY" ? 1 : -1;
    const agreement = expectedAssetSign === signalSign;
    const consensus = votes.filter(x => x === direction).length / 3;
    const score = Math.round((agreement ? 1 : -1) * Math.min(10, Math.abs(corr.value) * 10 * consensus));
    return { available: true, score, direction, h1, h4, d1, correlation: corr.value, samples: corr.samples, divergence, verdict: agreement ? "confirmation" : "contradiction", detail: agreement ? "Le biais DXY est cohérent avec la direction du signal, compte tenu de la corrélation observée." : "Le biais DXY contredit la direction du signal, compte tenu de la corrélation observée." };
  } catch (e) {
    const message = `Flux DXY indisponible : ${(e as Error).message.slice(0, 120)}. Aucun effet sur Origin.`;
    console.error("DXY observation indisponible", (e as Error).message);
    await cacheSet(env, "dxy:observer:yahoo:v2", JSON.stringify({ h1: [], d1: [], error: message }), 300).catch(() => undefined);
    return unavailable(message);
  }
}

export function dxyObservationText(o: DxyObservation): string {
  const corr = o.correlation == null ? "n/d" : `${o.correlation >= 0 ? "+" : ""}${o.correlation.toFixed(2)}`;
  const score = o.score > 0 ? `+${o.score}` : String(o.score);
  return `DXY OBSERVATION (expérimental, sans effet sur la décision Origin) : score ${score}/10 ; tendance H1 ${o.h1}, H4 ${o.h4}, D1 ${o.d1} ; corrélation glissante actif/DXY ${corr} (${o.samples} observations) ; divergence ${o.divergence} ; verdict ${o.verdict}. ${o.detail}`;
}
