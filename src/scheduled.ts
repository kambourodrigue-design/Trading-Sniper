import { runEngine, RunResult } from "./engine/run";
import { runFvgSwing } from "./engine/fvg-swing";

export async function runAutoSignals(env: Env, opts: { force?: boolean; symbol?: string } = {}): Promise<RunResult[]> {
  const results = await runEngine(env, opts);
  if (!opts.symbol) { try { const scanned = results.find(r => r.status !== "error" && r.status !== "skipped"); await runFvgSwing(env, Date.now(), scanned?.symbol); } catch (e) { console.error("FVG HTF Swing", e); } }
  return results;
}
