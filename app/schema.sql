-- Données minimales : ni date de naissance, ni téléphone, ni photo, ni nom de famille d'élève.
CREATE TABLE IF NOT EXISTS compte (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role text NOT NULL CHECK (role IN ('professeur', 'parent', 'eleve')),
  identifiant text NOT NULL UNIQUE,      -- courriel (adultes) ou pseudonyme (élève)
  mdp text NOT NULL,
  totp_secret text,                      -- double authentification (professeur)
  totp_actif boolean NOT NULL DEFAULT false,
  totp_pas bigint NOT NULL DEFAULT 0,    -- dernier code utilisé : un code ne sert qu'une fois
  cree_le timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS eleve (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  professeur_id uuid NOT NULL REFERENCES compte,
  compte_id uuid UNIQUE REFERENCES compte ON DELETE SET NULL,
  prenom text NOT NULL,
  niveau text NOT NULL CHECK (niveau IN ('4E', '3E')),
  cree_le timestamptz NOT NULL DEFAULT now(),
  accord_le timestamptz,                 -- accord de l'élève lui-même
  depart_le timestamptz                  -- posé par le professeur
);
CREATE TABLE IF NOT EXISTS parent_eleve (
  parent_id uuid NOT NULL REFERENCES compte ON DELETE CASCADE,
  eleve_id uuid NOT NULL REFERENCES eleve ON DELETE CASCADE,
  accord_le timestamptz NOT NULL DEFAULT now(),
  version_texte text NOT NULL,           -- version de l'information lue par le parent
  retire_le timestamptz,
  PRIMARY KEY (parent_id, eleve_id)
);
-- Les jetons ne sont jamais stockés en clair.
CREATE TABLE IF NOT EXISTS invitation (
  hash text PRIMARY KEY,
  type text NOT NULL CHECK (type IN ('parent', 'eleve', 'mdp')),
  eleve_id uuid REFERENCES eleve ON DELETE CASCADE,
  compte_id uuid REFERENCES compte ON DELETE CASCADE,
  expire_le timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS session (
  hash text PRIMARY KEY,
  compte_id uuid NOT NULL REFERENCES compte ON DELETE CASCADE,
  attend_code boolean NOT NULL,          -- mot de passe accepté, code pas encore donné
  expire_le timestamptz NOT NULL
);
-- Ordinateurs où le professeur a demandé à ne plus taper le code pendant 30 jours.
CREATE TABLE IF NOT EXISTS appareil (
  hash text PRIMARY KEY,
  compte_id uuid NOT NULL REFERENCES compte ON DELETE CASCADE,
  expire_le timestamptz NOT NULL
);
-- Règle unique : un élève est actif s'il n'est pas parti, si au moins un parent
-- a donné son accord, et si aucun ne l'a retiré.
CREATE OR REPLACE VIEW eleve_etat AS
SELECT e.*, p.nb_accords,
  (e.depart_le IS NULL AND p.nb_accords > 0 AND p.retrait IS NULL) AS actif,
  p.retrait AS retire_le,
  CASE WHEN e.depart_le IS NULL AND p.retrait IS NULL AND p.nb_accords = 0
       THEN e.cree_le ELSE LEAST(e.depart_le, p.retrait) END AS decompte_le
FROM eleve e CROSS JOIN LATERAL (
  SELECT count(*)::int AS nb_accords, min(retire_le) AS retrait
  FROM parent_eleve WHERE eleve_id = e.id) p;

-- ---------- « Mon prof » ----------
-- Seul le professeur écrit. L'élève ne fait que changer l'état d'une tâche.
-- Retirer n'efface pas : l'élève ne voit plus, le professeur et les parents voient toujours.
CREATE TABLE IF NOT EXISTS message (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  eleve_id uuid NOT NULL REFERENCES eleve ON DELETE CASCADE,
  texte text NOT NULL,
  cree_le timestamptz NOT NULL DEFAULT now(),
  retire_le timestamptz
);
CREATE TABLE IF NOT EXISTS tache (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  eleve_id uuid NOT NULL REFERENCES eleve ON DELETE CASCADE,
  texte text NOT NULL,
  notion text,                           -- identifiant du référentiel
  echeance date,
  etat text NOT NULL DEFAULT 'a_faire' CHECK (etat IN ('a_faire', 'fait', 'bloque')),
  repondu_le timestamptz,
  cree_le timestamptz NOT NULL DEFAULT now(),
  retire_le timestamptz
);
CREATE INDEX IF NOT EXISTS message_eleve ON message (eleve_id);
CREATE INDEX IF NOT EXISTS tache_eleve ON tache (eleve_id);
