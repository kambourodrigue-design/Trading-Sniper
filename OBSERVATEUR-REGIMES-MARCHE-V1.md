# Observateur indépendant des régimes de marché — V1

## Objectif
Classifier à titre informatif les conditions H1/H4/D1 en six régimes : RANGE, TREND, EXPANSION, REVERSAL, TRANSITION et EXTREME_VOLATILITY.

## Sécurité d'intégration
- Le module `src/engine/regime-observer.ts` est descriptif uniquement.
- Il n'est pas appelé par `evaluate()` et ne modifie aucun `gate`, score, direction, entrée, stop-loss ou take-profit.
- Il ne modifie pas les règles Shadow.
- Il n'ajoute aucune table, colonne, migration D1, requête de cotation ni appel IA. Le seul appel réseau ajouté est l'envoi Telegram lors d'un changement de régime confirmé.
- Son résumé est ajouté au champ `note` de `analysis_log` pour chaque analyse valide.
- Le module `src/engine/regime-notifications.ts` envoie une notification Telegram lorsqu'un changement est confirmé sur deux analyses consécutives, au maximum une confirmation par heure et par actif.
- Le premier régime observé sert de référence et ne déclenche pas d'alerte. Les changements non confirmés sont ignorés.
- Les états de notification sont conservés 90 jours dans la table de cache D1 existante (`kv_cache`) ; aucune migration n'est nécessaire.
- Les notifications utilisent les secrets Telegram existants `TELEGRAM_BOT_TOKEN` et `TELEGRAM_CHAT_ID`.
- Les erreurs Telegram sont journalisées et ne doivent pas interrompre l'analyse Origin.
- Les signaux Origin continuent donc à fonctionner exactement selon leurs règles actuelles. Ce lot ne bloque pas encore les signaux en RANGE.

## Logique initiale (heuristique, non encore calibrée)
Priorité d'étiquetage :
1. **EXTREME_VOLATILITY** : ATR H1 actuel >= 2 fois sa référence récente, ou dernière bougie >= 2,6 ATR.
2. **EXPANSION** : clôture au-delà des extrêmes des 20 bougies H1 précédentes, bougie >= 1,15 ATR et corps >= 55 % de son amplitude.
3. **REVERSAL** : mouvement H1 opposé au contexte supérieur, avec impulsion ou rejet.
4. **TREND** : H4 et D1 alignés, efficacité directionnelle H1 >= 0,34 et amplitude >= 2,2 ATR.
5. **RANGE** : efficacité directionnelle H1 <= 0,22 et amplitude <= 7 ATR, avec contexte supérieur compatible.
6. **TRANSITION** : aucun des critères précédents n'est suffisamment confirmé.

L'efficacité directionnelle compare le déplacement net sur 24 bougies H1 au chemin total parcouru. La tendance H4/D1 est estimée par l'alignement du cours avec les moyennes simples 20 et 50.

## Limites et validation requise
- Les seuils sont des valeurs de départ, pas des probabilités statistiques.
- Le score de confiance est un indice heuristique et ne représente pas une précision mesurée.
- Les faux breakouts, retournements lents et changements intrabar peuvent être mal classés.
- Avant toute utilisation comme filtre, il faudra enregistrer les classifications sur historique, comparer avec des annotations de marché, mesurer les erreurs par actif et timeframe, puis faire valider explicitement toute modification des règles Origin.
- En particulier, l'interdiction stricte d'ouvrir un trade en RANGE n'est pas encore activée dans cette version d'observation.

## Notification Telegram
Chaque message précise l'actif, l'ancien et le nouveau régime, la confiance heuristique, la direction indicative, les tendances H4/D1, la volatilité relative et les raisons détectées. Il rappelle explicitement que cette observation n'influence ni Origin ni Shadow.
