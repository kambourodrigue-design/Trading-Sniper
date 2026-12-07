# Correctif — « Aucun actif analysé » sur USTECH (07/12/2026)

**Cause** : USTECH est désactivé par défaut (`admin:assets-enabled:v1`). `runEngineCore` le sautait sans rien renvoyer, donc le bouton « Analyser maintenant » affichait « Aucun actif analysé » sans jamais interroger BiQuote.

**Changements**
- `src/engine/run.ts` : une analyse manuelle forcée d'un actif précis passe outre l'interrupteur « désactivé » (le cron reste soumis à l'interrupteur). Plus de résultat vide : statut `skipped` avec la raison (actif désactivé, fournisseur en pause, actif inconnu).
- `public/admin.html` : le message affiche la raison (`note`) pour les statuts `error`/`skipped`.
- Règles de score, ICT/SMC, SL/TP et filtres inchangés. Source de données inchangée : BiQuote `USTEC`.

**Après déploiement** : Admin → USTECH → « Tester les données » (vérifie que BiQuote répond pour `USTEC`, ≥105 bougies H1/H4 et ≥205 D1), puis « Analyser maintenant ».

## Interrupteur des actifs (suite)
**Cause** : l'onglet Actifs écrivait dans KV (`env.CACHE`), mais le moteur lisait dans le cache D1 (`kv_cache`) : l'activation/désactivation n'était jamais prise en compte par l'analyse automatique. `run.ts` lit maintenant KV (avec repli D1).
**Pour USTECH** : Admin → Actifs → Activer USTECH, sinon le cron l'ignore (par défaut désactivé).
