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
    inclus: ["Site une page, 3 styles au choix", "Textes rédigés pour vous", "Bouton d'appel et carte de vos horaires", "Hébergement rapide et sécurisé", "Mentions légales"],
  },
  {
    id: "pro",
    nom: "Pro",
    prix: "490 €",
    mois: "49 €/mois",
    pour: "Pour recevoir des demandes de devis.",
    vedette: true,
    inclus: ["Tout l'Essentiel", "Formulaire de contact relié à votre e-mail", "Galerie de vos réalisations", "Avis clients mis en avant", "Questions fréquentes optimisées pour Google", "2 modifications par mois"],
  },
  {
    id: "premium",
    nom: "Premium",
    prix: "1 290 €",
    mois: "99 €/mois",
    pour: "Pour dominer votre secteur.",
    inclus: ["Tout le Pro", "Une page détaillée pour chaque service", "Nom de domaine à votre nom", "Suivi des visites et des appels", "Modifications illimitées"],
  },
];

export const exemples = [
  { style: "moderne", nom: "Moderne", url: "https://demo-plomberie-bkz.pages.dev", texte: "Contrasté, couleurs franches." },
  { style: "chaleureux", nom: "Chaleureux", url: "https://demo-style-chaleureux.pages.dev", texte: "Tons crème, titres élégants." },
  { style: "epure", nom: "Épuré", url: "https://demo-style-epure.pages.dev", texte: "Blanc, sobre, grande typographie." },
];

// Adresse de contact affichée (variable GitHub CONTACT_EMAIL). Vide = non affichée.
export const contact = process.env.CONTACT_EMAIL || "";
