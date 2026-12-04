# Correctif navigation et fluidité — 04 décembre 2026

## Changements
- Centralisation de la sélection de l'onglet actif dans `public/lx-nav.js`.
- Détection de l'onglet à partir de l'URL : Accueil, Fonctions, Tarifs, Dashboard et Admin.
- Animation de la pastille uniquement lors d'un clic depuis la barre de navigation.
- Suppression de la dépendance aux anciens index codés en dur dans les pages.
- Ajout de transitions de page discrètes lorsque le navigateur les prend en charge.
- Respect du réglage système « réduire les animations ».
- Conservation de la navigation HTML native, de l'historique et du bouton Retour.

## Fichiers modifiés
- `public/lx-nav.js`
- `public/lx-nav.css`
- Pages HTML publiques : suppression des index de navigation codés en dur.

## Périmètre préservé
Aucune modification des API, du moteur de signaux, des calculs, des identifiants,
des tables D1, du KV, des règles de trading ou des données de production.
