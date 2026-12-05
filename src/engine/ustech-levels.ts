import { Dir } from "./types";

/**
 * Adaptation d'affichage des niveaux USTECH.
 * Les règles de décision (invalidation structurelle, buffer ATR et RR) restent celles d'Origin.
 * BiQuote ne fournit pas ici de spécification de tick vérifiée : on normalise uniquement
 * l'affichage à 2 décimales, sans prétendre connaître le pas de cotation ni la valeur du point.
 */
export function normalizeUstechLevels(
  dir: Dir,
  entry: number,
  sl: number,
  tps: [number, number, number],
): { entry: number; sl: number; tps: [number, number, number] } {
  const round2 = (value: number) => Number(value.toFixed(2));
  const candidate = {
    entry: round2(entry),
    sl: round2(sl),
    tps: tps.map(round2) as [number, number, number],
  };
  const valid = dir === "BUY"
    ? candidate.sl < candidate.entry && candidate.tps[0] > candidate.entry &&
      candidate.tps[1] > candidate.tps[0] && candidate.tps[2] > candidate.tps[1]
    : candidate.sl > candidate.entry && candidate.tps[0] < candidate.entry &&
      candidate.tps[1] < candidate.tps[0] && candidate.tps[2] < candidate.tps[1];
  // Si l'arrondi détruit la géométrie du trade, on conserve les valeurs calculées par Origin.
  return valid ? candidate : { entry, sl, tps };
}
