-- Photos de réalisations envoyées par l'artisan depuis son espace (réduites dans le navigateur avant l'envoi).
CREATE TABLE photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  site TEXT NOT NULL,
  type TEXT NOT NULL,
  donnees BLOB NOT NULL,
  legende TEXT NOT NULL DEFAULT '',
  ajoute_le TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX photos_site ON photos (site, id);
