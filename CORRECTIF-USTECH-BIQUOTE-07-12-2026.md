# Correctif USTECH / BiQuote — 07-12-2026

- Le symbole interne conservé dans Lucide est `USTECH` afin de ne pas casser les références existantes.
- Le symbole fournisseur BiQuote est `USTEC`, déjà configuré dans `src/engine/config.ts` avec le marché `indices`.
- Une demande manuelle d'analyse de `USTECH` depuis l'administration active désormais explicitement cet actif dans KV avant de lancer Origin.
- Les filtres, scores, stratégies, conditions de marché et calculs SL/TP d'Origin ne sont pas modifiés.
- Le test de cotation et les bougies H1/H4/D1 restent assurés par `src/lib/prices.ts` via les routes BiQuote `/api/USTEC` et `/api/USTEC/ohlc`.

Après déploiement, sélectionner `USTECH`, lancer « Analyser maintenant », puis consulter le résultat détaillé / le test des données. Une réponse « données insuffisantes » doit rester un rejet explicite, pas être contournée.
