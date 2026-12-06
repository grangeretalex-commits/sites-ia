-- Boutique en pièces uniques (seconde main, dépôt-vente) : état et marque de chaque article.
-- ventes.reserve = 1 : le stock des articles est réservé pendant le paiement (rendu si le paiement est abandonné).
ALTER TABLE articles ADD COLUMN etat TEXT NOT NULL DEFAULT '';
ALTER TABLE articles ADD COLUMN marque TEXT NOT NULL DEFAULT '';
ALTER TABLE ventes ADD COLUMN reserve INTEGER NOT NULL DEFAULT 0;
