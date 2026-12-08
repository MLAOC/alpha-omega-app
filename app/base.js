import { readFileSync } from 'node:fs';
import pg from 'pg';
import { config } from './config.js';

export const pool = new pg.Pool({ connectionString: config.base, max: 8 });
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
export const purger = () => transaction(async (q) => {
  const partis = await q(`DELETE FROM eleve WHERE id IN (
    SELECT id FROM eleve_etat WHERE decompte_le < now() - make_interval(days => $1)) RETURNING compte_id`,
    [config.joursEffacement]);
  await q(`DELETE FROM compte WHERE id = ANY($1)`, [partis.map((p) => p.compte_id).filter(Boolean)]);
  await q(`DELETE FROM compte c WHERE role = 'parent'
    AND NOT EXISTS (SELECT 1 FROM parent_eleve WHERE parent_id = c.id)`);
  await q('DELETE FROM invitation WHERE expire_le < now()');
  await q('DELETE FROM session WHERE expire_le < now()');
  return partis.length;
});
