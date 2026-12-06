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
   Le contenu est écrit dans `clients/<slug>.site.json`.
3. **Relire et corriger** ce fichier (étape humaine obligatoire). Pour vérifier le rendu en local : `node scripts/construire.mjs clients/<slug>.site.json`.
4. Envoyer le fichier sur `main` (commit + push, ou fusion d'une PR) : GitHub Actions construit le site et le met en ligne sur Cloudflare Pages. L'adresse apparaît dans le résumé du run (onglet Actions).

## Mise en ligne automatique

Le workflow `.github/workflows/deploiement-sites.yml` :
- redéploie uniquement les fichiers `clients/*.site.json` modifiés ;
- redéploie tous les sites si le modèle ou les scripts changent, ou si on le lance à la main (Actions → Mise en ligne des sites → Run workflow).

Chaque client a son projet Cloudflare Pages (`site-<slug>` par défaut, ou `projet_pages` dans son fichier). Secrets du dépôt requis : `CLOUDFLARE_API_TOKEN` et `CLOUDFLARE_ACCOUNT_ID`.

## Contenu du dépôt

| Dossier | Rôle |
| --- | --- |
| `scripts/schema.mjs` | Structure d'un site (faits du client + textes de l'IA), validée à chaque étape |
| `scripts/generer.mjs` | Appel à Claude (claude-opus-5-5, réponse JSON imposée) |
| `scripts/construire.mjs` | Construction Astro du site |
| `scripts/deployer.mjs` | Construction et mise en ligne des sites clients sur Cloudflare Pages |
| `clients/` | Un fichier par client : c'est la source de vérité de son site |
| `templates/artisan/` | Modèle de site pour les artisans : accueil, services, à propos, avis, FAQ, contact, mentions légales, données structurées pour Google et les assistants IA |
| `workers/commandes/` | Service Cloudflare : questionnaire de commande, formulaires de contact de tous les sites (`/contact`), administration (`/admin`) |
| `examples/` | Exemple fictif (questionnaire et contenu généré) |

## Garde-fous

- L'IA n'écrit que les textes. Téléphone, adresse, SIRET, horaires et avis viennent du questionnaire, jamais de l'IA.
- Le prompt interdit d'inventer chiffres, certifications, prix ou avis.
- Les mentions légales et la page confidentialité sont un modèle à faire valider par un juriste avant le premier client.

## Prochaines étapes

- Branchement du domaine du client (API OVHcloud).
- Paiement et abonnements Stripe, fiche client dans Supabase.
- Modifications demandées par e-mail, préparées par l'IA puis validées.

## Commandes en ligne

Le Worker `workers/commandes` sert le questionnaire de commande (`/`) et l'espace d'administration (`/admin`, protégé par le secret `ADMIN_MOT_DE_PASSE`).
Les commandes sont stockées dans la base D1 « commandes ». Depuis `/admin`, « Questionnaire » télécharge un fichier à donner tel quel à `node scripts/generer.mjs`.
Mise en ligne automatique à chaque push sur `main` touchant `workers/commandes/` (workflow « Mise en ligne des commandes »).
Le jeton Cloudflare doit avoir les droits Workers Scripts : Edit et D1 : Edit.

### Formulaires de contact des sites

Chaque site envoie son formulaire à `https://<service commandes>/contact`. Le message est enregistré (visible dans `/admin/messages`) puis, si le secret `RESEND_API_KEY` et la variable `EXPEDITEUR` existent, envoyé par e-mail à l'adresse `entreprise.email` du fichier client.

## Styles et photos

Chaque fichier client choisit un style avec `"style"` : `moderne` (par défaut), `chaleureux` ou `epure`, et ses couleurs avec `"couleurs"`.
Formule Premium : `textes.pages_services` (générées par `generer.mjs` si `"formule": "premium"`) crée une page par service sous `/services/<slug>/`.

Photos (facultatives, uniquement celles fournies par le client) : les ranger dans `clients/photos/<slug>/` et les déclarer :

```json
"photos": { "accueil": "facade.jpg", "realisations": [{ "fichier": "sdb.jpg", "legende": "Salle de bain rénovée à Bron" }] }
```

## Site commercial

Le dossier `vitrine/` contient le site qui vend l'offre (exemples, tarifs, bouton « Commander » vers le questionnaire).
Mise en ligne automatique (workflow « Mise en ligne du site commercial »). Nom affiché réglable avec la variable GitHub `MARQUE`.
Il reste non indexé par Google (`noindex`) tant que le nom et les mentions légales ne sont pas définitifs.

## Paiement (Stripe)

Avec le secret GitHub `STRIPE_SECRET_KEY` (clé de test `sk_test_…` d'abord), l'admin affiche « Créer le lien de paiement » pour chaque commande : un lien Stripe Checkout qui encaisse les frais de création et démarre l'abonnement mensuel. Le webhook `/stripe/webhook` est créé automatiquement au déploiement et met à jour le statut (payee, impayee, resiliee), avec une alerte e-mail.

## Génération automatique

Le workflow « Génération automatique des sites » prend chaque commande au statut `nouvelle`, fait rédiger les textes par Claude (`ANTHROPIC_API_KEY`), met le site en ligne, enregistre le fichier client dans le dépôt et envoie l'adresse du site par e-mail (`ALERTE_EMAIL`). La commande passe en `en_cours` (ou `a_verifier` en cas d'échec).
Il est lancé tout de suite après chaque commande si le service de commandes a le secret `JETON_DECLENCHEUR` (jeton GitHub à granularité fine, dépôt sites-ia, droit Contents en écriture), sinon chaque heure.

## Sites dynamiques (base de données)

Chaque site client lit et envoie du contenu au Worker « commandes » (base D1) :

- **Bandeau d'information** en haut du site (congés, fermeture, promotion).
- **Actualités** publiées par l'artisan.
- **Avis clients** laissés depuis le site, publiés seulement après validation de l'artisan.
- **Demandes de rendez-vous** (date, moment, prestation), avec alerte par e-mail.

L'artisan gère tout cela dans son espace : `https://commandes.pingouin2311.workers.dev/espace/<slug>`.
Son mot de passe se crée dans `/admin/espaces` (bouton « Créer l'accès », affiché une seule fois).
Le mot de passe d'administration ouvre aussi tous les espaces.

## Qualité et variété (déc. 2026)

- Questionnaire de commande en 5 étapes avec propositions : adresse (Base Adresse Nationale), communes voisines, métiers, services, horaires, styles et palettes. Brouillon gardé dans le navigateur.
- 6 styles : moderne, chaleureux, épuré, nature, prestige, énergique. « Laissez-nous choisir » : style et couleurs selon le métier (`scripts/nettoyage.mjs`).
- La saisie est remise au propre avant la rédaction (majuscules, téléphone, champs de remplissage).
- Photos de réalisations ajoutées par l'artisan depuis son espace (stockées dans D1, réduites dans le navigateur).
- Accès à l'espace de l'artisan créé automatiquement et envoyé à ALERTE_EMAIL avec l'e-mail « Site en ligne ».
- Plan du site (`/sitemap.xml`), `robots.txt` et URL canoniques.
- Tests : `npm test` (lancés avant chaque déploiement et sur chaque pull request).
