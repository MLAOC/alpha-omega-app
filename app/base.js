import { existsSync, readFileSync } from 'node:fs';
import pg from 'pg';
import { config } from './config.js';

// Avec un certificat fourni, la connexion est chiffrée ET le serveur vérifié.
// `sslmode` est retiré de l'adresse : sinon, pg ignore l'option `ssl`.
const adresse = new URL(config.base || 'postgres://base-non-configuree');
const ssl = existsSync(config.certificatBase) ? { ca: readFileSync(config.certificatBase, 'utf8') } : undefined;
if (ssl) adresse.searchParams.delete('sslmode');
export const pool = new pg.Pool({ connectionString: adresse.href, max: 8, ...(ssl && { ssl }) });
pool.on('error', (e) => console.error('base:', e.message));
export const sql = async (texte, valeurs) => (await pool.query(texte, valeurs)).rows;

export async function transaction(f) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const r = await f(async (t, v) => (await c.query(t, v)).rows);
    await c.query('COMMIT');
    return r;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally { c.release(); }
}
export const preparer = () => pool.query(readFileSync(new URL('schema.sql', import.meta.url), 'utf8'));

// Effacement automatique : départ, accord retiré, ou accord jamais donné.
// Chaque 31 août (heure de Paris) : messages et tâches de l'année scolaire écoulée.
export const purger = (date = new Date()) => transaction(async (q) => {
  for (const table of ['message', 'tache']) await q(`DELETE FROM ${table} WHERE cree_le < (
    SELECT max(make_timestamptz(a, 8, 31, 0, 0, 0, 'Europe/Paris'))
    FROM (SELECT extract(year FROM $1::timestamptz AT TIME ZONE 'Europe/Paris')::int - n AS a FROM generate_series(0, 1) n) x
    WHERE make_timestamptz(a, 8, 31, 0, 0, 0, 'Europe/Paris') <= $1)`, [date]);
  const partis = await q(`DELETE FROM eleve WHERE id IN (
    SELECT id FROM eleve_etat WHERE decompte_le < now() - make_interval(days => $1)) RETURNING compte_id`,
    [config.joursEffacement]);
  await q(`DELETE FROM compte WHERE id = ANY($1)`, [partis.map((p) => p.compte_id).filter(Boolean)]);
  await q(`DELETE FROM compte c WHERE role = 'parent'
    AND NOT EXISTS (SELECT 1 FROM parent_eleve WHERE parent_id = c.id)`);
  await q('DELETE FROM invitation WHERE expire_le < now()');
  await q('DELETE FROM session WHERE expire_le < now()');
  await q('DELETE FROM appareil WHERE expire_le < now()');
  return partis.length;
});
