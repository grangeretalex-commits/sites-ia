-- Messages envoyés par les visiteurs depuis le formulaire de contact des sites clients.
CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  recu_le TEXT NOT NULL DEFAULT (datetime('now')),
  site TEXT NOT NULL,
  nom TEXT NOT NULL,
  telephone TEXT NOT NULL,
  email TEXT,
  message TEXT NOT NULL,
  envoi TEXT NOT NULL DEFAULT 'non_envoye' -- envoye, non_envoye (pas de service d'e-mail), echec
);
CREATE INDEX messages_site ON messages (site, id);
