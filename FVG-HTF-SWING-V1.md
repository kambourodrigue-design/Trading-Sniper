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
- SL V2 : derrière la mèche de la bougie H1 qui réalise réellement le sweep, avec un buffer de 0,20 ATR H1(14) en True Range (minimum technique de 0,00005 × prix).
- Le stop n'est plus étendu automatiquement jusqu'au bord éloigné de toute la FVG : le risque est mesuré depuis l'entrée jusqu'à la mèche du sweep.
- Rejet du setup si le risque dépasse 1,75 ATR H1 ou 3,5 % du prix d'entrée ; le stop n'est jamais resserré artificiellement pour faire passer le setup.
- TP V2 : 2R, 4R et 6R, calculés à partir du risque réel du trade. Ce sont des objectifs multiples de risque, pas des niveaux de liquidité garantis.
- Suivi virtuel : TP progressifs, stop à break-even après TP1, stop remonté à TP1 après TP2, expiration à 30 jours.
- Table dédiée `fvg_signals`, index unique par actif pour un seul signal FVG ouvert.
- Telegram : nouveau signal, objectifs atteints et résultat final.

## API
- `GET /api/fvg-signals/latest` : authentification requise ; niveaux soumis aux mêmes règles d'accès que les signaux du dashboard.
- `GET /api/fvg-signals/stats` : statistiques agrégées.

## Limites connues
Les seuils V2 restent des règles heuristiques à valider par backtest comparatif (ancienne version, nouveau stop seul, nouveau stop + TP 2R/4R/6R). Un RR théorique plus élevé ne garantit pas une meilleure espérance ni un meilleur profit factor. Le balayage Weekly et les confirmations doivent être évalués sur historique avant de considérer les signaux comme performants. Les TP sont des multiples de risque, pas des niveaux de liquidité calculés. Le scan FVG s’exécute uniquement lorsqu’Origin fournit un actif à analyser ; un actif peut donc être rescanné lors de son prochain passage éligible.
