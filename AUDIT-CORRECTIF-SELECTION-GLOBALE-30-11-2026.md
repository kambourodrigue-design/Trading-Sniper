# Audit et correctif V2 — 30 novembre 2026

## Résultats de l'inspection du ZIP fourni

- Les détecteurs `Breakout + Retest` et `False Breakout` sont autonomes et ne nécessitent pas un range qualifié.
- `Trend Continuation`, `ICT CRT`, `ICT Sweep / Liquidity` et les stratégies Range sont évalués comme familles distinctes dans `src/engine/liquidity-engine.ts`.
- La sélection précédente choisissait le meilleur candidat **dans un actif**, puis la boucle multi-actifs ouvrait immédiatement le premier candidat admissible rencontré. Avec une position Shadow globale unique, l'ordre de `SYMBOLS` pouvait donc prendre le pas sur la qualité d'un setup détecté sur un autre actif.
- Correctif : évaluer tous les actifs admissibles, conserver les candidats valides, les classer par score final puis score technique, puis n'ouvrir que le meilleur. L'INSERT conserve une clause `NOT EXISTS` pour protéger la limite globale en cas d'exécutions concurrentes.
- TP3 est déjà facultatif dans ce ZIP : TP1 2R et TP2 5R sont obligatoires ; TP3 est renseigné à 8R ou 30R uniquement si l'espace structurel le permet, sinon `NULL`. Les tests du dépôt contiennent une régression explicite de TP3 facultatif.
- La chaîne exacte `espace libre insuffisant pour TP3 ≥ 8R` présente dans les journaux D1 fournis n'existe pas dans le code source de ce ZIP. Les journaux semblent donc provenir d'une version déployée différente ou antérieure ; vérifier le commit/ZIP réellement déployé avant d'attribuer ce motif à cette archive.

## Protection Origin

Le correctif ne modifie pas `engine_control`, le moteur Origin, les tables de signaux Origin, ni les règles de bascule. V2 reste en Shadow uniquement.

## Validation

- `scripts/test.ts` exécuté via `ts-node` en mode transpile-only : **38 tests réussis**.
- Installation des dépendances npm expirée ; le `tsc --noEmit` complet n'a pas pu être exécuté, car `@cloudflare/workers-types` est absent. La transpilation syntaxique TypeScript a aussi passé sur les 40 fichiers `.ts` (0 erreur). Le typecheck officiel reste donc à effectuer dans l'environnement du projet avant déploiement.
