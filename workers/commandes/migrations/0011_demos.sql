-- Démos personnalisées pour des prospects : rangées à part des vraies commandes.
ALTER TABLE commandes ADD COLUMN demo INTEGER NOT NULL DEFAULT 0;
