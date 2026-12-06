-- Paiement Stripe : lien de paiement envoyé au client, puis client et abonnement Stripe une fois payé.
ALTER TABLE commandes ADD COLUMN lien_paiement TEXT;
ALTER TABLE commandes ADD COLUMN stripe_client TEXT;
ALTER TABLE commandes ADD COLUMN stripe_abonnement TEXT;
CREATE INDEX commandes_abonnement ON commandes (stripe_abonnement);
