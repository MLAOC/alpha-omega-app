import { randomBytes, randomInt, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
const derive = promisify(scrypt);
const COUT = { N: 2 ** 17, r: 8, p: 1, maxmem: 2 ** 28 };

export const empreinte = (t) => createHash('sha256').update(t).digest('hex');
export const jeton = () => randomBytes(32).toString('base64url');
export const egal = (a, b) => timingSafeEqual(Buffer.from(empreinte(a)), Buffer.from(empreinte(b)));

// Un calcul à la fois : chacun occupe 128 Mo, la petite machine en a 512.
let file = Promise.resolve();
const calcule = (mdp, sel) => {
  const r = file.then(() => derive(mdp, sel, 32, COUT));
  file = r.catch(() => {});
  return r;
};
export async function hacher(mdp) {
  const sel = randomBytes(16);
  return `${sel.toString('hex')}:${(await calcule(mdp, sel)).toString('hex')}`;
}
export async function verifier(mdp, stocke) {
  // Sans compte, on calcule quand même : le temps de réponse ne révèle rien.
  const [sel, h] = (stocke || `${'0'.repeat(32)}:${'0'.repeat(64)}`).split(':');
  const ok = timingSafeEqual(await calcule(mdp, Buffer.from(sel, 'hex')), Buffer.from(h, 'hex'));
  return ok && Boolean(stocke);
}
export function pseudo(prenom) {
  const base = prenom.normalize('NFD').replace(/[^a-zA-Z]/g, '').toLowerCase().slice(0, 12) || 'eleve';
  return `${base}-${randomInt(1000, 10000)}`;
}

// 10 essais par quart d'heure et par identifiant, en mémoire seulement.
const essais = new Map();
export function essaiPermis(cle) {
  const t = Date.now(), k = empreinte(cle);
  if (essais.size > 5000) for (const [c, v] of essais) if (v.fin < t) essais.delete(c);
  let v = essais.get(k);
  if (!v || v.fin < t) essais.set(k, (v = { n: 0, fin: t + 15 * 60e3 }));
  return ++v.n <= 10;
}
export const essaiReussi = (cle) => essais.delete(empreinte(cle));
