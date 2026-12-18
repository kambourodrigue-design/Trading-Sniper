import { runEngine, RunResult } from "./engine/run";
import { runFvgSwing } from "./engine/fvg-swing";
import { runMajorCorrection } from "./engine/major-correction";

export async function runAutoSignals(env: Env, opts: { force?: boolean; symbol?: string } = {}): Promise<RunResult[]> {
  const results = await runEngine(env, opts);
  if (!opts.symbol) {
    const scanned = results.find(r => r.status !== "error" && r.status !== "skipped");
    try { await runFvgSwing(env, Date.now(), scanned?.symbol); } catch (e) { console.error("FVG HTF Swing", e); }
    try { await runMajorCorrection(env, Date.now(), scanned?.symbol); } catch (e) { console.error("Correction majeure", e); }
  }
  return results;
}
