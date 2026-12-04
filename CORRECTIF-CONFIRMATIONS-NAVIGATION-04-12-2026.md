# Correctif Confirmations du setup + navigation — 04/12/2026

## Bloc de confirmations indépendant
- Ajout d'un bloc descriptif sur les cartes de signaux du dashboard et du scanner.
- Ajout du même bloc dans le message Telegram des nouveaux setups.
- Confirmations affichées : liquidité BSL/SSL, structure BOS/CHoCH/MSS, displacement, FVG, Order Block, ATR/ADX, session Killzone et SMT.
- Chaque élément est présenté comme repéré dans le raisonnement ou non documenté. Une information non documentée n'est pas déclarée absente du marché.
- Classement descriptif A+/A/B/C calculé à partir du nombre d'éléments mentionnés dans le raisonnement existant.
- Aucune requête de marché, aucun deuxième moteur, aucun calcul supplémentaire de signal et aucune migration D1/KV.
- Le classement n'est pas un filtre et ne modifie ni la publication du signal, ni le score officiel, ni Entry/SL/TP, ni le bloc DXY.
- Le classement est une première version textuelle : il ne prétend pas vérifier à lui seul les bougies ou recalculer les indicateurs.

## Navigation horizontale
- Calcul de l'onglet actif à partir des liens réellement présents dans `.lx-nav`.
- Gestion des routes de Fonctions (scanner, multi-timeframe, historique, performance, academy et backtests).
- Synchronisation de la grille et de la pastille avec le nombre réel d'onglets.
- Gestion du clic via délégation d'événement, protection des ouvertures nouvel onglet et respect de `prefers-reduced-motion`.
- Ajustements de largeur et de libellés sur petits écrans.

## Fichiers modifiés
- `public/lx-nav.js`
- `public/lx-nav.css`
- `public/lx-confirmations.js` (nouveau)
- `public/lx-confirmations.css` (nouveau)
- `public/dashboard.html`
- `public/scanner.html`
- `src/lib/telegram.ts`

## Périmètre préservé
Aucune modification de `src/engine/run.ts`, `src/engine/analyze.ts`, des scores et règles Origin, des tables D1, des bindings D1/KV, du cron, des fournisseurs de données ou des calculs de niveaux.

## Vérifications
- Syntaxe JavaScript des deux nouveaux scripts et du script de navigation : vérifiée avec Node.js.
- Syntaxe des scripts inline dashboard/scanner : vérifiée.
- Structure des 11 barres de navigation du dépôt : 5 liens chacune, avec correspondance des routes contrôlée.
- Build TypeScript complet non exécuté : les dépendances du projet ne sont pas présentes dans l'environnement de préparation.
- Le flux Telegram réel et le comportement mobile en navigateur doivent être vérifiés après déploiement sur l'environnement de test.
