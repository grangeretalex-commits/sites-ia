-- Visites et clics sur le numéro, par site et par jour (sans cookie ni donnée personnelle).
CREATE TABLE IF NOT EXISTS stats (
  site TEXT NOT NULL,
  jour TEXT NOT NULL,
  vues INTEGER NOT NULL DEFAULT 0,
  appels INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (site, jour)
);
