import { readFileSync } from 'node:fs';
import { config } from './config.js';
const symbole = readFileSync(new URL('../design/symbole.svg', import.meta.url), 'utf8');

class Brut { constructor(s) { this.s = s; } toString() { return this.s; } }
const echappe = (v) => v instanceof Brut ? v.s : Array.isArray(v) ? v.map(echappe).join('')
  : v == null || v === false ? '' : String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
// Toute valeur insérée est échappée, sauf un autre morceau produit par html``.
export const html = (m, ...v) => new Brut(m.reduce((a, s, i) => a + echappe(v[i - 1]) + s));

const jour = (d) => new Date(d).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long', year: 'numeric' });
const effacement = (e) => jour(new Date(e.decompte_le).getTime() + config.joursEffacement * 864e5);
const niveau = (n) => n.replace('E', 'e');
const bouton = (action, texte, classe = 'second') => html`<form method="post" action="${action}"><button class="${classe}">${texte}</button></form>`;

export const page = (titre, corps, compte) => String(html`<!doctype html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${titre} · ${config.marque}</title>
<link rel="stylesheet" href="/design/jetons.css"><link rel="stylesheet" href="/app.css"></head><body>
${!config.ouvert && html`<p class="essai">Version d’essai : élèves fictifs uniquement.</p>`}
<header><a class="marque" href="/">${new Brut(symbole)}<span>${config.marque}</span></a>
${compte && bouton('/deconnexion', 'Se déconnecter', 'lien')}</header>
<main><h1>${titre}</h1>${corps}</main></body></html>`);

const erreurBloc = (e) => e && html`<p class="erreur" role="alert">${e}</p>`;
const champMdp = (nouveau) => html`<label>Mot de passe<input type="password" name="mdp" required maxlength="200" autocomplete="${nouveau ? 'new-password' : 'current-password'}">
${nouveau && html`<small>12 caractères au moins. Trois ou quatre mots à la suite, c’est parfait.</small>`}</label>`;

export const connexion = (erreur) => page('Se connecter', html`${erreurBloc(erreur)}<form method="post" class="carte">
<label>Identifiant<input name="identifiant" required maxlength="200" autocapitalize="none" autocomplete="username">
<small>Ton identifiant d’élève, ou votre adresse e-mail.</small></label>${champMdp(false)}<button>Se connecter</button></form>
<p class="doux">Mot de passe oublié ? Élève : demande à ton parent. Parent : demandez au professeur.</p>`);

export const installation = (erreur) => page('Compte professeur', html`${erreurBloc(erreur)}<form method="post" class="carte">
<label>Code d’installation<input type="password" name="code" required autocomplete="off"></label>
<label>Adresse e-mail<input type="email" name="identifiant" required maxlength="200" autocomplete="username"></label>
${champMdp(true)}<button>Enregistrer</button></form>`);

export const lien = (compte, titre, url, aide) => page(titre, html`<div class="carte"><p>${aide}</p>
<label>Lien à transmettre<input class="url" readonly value="${url}"></label>
<p class="doux">Il sert une seule fois, pendant 7 jours. Il ne sera plus affiché.</p></div><p><a href="/">Retour</a></p>`, compte);

const statut = (e) => e.depart_le ? html`<p class="alerte">Parti. Données effacées le ${effacement(e)}.</p>`
  : e.retire_le ? html`<p class="alerte">Accord retiré. Données effacées le ${effacement(e)}.</p>`
  : !e.nb_accords ? html`<p class="doux">En attente de l’accord d’un parent. Sans accord, effacé le ${effacement(e)}.</p>`
  : !e.compte_id ? html`<p class="doux">Accord donné. L’élève n’a pas encore activé son compte.</p>`
  : html`<p class="doux">Actif. Identifiant : <strong>${e.identifiant}</strong></p>`;

export const professeur = (compte, eleves, erreur) => page('Mes élèves', html`${erreurBloc(erreur)}
${eleves.length ? eleves.map((e) => html`<section class="carte"><h2>${e.prenom} <span class="niveau">${niveau(e.niveau)}</span></h2>${statut(e)}
${e.parents.map((p) => html`<p class="ligne"><span>Parent : ${p.identifiant}</span>${bouton(`/compte/${p.id}/mdp`, 'Nouveau mot de passe', 'lien')}</p>`)}
<div class="actions">${e.depart_le ? bouton(`/eleve/${e.id}/retour`, 'Annuler le départ') : html`
${!e.retire_le && bouton(`/eleve/${e.id}/inviter-parent`, e.nb_accords ? 'Inviter un autre parent' : 'Nouveau lien parent')}
${e.actif && e.compte_id && bouton(`/compte/${e.compte_id}/mdp`, 'Nouveau mot de passe élève')}
${bouton(`/eleve/${e.id}/depart`, 'Marquer comme parti', 'danger')}`}</div></section>`)
  : html`<p>Aucun élève pour l’instant.</p>`}
<form method="post" action="/eleve" class="carte"><h2>Ajouter un élève</h2>
<label>Prénom<input name="prenom" required maxlength="40" autocomplete="off"><small>Le prénom suffit, sans nom de famille.</small></label>
<label>Niveau<select name="niveau"><option value="4E">4e</option><option value="3E">3e</option></select></label>
<button>Ajouter et créer le lien parent</button></form>`, compte);

