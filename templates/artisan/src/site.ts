// Charge le contenu du site passé par scripts/construire.mjs.
import fs from "node:fs";
import { Site } from "../../../scripts/schema.mjs";

const chemin = process.env.SITE_JSON;
if (!chemin) throw new Error("SITE_JSON manquant : lancez la construction via scripts/construire.mjs");

// Validé ici aussi pour appliquer les valeurs par défaut (style, photos…).
export const site = Site.parse(JSON.parse(fs.readFileSync(chemin, "utf8")));
export const formEndpoint = process.env.FORM_ENDPOINT ?? "";
// Contenu dynamique (actualités, avis, rendez-vous) servi par le même Worker que les formulaires.
export const apiSite = formEndpoint ? `${new URL(formEndpoint).origin}/api/sites/${site.slug}` : "";
// Ce que comprend la formule (même découpage que workers/commandes/src/formules.js).
export const formule = site.formule ?? "premium";
export const avec3d = site.animation === "3d" && formule === "premium";
export const avecPhotosDevis = formule !== "essentiel";
export const telLien = `tel:${site.entreprise.telephone.replace(/[^\d+]/g, "")}`;

// Initiales pour le monogramme du logo (ex. « Plomberie Dupont » -> « PD »).
export const initiales = site.entreprise.nom
  .replace(/\(.*?\)/g, "")
  .split(/\s+/)
  .filter((m) => m.length > 2)
  .slice(0, 2)
  .map((m) => m[0].toUpperCase())
  .join("");
// Formule Boutique : catalogue, panier et paiement (contenu servi par le Worker, géré par le commerçant).
export const boutique = formule === "boutique" && !!apiSite;
// Boutique sans magasin : pas d'adresse ni d'horaires affichés (seulement dans les mentions légales et les CGV).
export const enLigneSeulement = boutique && !!site.entreprise.en_ligne_seulement;
