-- Grille de tarifs gérée par l'artisan depuis son espace, affichée sur son site.
CREATE TABLE tarifs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  site TEXT NOT NULL,
  categorie TEXT,            -- regroupement facultatif (« Dépannage », « Installation »…)
  intitule TEXT NOT NULL,
  prix TEXT NOT NULL,        -- texte libre : « 89 € », « à partir de 120 € », « sur devis »
  detail TEXT,
  ordre INTEGER NOT NULL DEFAULT 0,
  ajoute_le TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX tarifs_site ON tarifs (site, ordre, id);
