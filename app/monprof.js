// « Mon prof » : le professeur écrit, l'élève répond par bouton, les parents lisent tout.
import { readFileSync } from 'node:fs';
import { sql } from './base.js';
import * as v from './vues.js';

const notions = new Map(JSON.parse(readFileSync(new URL('../referentiel/data/notions.json', import.meta.url), 'utf8')).map((n) => [n.id, n]));
const dateValide = (d) => /^20\d\d-\d\d-\d\d$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d);

export async function tableau(compte, e, erreur, saisie) {
  const eleve = compte.role === 'eleve';
  const filtre = 'eleve_id = $1 AND (NOT $2 OR retire_le IS NULL)';
  const messages = await sql(`SELECT * FROM message WHERE ${filtre} ORDER BY cree_le DESC`, [e.id, eleve]);
  const taches = await sql(`SELECT id, texte, notion, echeance::text, etat, repondu_le, retire_le FROM tache WHERE ${filtre}
    ORDER BY retire_le IS NOT NULL, array_position(ARRAY['bloque', 'a_faire', 'fait'], etat), tache.echeance NULLS LAST, cree_le DESC`, [e.id, eleve]);
  return v.monProf(compte, e, messages, taches, notions, erreur, saisie);
}

export function monProf(app, { reserve, monEleve, introuvable, UUID, texte }) {
  const ecrire = [reserve('professeur'), monEleve, (req, res, next) => (req.eleve.actif ? next() : introuvable(req, res))];
  const retour = (req, res) => res.redirect(303, `/eleve/${req.params.id}`);

  app.get('/eleve/:id', reserve('professeur', 'parent'), monEleve, async (req, res) => res.send(await tableau(req.compte, req.eleve)));

  app.post('/eleve/:id/message', ecrire, async (req, res) => {
    const message = texte(req.body.message, 2000);
    if (!message) return res.status(400).send(await tableau(req.compte, req.eleve, 'Le message est vide.'));
    await sql('INSERT INTO message (eleve_id, texte) VALUES ($1, $2)', [req.eleve.id, message]);
    retour(req, res);
  });
  app.post('/eleve/:id/tache', ecrire, async (req, res) => {
    const s = { tache: texte(req.body.tache), notion: texte(req.body.notion), echeance: texte(req.body.echeance) };
    const erreur = !s.tache ? 'La consigne est vide.' : s.notion && !notions.has(s.notion) ? 'Cette notion n’est pas dans le référentiel.'
      : s.echeance && !dateValide(s.echeance) ? 'La date est incorrecte.' : '';
    if (erreur) return res.status(400).send(await tableau(req.compte, req.eleve, erreur, s));
    await sql('INSERT INTO tache (eleve_id, texte, notion, echeance) VALUES ($1, $2, $3, $4)', [req.eleve.id, s.tache, s.notion || null, s.echeance || null]);
    retour(req, res);
  });
  for (const table of ['message', 'tache']) app.post(`/eleve/:id/${table}/:objet/retirer`, ecrire, async (req, res) => {
    if (!UUID.test(req.params.objet)) return introuvable(req, res);
    await sql(`UPDATE ${table} SET retire_le = coalesce(retire_le, now()) WHERE id = $1 AND eleve_id = $2`, [req.params.objet, req.eleve.id]);
    retour(req, res);
  });

  // La seule chose que l'élève peut écrire. N'écrit jamais d'acquis.
  app.post('/tache/:id', reserve('eleve'), async (req, res) => {
    const { etat } = req.body;
    if (!['a_faire', 'fait', 'bloque'].includes(etat)) return introuvable(req, res);
    const [t] = await sql(`UPDATE tache t SET etat = $1, repondu_le = CASE WHEN $1 = 'a_faire' THEN NULL ELSE now() END
      FROM eleve e WHERE t.id = $2 AND t.retire_le IS NULL AND e.id = t.eleve_id AND e.compte_id = $3 RETURNING t.id`, [etat, req.params.id, req.compte.id]);
    return t ? res.redirect(303, '/') : introuvable(req, res);
  });
}
