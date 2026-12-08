# Refonte graphique « Spatrev » — mode jour / mode nuit (08/12/2026)

Seuls le thème et les éléments graphiques ont changé. Aucun fichier `src/`, aucune logique, aucune API, aucune base D1, aucun `wrangler.toml` n'a été modifié.

## Fichiers modifiés (dossier `public/`)
- `lx-theme.css` : réécrit (jetons jour/nuit, boutons en pilule, cartes arrondies, héros centré, puces, étapes noir / bleu pâle / bleu vif, en-têtes en carte noire, barre du haut, boutons de compte). Contient désormais l'ancien `lx-header.css`, qui n'était chargé par aucune page (fichier supprimé).
- `lx-nav.css` : menu du bas en capsule blanche flottante, onglet actif = rond noir (blanc la nuit) qui glisse.
- `lx-fx.css`, `lx-typography.css` : effets néon retirés, police Inter partout (titres 800, serrés).
- `lx-header.js` : seule l'icône du bouton change (lune le jour, soleil la nuit). Logique identique.
- Pages `*.html` : palette violet → bleu `#1565FF`, neutres clairs/sombres, police Inter 400-900 dans le lien Google Fonts. Pages `backtest-*` : variables jour/nuit ajoutées.

## Palette
Jour : fond #F3F5F9, texte #0B0C10, bleu #1565FF, bleu pâle #DCE7FF, carte noire #0B0C0F.
Nuit : fond #0A0B0F, cartes #14161C, bleu #2F76FF / #4D86FF, bleu pâle #16244A.

## Pour retoucher
Tout se règle dans les jetons en haut de `public/lx-theme.css`.

## Non repris de la référence
Le bouton flottant « Talk to us » (fonction de chat) et les cartes en perspective du héros : ce sont des éléments fonctionnels / de contenu.
