import express from 'express';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { sql, transaction, preparer, purger } from './base.js';
import * as s from './securite.js';
import * as v from './vues.js';
import { monProf, tableau } from './monprof.js';

const chemin = (p) => fileURLToPath(new URL(p, import.meta.url));
const PREFIXE = config.production ? '__Host-' : '';
const COOKIE = `${PREFIXE}session`, APPAREIL = `${PREFIXE}appareil`;
const lireCookie = (req, nom) => (req.headers.cookie || '').split('; ').find((c) => c.startsWith(`${nom}=`))?.slice(nom.length + 1);
const optionsCookie = { httpOnly: true, sameSite: 'lax', secure: config.production, path: '/' };
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const texte = (x, max = 200) => (typeof x === 'string' ? x.trim().slice(0, max) : '');
const motDePasse = (x) => (typeof x === 'string' && x.length <= 200 ? x : '');
const courriel = (x) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x);
const TROP_COURT = 'Le mot de passe doit avoir 12 caractères au moins.';
const TROP = 'Trop d’essais. Réessayez dans un quart d’heure.';

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((req, res, next) => {
  if (config.production && !req.secure) return res.redirect(308, `https://${req.headers.host}${req.originalUrl}`);
  res.set({
    'Content-Security-Policy': "default-src 'none'; style-src 'self'; font-src 'self'; script-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    'Referrer-Policy': 'same-origin', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex',
    ...(config.production && { 'Strict-Transport-Security': 'max-age=31536000' }),
  });
  next();
});
app.use('/design', express.static(chemin('../design')));
for (const f of ['app.css', 'app.js']) app.get(`/${f}`, (_, res) => res.sendFile(chemin(f)));
app.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (req.method === 'GET' || req.method === 'HEAD') return next();
  // Un formulaire n'est accepté que s'il vient de ce site.
  const site = req.headers['sec-fetch-site'];
  const ok = site ? site === 'same-origin' : req.headers.origin === `${req.protocol}://${req.headers.host}`;
  return ok ? next() : res.status(403).send(v.message('Action refusée', 'Cette demande ne vient pas du site.'));
});
app.use(express.urlencoded({ extended: false, limit: '20kb' }));
app.use((req, _, next) => { req.body ??= {}; next(); });
app.param('id', (req, res, next, id) => (UUID.test(id) ? next() : introuvable(req, res)));

const introuvable = (req, res) => res.status(404).send(v.message('Page introuvable', 'Cette page n’existe pas, ou vous n’y avez pas accès.', req.compte));

// ---------- Session ----------
app.use(async (req, _, next) => {
  const t = lireCookie(req, COOKIE);
  // Un élève inactif n'a plus de session valable, quelle que soit la cause.
  if (!t) return next();
  const [c] = await sql(`SELECT c.id, c.role, c.identifiant, c.totp_secret, c.totp_actif, s.hash, s.attend_code FROM session s JOIN compte c ON c.id = s.compte_id
    WHERE s.hash = $1 AND s.expire_le > now()
    AND (c.role <> 'eleve' OR EXISTS (SELECT 1 FROM eleve_etat WHERE compte_id = c.id AND actif))`, [s.empreinte(t)]);
  // Sans le code, le professeur n'est pas connecté : aucune autre page ne le reconnaît.
  if (c) req[c.attend_code ? 'attente' : 'compte'] = c;
  next();
});
async function ouvrir(req, res, id, role, codeVerifie = false) {
  const attend = role === 'professeur' && !codeVerifie;
  const t = s.jeton(), ms = (attend ? 1 / 4 : role === 'professeur' ? 12 : 24 * 30) * 3600e3;
  await fermer(req);
  await sql('INSERT INTO session (hash, compte_id, attend_code, expire_le) VALUES ($1, $2, $3, $4)', [s.empreinte(t), id, attend, new Date(Date.now() + ms)]);
  res.cookie(COOKIE, t, { ...optionsCookie, maxAge: ms });
}
const fermer = async (req) => {
  const ancienne = req.compte || req.attente;
  if (ancienne) await sql('DELETE FROM session WHERE hash = $1', [ancienne.hash]);
};
const reserve = (...roles) => (req, res, next) => !req.compte ? res.redirect(303, '/connexion')
  : roles.includes(req.compte.role) ? next() : introuvable(req, res);

