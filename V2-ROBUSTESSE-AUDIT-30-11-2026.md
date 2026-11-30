# Lucide Sniper V2 — audit et correctifs de robustesse (30-11-2026)

## Correctifs livrés

### 1. Évaluation multi-stratégies indépendante
- Les familles ICT Liquidity Sweep, Range et Trend Continuation restent évaluées séparément.
- Un SL ICT invalide ne coupe pas l'évaluation des candidats Range et Continuation.
- Le meilleur candidat validé est retenu selon son score.

### 2. Détection Range moins restrictive, sans relâcher les règles de risque
- La compression H1 n'est plus un verrou absolu.
- Les conditions structurelles restent obligatoires : largeur du range de 2,0 à 8,5 ATR, au moins deux tests de chaque borne et pente non directionnelle.
- La compression confirmée donne un bonus de score ; son absence est indiquée comme information et ne bloque pas seule un range.
- Le diagnostic indique maintenant précisément la première condition structurelle qui échoue : largeur, tests des bornes, pente, historique ou ATR.
- Le SL reste placé derrière la mèche et la borne H1 ; aucune réduction artificielle du risque n'est faite.

### 3. Score partiel de Trend Continuation
- Le moteur ne renvoie plus systématiquement un score nul lorsqu'une étape de continuation échoue.
- Le score conserve les validations déjà acquises : biais H4/D1 (+20), alignement M15/SMA20/SMA50 (+20), pullback (+20), bougie de reprise (+15), empilement des moyennes (+10), Kill Zone (+5), absence de news bloquante (+5), marché ouvert (+5).
- Les critères d'entrée, le SL structurel, la disponibilité de 5,5R d'espace, les news et l'ouverture du marché restent des filtres bloquants.
- Le diagnostic expose l'étape manquante et le score partiel, ce qui permet de distinguer un marché sans tendance d'une continuation presque formée.

### 4. Règles de trading conservées
- Seuil V2 : **70/100**.
- TP1 : **2R minimum**.
- TP2 : **5R minimum** (le moteur conserve une marge de structure de 5,5R).
- TP3 : **8R**, facultatif si la structure ne laisse pas suffisamment d'espace.
- Le SL doit rester structurel et respecter les limites ATR propres à chaque famille.
- Une seule position Shadow ouverte globalement ; l'INSERT conditionnel en base reste en place.
- Le filtre fondamental et le blocage news à fort impact restent actifs.
- V2 demeure en **Shadow**. Origin reste inchangé et moteur actif par défaut.

## Fichiers modifiés
- `src/engine/range-engine.ts`
- `src/engine/liquidity-engine.ts`
- `scripts/test.ts`

Aucune migration D1 n'est nécessaire pour ces changements. Aucun changement n'a été apporté au moteur Origin, à son routage ou à sa configuration par défaut.

## Validation effectuée dans cet environnement
- Compilation TypeScript stricte ciblée des deux moteurs V2 : **réussie**.
- Compilation CommonJS temporaire des deux moteurs pour tests d'exécution : **réussie**.
- Test d'exécution : un range H1 structurellement valide sans compression est désormais détecté et correctement annoté : **réussi**.
- Test d'exécution : une continuation dont le biais HTF et la tendance M15 sont alignés, mais qui attend encore son pullback, conserve un score partiel de 40/100 : **réussi**.
- Intégrité de l'archive source initiale : vérifiée avant modification ; intégrité de l'archive livrée : vérifiée après empaquetage.

## Limites de validation
- La suite complète `npm test` n'a pas pu être lancée : l'installation des dépendances a expiré et `tsx` n'est pas disponible dans cet environnement.
- Le `typecheck` complet Worker n'a pas été exécuté avec les types Cloudflare installés. Les deux moteurs modifiés ont toutefois passé une compilation TypeScript stricte ciblée.
- Aucun backtest historique, walk-forward ou test hors échantillon n'a été exécuté ici.
- Ces améliorations renforcent la détection et les diagnostics ; elles ne prouvent pas la rentabilité et ne garantissent aucun résultat de trading.

## Déploiement
Après extraction de l'archive, lancer depuis le dossier `Trading-Sniper-main` :

```bash
npm install
npm run typecheck
npm test
npx wrangler deploy
```

Le déploiement Worker n'exige pas de migration D1 pour les modifications incluses dans cette livraison. Vérifier ensuite `/health` et consulter les nouvelles notes `shadow_runs` avant toute évolution de mode. Ne pas basculer Origin.
