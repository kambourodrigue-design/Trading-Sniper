# Refonte graphique Neon Quantum — 07 décembre 2026

## Choix appliqués
- Thème Neon Quantum : violet électrique, magenta et cyan.
- Modes clair et sombre conservés avec mémorisation du choix dans `localStorage` (`lucide_theme`) et prise en compte du thème système au premier chargement.
- Navigation basse en capsule flottante avec défilement horizontal tactile.

## Navigation
- Remplacement de la grille fixe à cinq colonnes par une rangée flex défilante (`overflow-x:auto`, inertie iOS/Android, masquage de la barre de défilement).
- Largeur minimale stable pour chaque onglet : les libellés ne sont plus compressés ni coupés.
- État actif porté directement par le lien : suppression de la pastille mobile calculée sur un nombre fixe d'onglets.
- Centrage initial de l'onglet actif si la barre déborde, sans bloquer le geste horizontal de l'utilisateur.
- Liens HTML natifs conservés : historique navigateur, bouton Retour, ouverture des pages et navigation clavier inchangés.
- Respect de `prefers-reduced-motion` et des zones de sécurité des appareils mobiles.
- Espace inférieur conservé pour éviter que le dock recouvre le dernier élément de page.

## Fichiers modifiés
- `public/lx-nav.css`
- `public/lx-nav.js`
- `public/lx-theme.css`
- `public/backtest-replay.html` et `public/backtest-report.html` : chargement du thème global manquant.

## Périmètre préservé
Aucune modification du moteur de signaux, des stratégies SMC/ICT, des calculs, des endpoints API, des données D1/KV, des authentifications, des paiements ou des intégrations Telegram.