// ---------- Droits : la seule porte d'entrée vers un élève ----------
const VISIBLE = `(($2 = 'professeur' AND e.professeur_id = $1) OR
  ($2 = 'parent' AND EXISTS (SELECT 1 FROM parent_eleve x WHERE x.eleve_id = e.id AND x.parent_id = $1)) OR
  ($2 = 'eleve' AND e.compte_id = $1))`;
export const elevesVisibles = (c) => sql(`SELECT e.*, k.identifiant, pe.accord_le, pe.retire_le AS mon_retrait,
  (SELECT count(*)::int FROM tache t WHERE t.eleve_id = e.id AND t.retire_le IS NULL AND t.etat = 'bloque') AS blocages,
  (SELECT count(*)::int FROM tache t WHERE t.eleve_id = e.id AND t.retire_le IS NULL AND t.etat = 'a_faire') AS a_faire,
  (SELECT coalesce(json_agg(json_build_object('id', p.id, 'identifiant', p.identifiant)), '[]')
   FROM parent_eleve x JOIN compte p ON p.id = x.parent_id WHERE x.eleve_id = e.id) AS parents
  FROM eleve_etat e LEFT JOIN compte k ON k.id = e.compte_id
  LEFT JOIN parent_eleve pe ON pe.eleve_id = e.id AND pe.parent_id = $1
  WHERE ${VISIBLE} ORDER BY e.prenom, e.cree_le`, [c.id, c.role]);
async function monEleve(req, res, next) {
  req.eleve = (await elevesVisibles(req.compte)).find((e) => e.id === req.params.id);
  return req.eleve ? next() : introuvable(req, res);
}

// ---------- Connexion ----------
app.get('/', async (req, res) => {
  if (!req.compte) return res.redirect(303, '/connexion');
  const liste = await elevesVisibles(req.compte);
  res.send(req.compte.role === 'eleve' ? await tableau(req.compte, liste[0]) : v[req.compte.role](req.compte, liste));
});
app.get('/connexion', (req, res) => (req.attente ? res.redirect(303, '/code') : req.compte ? res.redirect(303, '/') : res.send(v.connexion())));
app.post('/connexion', async (req, res) => {
  const id = texte(req.body.identifiant).toLowerCase();
  if (!s.essaiPermis(id)) return res.status(429).send(v.connexion(TROP));
  const [c] = await sql('SELECT * FROM compte WHERE identifiant = $1', [id]);
  if (!(await s.verifier(motDePasse(req.body.mdp), c?.mdp))) return res.status(401).send(v.connexion('Identifiant ou mot de passe incorrect.'));
  s.essaiReussi(id);
  if (c.role === 'eleve' && !(await sql('SELECT 1 FROM eleve_etat WHERE compte_id = $1 AND actif', [c.id])).length)
    return res.status(403).send(v.connexion('Ce compte est fermé. Parles-en à tes parents ou à ton professeur.'));
  const a = c.totp_actif && lireCookie(req, APPAREIL);
  const connu = a && (await sql('SELECT 1 FROM appareil WHERE hash = $1 AND compte_id = $2 AND expire_le > now()', [s.empreinte(a), c.id])).length > 0;
  await ouvrir(req, res, c.id, c.role, Boolean(connu));
  res.redirect(303, '/');
});
app.post('/deconnexion', async (req, res) => {
  await fermer(req);
  res.clearCookie(COOKIE, optionsCookie).redirect(303, '/connexion');
});

