# sites-ia

Chaîne de génération de sites vitrines par IA : questionnaire client → textes rédigés par Claude → relecture → site statique prêt à mettre en ligne.

## Démarrage rapide

```bash
npm install
npm run demo          # construit le site d'exemple dans dist/plomberie-dupont-villeurbanne/
```

## Créer le site d'un client

1. Remplir un questionnaire sur le modèle de `examples/plombier-dupont.questionnaire.json`.
2. Générer les textes avec Claude :
   ```bash
   ant auth login        # ou définir la variable ANTHROPIC_API_KEY
   node scripts/generer.mjs chemin/vers/questionnaire.json
   ```
   Le contenu est écrit dans `sites/<slug>.site.json`.
3. **Relire et corriger** ce fichier (étape humaine obligatoire).
4. Construire le site :
   ```bash
   FORM_ENDPOINT=https://formulaires.<compte>.workers.dev/contact node scripts/construire.mjs sites/<slug>.site.json
   ```
   Le site est dans `dist/<slug>/`, prêt pour Cloudflare Pages.

## Contenu du dépôt

| Dossier | Rôle |
| --- | --- |
| `scripts/schema.mjs` | Structure d'un site (faits du client + textes de l'IA), validée à chaque étape |
| `scripts/generer.mjs` | Appel à Claude (claude-opus-5-5, réponse JSON imposée) |
| `scripts/construire.mjs` | Construction Astro du site |
| `templates/artisan/` | Modèle de site pour les artisans : accueil, services, à propos, avis, FAQ, contact, mentions légales, données structurées pour Google et les assistants IA |
| `workers/formulaires/` | Service Cloudflare qui reçoit les formulaires de tous les sites et les envoie par e-mail au client |
| `examples/` | Exemple fictif (questionnaire et contenu généré) |

## Garde-fous

- L'IA n'écrit que les textes. Téléphone, adresse, SIRET, horaires et avis viennent du questionnaire, jamais de l'IA.
- Le prompt interdit d'inventer chiffres, certifications, prix ou avis.
- Les mentions légales et la page confidentialité sont un modèle à faire valider par un juriste avant le premier client.

## Prochaines étapes

- Déploiement automatique sur Cloudflare Pages et branchement du domaine (API OVHcloud).
- Paiement et abonnements Stripe, fiche client dans Supabase.
- Modifications demandées par e-mail, préparées par l'IA puis validées.
