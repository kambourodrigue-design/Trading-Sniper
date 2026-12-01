# Correctif V2 — filtre de range et TP2 4R (30-11-2026)

## Base
Archive dérivée de `Lucide-Sniper-V2-Correctif-Score-Macro-30-11-2026.zip`.

## Changements V2 Shadow
- TP1 reste à 2R.
- TP2 passe de 5R à 4R dans les moteurs Breakout + Retest, False Breakout, CRT, ICT Liquidity et dans la validation finale Shadow.
- La validation de l'espace structurel exige 4,5R disponibles afin de préserver une marge au-delà du TP2 4R.
- TP3 reste facultatif : 8R ou 30R uniquement si l'espace structurel le permet.
- Les stratégies Range Boundary Rejection, Range Breakout + Retest de la famille Range et Range Fakeout ne sont plus injectées comme candidats de trading dans le moteur Shadow.
- Le régime Range H1 est conservé comme filtre : un range H1 qualifié sans expansion confirmée bloque les entrées directionnelles.
- Exceptions au filtre plat : Breakout + Retest indépendant confirmé, False Breakout avec sweep/reclaim, ICT CRT confirmé et ICT Liquidity Sweep confirmé. Ces exceptions gardent leurs propres validations structurelles, macro, score et risque.
- Le calcul commun `CFG.tpRR` est volontairement inchangé pour ne pas modifier le moteur Origin.

## Protection Origin
Aucune modification de `engine_control`, du routage Origin, ni de la configuration globale `CFG.tpRR`. Le moteur historique reste le moteur par défaut ; V2 reste Shadow.

## Vérifications
- Transpilation syntaxique TypeScript : 40 fichiers vérifiés, aucune erreur de syntaxe.
- `npm test` non exécuté : dépendance locale `tsx` absente ; tentative d'installation des dépendances interrompue par timeout.
- `tsc --noEmit` non concluant : types Cloudflare `@cloudflare/workers-types` absents de l'environnement.