// ---------- Double authentification du professeur ----------
const enAttente = (req, res, next) => (req.attente ? next() : res.redirect(303, '/'));
app.get('/code', enAttente, async (req, res) => {
  const c = req.attente;
  if (!c.totp_secret) Object.assign(c, (await sql(`UPDATE compte SET totp_secret = coalesce(totp_secret, $1)
    WHERE id = $2 RETURNING totp_secret`, [s.secretTotp(), c.id]))[0]);
  res.send(v.code(c));
});
app.post('/code', enAttente, async (req, res) => {
  const c = req.attente, cle = `#code ${c.id}`;
  if (!c.totp_secret) return res.redirect(303, '/code');
  if (!s.essaiPermis(cle)) return res.status(429).send(v.code(c, TROP));
  const pas = s.trouverPas(c.totp_secret, texte(req.body.code).replace(/\s/g, ''));
  const [ok] = pas ? await sql(`UPDATE compte SET totp_pas = $1, totp_actif = true
    WHERE id = $2 AND totp_secret = $3 AND totp_pas < $1 RETURNING id`, [pas, c.id, c.totp_secret]) : [];
  if (!ok) return res.status(401).send(v.code(c, 'Code incorrect ou déjà utilisé. Attendez le suivant.'));
  s.essaiReussi(cle);
  if (req.body.retenir === 'oui') {
    const a = s.jeton(), ms = 30 * 864e5;
    await sql('INSERT INTO appareil VALUES ($1, $2, $3)', [s.empreinte(a), c.id, new Date(Date.now() + ms)]);
    res.cookie(APPAREIL, a, { ...optionsCookie, maxAge: ms });
  }
  await ouvrir(req, res, c.id, 'professeur', true);
  res.redirect(303, '/');
});

// ---------- Compte professeur ----------
// Le code d'installation sert aussi en cas de téléphone perdu : il remet tout à zéro.
const installable = (req, res, next) => (config.codeInstallation.length >= 20 ? next() : introuvable(req, res));
app.get('/installation', installable, (_, res) => res.send(v.installation()));
app.post('/installation', installable, async (req, res) => {
  const id = texte(req.body.identifiant).toLowerCase(), mdp = motDePasse(req.body.mdp);
  if (!s.essaiPermis('#installation')) return res.status(429).send(v.installation(TROP));
  if (!s.egal(texte(req.body.code), config.codeInstallation)) return res.status(401).send(v.installation('Code incorrect.'));
  if (!courriel(id)) return res.status(400).send(v.installation('Adresse e-mail incorrecte.'));
  if (mdp.length < 12) return res.status(400).send(v.installation(TROP_COURT));
  const [c] = await sql(`INSERT INTO compte (role, identifiant, mdp) VALUES ('professeur', $1, $2)
    ON CONFLICT (identifiant) DO UPDATE SET mdp = excluded.mdp, totp_secret = NULL, totp_actif = false WHERE compte.role = 'professeur' RETURNING id`, [id, await s.hacher(mdp)]);
  if (!c) return res.status(400).send(v.installation('Cette adresse sert déjà à un compte parent.'));
  for (const table of ['session', 'appareil']) await sql(`DELETE FROM ${table} WHERE compte_id = $1`, [c.id]);
  await ouvrir(req, res, c.id, 'professeur');
  res.redirect(303, '/');
});

// ---------- Liens à usage unique, transmis à la main : aucun service d'e-mail ----------
async function creerLien(req, type, { eleve = null, compte = null }) {
  const t = s.jeton();
  // Un nouveau lien annule le précédent du même type.
  await sql('DELETE FROM invitation WHERE type = $1 AND eleve_id IS NOT DISTINCT FROM $2 AND compte_id IS NOT DISTINCT FROM $3', [type, eleve, compte]);
  await sql(`INSERT INTO invitation VALUES ($1, $2, $3, $4, now() + interval '7 days')`, [s.empreinte(t), type, eleve, compte]);
  return `${req.protocol}://${req.headers.host}/invitation/${t}`;
}
const lienParent = async (req, res, e) => res.send(v.lien(req.compte, `Lien pour le parent de ${e.prenom}`,
  await creerLien(req, 'parent', { eleve: e.id }), 'Envoyez ce lien au parent lui-même, jamais à l’élève.'));

