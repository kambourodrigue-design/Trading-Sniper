# FVG HTF Swing — V1

## Positionnement
Stratégie autonome de signaux virtuels, indépendante des règles Origin et Shadow. Elle ne passe aucun ordre MT5 et n'écrit jamais dans la table `signals` utilisée par Origin.

## Marchés et données
- Actifs : liste `SYMBOLS` existante ; USTECH reste exclu/désactivé par défaut.
- Zones : FVG trois bougies sur H4, D1 et W1.
- W1 : reconstruit à partir des bougies D1 clôturées, semaines UTC du lundi au dimanche.
- Le scan FVG réutilise le symbole déjà chargé par Origin lors du passage cron ; aucun deuxième cycle de téléchargement de marché n’est ajouté. Le suivi des positions ouvertes reste séparé.

## Conditions initiales
1. FVG haussier : `low(candle 3) > high(candle 1)` ; baissier : `high(candle 3) < low(candle 1)`.
2. Bougies HTF clôturées uniquement ; zone invalidée si une bougie HTF ultérieure traverse complètement la zone.
3. Retour du dernier H1 clôturé dans la zone sans la traverser complètement.
4. Sweep des extrêmes des 12 H1 précédentes, suivi d'une bougie H1 de rejet clôturée dans le sens du setup.
5. Pour un FVG W1, sweep supplémentaire sur l'une des deux dernières bougies W1 clôturées.
6. Pas de nouvelle entrée lorsque l'observateur classe le marché en RANGE.

## Niveaux et suivi
- Entrée : clôture de la bougie H1 de confirmation.
- SL : au-delà de l'extrême du sweep / bord FVG avec tampon ATR H1.
- TP : 1.5R, 2.5R et 4R.
- Suivi virtuel : TP progressifs, stop à break-even après TP1, stop remonté à TP1 après TP2, expiration à 30 jours.
- Table dédiée `fvg_signals`, index unique par actif pour un seul signal FVG ouvert.
- Telegram : nouveau signal, objectifs atteints et résultat final.

## API
- `GET /api/fvg-signals/latest` : authentification requise ; niveaux soumis aux mêmes règles d'accès que les signaux du dashboard.
- `GET /api/fvg-signals/stats` : statistiques agrégées.

## Limites connues
Les seuils sont des règles initiales heuristiques, pas une stratégie validée par backtest. Le balayage Weekly et les confirmations doivent être évalués sur historique avant de considérer les signaux comme performants. Les TP sont des multiples de risque, pas des niveaux de liquidité calculés. Le scan FVG s’exécute uniquement lorsqu’Origin fournit un actif à analyser ; un actif peut donc être rescanné lors de son prochain passage éligible.
