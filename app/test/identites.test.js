// Lancer avec DATABASE_URL vers une base VIDE et jetable.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
process.env.PORT = '3111';
process.env.CODE_INSTALLATION = 'code-de-test-assez-long';
const { serveur } = await import('../serveur.js');
const { sql, pool, purger } = await import('../base.js');
after(() => { serveur.close(); serveur.closeAllConnections(); return pool.end(); });
const B = 'http://localhost:3111', MDP = 'quatre mots de test';

function navigateur() {
  let cookie = '';
  return async (chemin, corps, entetes = { origin: B }) => {
    const r = await fetch(chemin.startsWith('http') ? chemin : B + chemin, { redirect: 'manual',
      method: corps ? 'POST' : 'GET', headers: { cookie, ...(corps && entetes) }, body: corps && new URLSearchParams(corps) });
    const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0];
    return { code: r.status, t: await r.text() };
  };
}
const lien = (r) => r.t.match(/http[^"]+\/invitation\/[\w-]+/)[0];
const prof = navigateur(), prof2 = navigateur(), mere = navigateur(), pere = navigateur(), autre = navigateur(), lina = navigateur();
const trouve = async (p) => (await sql('SELECT * FROM eleve_etat WHERE prenom = $1', [p]))[0];
const famille = async (prenom, nav, courriel) => {
  const l = lien(await prof('/eleve', { prenom, niveau: '4E' }));
  assert.equal((await nav(l, { mode: 'nouveau', identifiant: courriel, mdp: MDP, accord: 'oui' })).code, 303);
  return l;
};
let e, pseudo;

test('compte professeur : code exigé', async () => {
  const f = { identifiant: 'prof@exemple.test', mdp: MDP };
  assert.equal((await prof('/installation', { ...f, code: 'faux' })).code, 401);
  assert.equal((await prof('/installation', { ...f, code: process.env.CODE_INSTALLATION })).code, 303);
  assert.equal((await prof2('/installation', { ...f, identifiant: 'prof2@exemple.test', code: process.env.CODE_INSTALLATION })).code, 303);
});
test('parent : pas de compte sans accord, lien à usage unique', async () => {
  const l = lien(await prof('/eleve', { prenom: 'Lina', niveau: '4E' }));
  const f = { mode: 'nouveau', identifiant: 'mere@exemple.test', mdp: MDP };
  assert.equal((await mere(l, f)).code, 400);
  assert.equal((await mere(l, { ...f, mdp: 'court', accord: 'oui' })).code, 400);
  const deux = await Promise.all([mere(l, { ...f, accord: 'oui' }), navigateur()(l, { ...f, identifiant: 'x@exemple.test', accord: 'oui' })]);
  assert.equal(deux.filter((r) => r.code === 303).length, 1, 'deux envois simultanés : un seul passe');
  assert.equal((await mere(l)).code, 410);
  await sql(`UPDATE compte SET identifiant = 'mere@exemple.test' WHERE role = 'parent'`);
  await mere('/connexion', { identifiant: 'mere@exemple.test', mdp: MDP });
  e = await trouve('Lina'); assert.equal(e.actif, true);
});
test('élève : compte créé par le lien du parent', async () => {
  const r = await lina(lien(await mere(`/eleve/${e.id}/inviter-eleve`, {})), { mdp: MDP });
  pseudo = r.t.match(/lina-\d{4}/)[0];
  assert.match((await lina('/')).t, /Bonjour Lina/);
});
test('cloisonnement entre familles, professeurs et rôles', async () => {
  await famille('Sami', autre, 'autre@exemple.test');
  const sami = await trouve('Sami'); e = await trouve('Lina');
  assert.doesNotMatch((await autre('/')).t, /Lina/);
  assert.doesNotMatch((await prof2('/')).t, /Lina|Sami/);
  for (const [nav, url] of [[autre, `/eleve/${e.id}/retirer`], [autre, `/compte/${e.compte_id}/mdp`], [mere, `/eleve/${sami.id}/inviter-eleve`],
    [prof2, `/eleve/${e.id}/depart`], [prof2, `/compte/${e.compte_id}/mdp`], [lina, `/eleve/${e.id}/depart`], [lina, '/eleve'], [mere, '/eleve'],
    [mere, `/eleve/${e.id}/depart`], [prof, `/eleve/${e.id}/redonner`], [prof, `/eleve/${e.id}/retirer`]])
    assert.equal((await nav(url, { prenom: 'X', niveau: '4E' })).code, 404, url);
});
test('formulaire venu d’un autre site refusé, texte échappé', async () => {
  assert.equal((await prof('/eleve', { prenom: 'Y', niveau: '4E' }, { origin: 'https://pirate.test' })).code, 403);
  assert.equal((await prof('/eleve', { prenom: 'Y', niveau: '4E' }, {})).code, 403);
  await prof('/eleve', { prenom: '<script>a', niveau: '4E' });
  assert.doesNotMatch((await prof('/')).t, /<script>/);
});
test('second parent, et fratrie sur un même compte parent', async () => {
  const l = lien(await prof(`/eleve/${e.id}/inviter-parent`, {}));
  assert.equal((await pere(l, { mode: 'nouveau', identifiant: 'pere@exemple.test', mdp: MDP, accord: 'oui' })).code, 303);
  const l2 = lien(await prof('/eleve', { prenom: 'Noé', niveau: '3E' }));
  assert.equal((await mere(l2, { mode: 'existant', identifiant: 'mere@exemple.test', mdp: 'mauvais', accord: 'oui' })).code, 401);
  assert.equal((await mere(l2, { mode: 'existant', identifiant: 'mere@exemple.test', mdp: MDP, accord: 'oui' })).code, 303);
  assert.match((await mere('/')).t, /Lina[\s\S]*Noé/);
});
test('accord retiré par un seul parent : accès coupé, réversible par lui seul', async () => {
  await pere(`/eleve/${e.id}/retirer`, {});
  assert.equal((await lina('/')).code, 303);
  assert.equal((await lina('/connexion', { identifiant: pseudo, mdp: MDP })).code, 403);
  await mere(`/eleve/${e.id}/redonner`, {});
  assert.equal((await trouve('Lina')).actif, false);
  await pere(`/eleve/${e.id}/redonner`, {});
  assert.equal((await lina('/connexion', { identifiant: pseudo, mdp: MDP })).code, 303);
});
test('nouveau mot de passe : les sessions ouvertes tombent', async () => {
  const neuf = 'un autre mot de passe';
  await navigateur()(lien(await mere(`/compte/${e.compte_id}/mdp`, {})), { mdp: neuf });
  assert.equal((await lina('/')).code, 303);
  assert.equal((await lina('/connexion', { identifiant: pseudo, mdp: MDP })).code, 401);
  assert.equal((await lina('/connexion', { identifiant: pseudo, mdp: neuf })).code, 303);
});
test('effacement : rien à 29 jours, tout à 31 jours', async () => {
  await prof(`/eleve/${e.id}/depart`, {});
  const recule = (j) => sql(`UPDATE eleve SET depart_le = now() - make_interval(days => $1) WHERE id = $2`, [j, e.id]);
  await recule(29); await purger(); assert.ok(await trouve('Lina'));
  await recule(31); await purger();
  assert.equal(await trouve('Lina'), undefined);
  const restants = (await sql('SELECT identifiant FROM compte')).map((c) => c.identifiant);
  assert.ok(!restants.includes(pseudo) && !restants.includes('pere@exemple.test'), 'élève et père effacés');
  assert.ok(restants.includes('mere@exemple.test'), 'la mère reste pour Noé');
});
test('sans accord parental, fiche effacée après 30 jours', async () => {
  await prof('/eleve', { prenom: 'Oubli', niveau: '4E' });
  await sql(`UPDATE eleve SET cree_le = now() - interval '31 days' WHERE prenom = 'Oubli'`);
  await purger(); assert.equal(await trouve('Oubli'), undefined);
});
test('dix essais, puis blocage', async () => {
  const n = navigateur(); let r;
  for (let i = 0; i < 11; i++) r = await n('/connexion', { identifiant: 'autre@exemple.test', mdp: 'non' });
  assert.equal(r.code, 429);
});