app.post('/eleve', reserve('professeur'), async (req, res) => {
  const prenom = texte(req.body.prenom, 40), niveau = req.body.niveau;
  if (!prenom || !['4E', '3E'].includes(niveau))
    return res.status(400).send(v.professeur(req.compte, await elevesVisibles(req.compte), 'Indiquez un prénom et un niveau.'));
  const [e] = await sql('INSERT INTO eleve (professeur_id, prenom, niveau) VALUES ($1, $2, $3) RETURNING *', [req.compte.id, prenom, niveau]);
  await lienParent(req, res, e);
});
app.post('/eleve/:id/inviter-parent', reserve('professeur'), monEleve, (req, res) =>
  req.eleve.depart_le || req.eleve.retire_le ? introuvable(req, res) : lienParent(req, res, req.eleve));
app.post('/eleve/:id/inviter-eleve', reserve('parent'), monEleve, async (req, res) => {
  if (!req.eleve.actif || req.eleve.compte_id) return introuvable(req, res);
  res.send(v.lien(req.compte, `Lien pour ${req.eleve.prenom}`, await creerLien(req, 'eleve', { eleve: req.eleve.id }),
    'Transmettez ce lien à votre enfant, ou ouvrez-le avec lui.'));
});
// Un second clic sur « parti » ne repousse pas la date d'effacement.
const depart = (valeur) => async (req, res) => {
  await sql(`UPDATE eleve SET depart_le = ${valeur} WHERE id = $1`, [req.eleve.id]);
  res.redirect(303, '/');
};
app.post('/eleve/:id/depart', reserve('professeur'), monEleve, depart('coalesce(depart_le, now())'));
app.post('/eleve/:id/retour', reserve('professeur'), monEleve, depart('NULL'));
app.post('/compte/:id/mdp', reserve('professeur', 'parent'), async (req, res) => {
  const eleves = await elevesVisibles(req.compte), id = req.params.id;
  const permis = eleves.some((e) => (e.compte_id === id && e.actif) || (req.compte.role === 'professeur' && e.parents.some((p) => p.id === id)));
  if (!permis) return introuvable(req, res);
  res.send(v.lien(req.compte, 'Nouveau mot de passe', await creerLien(req, 'mdp', { compte: id }),
    'Transmettez ce lien à la personne concernée. Son ancien mot de passe marche jusqu’à ce qu’elle l’utilise.'));
});

// ---------- Accord du parent ----------
app.get('/eleve/:id/retirer', reserve('parent'), monEleve, (req, res) => res.send(v.retirer(req.compte, req.eleve)));
const accord = (valeur) => async (req, res) => {
  await sql(`UPDATE parent_eleve SET retire_le = ${valeur} WHERE parent_id = $1 AND eleve_id = $2`, [req.compte.id, req.eleve.id]);
  res.redirect(303, '/');
};
app.post('/eleve/:id/retirer', reserve('parent'), monEleve, accord('coalesce(retire_le, now())'));
app.post('/eleve/:id/redonner', reserve('parent'), monEleve, accord('NULL'));

// ---------- Ouverture d'un lien ----------
async function chargerInvitation(req, res, next) {
  [req.inv] = await sql(`SELECT i.*, e.prenom, e.actif, e.depart_le, e.retire_le, e.compte_id AS deja, c.identifiant, c.role
    FROM invitation i LEFT JOIN eleve_etat e ON e.id = i.eleve_id LEFT JOIN compte c ON c.id = i.compte_id
    WHERE i.hash = $1 AND i.expire_le > now()`, [s.empreinte(req.params.jeton)]);
  const i = req.inv;
  const valable = i && (i.type === 'mdp' || (i.type === 'parent' ? !i.depart_le && !i.retire_le : i.actif && !i.deja));
  return valable ? next() : res.status(410).send(v.message('Lien expiré', 'Ce lien a déjà servi ou n’est plus valable. Demandez-en un nouveau.'));
}
const vueInvitation = (i, erreur) => i.type === 'parent' ? v.inviteParent(i, erreur)
  : i.type === 'eleve' ? v.inviteMdp(`Bienvenue ${i.prenom}`, 'Ton professeur t’enverra des consignes ici, et tu répondras par « Fait » ou « Je bloque ». Lui et tes parents voient tout. Les consignes sont effacées chaque 31 août. Tu n’es pas obligé d’accepter, et tu peux arrêter quand tu veux.', erreur, true)
  : v.inviteMdp('Nouveau mot de passe', `Identifiant : ${i.identifiant}`, erreur);
