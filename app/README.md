# V2 — comptes et « Mon prof »

Node.js et PostgreSQL, deux dépendances (`express`, `pg`). Rien de propre à un hébergeur.

## Le parcours
1. Le professeur ajoute un élève (prénom, niveau) et obtient un lien à donner au parent.
2. Le parent lit l'information, donne son accord, crée son compte, puis le lien de son enfant.
3. L'élève donne aussi son accord, choisit un mot de passe et reçoit un pseudonyme (`lina-4561`).

Les liens servent une fois, pendant 7 jours. Ils sont transmis à la main : aucun service d'e-mail.

## Les règles
- Un élève est actif si un parent a donné son accord, si aucun ne l'a retiré, et s'il n'est pas parti (vue `eleve_etat`).
- Les droits passent tous par `elevesVisibles()` dans `serveur.js`. Les modules suivants s'en servent.
- Effacement automatique après 30 jours : départ, accord retiré, ou accord jamais donné.

- « Mon prof » (`monprof.js`) : seul le professeur écrit ; l'élève choisit « Fait » ou « Je bloque » ; les parents lisent tout.
- Retirer un message ou une tâche le cache à l'élève, jamais aux parents.
- « Fait » n'écrit aucun acquis. Une tâche pointe vers une notion de `referentiel/data/notions.json`.
- Messages et tâches effacés chaque 31 août, heure de Paris.

## Réglages (variables d'environnement)
`DATABASE_URL`, `DATABASE_CA` (certificat de la base, trouvé tout seul chez Scalingo), `NODE_ENV=production`, `CODE_INSTALLATION` (20 caractères au moins, à retirer après usage),
`RESPONSABLE`, `CONTACT`, `HEBERGEUR`, `MARQUE`, `JOURS_EFFACEMENT`, `OUVERT_AU_PUBLIC`.
Prévoir 512 Mo de mémoire (le calcul des mots de passe en prend 128).

Compte professeur : page `/installation`, avec le code. La double authentification s'active à la première connexion.
Téléphone perdu : remettre `CODE_INSTALLATION` chez l'hébergeur, repasser par `/installation`, puis retirer le code.
Tests : `DATABASE_URL=<base vide et jetable> npm test`.

## Avant d'ouvrir à de vrais élèves
- [ ] [dossier RGPD](https://claude.ai/artifact/1UEAhtwx8DVWsdrwXzUvCN) complété et relu par Mehdi ; `RESPONSABLE` et `CONTACT` remplis
- [ ] connexion chiffrée à la base et durée des sauvegardes vérifiées chez l'hébergeur
