-- Jours de fermeture (congés, jours fériés) : plus aucun rendez-vous ces jours-là, et bandeau automatique sur le site.
CREATE TABLE fermetures (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  site TEXT NOT NULL,
  du TEXT NOT NULL,          -- AAAA-MM-JJ
  au TEXT NOT NULL,          -- AAAA-MM-JJ (inclus)
  motif TEXT,
  cree_le TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX fermetures_site ON fermetures (site, au);
