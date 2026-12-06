-- Réglages de chaque site, modifiables par l'artisan (lien de la fiche Google, etc.).
CREATE TABLE IF NOT EXISTS reglages (
  site TEXT NOT NULL,
  cle TEXT NOT NULL,
  valeur TEXT NOT NULL,
  modifie_le TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (site, cle)
);
