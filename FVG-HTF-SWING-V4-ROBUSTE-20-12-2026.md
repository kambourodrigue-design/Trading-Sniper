# Lucide Spatrev — FVG HTF Swing V4 robuste

Date : 20-12-2026

## Objectif
Renforcer la chronologie des confirmations Swing HTF et éliminer les validations rétroactives ou les calculs qui peuvent utiliser des bougies postérieures au déclenchement. Cette mise à jour reste isolée de la stratégie Origin.

## Correctifs V4

1. **Inducement chronologique** : le pivot interne doit être formé après la disponibilité de la FVG, être balayé, et ce balayage doit précéder ou coïncider avec le premier contact de la zone HTF.
2. **CHoCH post-displacement** : seules les clôtures H1/M15 postérieures à la bougie de displacement peuvent valider le changement de structure.
3. **Fibonacci sans lookahead** : le sommet de la jambe est calculé avec les bougies disponibles au plus tard à la bougie qui déclenche l'entrée. Les bougies futures ne peuvent plus gonfler artificiellement le retracement.
4. **Entrée M15 synchronisée** : seule la dernière bougie M15 clôturée et fraîche peut déclencher le setup. Le prix d'entrée est exactement sa clôture. Une ancienne bougie de confirmation suivie d'une bougie invalide ne déclenche plus de signal rétroactif.
5. **Fraîcheur M15 resserrée** : 20 minutes maximum après clôture. La confirmation H1 reste limitée à 90 minutes avec contrôle de dérive.
6. **BUY/SELL symétriques** : la logique miroir est conservée pour éviter des règles différentes entre les deux directions.

## Règles conservées

- FVG Weekly / Daily / H4 sur bougies clôturées.
- Sweep Weekly requis pour une FVG Weekly.
- Pas de nouveau signal lorsque le régime est RANGE.
- Displacement H1 : au moins 0,9 ATR, corps au moins 55 % du range, clôture dans le quart extrême, dans les 8 bougies suivant l'origine du sweep.
- Retracement Fibonacci minimal : 50 %.
- SL derrière l'extrême réel de la séquence de balayage, buffer 0,20 ATR H1.
- Rejet si risque inférieur à 0,40 ATR, supérieur à 1,75 ATR ou supérieur à 3,5 % du prix.
- TP 2R / 4R / 6R.
- Une position Swing ouverte maximum par actif ; suivi des positions ouvertes maintenu même lorsque les nouveaux scans sont désactivés.
- Score plafonné à 95 ; score ne remplace pas les conditions obligatoires.

## Périmètre protégé

Aucun changement volontaire dans Origin, Shadow, Correction majeure, les notifications de régime, les tables D1, les routes API, ni les autres stratégies. Le module Swing continue d'utiliser son réglage d'activation KV existant `admin:strategy:fvg-swing:enabled`.

## Validation réalisée

- Tests unitaires Swing : 9 scénarios réussis, dont BUY, SELL, absence d'inducement, Fibo insuffisant, CHoCH absent, bougie contraire, confirmation périmée, confirmation M15 valide et rejet d'une ancienne M15 suivie d'une M15 invalide.
- Compilation TypeScript isolée du module de confirmation : réussie.
- Typecheck global du Worker : non exécuté, les dépendances du projet (`@cloudflare/workers-types`) ne sont pas installées dans l'environnement de vérification.

## Limite

V4 est techniquement plus rigoureuse, mais cela ne prouve pas sa rentabilité. Avant activation en réel, comparer V2, V3 et V4 sur les mêmes actifs, périodes et coûts, puis valider sur une période chronologique non utilisée pour le réglage.
