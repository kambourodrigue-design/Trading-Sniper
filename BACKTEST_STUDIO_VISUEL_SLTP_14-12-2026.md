# Backtest Studio — refonte visuelle + affichage SL/TP (14/12/2026)

Fichier modifié : `public/backtest-pro.html` (aucun changement moteur, API, D1/KV).

## Cause du SL/TP absent du graphique
`/api/admin/backtest` renvoie `timestamp`, `exit_at` et les `rejection_events.t` en **millisecondes** ; la page les comparait à des **secondes**. Marqueurs, lignes Entry/SL/TP et dates du tableau ne s'affichaient donc jamais. La page normalise maintenant les deux unités.

## Nouveautés
- Design futuriste, mode nuit et mode jour (bouton en en-tête, clé `lucide_theme` partagée avec le reste du site, graphique recoloré à la volée).
- Entry/SL/TP1-3 tracés en segments pendant la vie du trade (libellés sur l'axe pour le trade actif), pastilles HUD sur le graphique.
- Après « Lancer le backtest » : saut automatique sur le 1er trade + contrôle SL/TP (SL du bon côté, TP ordonnés, trade présent dans les bougies, niveaux réellement dans le cadre via priceToCoordinate).
- Clic sur une ligne du tableau ou « Trade suivant » : saut au trade + contrôle.
