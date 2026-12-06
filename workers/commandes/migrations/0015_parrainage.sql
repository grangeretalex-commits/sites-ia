-- Parrainage : code du parrain utilisé par le filleul, et récompense accordée (1 = avoir Stripe, 2 = à la main).
ALTER TABLE commandes ADD COLUMN parrain TEXT;
ALTER TABLE commandes ADD COLUMN parrain_recompense INTEGER NOT NULL DEFAULT 0;
