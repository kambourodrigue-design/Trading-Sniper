# Contrôles de livraison — Historique automatique 3 ans

## Changements
- Ajout d'un workflow GitHub Actions manuel qui ne télécharge qu'un symbole par exécution.
- Téléchargement de la période demandée + 220 jours de chauffe pour les historiques D1/H4 et les confirmations M15.
- Forex et or : Dukascopy BID M1, agrégation en M15/H1/H4/D1 ; le M1 brut n'est pas stocké par défaut.
- Crypto : Binance Spot en M15 natif, agrégation H1/H4/D1.
- Import progressif vers D1 via un endpoint Worker protégé par `HISTORY_INGEST_TOKEN`.
- Backtest API étendue à 1 095 jours.
- Replay paginé à 5 000 bougies par appel ; chargement client multi-pages et mise à jour incrémentale du graphique.
- Bouton de sélection rapide des trois dernières années.
- Aucun fichier `src/engine/*` n'a été modifié : Origin/Shadow restent inchangés.

## Tests exécutés
- `scripts/test_history_downloader.py` : 4 tests réussis.
- `scripts/test_import_history.py` : 2 tests réussis.
- Compilation Python (`py_compile`) : réussie.
- Vérification syntaxique JavaScript inline de `public/backtest-pro.html` (`node --check`) : réussie.
- Transpilation syntaxique TypeScript de `src/index.ts`, `src/admin.ts`, `src/env.d.ts` : réussie.
- Archive ZIP : contrôle d'intégrité requis après création.

## Non exécuté
- Le téléchargement réel de 3 ans n'a pas été lancé ici (il nécessite GitHub Actions et des accès réseau externes).
- L'import D1 réel, le déploiement Cloudflare et le rendu dans un navigateur n'ont pas été testés.
- Le contrôle complet `tsc --noEmit` n'a pas pu être exécuté car les dépendances du projet (`@cloudflare/workers-types`) ne sont pas installées dans cet environnement.
