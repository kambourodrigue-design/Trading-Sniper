# Déploiement final — Origin seul moteur / Shadow V2 apprentissage passif

## Fichiers à remplacer dans le projet
Copier ces fichiers depuis l'archive en conservant exactement les chemins :

1. `public/admin.html`
2. `schema.sql`
3. `src/adaptive-learning.ts`
4. `src/admin.ts`
5. `src/engine/adaptive-learning.ts`
6. `src/engine/learning-v2.ts`
7. `src/engine/run.ts`
8. `src/engine/shadow.ts`
9. `src/lib/schema.ts`
10. `wrangler.toml`

Ajouter également les deux fichiers fournis :
- `MIGRATION-ORIGIN-LEARNING-V2.sql`
- `NOUVELLE-MISSION-SHADOW-V2-01-12-2026.md`

## Base D1
La table `origin_adaptive_insights` a déjà été créée et sa présence confirmée dans D1. Aucune nouvelle requête SQL n'est nécessaire pour ce déploiement. Ne supprimer aucune table historique.

## Installation et déploiement
Depuis la racine du projet :

```bash
npm install
npm run typecheck
npm run deploy
```

Ne pas remplacer les secrets configurés dans Cloudflare. Vérifier que le `database_id`, le binding D1 `DB`, le KV `CACHE` et les paramètres de production du `wrangler.toml` correspondent à l'environnement actuel avant déploiement.

## Contrôles après déploiement
1. Ouvrir `/health` et vérifier `status: ok`.
2. Avec une session administrateur, consulter `GET /api/admin/learning/v2` et `GET /api/admin/learning/v2/adaptive`.
3. Vérifier dans D1 que `engine_control.active_engine` vaut `origin`.
4. Après quelques cycles cron, vérifier que `shadow_runs` et `shadow_signals` ne reçoivent plus de nouvelles lignes. Les anciennes lignes doivent rester présentes.
5. Vérifier que les nouveaux signaux Origin continuent d'alimenter `signal_learning` et que les résultats clôturés mettent à jour `origin_adaptive_insights`.

## Comportement attendu
- Origin seul effectue les analyses marché et publie les signaux.
- Le second avis IA, s'il est configuré, reste un avis sur un setup Origin ; aucun signal IA indépendant n'est généré.
- Shadow V2 ne lance aucun scan marché, appel de fournisseur, suivi de trade virtuel ni notification de signal.
- L'apprentissage V2 lit uniquement `signal_learning`, exige 30 trades minimum par groupe et une validation chronologique d'au moins 10 trades.
- Aucune recommandation ne modifie automatiquement les seuils ou paramètres d'Origin.
- Les tables et historiques Shadow existants sont conservés.

## Validation effectuée sur cette archive
- Schéma SQL complet et migration exécutés sur SQLite de test : OK.
- Tables historiques `shadow_signals` et `v2_adaptive_insights` préservées : OK.
- Transpilation syntaxique des 39 fichiers TypeScript : OK.
- Vérification stricte avec déclarations Cloudflare temporaires : OK. Le `npm run typecheck` officiel doit néanmoins être exécuté après installation des dépendances du projet.
