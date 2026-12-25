# Performance — résultats financiers (25-12-2026)

Les indicateurs Total Profit, Total Loss, Net Profit, Drawdown maximal et Drawdown actuel sont intégrés directement dans `public/performance.html`, accessible depuis la tuile Performance du dashboard.

L’API `GET /api/financial-stats` agrège les signaux clôturés Origin, FVG HTF Swing et Correction majeure, à lot de référence 0,01. Les conventions TP1=0R, TP2=+1,5R, TP3=+4R et SL=-1R sont utilisées. Les symboles sans contrat reconnu (notamment USTECH) sont exclus et comptés comme ignorés.

Attention : montants estimatifs de suivi virtuel, pas un relevé MT5/Exness. Frais, spread, swaps et slippage non inclus.

Fichiers modifiés : `src/index.ts`, `src/lib/prices.ts`, `public/performance.html`. Le moteur Origin n’est pas modifié.
