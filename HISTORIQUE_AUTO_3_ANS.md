# Historique automatique Backtest — 3 ans, un marché à la fois

## Architecture
- Le workflow GitHub Actions télécharge un seul symbole par exécution.
- Forex et XAU/USD : Dukascopy public BID M1, agrégé en M15/H1/H4/D1.
- BTC/USD et ETH/USD : Binance Spot USDT en M15 natif, agrégé en H1/H4/D1. Il s’agit d’un proxy spot USDT, pas d’un flux CFD Exness.
- 220 jours supplémentaires sont téléchargés avant la période demandée pour le warm-up D1/H4 et les confirmations M15.
- Seules les unités M15/H1/H4/D1 sont envoyées à D1 ; le M1 brut n’est pas conservé. Aucun R2 et aucune clé de fournisseur payante.
- L’API d’ingestion est protégée par `HISTORY_INGEST_TOKEN`. Les règles Origin/Shadow ne sont pas modifiées.

## Configuration unique nécessaire
1. Dans Cloudflare, ouvrir le Worker `trading-sniper` → Settings → Variables and Secrets. Ajouter `HISTORY_INGEST_TOKEN` en tant que **Secret** avec une longue valeur aléatoire.
2. Dans GitHub, ouvrir le dépôt → Settings → Secrets and variables → Actions → New repository secret. Nom : `HISTORY_INGEST_TOKEN`. Coller exactement la même valeur.
3. Déployer le code du Worker contenant l’endpoint `/api/internal/backtest/import`. Ne jamais enregistrer le token dans un fichier du dépôt.

## Préparer un marché
1. GitHub → dépôt `Trading-Sniper` → Actions.
2. Choisir `Lucide - Historique Backtest` → Run workflow.
3. Sélectionner un seul symbole et `1095` jours.
4. Attendre la fin du job. En cas d’échec, ouvrir les logs avant de relancer.
5. Dans Backtest Studio, choisir le même marché, cliquer sur `3 dernières années`, puis charger le replay et lancer le backtest.

## Marchés pris en charge par cette source
`XAUUSD`, les 12 paires Forex du workflow, `BTCUSDT`, `ETHUSDT`. Le symbole USTECH est volontairement exclu : aucun fournisseur historique gratuit fiable n’est configuré dans ce projet pour garantir le même instrument CFD.

## Limites et précautions
- Les historiques Dukascopy sont des bougies BID ; ils ne reproduisent pas exactement le spread, le prix d’exécution ni les conditions du courtier Exness.
- Binance est un marché Spot USDT, pas le contrat CFD BTC/USD ou ETH/USD du courtier.
- Les jours fériés et week-ends Forex ne produisent pas de bougies ; le workflow ne fabrique aucune donnée manquante.
- Les événements économiques historiques ne sont pas inclus dans ce téléchargement ; le mode fondamental ne doit pas être considéré comme historique complet sans importer un calendrier vérifié.
- Le backtest utilise les bougies M15 pour les confirmations et H1 pour les sorties SL/TP, conformément au moteur actuel.
- Aucun test de production Cloudflare n’a été effectué depuis cet environnement.
