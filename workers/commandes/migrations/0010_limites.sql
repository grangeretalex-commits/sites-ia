-- Compteurs anti-abus : tentatives de connexion, envois de formulaires, commandes (par adresse IP ou par jour).
CREATE TABLE limites (
  cle TEXT PRIMARY KEY,
  nb INTEGER NOT NULL,
  debut TEXT NOT NULL
);
