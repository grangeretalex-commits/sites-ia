-- Contenu dynamique des sites clients, modifiable par chaque artisan depuis son espace (/espace/<site>).

-- Accès de l'artisan à son espace : mot de passe haché (PBKDF2-SHA256), créé par l'administrateur.
CREATE TABLE espaces (
  site TEXT PRIMARY KEY,
  hash TEXT NOT NULL,
  sel TEXT NOT NULL,
  cree_le TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Actualités publiées par l'artisan (nouveau service, chantier terminé, promotion…).
CREATE TABLE actualites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  site TEXT NOT NULL,
  titre TEXT NOT NULL,
  texte TEXT NOT NULL,
  publie_le TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX actualites_site ON actualites (site, id);

-- Avis laissés par les visiteurs : publiés seulement après accord de l'artisan.
CREATE TABLE avis (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  site TEXT NOT NULL,
  auteur TEXT NOT NULL,
  note INTEGER NOT NULL CHECK (note BETWEEN 1 AND 5),
  texte TEXT NOT NULL,
  statut TEXT NOT NULL DEFAULT 'en_attente', -- en_attente, publie, refuse
  recu_le TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX avis_site ON avis (site, statut, id);

-- Demandes de rendez-vous envoyées depuis les sites.
CREATE TABLE rendez_vous (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  site TEXT NOT NULL,
  nom TEXT NOT NULL,
  telephone TEXT NOT NULL,
  email TEXT,
  date_souhaitee TEXT NOT NULL,
  moment TEXT NOT NULL,
  prestation TEXT,
  message TEXT,
  statut TEXT NOT NULL DEFAULT 'a_traiter', -- a_traiter, confirme, refuse, fait
  recu_le TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX rendez_vous_site ON rendez_vous (site, id);

-- Bandeau d'information en haut du site (congés, fermeture exceptionnelle, promotion).
CREATE TABLE annonces (
  site TEXT PRIMARY KEY,
  texte TEXT NOT NULL,
  modifie_le TEXT NOT NULL DEFAULT (datetime('now'))
);
