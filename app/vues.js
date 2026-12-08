import { readFileSync } from 'node:fs';
import qrcode from 'qrcode-generator';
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

export const page = (titre, corps, compte, large) => String(html`<!doctype html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${titre} · ${config.marque}</title>
<link rel="stylesheet" href="/design/jetons.css"><link rel="stylesheet" href="/app.css"></head><body class="${large && 'large'}">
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

function qr(texte) {
  const q = qrcode(0, 'M');
  q.addData(texte);
  q.make();
  const n = q.getModuleCount();
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
  return new Brut(`<svg class="qr" viewBox="0 0 ${n + 8} ${n + 8}" role="img" aria-label="QR code à scanner"><path fill="#fff" d="M0 0h${n + 8}v${n + 8}H0z"/><path fill="#000" d="${d}"/></svg>`);
}
export const code = (c, erreur) => {
  const uri = `otpauth://totp/${encodeURIComponent(`${config.marque}:${c.identifiant}`)}?secret=${c.totp_secret}&issuer=${encodeURIComponent(config.marque)}`;
  return page(c.totp_actif ? 'Votre code' : 'Protéger votre compte', html`${erreurBloc(erreur)}${!c.totp_actif && html`<section class="carte">
<p>Installez Google Authenticator sur votre téléphone, touchez « + », puis scannez ce QR code depuis cette appli. Elle affichera un code à six chiffres.</p>${qr(uri)}
<p><a href="${uri}">Vous êtes déjà sur l’appareil ? Ajoutez le compte ici.</a></p><p class="doux">Ou tapez cette clé : <span class="cle">${c.totp_secret.match(/.{4}/g).join(' ')}</span></p></section>`}
<form method="post" class="carte"><label>Code à six chiffres<input name="code" required inputmode="numeric" autocomplete="one-time-code" maxlength="7" ${new Brut(c.totp_actif ? 'autofocus' : '')}></label>
<label class="choix"><input type="checkbox" name="retenir" value="oui">Se souvenir de cet ordinateur pendant 30 jours. À éviter sur un ordinateur partagé.</label><button>Valider</button></form>
<form method="post" action="/deconnexion"><button class="lien">Annuler</button></form>`);
};

export const installation = (erreur) => page('Compte professeur', html`${erreurBloc(erreur)}<form method="post" class="carte">
<label>Code d’installation<input type="password" name="code" required autocomplete="off"></label>
<label>Adresse e-mail<input type="email" name="identifiant" required maxlength="200" autocomplete="username"></label>
${champMdp(true)}<button>Enregistrer</button></form>`);

export const lien = (compte, titre, url, aide) => page(titre, html`<div class="carte"><p>${aide}</p>
<label>Lien à transmettre<input class="url" readonly value="${url}"></label><p><button type="button" data-copier hidden>Copier le lien</button></p>
<p class="doux">Il sert une seule fois, pendant 7 jours. Il ne sera plus affiché.</p></div><p><a href="/">Retour</a></p><script src="/app.js" defer></script>`, compte);

const statut = (e) => e.depart_le ? html`<p class="alerte">Parti. Données effacées le ${effacement(e)}.</p>`
  : e.retire_le ? html`<p class="alerte">Accord retiré. Données effacées le ${effacement(e)}.</p>`
  : !e.nb_accords ? html`<p class="doux">En attente de l’accord d’un parent. Sans accord, effacé le ${effacement(e)}.</p>`
  : !e.compte_id ? html`<p class="doux">Accord donné. L’élève n’a pas encore activé son compte.</p>`
  : html`<p class="doux">Actif. Identifiant : <strong>${e.identifiant}</strong></p>`;

const resume = (e) => e.nb_accords > 0 && html`<p class="ligne"><a class="ouvrir" href="/eleve/${e.id}">Ouvrir « Mon prof »</a>
<span>${e.blocages > 0 && html`<strong class="alerte">Bloque sur ${e.blocages} tâche${e.blocages > 1 && 's'}</strong> · `}${e.a_faire} à faire</span></p>`;

