-- Boutique en ligne (formule Boutique) : catalogue géré par le commerçant, commandes payées sur son propre
-- compte Stripe (Stripe Connect, paiement direct), codes promo et retours.
CREATE TABLE articles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  site TEXT NOT NULL,
  nom TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  categorie TEXT NOT NULL DEFAULT '',
  prix INTEGER NOT NULL,              -- en centimes, TTC
  prix_barre INTEGER,                 -- ancien prix affiché barré (soldes), en centimes
  actif INTEGER NOT NULL DEFAULT 1,   -- 0 : masqué du site
  ordre INTEGER NOT NULL DEFAULT 0,
  cree_le TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX articles_site ON articles (site, actif, ordre, id);

-- Une ligne par taille × couleur, avec son stock.
CREATE TABLE declinaisons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  site TEXT NOT NULL,
  article INTEGER NOT NULL,
  taille TEXT NOT NULL DEFAULT '',
  couleur TEXT NOT NULL DEFAULT '',
  stock INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX declinaisons_article ON declinaisons (article);

CREATE TABLE photos_articles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  site TEXT NOT NULL,
  article INTEGER NOT NULL,
  type TEXT NOT NULL,
  donnees BLOB NOT NULL,
  ordre INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX photos_articles_article ON photos_articles (article, ordre, id);

CREATE TABLE ventes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  site TEXT NOT NULL,
  cle TEXT NOT NULL,                  -- jeton du lien de suivi donné au client
  statut TEXT NOT NULL DEFAULT 'en_attente', -- en_attente, payee, preparee, expediee, livree, annulee, remboursee
  nom TEXT NOT NULL,
  email TEXT NOT NULL,
  telephone TEXT NOT NULL DEFAULT '',
  adresse TEXT NOT NULL DEFAULT '',
  code_postal TEXT NOT NULL DEFAULT '',
  ville TEXT NOT NULL DEFAULT '',
  pays TEXT NOT NULL DEFAULT 'FR',
  livraison TEXT NOT NULL,            -- identifiant du mode de livraison
  livraison_libelle TEXT NOT NULL DEFAULT '',
  frais_livraison INTEGER NOT NULL DEFAULT 0,
  sous_total INTEGER NOT NULL,
  remise INTEGER NOT NULL DEFAULT 0,
  code_promo TEXT,
  total INTEGER NOT NULL,
  stripe_session TEXT,
  stripe_paiement TEXT,
  suivi TEXT,                         -- numéro ou lien de suivi du colis
  note TEXT,
  cree_le TEXT NOT NULL DEFAULT (datetime('now')),
  payee_le TEXT
);
CREATE INDEX ventes_site ON ventes (site, id);
CREATE INDEX ventes_session ON ventes (stripe_session);

CREATE TABLE lignes_ventes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vente INTEGER NOT NULL,
  article INTEGER,
  declinaison INTEGER,
  nom TEXT NOT NULL,
  taille TEXT NOT NULL DEFAULT '',
  couleur TEXT NOT NULL DEFAULT '',
  prix INTEGER NOT NULL,
  quantite INTEGER NOT NULL
);
CREATE INDEX lignes_ventes_vente ON lignes_ventes (vente);

CREATE TABLE codes_promo (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  site TEXT NOT NULL,
  code TEXT NOT NULL,
  type TEXT NOT NULL,                 -- pourcent ou montant
  valeur INTEGER NOT NULL,            -- pourcentage, ou centimes
  minimum INTEGER NOT NULL DEFAULT 0, -- montant d'achat minimum, en centimes
  fin TEXT,                           -- date de fin incluse (AAAA-MM-JJ)
  max_utilisations INTEGER,
  utilisations INTEGER NOT NULL DEFAULT 0,
  actif INTEGER NOT NULL DEFAULT 1,
  UNIQUE (site, code)
);

CREATE TABLE retours (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  site TEXT NOT NULL,
  vente INTEGER NOT NULL,
  articles TEXT NOT NULL,             -- articles renvoyés, décrits par le client
  motif TEXT NOT NULL DEFAULT '',
  statut TEXT NOT NULL DEFAULT 'demande', -- demande, accepte, recu, rembourse, refuse
  montant_rembourse INTEGER,
  cree_le TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX retours_site ON retours (site, id);
