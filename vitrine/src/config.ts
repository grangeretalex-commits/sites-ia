// Réglages du site commercial. Le nom de l'entreprise n'est pas encore choisi :
// MARQUE se règle dans les variables GitHub (Settings → Variables) le jour venu.
export const marque = process.env.MARQUE || "Site Pro";
export const commande = process.env.COMMANDE_URL || "https://commandes.pingouin2311.workers.dev";

export const offres = [
  {
    id: "essentiel",
    nom: "Essentiel",
    prix: "Création offerte",
    mois: "19 €/mois",
    pour: "Pour exister sur Google, simplement.",
    inclus: ["Site une page, 6 styles au choix", "Textes rédigés pour vous", "Bouton d'appel et carte de vos horaires", "Prise de rendez-vous en ligne et jours de fermeture", "Avis clients et bouton avis Google", "Rapport de visites chaque mois", "5 modifications par mois, demandées en une phrase"],
  },
  {
    id: "pro",
    nom: "Pro",
    prix: "99 €",
    mois: "39 €/mois",
    pour: "Pour recevoir des demandes de devis.",
    vedette: true,
    inclus: ["Tout l'Essentiel", "Photos, actualités et tarifs gérés par vous, depuis votre téléphone", "Demandes de devis avec photos", "Assistant IA qui répond à vos visiteurs", "20 modifications par mois, demandées en une phrase"],
  },
  {
    id: "premium",
    nom: "Premium",
    prix: "290 €",
    mois: "69 €/mois",
    pour: "Pour dominer votre secteur.",
    inclus: ["Tout le Pro", "Une page détaillée pour chaque service", "Votre nom de domaine branché", "Référencement local renforcé", "Animation 3D en en-tête", "60 modifications par mois"],
  },
  {
    id: "boutique",
    nom: "Boutique",
    prix: "Création offerte",
    mois: "59 €/mois",
    pour: "Pour vendre en ligne, sans commission.",
    inclus: ["Tout le Pro", "Boutique en ligne : panier et paiement par carte", "Articles, tailles et stock gérés par vous, ou pièces uniques de seconde main", "Livraison, retrait en boutique, retours et codes promo", "L'argent des ventes arrive directement sur votre compte", "Votre nom de domaine branché"],
  },
];

export const exemples = [
  { style: "moderne", nom: "Moderne", url: "https://demo-plomberie-bkz.pages.dev", texte: "Contrasté, couleurs franches." },
  { style: "chaleureux", nom: "Chaleureux", url: "https://demo-style-chaleureux.pages.dev", texte: "Tons crème, titres élégants." },
  { style: "epure", nom: "Épuré", url: "https://demo-style-epure.pages.dev", texte: "Blanc, sobre, grande typographie." },
  { style: "nature", nom: "Nature", url: "https://demo-style-nature.pages.dev", texte: "Tons verts, formes douces." },
  { style: "prestige", nom: "Prestige", url: "https://demo-style-prestige.pages.dev", texte: "Noir et or, raffiné." },
  { style: "energique", nom: "Énergique", url: "https://demo-style-energique.pages.dev", texte: "Couleurs vives, contours marqués." },
];

// Démos par métier (rédigées à la main, entreprises fictives).
export const metiers = [
  { id: "coiffure", nom: "Salon de coiffure", url: "https://demo-metier-coiffure.pages.dev", texte: "Prestations, tarifs et rendez-vous en ligne." },
  { id: "restaurant", nom: "Restaurant", url: "https://demo-metier-restaurant.pages.dev", texte: "La carte, les horaires et la réservation de table." },
  { id: "garage", nom: "Garage", url: "https://demo-metier-garage.pages.dev", texte: "Devis avec photos et rendez-vous à l'atelier." },
  { id: "coach", nom: "Coach sportif", url: "https://demo-metier-coach.pages.dev", texte: "Séances, formules et réservation, avec animation 3D." },
  { id: "boutique", nom: "Boutique de vêtements", url: "https://demo-boutique-vetements.pages.dev", texte: "Catalogue, tailles, panier et paiement en ligne." },
];

// Commission des revendeurs (doit rester identique à workers/commandes/src/partenaires.js).
export const commission = { creation: 20, mensuel: 10, mois: 12 };

// Adresse de contact affichée (variable GitHub CONTACT_EMAIL). Vide = non affichée.
export const contact = process.env.CONTACT_EMAIL || "";
