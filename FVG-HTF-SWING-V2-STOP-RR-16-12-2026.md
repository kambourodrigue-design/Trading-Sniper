# FVG HTF Swing V2 — Stop structurel et objectifs RR

Date : 16-12-2026

- Périmètre : uniquement `src/engine/fvg-swing.ts` et la documentation de cette stratégie.
- Ancrage SL : mèche de la dernière bougie H1 clôturée qui valide le sweep (BUY : low ; SELL : high).
- Buffer : 0,20 × ATR H1(14) True Range, avec plancher technique 0,00005 × prix.
- Le bord éloigné de la FVG n'allonge plus automatiquement le stop.
- Rejet, sans stop artificiellement resserré, si risque > 1,75 ATR H1 ou > 3,5 % du prix d'entrée.
- Objectifs : TP1 = 2R, TP2 = 4R, TP3 = 6R. Le suivi virtuel existant continue d'utiliser les trois niveaux enregistrés dans `fvg_signals`.
- Weekly sweep obligatoire, retest FVG, confirmation H1 clôturée et blocage RANGE conservés.
- Origin, Shadow, notifications Origin, schéma D1 et API existante non modifiés.

À valider par backtest comparatif avant toute conclusion de performance. Les multiples RR sont des objectifs théoriques, pas une garantie de rendement.
