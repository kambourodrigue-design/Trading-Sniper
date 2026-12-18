# Mise à jour — Swing HTF et Correction majeure

## Changements
- Ajout d'un interrupteur Admin pour activer/désactiver les nouveaux signaux FVG HTF Swing.
- La désactivation Swing HTF ne coupe pas le suivi des positions virtuelles déjà ouvertes.
- Ajout du module indépendant « Correction majeure » : tendance H4/D1 alignée, retracement H4 profond, confirmation par bougie englobante M15 clôturée et cassure du micro-swing.
- Suivi des signaux de correction, notifications Telegram et endpoint authentifié `/api/correction-signals/latest`.
- Création automatique de la table `correction_signals` par `ensureSchema`; aucune migration manuelle D1 requise au premier déploiement.

## Fichiers modifiés
- `public/admin.html`
- `schema.sql`
- `src/admin.ts`
- `src/engine/fvg-swing.ts`
- `src/index.ts`
- `src/lib/schema.ts`
- `src/scheduled.ts`

## Nouveau fichier
- `src/engine/major-correction.ts`

## Protections
Origin et Shadow ne sont pas modifiés. Le nouveau module est séparé et n'ajoute aucun filtre obligatoire aux décisions Origin/Shadow.
