# Lucide Spatrev — Visual Backtest Pro V2

## Ajouts
- Replay des chandeliers importés depuis `backtest_candles` avec navigation pas à pas et vitesse réglable.
- Le replay n'affiche que les chandeliers jusqu'au curseur courant.
- Lancement depuis l'interface du backtest historique Origin, par appels successifs de 12 bougies H1 pour respecter la limite CPU Worker.
- La simulation accepte `startAt` et `endAt` en UTC pour aligner la période avec les dates choisies dans le replay.
- Les trades renvoyés contiennent direction, score, entrée, SL, TP1/TP2/TP3, résultat et date de sortie simulée.
- Les rejets Origin et les rejets de maturité anti-faux-mouvements sont conservés avec date, direction, score et motif (maximum 500 événements détaillés, compteurs globaux conservés).
- Les entrées et rejets sont dessinés sur le graphique au moment de leur apparition historique. Le résultat d'un trade n'est montré dans le replay qu'après sa date de sortie simulée. Les lignes ENTRY/SL/TP sont affichées pendant la durée du trade.
- Le tableau de trades est lui aussi filtré par le curseur : les trades futurs ne sont pas montrés avant leur date de signal et leur résultat reste « EN COURS » jusqu'à la date de sortie.
- Les métriques du backtest sont présentées : win rate, profit factor, expectancy, résultat net en R, décisions et rejets.

## Fidélité et limites à connaître
- Le moteur Origin est évalué à chaque clôture H1 dans le backtest historique existant.
- Les confirmations anti-faux-mouvements utilisent les bougies M15 clôturées disponibles à cet instant historique.
- Les niveaux SL/TP sont simulés avec les bougies H1 pour conserver la convention du backtest historique existant. Si SL et TP sont touchés dans la même bougie, le stop est testé en premier (hypothèse prudente).
- Le graphique peut afficher M15, H1, H4 ou D1, mais changer l'unité d'affichage ne change pas l'unité de décision Origin (H1) ni la simulation de sortie (H1).
- Le coût par défaut reste `0.04 ATR` dans ce mode technique ; ce n'est pas un spread broker mesuré. Aucun spread/slippage historique exact n'est inventé.
- Les événements de rejet détaillés sont limités à 500 par run pour contenir la taille de l'état échangé entre les appels Worker. Les compteurs agrégés continuent d'être calculés.
- Le mode visuel n'envoie aucun signal Telegram, ne crée aucun trade dans la table de production `signals`, et ne modifie ni les règles Origin de production ni Shadow.
- Le replay requiert des historiques importés dans D1 et une session administrateur valide.

## Fichiers modifiés
- `src/admin.ts`
- `public/backtest-pro.html`

Aucune migration SQL n'est nécessaire. Aucune modification des bindings D1/KV n'est nécessaire.
