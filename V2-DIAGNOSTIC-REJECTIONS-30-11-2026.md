# Correctif V2 — traçabilité des rejets (30-11-2026)

## Modifications
- `src/engine/liquidity-engine.ts` conserve les évaluations Range et Continuation même lorsqu'elles sont rejetées.
- En l'absence de sweep, un Range ou une Continuation validé(e) reste éligible indépendamment du sweep ICT.
- Si aucune famille ne valide de setup, `shadow_runs.note` reçoit les motifs disponibles pour Range, Continuation et ICT Sweep au lieu d'un motif générique qui masque les autres évaluations.
- Si un sweep existe mais qu'aucun candidat ne passe, les motifs de rejet des familles évaluées sont également réunis.
- `scripts/test.ts` ajoute une régression qui vérifie que les trois familles apparaissent dans le diagnostic d'un cas sans setup.

## Paramètres préservés
- Seuil V2 : 70/100.
- TP1 minimum : 2R ; TP2 minimum : 5R.
- TP3 facultatif à 8R lorsque l'espace structurel le permet.
- Aucun changement au moteur Origin, aux migrations D1, aux notifications Telegram ou aux règles d'entrée.

## Validation
Les tests doivent être exécutés dans l'environnement du projet avec `npm test` et `npm run typecheck` après installation des dépendances (`npm install`).
