# Validation indépendante anti-faux-mouvements — 12 décembre 2026

## Objectif
Ajouter un contrôle final avant publication des signaux Origin afin de réduire les cassures trompeuses et les entrées prématurées, sans réécrire les règles de détection `evaluate()` ni modifier Shadow.

## Fichiers
- `src/engine/entry-validation.ts` : nouveau module de validation indépendant.
- `src/engine/run.ts` : raccordement de ce module juste avant les deux chemins de publication (autonome et consensus IA).

## Protections actives
1. Bloque toute nouvelle publication lorsque le régime observé est `RANGE`.
2. Refuse la publication si le régime ou l'historique M15 ne sont pas évaluables.
3. Exige une confirmation M15 fraîche :
   - sweep et réintégration, suivis d'une impulsion et d'un shift dans le même sens ; ou
   - structure M15 et displacement récents, directionnels et temporellement proches.
4. En régime `REVERSAL` ou `TRANSITION`, exige le chemin sweep + shift.
5. En volatilité extrême, exige sweep + shift et une classification suffisamment fiable.
6. Suspend la publication après une bougie M15 présentant une amplitude et des mèches anormales. Cette mesure est un proxy OHLC, pas une mesure du spread.

## Fin d'année et liquidité
Aucun blocage automatique de décembre n'est ajouté. La même surveillance des anomalies s'applique toute l'année, ce qui évite de rejeter arbitrairement toutes les séances de fin d'année.
Le fournisseur OHLC actuel ne donne pas une mesure fiable du spread ni de la profondeur du carnet : cette version ne prétend donc pas détecter directement un spread élargi ou une faible profondeur.

## Ce qui reste inchangé
- `evaluate()` et les règles de détection/score/niveaux d'Origin ne sont pas modifiés.
- Les règles Shadow et son apprentissage ne sont pas modifiés.
- Les confirmations descriptives restent descriptives ; le nouveau module est un contrôle de publication séparé.
- Les données M15 utilisées sont les bougies clôturées filtrées par `closedOf()` dans `src/lib/prices.ts`.
- Le suivi des positions déjà publiées reste inchangé.

## Journalisation
Chaque analyse ajoute une gate `validation anti-faux-mouvement` à `analysis_log.gates` et indique la raison, le régime et la voie de validation dans la note. Les signaux publiés reçoivent aussi le motif de validation dans leur raisonnement.

## Tests effectués
- Compilation TypeScript isolée de `entry-validation.ts`, `regime-observer.ts` et `types.ts` : réussie.
- Test synthétique : régime RANGE bloqué : réussi.
- Test synthétique : signal mature en régime TREND accepté : réussi.
- Test synthétique : régime non évaluable bloqué : réussi.
- Vérification syntaxique Node des deux fichiers modifiés : réussie.
- Typecheck complet du projet non exécuté : les dépendances du projet, notamment `@cloudflare/workers-types`, ne sont pas installées dans l'environnement d'audit.

## Déploiement
Remplacer `src/engine/run.ts`, ajouter `src/engine/entry-validation.ts`, puis déployer le Worker. Aucune migration D1 n'est nécessaire. Conserver les bindings D1 et KV existants.

## Ajout — Confirmation de bougie M15 (13 décembre 2026)
La couche indépendante exige désormais, en plus du chemin de maturité déjà requis, une figure directionnelle sur la dernière bougie M15 clôturée :
- BUY : Pin Bar haussier (mèche basse >= 2 fois le corps, mèche haute <= corps, clôture dans le tiers supérieur) OU Englobante haussière (corps haussier englobant le corps baissier précédent).
- SELL : règles symétriques pour Pin Bar baissier OU Englobante baissière.
- La bougie M15 encore en formation est exclue en vérifiant son horodatage d'ouverture + 15 minutes <= heure courante.
- Une figure absente ou opposée au sens du signal bloque la publication et la raison est journalisée dans la gate de validation.
- Cette confirmation n'est pas un déclencheur autonome : le chemin sweep + shift ou MSS + displacement reste obligatoire selon le régime.
- Aucun changement des règles evaluate()/Origin, de Shadow, du suivi des signaux ouverts ou du schéma D1. Aucun SQL supplémentaire n'est requis.

Limite connue : cette version valide la figure sur la dernière bougie M15 clôturée et la combine aux confirmations de structure existantes ; elle ne prétend pas mesurer le spread réel ni garantir à elle seule que la figure se situe exactement sur un POI institutionnel.
