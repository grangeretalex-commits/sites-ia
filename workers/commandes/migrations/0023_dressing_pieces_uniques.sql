-- Le Dressing d'Estelle vend des pièces uniques (demande d'Alex, 6 déc. 2026) : retour au mode « unique ».
INSERT INTO reglages (site, cle, valeur) VALUES ('le-dressing-d-estelle-arlon', 'boutique_mode', 'unique')
  ON CONFLICT (site, cle) DO UPDATE SET valeur = excluded.valeur, modifie_le = datetime('now');
