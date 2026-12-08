// Lancer avec DATABASE_URL vers une base VIDE et jetable.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
process.env.PORT = '3111';
process.env.CODE_INSTALLATION = 'code-de-test-assez-long';
const { serveur } = await import('../serveur.js');
const { sql, pool, purger } = await import('../base.js');
const { codeTotp, pasTotp } = await import('../securite.js');
after(() => { serveur.close(); serveur.closeAllConnections(); return pool.end(); });
const B = 'http://localhost:3111', MDP = 'quatre mots de test';

function navigateur() {
  const pot = new Map();
  return async (chemin, corps, entetes = { origin: B }) => {
    const r = await fetch(chemin.startsWith('http') ? chemin : B + chemin, { redirect: 'manual',
      method: corps ? 'POST' : 'GET', headers: { cookie: [...pot].map((c) => c.join('=')).join('; '), ...(corps && entetes) }, body: corps && new URLSearchParams(corps) });
    for (const c of r.headers.getSetCookie()) pot.set(...c.split(';')[0].split('='));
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
test('double authentification : rien sans le code, un code ne sert qu’une fois', async () => {
  // Valeur de référence publiée dans la RFC 6238 (T = 59 s).
  assert.equal(codeTotp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 1), '287082');
  assert.equal((await prof('/')).code, 303);
  await prof('/eleve', { prenom: 'Intrus', niveau: '4E' });
  assert.equal((await sql('SELECT * FROM eleve')).length, 0, 'mot de passe seul : aucune action possible');
  const code = async (nav, ident) => {
    assert.match((await nav('/code')).t, /class="qr"/);
    const [c] = await sql('SELECT totp_secret FROM compte WHERE identifiant = $1', [ident]);
    return codeTotp(c.totp_secret, pasTotp());
  };
  const c1 = await code(prof, 'prof@exemple.test');
  assert.equal((await prof('/code', { code: c1 === '000000' ? '111111' : '000000' })).code, 401);
  assert.equal((await prof('/code', { code: c1, retenir: 'oui' })).code, 303);
  await prof('/deconnexion', {});
  assert.equal((await prof('/')).code, 303);
  assert.equal((await prof('/connexion', { identifiant: 'prof@exemple.test', mdp: 'mauvais mot de passe' })).code, 401, 'ordinateur connu : mot de passe toujours exigé');
  await prof('/connexion', { identifiant: 'prof@exemple.test', mdp: MDP });
  assert.equal((await prof('/')).code, 200);
  assert.equal((await prof2('/code', { code: await code(prof2, 'prof2@exemple.test') })).code, 303);
  const voleur = navigateur();
  await voleur('/connexion', { identifiant: 'prof@exemple.test', mdp: MDP });
  assert.doesNotMatch((await voleur('/code')).t, /class="qr"/, 'la clé n’est plus jamais montrée');
  assert.equal((await voleur('/code', { code: c1 })).code, 401);
  assert.equal((await voleur('/')).code, 303);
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
  const l = lien(await mere(`/eleve/${e.id}/inviter-eleve`, {}));
  assert.equal((await lina(l, { mdp: MDP })).code, 400, 'sans l’accord de l’élève, pas de compte');
  const r = await lina(l, { mdp: MDP, accord: 'oui' });
  pseudo = r.t.match(/lina-\d{4}/)[0];
  assert.match((await lina('/')).t, /<h1>Mon prof/);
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
test('Mon prof : le professeur écrit, l’élève répond par bouton, le parent lit', async () => {
  const u = `/eleve/${e.id}`;
  await prof(`${u}/message`, { message: 'Relis <b>la règle' });
  await prof(`${u}/tache`, { tache: 'Exercice 3', notion: '4E-CALCLIT-SD', echeance: '2026-12-15' });
  assert.equal((await prof(`${u}/tache`, { tache: 'X', notion: '4E-INVENTE-X' })).code, 400);
  assert.equal((await prof(`${u}/tache`, { tache: 'X', echeance: '2026-02-31' })).code, 400);
  const [t] = await sql('SELECT * FROM tache'), [m] = await sql('SELECT * FROM message');
  for (const nav of [lina, mere, pere, prof]) {
    const r = (await nav(nav === lina ? '/' : u)).t;
    assert.match(r, /Exercice 3/); assert.match(r, /15 décembre 2026/); assert.match(r, /Développer/); assert.doesNotMatch(r, /<b>la/);
  }
  assert.equal((await lina(`/tache/${t.id}`, { etat: 'bloque' })).code, 303);
  assert.match((await prof('/')).t, /Bloque sur 1 tâche</);
  assert.equal((await lina(`/tache/${t.id}`, { etat: 'valide' })).code, 404);
  const samiId = (await trouve('Sami')).id;
  for (const [nav, url] of [[mere, `/tache/${t.id}`], [prof, `/tache/${t.id}`], [mere, `${u}/message`], [lina, `${u}/message`], [lina, `${u}/tache`],
    [autre, `${u}/tache`], [prof2, `${u}/message`], [mere, `${u}/message/${m.id}/retirer`], [lina, `${u}/tache/${t.id}/retirer`]])
    assert.equal((await nav(url, { etat: 'fait', message: 'x', tache: 'x' })).code, 404, url);
  for (const nav of [autre, prof2]) assert.equal((await nav(u)).code, 404);
  await prof(`/eleve/${samiId}/message/${m.id}/retirer`, {});
  assert.match((await lina('/')).t, /la règle/, 'retrait par une autre fiche : sans effet');
  // Un autre élève ne peut pas répondre à la place de Lina.
  const sami = navigateur();
  await sami(lien(await autre(`/eleve/${samiId}/inviter-eleve`, {})), { mdp: MDP, accord: 'oui' });
  assert.equal((await sami(`/tache/${t.id}`, { etat: 'fait' })).code, 404);
  assert.doesNotMatch((await sami('/')).t, /Exercice 3/);
});
test('un message retiré disparaît pour l’élève, pas pour les parents', async () => {
  const [m] = await sql('SELECT * FROM message');
  await prof(`/eleve/${e.id}/message/${m.id}/retirer`, {});
  assert.doesNotMatch((await lina('/')).t, /la règle/);
  assert.match((await mere(`/eleve/${e.id}`)).t, /la règle[\s\S]*Retiré/);
});
test('31 août : l’année écoulée s’efface, pas avant, et les comptes restent', async () => {
  const n = async () => (await sql('SELECT (SELECT count(*)::int FROM message) + (SELECT count(*)::int FROM tache) AS n'))[0].n;
  await sql(`UPDATE message SET cree_le = '2026-12-08'`); await sql(`UPDATE tache SET cree_le = '2027-08-30 21:59Z'`);
  await purger(new Date('2027-08-30T21:59:59Z')); assert.equal(await n(), 2, '30 août, 23 h 59 à Paris');
  await purger(new Date('2027-08-30T22:00:01Z')); assert.equal(await n(), 0, '31 août, minuit à Paris');
  assert.ok(await trouve('Lina'));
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