class Refus extends Error {}

app.get('/invitation/:jeton', chargerInvitation, (req, res) => res.send(vueInvitation(req.inv)));
app.post('/invitation/:jeton', chargerInvitation, async (req, res) => {
  const i = req.inv, mdp = motDePasse(req.body.mdp), id = texte(req.body.identifiant).toLowerCase();
  const refuse = (m, code = 400) => res.status(code).send(vueInvitation(i, m));
  const existant = i.type === 'parent' && req.body.mode === 'existant';
  let compte, hache;
  if (i.type === 'parent' && req.body.accord !== 'oui') return refuse('Votre accord est nécessaire pour continuer.');
  if (i.type === 'eleve' && req.body.accord !== 'oui') return refuse('Coche la case si tu es d’accord. Sinon, ferme simplement cette page.');
  if (i.type === 'parent' && !courriel(id)) return refuse('Adresse e-mail incorrecte.');
  if (existant) {
    if (!s.essaiPermis(id)) return refuse(TROP, 429);
    [compte] = await sql(`SELECT * FROM compte WHERE identifiant = $1 AND role = 'parent'`, [id]);
    if (!(await s.verifier(mdp, compte?.mdp))) return refuse('Adresse ou mot de passe incorrect.', 401);
    s.essaiReussi(id);
  } else {
    if (mdp.length < 12) return refuse(TROP_COURT);
    hache = await s.hacher(mdp);
  }
  try {
    const c = await transaction(async (q) => {
      // Le lien est consommé ici : deux envois simultanés ne peuvent pas passer.
      if (!(await q('DELETE FROM invitation WHERE hash = $1 RETURNING 1', [i.hash])).length) throw new Refus('Ce lien a déjà servi.');
      if (i.type === 'mdp') {
        await q('UPDATE compte SET mdp = $1 WHERE id = $2', [hache, i.compte_id]);
        await q('DELETE FROM session WHERE compte_id = $1', [i.compte_id]);
        return { id: i.compte_id, role: i.role };
      }
      const creer = async (role, ident) => (await q(`INSERT INTO compte (role, identifiant, mdp) VALUES ($1, $2, $3)
        ON CONFLICT DO NOTHING RETURNING *`, [role, ident, hache]))[0];
      if (i.type === 'parent') {
        const p = compte || (await creer('parent', id));
        if (!p) throw new Refus('Cette adresse a déjà un compte. Choisissez « J’ai déjà un compte parent ».');
        await q(`INSERT INTO parent_eleve (parent_id, eleve_id, version_texte) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [p.id, i.eleve_id, config.versionTexte]);
        return p;
      }
      let e;
      for (let n = 0; n < 20 && !e; n++) e = await creer('eleve', s.pseudo(i.prenom));
      if (!e) throw new Refus('Réessaie dans un instant.');
      if (!(await q('UPDATE eleve SET compte_id = $1, accord_le = now() WHERE id = $2 AND compte_id IS NULL RETURNING 1', [e.id, i.eleve_id])).length) throw new Refus('Ce compte existe déjà.');
      return e;
    });
    if (i.type === 'mdp') s.essaiReussi(i.identifiant);
    await ouvrir(req, res, c.id, c.role);
    return i.type === 'eleve' ? res.send(v.identifiantCree(c.identifiant)) : res.redirect(303, '/');
  } catch (e) {
    if (e instanceof Refus) return refuse(e.message);
    throw e;
  }
});

monProf(app, { reserve, monEleve, introuvable, UUID, texte });

app.use(introuvable);
app.use((err, req, res, _next) => {
  if (!err.status || err.status >= 500) console.error(err.stack);
  res.status(err.status || 500).send(v.message('Un problème est survenu', 'Réessayez dans un instant.'));
});

await preparer();
await purger();
setInterval(() => purger().catch((e) => console.error('purge:', e.message)), 6 * 3600e3).unref();
export const serveur = app.listen(config.port, () => console.log(`Écoute sur ${config.port}`));
