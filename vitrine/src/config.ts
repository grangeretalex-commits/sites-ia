// Réglages du site commercial. Le nom de l'entreprise n'est pas encore choisi :
// MARQUE se règle dans les variables GitHub (Settings → Variables) le jour venu.
export const marque = process.env.MARQUE || "Site Pro 48 h";
export const commande = process.env.COMMANDE_URL || "https://commandes.pingouin2311.workers.dev";

export const offres = [
  {
    id: "essentiel",
    nom: "Essentiel",
    prix: "190 €",
    mois: "19 €/mois",
    pour: "Pour exister sur Google, simplement.",
    inclus: ["Site une page, 6 styles au choix", "Textes rédigés pour vous", "Bouton d'appel et carte de vos horaires", "Prise de rendez-vous en ligne", "Avis clients, validés par vous", "Hébergement rapide et sécurisé"],
  },
  {
    id: "pro",
    nom: "Pro",
    prix: "490 €",
    mois: "49 €/mois",
    pour: "Pour recevoir des demandes de devis.",
    vedette: true,
    inclus: ["Tout l'Essentiel", "Votre espace pour gérer le site", "Photos de chantiers depuis votre téléphone", "Actualités et bandeau d'information", "Formulaire de contact relié à votre e-mail", "2 modifications par mois"],
  },
  {
    id: "premium",
    nom: "Premium",
    prix: "1 290 €",
    mois: "99 €/mois",
    pour: "Pour dominer votre secteur.",
    inclus: ["Tout le Pro", "Une page détaillée pour chaque service", "Nom de domaine à votre nom", "Référencement local renforcé", "Modifications illimitées"],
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

// Adresse de contact affichée (variable GitHub CONTACT_EMAIL). Vide = non affichée.
export const contact = process.env.CONTACT_EMAIL || "";
