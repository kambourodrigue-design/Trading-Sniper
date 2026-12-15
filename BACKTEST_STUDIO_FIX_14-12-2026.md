# Correctifs Backtest Studio — 14 décembre 2026

## Fichiers modifiés
- `public/admin.html`
  - Le lien « OUVRIR BACKTEST STUDIO » s'ouvre désormais dans le même onglet (suppression de `target="_blank"`).
- `public/backtest-pro.html`
  - Le tableau des trades conserve désormais tous les signaux validés calculés pour la période, indépendamment de la position du curseur de replay.
  - Les trades futurs par rapport au curseur sont indiqués « À VENIR » ; les trades actifs restent « EN COURS » ; le résultat n'est affiché qu'une fois la sortie atteinte dans le replay.
  - Les marqueurs sur le graphique restent synchronisés avec la date visible du replay.

## Comportement du moteur conservé
Aucun changement dans `src/engine/`, Origin, Shadow, la validation M15, les endpoints API, le schéma D1/KV ou les règles de trading.

## Contrôles réalisés
- Archive source la plus récente disponible dans la bibliothèque récupérée et vérifiée.
- Syntaxe JavaScript des scripts inline de `public/admin.html` et `public/backtest-pro.html` vérifiée avec `node --check`.
- La compilation TypeScript / déploiement Wrangler n'a pas été exécutée dans cet environnement : l'installation des dépendances n'a pas abouti dans le délai disponible. À vérifier dans Cloudflare avant mise en production.
