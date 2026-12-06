-- Génération automatique : adresse du site mis en ligne pour chaque commande.
ALTER TABLE commandes ADD COLUMN site TEXT;
-- La commande de test passée pendant la mise en place ne doit pas être générée.
UPDATE commandes SET statut = 'annulee' WHERE id = 1 AND nom_entreprise LIKE 'TEST Claude%';
