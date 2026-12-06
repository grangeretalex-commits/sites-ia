-- Commandes reçues par le questionnaire en ligne.
CREATE TABLE IF NOT EXISTS commandes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  recue_le TEXT NOT NULL DEFAULT (datetime('now')),
  formule TEXT NOT NULL,
  nom_entreprise TEXT NOT NULL,
  email TEXT NOT NULL,
  telephone TEXT NOT NULL,
  statut TEXT NOT NULL DEFAULT 'nouvelle',
  questionnaire TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_commandes_statut ON commandes (statut);
