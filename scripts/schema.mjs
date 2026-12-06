// Schéma du contenu d'un site. Les faits (contact, adresse, SIRET...) viennent
// toujours du questionnaire ; l'IA n'écrit que les textes marketing.
import { OPTIONS as MISE_EN_PAGE } from "./mise-en-page.mjs";
import { z } from "zod";

// Ce que l'IA rédige.
export const TextesIA = z.object({
  seo: z.object({
    titre: z.string().describe("Balise title, 60 caractères max, métier + ville"),
    description: z.string().describe("Meta description, 155 caractères max"),
  }),
  accueil: z.object({
    titre: z.string().describe("Titre principal, court et concret"),
    sous_titre: z.string().describe("Une phrase qui dit pour qui et où"),
    appel_action: z.string().describe("Texte du bouton, ex. « Demander un devis gratuit »"),
  }),
  services: z
    .array(z.object({ titre: z.string(), description: z.string().describe("2 phrases max") }))
    .describe("Un élément par service cité dans le questionnaire, sans en inventer"),
  a_propos: z.string().describe("Présentation de l'entreprise, 80 à 120 mots, à la première personne du pluriel"),
  points_forts: z.array(z.string()).describe("3 ou 4 points forts tirés du questionnaire"),
  faq: z
    .array(z.object({ question: z.string(), reponse: z.string() }))
    .describe("4 à 6 questions que les clients posent vraiment, réponses factuelles"),
});

// Offre Premium : une page détaillée par service (rédigée par l'IA, relue avant mise en ligne).
export const PagesServices = z
  .array(
    z.object({
      slug: z.string().regex(/^[a-z0-9-]+$/).describe("Adresse de la page, ex. « debouchage-canalisation »"),
      titre_seo: z.string().describe("Balise title, 60 caractères max : service + ville"),
      description_seo: z.string().describe("Meta description, 155 caractères max"),
      titre: z.string().describe("Titre de la page"),
      introduction: z.string().describe("2 à 3 phrases : le besoin du client et la réponse apportée"),
      sections: z
        .array(z.object({ titre: z.string(), texte: z.string().describe("60 à 120 mots, concret, sans inventer de faits") }))
        .describe("3 ou 4 sections : déroulé de l'intervention, cas fréquents, conseils, zone desservie"),
      faq: z.array(z.object({ question: z.string(), reponse: z.string() })).describe("2 ou 3 questions propres à ce service"),
    }),
  )
  .describe("Une page par service de la liste « services », dans le même ordre");

export const TextesPremium = TextesIA.extend({ pages_services: PagesServices });

// Le site complet = faits du questionnaire + textes de l'IA.
export const Site = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/, "slug : minuscules, chiffres et tirets uniquement"),
  // Nom du projet Cloudflare Pages (par défaut : site-<slug>).
  projet_pages: z.string().regex(/^[a-z0-9-]{1,58}$/).optional(),
  // Formule achetée (absente pour les sites de démonstration : tout est compris).
  formule: z.enum(["essentiel", "pro", "premium", "boutique"]).optional(),
  // Démo de prospection (site d'aperçu non indexé, avec bandeau « Je le veux »).
  demo: z.object({ pour: z.string() }).optional(),
  // Domaine du client une fois branché (ex. plomberie-dupont.fr).
  domaine: z.string().optional(),
  entreprise: z.object({
    nom: z.string(),
    metier: z.string(),
    ville: z.string(),
    code_postal: z.string(),
    // FR par défaut ; Belgique et Luxembourg acceptés (codes postaux à 4 chiffres).
    pays: z.enum(["FR", "BE", "LU"]).optional(),
    // Boutique sans magasin : l'adresse n'apparaît que dans les mentions légales et les CGV.
    en_ligne_seulement: z.boolean().optional(),
    adresse: z.string(),
    telephone: z.string(),
    email: z.string(),
    siret: z.string().optional(),
    forme_juridique: z.string().optional(),
    dirigeant: z.string().optional(),
    horaires: z.array(z.object({ jours: z.string(), heures: z.string() })),
    zone_intervention: z.array(z.string()),
  }),
  couleurs: z.object({ principale: z.string(), accent: z.string() }),
  // Style graphique : moderne (sobre et contrasté), chaleureux (tons crème, titres à empattements),
  // epure (blanc, grande typographie).
  style: z.enum(["moderne", "chaleureux", "epure", "nature", "prestige", "energique"]).default("moderne"),
  // Mise en page (haut de page, services, barre du haut, transition, ordre des sections).
  // Absente ou partielle : choisie automatiquement selon le style, le métier et le site (scripts/mise-en-page.mjs).
  mise_en_page: z
    .object(Object.fromEntries(Object.entries(MISE_EN_PAGE).map(([k, v]) => [k, z.enum(v).optional()])))
    .optional(),
  // Fond animé en 3D dans l'en-tête (option).
  animation: z.enum(["aucune", "3d"]).default("aucune"),
  // Photos du client, rangées dans clients/photos/<slug>/ (jamais de photos trouvées sur Internet).
  photos: z
    .object({
      accueil: z.string().optional(),
      realisations: z.array(z.object({ fichier: z.string(), legende: z.string() })).default([]),
    })
    .default({ realisations: [] }),
  avis: z.array(z.object({ auteur: z.string(), texte: z.string(), note: z.number().min(1).max(5) })).default([]),
  textes: TextesIA.extend({ pages_services: PagesServices.optional() }),
});
