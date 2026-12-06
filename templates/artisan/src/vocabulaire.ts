// Mots du site adaptés au métier : un salon de coiffure ne parle pas de « chantiers »,
// un restaurant affiche « La carte » et prend des réservations.
import { site } from "./site";
import { familleDuMetier } from "../../../scripts/mise-en-page.mjs";

type Famille = "chantier" | "salon" | "restaurant" | "atelier" | "coach" | "boutique";

export type Vocabulaire = {
  famille: Famille;
  /** Le client vient sur place : on montre l'adresse plutôt que la zone d'intervention. */
  surPlace: boolean;
  zoneTitre: string;
  servicesNav: string;
  servicesTitre: string;
  realisationsSurtitre: string;
  realisationsTitre: string;
  tarifsSurtitre: string;
  tarifsTitre: string;
  tarifsNote: string;
  navTarifs: string;
  rdvSurtitre: string;
  rdvTitre: string;
  rdvIntro: string;
  rdvAtouts: string[];
  rdvBouton: string;
  navRdv: string;
  photosDevis: string | null;
  schemaType: string;
};

const sansAccents = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const base: Vocabulaire = {
  famille: "chantier",
  surPlace: false,
  zoneTitre: "Intervient à",
  servicesNav: "Services",
  servicesTitre: "Ce que nous faisons pour vous",
  realisationsSurtitre: "Réalisations",
  realisationsTitre: "Quelques chantiers récents",
  tarifsSurtitre: "Tarifs",
  tarifsTitre: "Des prix clairs, sans surprise",
  tarifsNote: "Prix indicatifs : le montant exact vous est confirmé avant toute intervention.",
  navTarifs: "Tarifs",
  rdvSurtitre: "Rendez-vous",
  rdvTitre: "Choisissez votre créneau",
  rdvIntro: "Indiquez le jour et le moment qui vous arrangent : nous vous rappelons pour confirmer l'heure exacte.",
  rdvAtouts: ["Réponse rapide", "Devis gratuit", "Sans engagement"],
  rdvBouton: "Demander ce rendez-vous",
  navRdv: "Rendez-vous",
  photosDevis: "elles aident à chiffrer le devis",
  schemaType: "LocalBusiness",
};

