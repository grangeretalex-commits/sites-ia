-- Dépense de l'API Claude : chaque appel (génération de site, modification, assistant) avec ses jetons et son coût estimé.
CREATE TABLE depenses_ia (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quand TEXT NOT NULL DEFAULT (datetime('now')),
  source TEXT NOT NULL,          -- generation | modification | assistant
  site TEXT,
  modele TEXT NOT NULL,
  entree INTEGER NOT NULL DEFAULT 0,
  sortie INTEGER NOT NULL DEFAULT 0,
  cout INTEGER NOT NULL DEFAULT 0 -- en millionièmes de dollar
);
CREATE INDEX depenses_ia_quand ON depenses_ia (quand);
