# Barre défilante + Backtest interactif (style Spatrev) — 08/12/2026

Aucun fichier `src/` ni `wrangler.toml` modifié : tout est côté `public/` (page statique + CSS), le Worker n'est pas touché.

## 1. Barre horizontale défilante (accueil)
- `public/index.html` : la rangée de marchés (XAU/USD, EUR/USD, GBP/USD, USD/JPY, BTC/USD, ETH/USD) devient une barre qui défile en boucle, pleine largeur, avec fondu sur les bords.
- `public/lx-theme.css` (section « marquee ») : animation `transform` (GPU, sans saccade), pause au toucher / survol, et si l'appareil demande moins d'animations (`prefers-reduced-motion`), la barre devient un défilement manuel avec accroche.
- Les puces affichent les échelles de temps réellement prises en charge (H1 · H4 · D1). Aucun faux signal affiché.
- Un bouton « Backtest interactif » est ajouté sous « Explorer le Scanner IA ».

## 2. Backtest interactif — `public/backtest.html` (nouvelle page, adresse /backtest.html)
- Graphique en chandeliers (librairie déjà présente dans `public/vendor/`), données via `/api/candles` (compte requis, comme le Dashboard).
- Choix du marché et de l'unité de temps (1h / 4h / 1j).
- Replay : bouton Replay, choix du point de départ (toucher une bougie ou curseur), lecture/pause, bougie suivante, vitesse 1× 2× 5× 10×.
- Ordres simulés Acheter / Vendre : stop = multiple d'ATR 14, objectif = ratio R:R, risque fixe en $. Lignes Entrée / SL / TP sur le graphique, repères sur les bougies.
- Statistiques de session : trades, win rate, P/L net, profit factor + historique.
- Mode jour / nuit.

Limites assumées : l'API ne fournit que H1/H4/D1 (pas de 5 min / 15 min comme Spatrev). Entrées au prix de clôture, sans spread ni slippage ; stop et objectif touchés dans la même bougie → le stop est retenu.
`/backtest-report.html` et `/backtest-replay.html` (outils locaux sur fichiers JSON/OHLC) restent inchangés.
