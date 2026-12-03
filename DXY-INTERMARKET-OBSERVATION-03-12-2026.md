# DXY Intermarket Intelligence — phase 1 observation

## Objectif
Ajouter une lecture indépendante du future dollar index DX=F, sans intervenir dans les décisions du moteur Origin.

## Comportement
- Source : Yahoo Finance chart API, ticker `DX=F` (future DXY), intervalles H1 et D1.
- H4 : agrégation des bougies H1 clôturées.
- Tendances : H1/H4/D1 comparées à une moyenne mobile 20 et à la clôture antérieure.
- Corrélation : Pearson des rendements journaliers synchronisés entre l'actif analysé et DX=F, jusqu'à 60 observations ; résultat neutralisé si moins de 20 observations ou si |r| < 0,25.
- Divergence : comparaison de la variation sur 10 séances de l'actif et du DXY, interprétée selon le signe de la corrélation mesurée.
- Score expérimental : -10 à +10 selon la cohérence du signal avec le biais DXY et la force de la corrélation / consensus multi-unités.
- Cache D1 : 30 minutes en succès, 10 minutes en échec afin de limiter les appels externes.

## Où sont les données
- Chaque analyse Origin : l'observation est ajoutée à `analysis_log.note`, y compris pour les analyses rejetées.
- Signal publié : l'observation est conservée dans `signals.reasoning`.
- Telegram : bloc `DXY INTERMARKET — MODE OBSERVATION` dans les nouveaux messages de signaux automatiques.

## Isolation stricte
- Le score expérimental DXY n'est jamais transmis à `evaluate()`.
- Aucun gate, seuil, direction, entrée, SL ou TP n'est modifié par ce module.
- Le score officiel Origin reste calculé comme avant.
- L'ajustement intermarché historique basé sur le proxy EUR/USD + le biais fondamental, déjà présent dans Origin, reste inchangé dans cette phase.
- Aucune migration D1 n'est nécessaire.

## Limites
- DX=F est un future du Dollar Index, pas une cotation directe de l'indice ICE spot.
- Les tendances intraday dépendent de la disponibilité du flux Yahoo H1.
- Une corrélation glissante décrit une relation historique, pas une causalité ni une garantie de mouvement futur.
- Cette phase collecte des observations ; elle ne constitue pas une validation de rentabilité. Il faut comparer les résultats par actif et par stratégie avant toute intégration future au score officiel.
