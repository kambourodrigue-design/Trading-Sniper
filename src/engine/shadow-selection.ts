/** Candidat Shadow déjà validé par les filtres techniques, RR et fondamentaux. */
export interface ShadowCandidate {
  symbol: string;
  bucket: number;
  dir: string;
  entry: number;
  sl: number;
  tp1: number;
  tp2: number;
  tp3: number | null;
  score: number;
  strategy: string;
  reasoning: string;
  rawScore: number;
}

/** Classement déterministe : score final macro inclus, puis score technique brut. */
export function rankShadowCandidates<T extends Pick<ShadowCandidate, "score" | "rawScore">>(items: T[]): T[] {
  return [...items].sort((a, b) => b.score - a.score || b.rawScore - a.rawScore);
}

/** Applique le bonus/malus macro une seule fois, avant le seuil de sélection final. */
export function adjustedShadowScore(rawScore: number, macroAdjustment = 0): number {
  return Math.max(0, Math.min(100, rawScore + macroAdjustment));
}

export function meetsShadowScoreThreshold(score: number, minimum = 70): boolean {
  return Number.isFinite(score) && score >= minimum;
}
