# Confirmation anti-faux-mouvement non bloquante — 15/12/2026

- Le moteur Origin reste seul décisionnaire pour l'acceptation d'un setup.
- La validation M15 est conservée comme observation/confirmation indépendante.
- En production, un setup `best.passed` n'est plus bloqué par `entryValidation.allowed`. Le diagnostic est ajouté au journal et au raisonnement du signal.
- En backtest, les setups acceptés par Origin restent inclus même si la confirmation est absente. Le compteur `anti_false_movement_alerts` compte les alertes informatives, pas des rejets.
- Les règles internes d'Origin (`evaluate`) et les règles Shadow ne sont pas modifiées.
- Aucun changement SQL/D1/KV requis.

À vérifier après déploiement : comparer le nombre de signaux Origin publiés et les alertes M15, puis contrôler les résultats du backtest. Le typecheck n'a pas pu être exécuté dans l'environnement de préparation faute de dépendances installées (le dépôt ne contient pas de lockfile npm).
