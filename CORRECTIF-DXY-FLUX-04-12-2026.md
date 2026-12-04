# Correctif du flux DXY — 04/12/2026

## Objectif
Rétablir l'observation DXY dans Telegram après l'erreur `Yahoo DX=F HTTP 404`, sans modifier le moteur Origin.

## Modifications
- Source Yahoo principale : `DX-Y.NYB` (US Dollar Index / ICE).
- Repli : `DX=F` uniquement si le symbole principal échoue.
- Téléchargement H1 (30 jours) et D1 (6 mois), avec contrôle du nombre de bougies clôturées.
- Contrôle de fraîcheur : H1 au plus 96 heures et D1 au plus 6 jours.
- Cache isolé versionné `dxy:observer:yahoo:v2` : 30 minutes en cas de succès, 5 minutes en cas d'indisponibilité. Cela évite de réutiliser l'ancien cache d'erreur `dx-f:v1`.
- Si les deux symboles échouent ou si les données sont trop anciennes/incomplètes, le bloc reste `indisponible` et n'influence jamais Origin.

## Périmètre protégé
Aucun changement dans `src/engine/run.ts`, `src/engine/analyze.ts`, les filtres Origin, les scores officiels, les stratégies, les entrées, les stops ou les objectifs. Aucune migration D1 requise : le cache utilise la table `kv_cache` existante.

## Vérifications
- Vérification TypeScript ciblée de `dxy-observer.ts`, `cache.ts` et des types Candle : réussie.
- Contrôle d'intégrité ZIP : à effectuer à la génération de l'archive.
- Le typecheck complet du dépôt et les tests du projet n'ont pas pu être exécutés dans cet environnement, car les dépendances du dépôt (`@cloudflare/workers-types`, `tsx`) n'étaient pas installées et l'installation npm a expiré.
- Le flux réseau réel n'a pas été exécuté depuis l'environnement de préparation. Après déploiement, vérifier le prochain message Telegram : les tendances H1/H4/D1 doivent être renseignées si Yahoo sert les données ; sinon le message doit rester explicitement indisponible sans effet sur Origin.