export const parent = (compte, eleves) => page('Mes enfants', html`${eleves.map((e) => html`<section class="carte">
<h2>${e.prenom} <span class="niveau">${niveau(e.niveau)}</span></h2>${statut(e)}
<p class="doux">Votre accord : ${jour(e.accord_le)}${e.mon_retrait && html`, retiré le ${jour(e.mon_retrait)}`}.</p>
<div class="actions">${e.actif && (e.compte_id ? bouton(`/compte/${e.compte_id}/mdp`, 'Nouveau mot de passe') : bouton(`/eleve/${e.id}/inviter-eleve`, 'Créer le lien de mon enfant', ''))}
${e.mon_retrait ? !e.depart_le && bouton(`/eleve/${e.id}/redonner`, 'Redonner mon accord') : html`<a class="danger" href="/eleve/${e.id}/retirer">Retirer mon accord</a>`}</div></section>`)}
<p class="doux">Les consignes du professeur et les réponses de votre enfant s’afficheront ici. Données enregistrées : votre adresse e-mail et votre accord ; le prénom, le niveau et l’identifiant de votre enfant. Une question, une correction : ${config.contact}</p>`, compte);

export const retirer = (compte, e) => page('Retirer mon accord', html`<div class="carte"><p>Le compte de ${e.prenom} sera fermé tout de suite, et ses données effacées dans ${config.joursEffacement} jours. D’ici là, vous pouvez changer d’avis.</p>
<div class="actions">${bouton(`/eleve/${e.id}/retirer`, 'Retirer mon accord', 'danger')}<a href="/">Annuler</a></div></div>`, compte);

export const eleve = (compte, e) => page(`Bonjour ${e.prenom}`, html`<section class="carte"><h2>Mon prof</h2>
<p>Les consignes de ton professeur arriveront ici.</p><p class="doux">Ton professeur et tes parents voient tout ce qui s’affiche sur cette page.</p></section>`, compte);

export const inviteParent = (e, erreur) => page(`Le compte de ${e.prenom}`, html`${erreurBloc(erreur)}<section class="carte"><h2>Avant de donner votre accord</h2>
<ul><li><strong>À quoi ça sert :</strong> le professeur envoie des consignes, ${e.prenom} répond par « Fait » ou « Je bloque ».</li>
<li><strong>Ce que vous voyez :</strong> tout, à tout moment.</li>
<li><strong>Ce qui est enregistré :</strong> votre adresse e-mail et votre accord ; le prénom, le niveau, l’identifiant, les consignes et les réponses de votre enfant.</li>
<li><strong>Combien de temps :</strong> les consignes et les réponses sont effacées chaque 31 août ; tout le reste, ${config.joursEffacement} jours après le départ.</li>
<li><strong>Qui en est responsable :</strong> ${config.responsable}. Hébergement : ${config.hebergeur}.</li>
<li><strong>Vos droits :</strong> consulter, corriger, faire effacer, retirer votre accord depuis votre compte. Contact : ${config.contact}. Réclamation possible auprès de la CNIL.</li></ul>
<p class="doux">Texte provisoire, à faire valider avant l’ouverture.</p></section>
<form method="post" class="carte"><fieldset><legend>Votre compte</legend>
<label class="choix"><input type="radio" name="mode" value="nouveau" checked>Je crée mon compte</label>
<label class="choix"><input type="radio" name="mode" value="existant">J’ai déjà un compte parent</label></fieldset>
<label>Adresse e-mail<input type="email" name="identifiant" required maxlength="200" autocomplete="username"></label>${champMdp(true)}
<label class="choix"><input type="checkbox" name="accord" value="oui" required>Je suis titulaire de l’autorité parentale et j’accepte l’ouverture du compte de ${e.prenom}.</label>
<button>Donner mon accord</button></form>`);

export const inviteMdp = (titre, intro, erreur) => page(titre, html`${erreurBloc(erreur)}<form method="post" class="carte"><p>${intro}</p>${champMdp(true)}<button>Enregistrer</button></form>`);
export const identifiantCree = (id) => page('Ton compte est prêt', html`<div class="carte"><p>Note bien ton identifiant :</p><p class="pseudo">${id}</p><p><a href="/">Continuer</a></p></div>`);
export const message = (titre, texte, compte) => page(titre, html`<p>${texte}</p><p><a href="/">Retour à l’accueil</a></p>`, compte);
