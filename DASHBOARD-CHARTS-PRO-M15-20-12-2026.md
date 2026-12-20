# Dashboard Charts Pro — M15 / H1 / H4 / D1

## Portée

Cette mise à jour améliore uniquement l'affichage des graphiques du Dashboard et l'accès aux bougies. Elle ne modifie aucune règle de génération, de filtrage ou de gestion des signaux.

## Changements

- Ajout de M15 au sélecteur d'unités de temps.
- L'API `/api/candles` autorise M15, H1, H4 et D1.
- M15 utilise les bougies clôturées déjà présentes dans le bundle de données, sans reconstruction artificielle depuis H1.
- Graphique TradingView Lightweight Charts : grille et crosshair améliorés, navigation tactile, zoom, échelle de prix, couleurs et barre OHLC.
- Affichage des niveaux Entry, SL, TP1, TP2 et TP3 avec labels distincts.
- Accès au graphique depuis les trades clôturés de l'historique du Dashboard lorsque les niveaux sont accessibles.

## Fichiers modifiés

- `public/dashboard.html`
- `src/index.ts`
- `src/lib/prices.ts`

## Limites connues

- La disponibilité du M15 dépend de la disponibilité des bougies M15 chez le fournisseur configuré. Si aucune bougie clôturée n'est disponible, le graphique affiche une erreur explicite ; il ne fabrique pas de données.
- Le flux M15 du bundle est limité à 192 bougies par la configuration actuelle du fournisseur.
- Les graphiques d'historique affichent les données OHLC actuellement fournies par l'API, pas une reconstitution tick par tick du trade passé.

## Vérification avant déploiement

1. Exécuter `npm run typecheck`.
2. Vérifier `/api/candles?symbol=USD/CHF&tf=M15` avec un compte connecté.
3. Ouvrir un signal live et vérifier M15/H1/H4/D1 ainsi que les niveaux.
4. Ouvrir un trade clôturé depuis l'historique et vérifier le graphique.
5. Vérifier que Origin, Shadow et Swing HTF produisent les mêmes signaux qu'avant cette mise à jour.
