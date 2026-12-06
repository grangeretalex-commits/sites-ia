-- Demandes de devis : prestation choisie, suivi par l'artisan et photos jointes par le visiteur.
ALTER TABLE messages ADD COLUMN prestation TEXT;
ALTER TABLE messages ADD COLUMN statut TEXT NOT NULL DEFAULT 'nouveau'; -- nouveau, devis_envoye, accepte, refuse, traite
CREATE TABLE IF NOT EXISTS pieces_jointes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  message_id INTEGER NOT NULL,
  site TEXT NOT NULL,
  type TEXT NOT NULL,
  donnees BLOB NOT NULL
);
CREATE INDEX IF NOT EXISTS pieces_jointes_message ON pieces_jointes (message_id);
