# Correctif Confirmations indépendantes + Shadow + Navigation — 04/12/2026

## Architecture conservée
- Origin continue d'exécuter `evaluate()` avec ses gates, scores, entrées, SL et TP existants.
- Le nouveau détecteur est appelé après la sélection du setup (`best`) et n'est jamais appelé depuis `evaluate()`.
- Le classement A+/A/B/C est descriptif. Il ne modifie ni le signal, ni le score officiel, ni les niveaux, ni les conditions de publication.
- Le bloc DXY reste indépendant.

## Confirmations calculées
- Sweep BSL/SSL récent à partir des sweeps H1 déjà calculés.
- BOS/CHoCH/MSS à partir de l'événement structurel déjà calculé.
- Displacement M15 déjà calculé.
- FVG et Order Block à partir des zones H1/M15 déjà calculées.
- ATR/ADX H1 calculés à partir des bougies H1 déjà chargées (40 dernières exposées à l'analyse).
- Killzone à partir de l'information de session déjà calculée.
- SMT : état `non évaluable` tant que les bougies synchronisées d'un actif corrélé ne sont pas disponibles dans le bundle courant. Aucune nouvelle requête fournisseur n'est ajoutée pour préserver les quotas. Ne pas confondre SMT avec la divergence DXY.

## Affichage et apprentissage
- Le texte structuré des confirmations est ajouté au raisonnement du signal pour être disponible dans l'API existante.
- Le Dashboard, le Scanner et Telegram affichent le bloc indépendant.
- `captureSetup()` enregistre l'objet structuré dans le `setup_json` déjà présent dans `signal_learning`.
- `learningV2Report()` agrège les confirmations confirmées, partielles, absentes et les paires de confirmations sur les trades clôturés. Les seuils sont indicatifs (observation <15, préliminaire 15–29, candidat à validation >=30).
- Shadow n'émet aucun signal, ne fait aucun scan et ne modifie aucun paramètre Origin.

## Navigation
- `lx-nav.js` détecte l'onglet à partir des href réellement présents, gère les pages secondaires sous Fonctions, calcule le nombre d'onglets réel et respecte `prefers-reduced-motion`.
- `lx-nav.css` ajuste le dimensionnement mobile et le retour à la ligne des libellés pour éviter les chevauchements.

## Fichiers modifiés
- `src/engine/confirmations.ts` (nouveau)
- `src/engine/analyze.ts`
- `src/engine/learning.ts`
- `src/engine/learning-v2.ts`
- `src/engine/run.ts`
- `src/lib/telegram.ts`
- `public/dashboard.html`
- `public/scanner.html`
- `public/lx-nav.js`
- `public/lx-nav.css`
- `CONFIRMATIONS-SHADOW-NAVIGATION-04-12-2026.md` (nouveau)

Aucune migration SQL et aucun changement de binding D1/KV requis.
