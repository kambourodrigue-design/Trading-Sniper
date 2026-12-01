/**
 * Compatibilité historique uniquement.
 * Shadow V2 est désormais un module d'apprentissage passif alimenté par signal_learning.
 * Cette fonction ne fait aucun appel marché, aucune écriture D1/KV et ne crée aucun signal.
 */
export async function runShadowEngine(_env: Env, _opts: { force?: boolean; symbol?: string } = {}) {
  return [];
}