export const professeur = (compte, eleves, erreur) => page('Mes élèves', html`${erreurBloc(erreur)}
${eleves.length ? eleves.map((e) => html`<section class="carte"><h2>${e.prenom} <span class="niveau">${niveau(e.niveau)}</span></h2>${statut(e)}${resume(e)}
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
<h2>${e.prenom} <span class="niveau">${niveau(e.niveau)}</span></h2>${statut(e)}${resume(e)}
<p class="doux">Votre accord : ${jour(e.accord_le)}${e.mon_retrait && html`, retiré le ${jour(e.mon_retrait)}`}.</p>
<div class="actions">${e.actif && (e.compte_id ? bouton(`/compte/${e.compte_id}/mdp`, 'Nouveau mot de passe') : bouton(`/eleve/${e.id}/inviter-eleve`, 'Créer le lien de mon enfant', ''))}
${e.mon_retrait ? !e.depart_le && bouton(`/eleve/${e.id}/redonner`, 'Redonner mon accord') : html`<a class="danger" href="/eleve/${e.id}/retirer">Retirer mon accord</a>`}</div></section>`)}
<p class="doux">Données enregistrées : votre adresse e-mail et votre accord ; le prénom, le niveau et l’identifiant de votre enfant ; les consignes et ses réponses. Une question, une correction : ${config.contact}</p>`, compte);

export const retirer = (compte, e) => page('Retirer mon accord', html`<div class="carte"><p>Le compte de ${e.prenom} sera fermé tout de suite, et ses données effacées dans ${config.joursEffacement} jours. D’ici là, vous pouvez changer d’avis.</p>
<div class="actions">${bouton(`/eleve/${e.id}/retirer`, 'Retirer mon accord', 'danger')}<a href="/">Annuler</a></div></div>`, compte);

const insecable = (t) => t.replace(/ ([!?:;»])/g, '\u00a0$1').replace(/« /g, '«\u00a0');
const signe = { a_faire: ['À faire', ''], fait: ['Fait', 'fait'], bloque: ['Je bloque', 'bloque'] };
export const monProf = (compte, e, messages, taches, notions, erreur, saisie = {}) => {
  const role = compte.role, prof = role === 'professeur';
  const ecrit = prof && e.actif, repond = role === 'eleve';
  const retrait = (x, url) => x.retire_le ? html`<p class="alerte">Retiré : ${e.prenom} ne le voit plus.</p>` : ecrit && bouton(url, 'Retirer', 'lien petit');
  return page(repond ? 'Mon prof' : `Mon prof · ${e.prenom}`, html`${erreurBloc(erreur)}
${!repond && html`<p><a href="/">${prof ? 'Mes élèves' : 'Mes enfants'}</a></p>`}
${!repond && !e.actif && statut(e)}
<div class="deux"><section class="tableau"><h2>Messages</h2><div class="messages">
${messages.length ? messages.map((m) => html`<article class="${m.retire_le && 'retire'}"><p class="plume">${insecable(m.texte)}</p><div class="pied"><time>${jour(m.cree_le)}</time>${retrait(m, `/eleve/${e.id}/message/${m.id}/retirer`)}</div></article>`)
    : html`<p class="doux">Pas encore de message.</p>`}</div>
${ecrit && html`<form method="post" action="/eleve/${e.id}/message" class="ecrire"><label>Nouveau message<textarea name="message" rows="3" maxlength="2000" required>${saisie.message}</textarea></label>
<div class="symboles" hidden>${[...'×÷−²³√π≤≥≠'].map((c) => html`<button type="button" class="second" data-symbole="${c}">${c}</button>`)}</div><button>Envoyer à ${e.prenom}</button></form>`}</section>
<section class="afaire"><h2>À faire</h2>
${taches.length ? taches.map((t) => html`<article class="tache ${signe[t.etat][1]} ${t.retire_le && 'retire'}"><p class="titre">${t.texte}</p>
<p class="doux">${notions.get(t.notion)?.intitule}${t.notion && t.echeance && ' · '}${t.echeance && `pour le ${jour(`${t.echeance}T12:00:00Z`)}`}</p>
${repond ? html`<form method="post" action="/tache/${t.id}" class="reponses">${['fait', 'bloque'].map((x) => html`<button name="etat" value="${t.etat === x ? 'a_faire' : x}" class="${t.etat === x ? `choisi ${x}` : 'second'}" aria-pressed="${t.etat === x ? 'true' : 'false'}">${signe[x][0]}</button>`)}</form>`
    : html`<p class="etat">${signe[t.etat][0]}${t.repondu_le && html` <span class="doux">le ${jour(t.repondu_le)}</span>`}</p>`}
${retrait(t, `/eleve/${e.id}/tache/${t.id}/retirer`)}</article>`) : html`<p class="doux">Rien à faire pour l’instant.</p>`}
${ecrit && html`<form method="post" action="/eleve/${e.id}/tache" class="carte"><h3>Ajouter une tâche</h3>
<label>Consigne<input name="tache" maxlength="200" required autocomplete="off" value="${saisie.tache}"></label>
<label>Notion (facultatif)<select name="notion"><option value="">Aucune</option>${[...Map.groupBy([...notions.values()].sort((a, b) => (b.id.startsWith(e.niveau) - a.id.startsWith(e.niveau))), (n) => `${niveau(n.id.slice(0, 2))} · ${n.chapitre}`)]
    .map(([g, l]) => html`<optgroup label="${g}">${l.map((n) => html`<option value="${n.id}" ${new Brut(n.id === saisie.notion ? 'selected' : '')}>${n.intitule}</option>`)}</optgroup>`)}</select></label>
<label>Pour le (facultatif)<input type="date" name="echeance" value="${saisie.echeance}"></label><button>Donner à ${e.prenom}</button></form>`}</section></div>
<p class="doux">${repond ? 'Ton professeur et tes parents voient tout ce qui est sur cette page. Quelque chose te met mal à l’aise ? Parles-en à un adulte de confiance, ou appelle le 3018. Tu veux arrêter ? Dis-le à tes parents ou à ton professeur : ton compte sera fermé.'
    : prof ? 'Les parents voient tout, y compris ce que vous retirez. « Fait » est déclaré par l’élève : ce n’est pas un acquis validé.'
      : `Vous voyez tout ce que voit ${e.prenom}, et ce que le professeur a retiré. « Fait » est déclaré par votre enfant. Un problème à signaler : ${config.contact}`}</p>
${ecrit && html`<script src="/app.js" defer></script>`}`, compte, true);
};

