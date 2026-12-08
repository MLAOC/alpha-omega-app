import { createHmac, randomBytes, randomInt, scrypt, timingSafeEqual, createHash } from 'node:crypto';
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
// Codes à six chiffres (RFC 6238), compatibles avec toutes les applis de codes.
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const secretTotp = () => [...randomBytes(32)].map((o) => B32[o & 31]).join('');
export function codeTotp(secret, pas) {
  const bits = [...secret].map((c) => B32.indexOf(c).toString(2).padStart(5, '0')).join('');
  const compteur = Buffer.alloc(8);
  compteur.writeBigUInt64BE(BigInt(pas));
  const h = createHmac('sha1', Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)))).update(compteur).digest();
  return String((h.readUInt32BE(h[19] & 15) & 0x7fffffff) % 1e6).padStart(6, '0');
}
export const pasTotp = () => Math.floor(Date.now() / 30e3);
// Renvoie le pas correspondant au code (30 s de tolérance de chaque côté), ou undefined.
export const trouverPas = (secret, code) => [0, -1, 1].map((d) => pasTotp() + d).find((p) => egal(code, codeTotp(secret, p)));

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
