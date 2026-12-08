# V2 — comptes

Node.js et PostgreSQL, deux dépendances (`express`, `pg`). Rien de propre à un hébergeur.

## Le parcours
1. Le professeur ajoute un élève (prénom, niveau) et obtient un lien à donner au parent.
2. Le parent lit l'information, donne son accord, crée son compte, puis le lien de son enfant.
3. L'élève choisit un mot de passe et reçoit un pseudonyme (`lina-4561`).

Les liens servent une fois, pendant 7 jours. Ils sont transmis à la main : aucun service d'e-mail.

## Les règles
- Un élève est actif si un parent a donné son accord, si aucun ne l'a retiré, et s'il n'est pas parti (vue `eleve_etat`).
- Les droits passent tous par `elevesVisibles()` dans `serveur.js`. Les modules suivants s'en servent.
- Effacement automatique après 30 jours : départ, accord retiré, ou accord jamais donné.

## Réglages (variables d'environnement)
`DATABASE_URL`, `NODE_ENV=production`, `CODE_INSTALLATION` (20 caractères au moins, à retirer après usage),
`RESPONSABLE`, `CONTACT`, `HEBERGEUR`, `MARQUE`, `JOURS_EFFACEMENT`, `OUVERT_AU_PUBLIC`.
Prévoir 512 Mo de mémoire (le calcul des mots de passe en prend 128).

Compte professeur : page `/installation`, avec le code.
Tests : `DATABASE_URL=<base vide et jetable> npm test`.

## Avant d'ouvrir à de vrais élèves
- [ ] montage et texte d'information validés par un juriste ; `RESPONSABLE` et `CONTACT` remplis
- [ ] double authentification du professeur
- [ ] connexion chiffrée à la base et durée des sauvegardes vérifiées chez l'hébergeur
- [ ] effacement des consignes le 31 août (module « Mon prof »)
