# FVG HTF Swing V3 — Inducement et confirmations anti-stop-loss (base V4)

Date : 20-12-2026

## Périmètre
- Nouveau : `src/engine/fvg-swing-confirm.ts` (toute la logique de confirmation, testable seule).
- Modifié : `src/engine/fvg-swing.ts` (`buildCandidate` appelle le nouveau module ; le scan reçoit désormais les bougies M15).
- Tests : `scripts/test-fvg-swing.ts` → `npm run test:swing`.
- Origin, Shadow, Correction majeure, schéma D1, API et dashboard : inchangés.

## Détection des FVG (inchangée)
FVG à 3 bougies clôturées en **Weekly, Daily et H4** ; zone invalidée si une bougie HTF la traverse ; sweep Weekly exigé pour les zones W1 ; blocage si le marché est en RANGE.

## Nouvelle séquence d'entrée (BUY ; SELL en miroir)
Toutes les conditions ci-dessous sont obligatoires, sauf la figure chartiste (facultative).

1. **Inducement** — un creux (BUY) / sommet (SELL) mineur H1, formé après la FVG et situé **au-dessus de la zone** (avant elle sur le chemin du prix), est balayé avant que le prix n'entre dans la zone. Âge maximal : 72 bougies H1.
2. **Displacement** — bougie H1 impulsive après l'origine du balayage : range ≥ 0,9 ATR, corps ≥ 55 %, clôture dans le quart extrême. Fenêtre : 8 bougies.
3. **CHoCH** — clôture au-delà du dernier sommet inférieur (BUY) / creux supérieur (SELL), en H1 **ou** M15.
4. **Retour sur FVG ou OB** — la bougie de confirmation touche la FVG HTF, ou un OB / FVG H1-M15 créé par le déplacement et imbriqué dans la zone (bonus de score dans ce dernier cas).
5. **Fibo 50 % minimum** — retracement de l'entrée ≥ 50 % du mouvement (origine du balayage → extrême du déplacement). Paramètre : `SWING_CONFIRM.fibMin`.
6. **Bougie de confirmation clôturée** — M15 (englobante ou rejet) ou H1 (rejet : clôture dans les 35 % hauts, corps ≥ 25 %, au-dessus du milieu de la zone). Fraîcheur : M15 ≤ 35 min, H1 ≤ 90 min ; l'entrée est le dernier M15 ou la clôture H1 (écart max. 0,35 ATR avec le prix actuel).
7. **Figure chartiste (si elle existe)** — une figure confirmée **contraire** annule le setup ; une figure confirmée dans le bon sens ajoute 4 points de score.

## Stop et objectifs
- SL derrière l'**origine réelle du balayage** (extrême de toute la séquence), buffer 0,20 ATR H1. Il remplace le stop derrière la seule mèche de la dernière bougie H1.
- Rejet (jamais d'ajustement) si le risque dépasse 1,75 ATR H1 ou 3,5 % du prix, **ou s'il est inférieur à 0,4 ATR** (stop dans le bruit).
- TP : 2R / 4R / 6R, suivi virtuel inchangé.
- Score : 70 + 10 (W1) / 7 (D1) / 3 (H4) + bonus (POI LTF +3, figure alignée +4, Fibo ≥ 61,8 % +2, CHoCH H1 et M15 +2), plafonné à 95.

## Limites connues
- Les seuils (0,9 ATR, 72 bougies, Fibo 50 %, fraîcheur) sont des règles heuristiques : à valider par backtest sur l'historique avant de conclure que les signaux sont plus performants.
- Le scan passe sur un actif toutes les ~30 minutes (rotation Origin) : une confirmation M15 n'est vue que si elle date de moins de 35 minutes au moment du passage.
- Moins de signaux sont attendus qu'en V2 : c'est le but de l'ajout de filtres.


## Successeur
Les correctifs de chronologie, CHoCH post-displacement, Fibonacci sans lookahead et synchronisation de la confirmation M15 sont documentés dans `FVG-HTF-SWING-V4-ROBUSTE-20-12-2026.md`.
