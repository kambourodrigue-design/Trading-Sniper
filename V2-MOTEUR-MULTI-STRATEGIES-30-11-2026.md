# Lucide Sniper V2 — moteur multi-stratégies

## Objectif
V2 compare plusieurs familles de setups indépendantes et sélectionne le meilleur candidat valide. L'absence d'un sweep ICT ne bloque pas les autres familles.

## Familles évaluées
- Range : rejet de borne, fausse cassure/réintégration et cassure H1 suivie d'un retest M15.
- Trend Continuation : biais H4/D1, alignement SMA20/SMA50, pullback et reprise M15.
- ICT Liquidity Sweep : sweep de liquidité, MSS et displacement ou retest FVG.
- ICT CRT : sweep d'une bougie de référence puis réintégration confirmée.

Les candidats valides sont classés avec leur score technique et l'ajustement fondamental propre à leur direction. Un veto fondamental fort pénalise le candidat concerné sans masquer une autre stratégie valide.

## Garde-fous communs
- Seuil V2 : 70/100.
- TP1 minimum : 2R ; TP2 minimum : 5R ; TP3 à 8R proposé seulement si la structure laisse suffisamment d'espace.
- Le SL reste derrière l'invalidation structurelle avec buffer ATR ; un stop invalide rejette le setup.
- Espace structurel minimum pour TP2 : 5,5R.
- News bloquantes, marché fermé et position Shadow déjà ouverte restent des verrous.
- Les contacts de bornes Range sont désormais comptés comme tests distincts, et non comme plusieurs bougies consécutives d'un même contact.

## Séparation V1 / V2
Cette évolution ne change pas le moteur Origin. V2 continue d'écrire dans ses tables Shadow et de notifier via son canal Telegram V2. `engine_control` reste sur `origin`.

## Limites à garder en tête
Le classement est une sélection algorithmique basée sur les données disponibles, pas une garantie de performance. Les familles Breakout/Retest et False Breakout sont couvertes par le détecteur de régime Range ; elles ne constituent pas encore des modules d'évaluation complètement indépendants. Les résultats doivent rester en Shadow et être validés par un échantillon de trades clôturés et des backtests hors-échantillon avant toute promotion.
