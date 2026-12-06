-- Modifications du site demandées par écrit par l'artisan, préparées par Claude, publiées après son accord.
CREATE TABLE modifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  site TEXT NOT NULL,
  demande TEXT NOT NULL,
  statut TEXT NOT NULL DEFAULT 'en_attente', -- en_attente, prete, a_publier, publiee, annulee, refusee, echec
  explication TEXT,       -- réponse de Claude à l'artisan
  apercu TEXT,            -- adresse de l'aperçu
  proposition TEXT,       -- fiche du site modifiée (JSON), publiée si l'artisan accepte
  cree_le TEXT NOT NULL DEFAULT (datetime('now')),
  traite_le TEXT
);
CREATE INDEX modifications_site ON modifications (site, id);
CREATE INDEX modifications_statut ON modifications (statut);
