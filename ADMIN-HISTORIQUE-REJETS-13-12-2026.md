# Nord Admin — historique détaillé des rejets

## Objectif
Afficher dans l'onglet Aperçu de Nord Admin les analyses non publiées, avec le motif technique enregistré par Origin.

## Modifications
- `src/admin.ts` : ajout de `GET /api/admin/rejections`, route admin en lecture seule qui retourne les 200 derniers rejets (règles Origin, consensus IA refusé, données obsolètes ou erreur).
- `public/admin.html` : ajout du tableau « Historique des signaux rejetés » avec date/heure, actif, direction, score, statut et détail des conditions non satisfaites.
- Les échecs des règles Origin sont séparés de la validation indépendante anti-faux-mouvement.

## Conservation et base D1
- Réutilise `analysis_log` déjà présent dans le schéma.
- Aucun SQL ni migration D1 supplémentaire.
- Les journaux existants sont nettoyés après 7 jours par le moteur ; l'interface affiche au maximum 200 entrées récentes.

## Intégrité stratégique
- Aucun changement dans `evaluate()` ou les règles de score/gates Origin.
- Aucun changement dans Shadow.
- Aucun changement dans les signaux publiés, leur suivi ou Telegram.
- L'API ajoutée est uniquement consultative.

## Vérification
- Vérification manuelle des références HTML/API et du schéma existant.
- Le `npm run typecheck` n'a pas pu être exécuté jusqu'au bout dans cet environnement car les dépendances du projet (`@cloudflare/workers-types`) ne sont pas installées. Pas de prétention de compilation complète ni de test Cloudflare.
