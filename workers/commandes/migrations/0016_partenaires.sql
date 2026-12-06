-- Revendeurs : candidatures, code partenaire une fois validés, et commandes venues par leur lien.
CREATE TABLE IF NOT EXISTS partenaires (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nom TEXT NOT NULL,
  societe TEXT NOT NULL,
  email TEXT NOT NULL,
  telephone TEXT NOT NULL,
  activite TEXT,
  message TEXT,
  statut TEXT NOT NULL DEFAULT 'en_attente', -- en_attente, actif, refuse
  code TEXT UNIQUE,
  cree_le TEXT NOT NULL DEFAULT (datetime('now'))
);
ALTER TABLE commandes ADD COLUMN partenaire TEXT;