export const inviteParent = (e, erreur) => page(`Le compte de ${e.prenom}`, html`${erreurBloc(erreur)}<section class="carte"><h2>Avant de donner votre accord</h2>
<ul><li><strong>À quoi ça sert :</strong> le professeur envoie des consignes, ${e.prenom} répond par « Fait » ou « Je bloque ».</li>
<li><strong>Ce que vous voyez :</strong> tout, à tout moment.</li>
<li><strong>Ce qui est enregistré :</strong> votre adresse e-mail et votre accord ; le prénom, le niveau, l’identifiant, les consignes et les réponses de votre enfant.</li>
<li><strong>Combien de temps :</strong> les consignes et les réponses sont effacées chaque 31 août ; tout le reste, ${config.joursEffacement} jours après le départ.</li>
<li><strong>Qui en est responsable :</strong> ${config.responsable}. Hébergement : ${config.hebergeur}.</li>
<li><strong>Vos droits :</strong> consulter, corriger, faire effacer, retirer votre accord depuis votre compte. Contact : ${config.contact}. Réclamation possible auprès de la CNIL.</li></ul>
<p class="doux">Texte provisoire, à relire avant l’ouverture.</p></section>
<form method="post" class="carte"><fieldset><legend>Votre compte</legend>
<label class="choix"><input type="radio" name="mode" value="nouveau" checked>Je crée mon compte</label>
<label class="choix"><input type="radio" name="mode" value="existant">J’ai déjà un compte parent</label></fieldset>
<label>Adresse e-mail<input type="email" name="identifiant" required maxlength="200" autocomplete="username"></label>${champMdp(true)}
<label class="choix"><input type="checkbox" name="accord" value="oui" required>Je suis titulaire de l’autorité parentale et j’accepte l’ouverture du compte de ${e.prenom}.</label>
<button>Donner mon accord</button></form>`);

export const inviteMdp = (titre, intro, erreur, accord) => page(titre, html`${erreurBloc(erreur)}<form method="post" class="carte"><p>${intro}</p>${champMdp(true)}
${accord && html`<label class="choix"><input type="checkbox" name="accord" value="oui" required>Je suis d’accord pour utiliser « Mon prof ».</label>`}<button>Enregistrer</button></form>`);
export const identifiantCree = (id) => page('Ton compte est prêt', html`<div class="carte"><p>Note bien ton identifiant :</p><p class="pseudo">${id}</p><p><a href="/">Continuer</a></p></div>`);
export const message = (titre, texte, compte) => page(titre, html`<p>${texte}</p><p><a href="/">Retour à l’accueil</a></p>`, compte);
