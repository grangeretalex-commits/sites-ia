// Questionnaire client (JSON) -> textes rédigés par Claude -> fichier site.json prêt à construire.
//
// Usage : node scripts/generer.mjs examples/plombier-dupont.questionnaire.json
// Identifiants : `ant auth login` (ou variable ANTHROPIC_API_KEY).
import { nettoyerQuestionnaire, ambiance } from "./nettoyage.mjs";
import fs from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { Site, TextesIA, TextesPremium } from "./schema.mjs";
import { noterDepense } from "./depense-ia.mjs";

const fichier = process.argv[2];
if (!fichier) {
  console.error("Usage : node scripts/generer.mjs <questionnaire.json>");
  process.exit(1);
}
const q = nettoyerQuestionnaire(JSON.parse(fs.readFileSync(fichier, "utf8")));

const slugify = (s) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

const SYSTEME = `Tu rédiges le contenu du site vitrine d'une petite entreprise francophone (France, sauf si le questionnaire indique pays BE pour la Belgique ou LU pour le Luxembourg : adapte alors les références locales).
Règles :
- Écris en français clair, concret, sans jargon ni superlatifs creux ("leader", "incontournable").
- N'invente aucun fait : pas de chiffres, d'années d'expérience, de certifications, de prix ou d'avis qui ne figurent pas dans le questionnaire.
- Cite la ville et la zone d'intervention naturellement : le site doit être trouvé sur Google et par les assistants IA pour des recherches locales.
- Les réponses de la FAQ s'appuient uniquement sur le questionnaire ; si une information manque, formule une réponse qui invite à appeler.
- Le questionnaire est saisi vite par le client : corrige l'orthographe, les majuscules et les abréviations, et traduis les mots anglais (ex. « cooking » -> « cuisine »). Donne aux services des titres clairs et professionnels.
- Si le questionnaire est très pauvre, écris un contenu sobre et crédible plutôt que de remplir avec des généralités répétitives.`;

// Formule Boutique : le site vend en ligne (catalogue géré par le commerçant, ajouté dynamiquement).
const CONSIGNE_BOUTIQUE = `- C'est une boutique qui vend en ligne. Les « services » sont les rayons de la boutique (ex. « Robes », « Accessoires ») : décris ce qu'on y trouve, sans inventer d'article ni de prix précis.
- Les textes donnent envie de découvrir la boutique en ligne et de commander ; mentionne le retrait en boutique et la livraison sans promettre de délai ni de prix.
- La FAQ peut aborder les tailles, l'échange ou le retour (14 jours après réception), le paiement sécurisé par carte et le retrait en boutique.`;
const CONSIGNE_EN_LIGNE = `- IMPORTANT : cette boutique n'a PAS de magasin. Elle vend uniquement en ligne, avec livraison à domicile. Ne parle jamais de magasin, de boutique physique, de retrait en boutique, de passage, d'adresse ni d'horaires d'ouverture.`;

// Schéma JSON imposé à la réponse (sans la clé $schema).
// Formule Premium : une page détaillée par service en plus.
const premium = q.formule === "premium";
const Textes = premium ? TextesPremium : TextesIA;
const { $schema, ...schemaTextes } = z.toJSONSchema(Textes);

const client = new Anthropic();

const reponse = await client.beta.messages.create({
  model: "claude-opus-5-5",
  max_tokens: 16000,
  betas: ["server-side-fallback-2026-07-01"],
  fallbacks: "default",
  output_config: {
    effort: "medium",
    format: { type: "json_schema", schema: schemaTextes },
  },
  system: q.formule === "boutique" ? `${SYSTEME}\n${CONSIGNE_BOUTIQUE}${q.entreprise.en_ligne_seulement ? `\n${CONSIGNE_EN_LIGNE}` : ""}` : SYSTEME,
  messages: [{ role: "user", content: `Questionnaire du client :\n${JSON.stringify(q, null, 2)}` }],
});

await noterDepense({ source: "generation", site: q.slug, modele: reponse.model || "claude-opus-5-5", usage: reponse.usage });

if (reponse.stop_reason === "refusal") {
  console.error("Le modèle a refusé la demande :", reponse.stop_details);
  process.exit(1);
}
if (reponse.stop_reason === "max_tokens") {
  console.error("Réponse tronquée (max_tokens atteint).");
  process.exit(1);
}

const texte = reponse.content.filter((b) => b.type === "text").map((b) => b.text).join("");
const textes = Textes.parse(JSON.parse(texte));

const site = Site.parse({
  slug: q.slug ?? slugify(`${q.entreprise.nom}-${q.entreprise.ville}`),
  entreprise: q.entreprise,
  couleurs: !q.style || q.style === "auto" ? ambiance(q.entreprise.metier).couleurs : q.couleurs ?? { principale: "#1f4e79", accent: "#f2a900" },
  style: !q.style || q.style === "auto" ? ambiance(q.entreprise.metier).style : q.style,
  avis: q.avis ?? [],
  animation: q.animation === "3d" ? "3d" : "aucune",
  ...(["essentiel", "pro", "premium", "boutique"].includes(q.formule) && { formule: q.formule }),
  ...(q.demo?.pour && { demo: { pour: q.demo.pour } }),
  textes,
});

const sortie = process.env.SORTIE ?? path.join("clients", `${site.slug}.site.json`);
fs.mkdirSync("clients", { recursive: true });
fs.writeFileSync(sortie, JSON.stringify(site, null, 2));
console.log(`Contenu généré : ${sortie}`);
console.log(`Étape suivante : relire le fichier, puis l'ajouter au dépôt (git add, commit, push) : il sera mis en ligne automatiquement.`);
