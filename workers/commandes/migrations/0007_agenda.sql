-- Agenda en ligne : l'artisan fixe ses plages d'ouverture, les visiteurs réservent un créneau libre.
CREATE TABLE agendas (
  site TEXT PRIMARY KEY,
  actif INTEGER NOT NULL DEFAULT 1,
  duree INTEGER NOT NULL DEFAULT 60,      -- minutes par créneau
  plages TEXT NOT NULL DEFAULT '{}',      -- {"1": "09:00-12:00, 14:00-18:00", ...} (1 = lundi … 7 = dimanche)
  delai INTEGER NOT NULL DEFAULT 1,       -- jours avant le premier créneau réservable
  horizon INTEGER NOT NULL DEFAULT 21,    -- jours réservables à l'avance
  modifie_le TEXT NOT NULL DEFAULT (datetime('now'))
);
ALTER TABLE rendez_vous ADD COLUMN heure TEXT; -- "HH:MM" quand le visiteur a choisi un créneau précis
