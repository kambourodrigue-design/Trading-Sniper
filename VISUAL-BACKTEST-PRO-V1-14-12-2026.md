# Lucide Spatrev — Visual Backtest Pro V1 (14/12/2026)

## Ce qui est livré

- Nouvelle page `public/backtest-pro.html` : replay OHLC M15/H1/H4/D1 avec Lightweight Charts, dates UTC, lecture/pause, pas précédent/suivant, curseur et vitesses 1x/2x/5x/10x/25x.
- Nouveau endpoint admin authentifié `GET /api/admin/backtest/replay-data` qui lit les bougies historiques déjà importées dans `backtest_candles` (D1), limite à 6 000 bougies par chargement et ne modifie pas les données.
- Lien `Visual Backtest Pro` depuis Admin > Backtest.
- Le backtest statistique `/api/admin/backtest` exécute maintenant `observeMarketRegime()` et `validateEntryMaturity()` après une évaluation Origin réussie, avec uniquement les bougies clôturées connues à l'instant évalué.
- Le rapport statistique affiche séparément les rejets Origin, les rejets anti-faux-mouvements, les rejets macro/news et les motifs de rejet les plus fréquents.

## Sécurité / compatibilité

- Aucun changement aux règles de production `src/engine/run.ts`, à Shadow, aux signaux live ou à Telegram.
- Aucun ordre réel n'est envoyé par le replay.
- Aucune migration SQL : la table `backtest_candles` est déjà déclarée dans le schéma du projet.
- Les bindings D1 `trading-sniper-db` et KV `trading-sniper-cache` ne sont pas modifiés.

## Limites explicites de cette V1

- La page visuelle rejoue les bougies importées et masque les bougies futures à l'écran, mais ne dessine pas encore les décisions Origin, zones OB/FVG, sweep, structure et niveaux de trade sur le graphique.
- Le moteur statistique rejoue les décisions avec la validation anti-faux-mouvements, mais ses sorties sont encore évaluées sur les bougies H1. Pour une simulation d'exécution intrabar plus précise, il faudra faire évoluer la résolution des sorties vers M15/M1 et définir un modèle de spread/slippage documenté.
- Le navigateur reçoit la série historique entière pour permettre le déplacement du curseur ; le moteur de décision ne consomme pas ces données via la page. Le moteur statistique reste serveur et limité à l'instant historique courant.

## Vérifications effectuées

- Syntaxe JavaScript des scripts `admin.html` et `backtest-pro.html` vérifiée avec `node --check`.
- Transpilation syntaxique TypeScript de `src/admin.ts` sans diagnostic de syntaxe.
- `tsc --noEmit` non exécuté avec succès : dépendance `@cloudflare/workers-types` absente de l'environnement. Installer les dépendances du projet puis exécuter `npm run typecheck` avant déploiement.
- Pas de test d'intégration Cloudflare ni de déploiement effectué.

## Utilisation

1. Déployer le projet complet après sauvegarde de la version actuellement en production.
2. Dans Nord Admin > Backtest, importer les CSV M15, H1, H4 et D1 du même actif.
3. Cliquer sur `Visual Backtest Pro` pour ouvrir le replay graphique.
4. Lancer séparément le backtest statistique pour obtenir les décisions Origin et les statistiques de performance.