const familles: { v: Partial<Vocabulaire> }[] = [
  {
    v: {
      famille: "boutique", surPlace: true, zoneTitre: "Nous trouver", servicesNav: "Nos rayons", servicesTitre: "Nos rayons",
      realisationsSurtitre: "En images", realisationsTitre: "La boutique en images",
      tarifsSurtitre: "Tarifs", tarifsTitre: "Nos prix", navTarifs: "Tarifs", tarifsNote: "Prix TTC.",
      rdvSurtitre: "Rendez-vous", rdvTitre: "Réservez un moment en boutique", navRdv: "Rendez-vous",
      rdvIntro: "Essayage, conseil ou retrait : choisissez le jour qui vous arrange, nous vous confirmons le rendez-vous.",
      rdvAtouts: ["Conseils personnalisés", "Confirmation rapide", "Sans engagement"],
      photosDevis: null, schemaType: "Store",
    },
  },
  {
    v: {
      famille: "restaurant", surPlace: true, zoneTitre: "Nous trouver", servicesNav: "Notre cuisine", servicesTitre: "Ce que nous vous proposons",
      realisationsSurtitre: "En images", realisationsTitre: "Un avant-goût",
      tarifsSurtitre: "La carte", tarifsTitre: "Notre carte", navTarifs: "La carte",
      tarifsNote: "Carte et prix susceptibles d'évoluer au fil des saisons.",
      rdvSurtitre: "Réservation", rdvTitre: "Réservez votre table", navRdv: "Réserver",
      rdvIntro: "Choisissez le jour et le moment : nous vous confirmons la réservation rapidement.",
      rdvAtouts: ["Confirmation rapide", "Groupes bienvenus sur demande", "Sans frais de réservation"],
      rdvBouton: "Demander cette réservation", photosDevis: null, schemaType: "Restaurant",
    },
  },
  {
    v: {
      famille: "salon", surPlace: true, zoneTitre: "Nous trouver", servicesNav: "Prestations", servicesTitre: "Nos prestations",
      realisationsSurtitre: "Réalisations", realisationsTitre: "Quelques créations récentes",
      tarifsSurtitre: "Prestations", tarifsTitre: "Prestations et tarifs", navTarifs: "Tarifs",
      tarifsNote: "Tarifs indicatifs, confirmés au salon selon la prestation.",
      rdvSurtitre: "Rendez-vous", rdvTitre: "Réservez votre moment", navRdv: "Rendez-vous",
      rdvIntro: "Choisissez le jour et le moment qui vous arrangent : nous vous confirmons le rendez-vous.",
      rdvAtouts: ["Confirmation rapide", "Sans engagement", "Conseils personnalisés"],
      rdvBouton: "Demander ce rendez-vous", photosDevis: "pour nous montrer ce que vous aimeriez",
      schemaType: "BeautySalon",
    },
  },
  {
    v: {
      famille: "atelier", surPlace: true, zoneTitre: "Nous trouver",
      realisationsSurtitre: "L'atelier", realisationsTitre: "Quelques réparations récentes",
      tarifsSurtitre: "Tarifs", tarifsTitre: "Des prix clairs, sans surprise", navTarifs: "Tarifs",
      tarifsNote: "Prix indicatifs : le devis exact vous est confirmé avant toute intervention.",
      rdvSurtitre: "Rendez-vous", rdvTitre: "Prenez rendez-vous à l'atelier", navRdv: "Rendez-vous",
      rdvIntro: "Indiquez le jour qui vous arrange : nous vous rappelons pour confirmer l'heure de dépôt du véhicule.",
      rdvAtouts: ["Devis gratuit", "Réponse rapide", "Sans engagement"],
      photosDevis: "pour nous montrer le problème", schemaType: "AutoRepair",
    },
  },
  {
    v: {
      famille: "coach", surPlace: false, zoneTitre: "Séances à", servicesNav: "Séances", servicesTitre: "Ce que je vous propose",
      realisationsSurtitre: "En images", realisationsTitre: "Les séances en images",
      tarifsSurtitre: "Formules", tarifsTitre: "Formules et tarifs", navTarifs: "Tarifs",
      tarifsNote: "Tarifs indicatifs, à confirmer ensemble selon vos objectifs.",
      rdvSurtitre: "Réservation", rdvTitre: "Réservez une séance", navRdv: "Réserver",
      rdvIntro: "Choisissez le jour et le moment : nous vous rappelons pour confirmer la séance.",
      rdvAtouts: ["Réponse rapide", "Sans engagement", "Rappel pour confirmer"],
      rdvBouton: "Demander cette séance", photosDevis: null, schemaType: "SportsActivityLocation",
    },
  },
];

// Types schema.org précis pour les métiers du bâtiment (aident Google à classer le site).
const typesChantier: [RegExp, string][] = [
  [/plomb/, "Plumber"], [/chauffag|climatis|pompe a chaleur/, "HVACBusiness"], [/electric/, "Electrician"],
  [/couvr|toitur/, "RoofingContractor"], [/peint/, "HousePainter"], [/serrur/, "Locksmith"],
  [/macon|menuis|carrel|plaquist|charpent|renov|batiment/, "GeneralContractor"], [/demenag/, "MovingCompany"],
];

export function vocabulaire(metier: string): Vocabulaire {
  const m = sansAccents(metier);
  const fam = familleDuMetier(metier);
  const f = familles.find((x) => x.v.famille === fam);
  if (f) {
    const v = { ...base, ...f.v };
    if (v.famille === "salon") v.schemaType = /coiff|barb/.test(m) ? "HairSalon" : "BeautySalon";
    if (v.famille === "restaurant" && /boulang|patiss/.test(m)) v.schemaType = "Bakery";
    if (v.famille === "boutique") v.schemaType = /chaussur/.test(m) ? "ShoeStore" : /vetement|pret|mode|friperie|lingerie|habillement|textile/.test(m) ? "ClothingStore" : "Store";
    return v;
  }
  return { ...base, schemaType: typesChantier.find(([r]) => r.test(m))?.[1] ?? "LocalBusiness" };
}

export const voc = vocabulaire(site.entreprise.metier);
export const lienPlan = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
  [site.entreprise.nom, site.entreprise.adresse, site.entreprise.code_postal, site.entreprise.ville].filter(Boolean).join(" "),
)}`;
