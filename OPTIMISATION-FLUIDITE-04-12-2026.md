# Optimisation de fluidité — 04/12/2026

## Objectif
Réduire le coût des effets graphiques, en priorité sur les téléphones et appareils tactiles, sans changer les fonctions métier, les appels API, les données D1/KV, ni les moteurs de trading.

## Modifications
- `public/lx-fx.css` : arrêt des grandes animations d'aurore sur mobile/tactile, suppression du curseur décoratif et de la barre de progression sur ces appareils, suppression des flous de révélation et affichage immédiat du contenu.
- Réduction des transitions et désactivation des animations décoratives coûteuses sur les appareils tactiles.
- Réduction du flou de révélation sur ordinateur pour alléger le rendu.
- `public/backtest-replay.html` et `public/backtest-report.html` : chargement de la feuille d'optimisation commune, absente de ces deux pages.

## Périmètre protégé
Aucun changement dans Origin, Shadow, stratégies, filtres, scores, SL/TP, API, Worker, D1, KV ou cron. Aucun changement des données ni des graphiques fonctionnels.

## Vérifications et limites
- Contrôle de présence des règles CSS et des liens sur les deux pages backtest.
- Archive vérifiée après création.
- Pas de mesure Lighthouse ni de test sur appareil réel effectué ici. Le gain exact doit être confirmé après déploiement.
- Si la lenteur persiste après cette optimisation, mesurer séparément le temps de réponse Worker/API, le chargement des données et le poids des scripts.
