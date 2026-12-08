// Charge le contenu du site passé par scripts/construire.mjs.
import fs from "node:fs";
import { Site } from "../../../scripts/schema.mjs";

const chemin = process.env.SITE_JSON;
if (!chemin) throw new Error("SITE_JSON manquant : lancez la construction via scripts/construire.mjs");

// Validé ici aussi pour appliquer les valeurs par défaut (style, photos…).
export const site = Site.parse(JSON.parse(fs.readFileSync(chemin, "utf8")));
site.entreprise.telephone = formaterTelephone(site.entreprise.telephone, site.entreprise.pays);

/** Numéro lisible : « 0601854673 » → « 06 01 85 46 73 » ; portable belge « 0470 12 34 56 » ; fixe belge à 9 chiffres « 063 22 33 44 ». Le reste est gardé tel quel. */
export function formaterTelephone(t: string, pays?: string) {
  const c = t.replace(/[\s.\-()]/g, "");
  if (/^0\d{9}$/.test(c)) return pays === "BE" && /^04/.test(c) ? c.replace(/^(\d{4})(\d{2})(\d{2})(\d{2})$/, "$1 $2 $3 $4") : c.replace(/(\d{2})(?=\d)/g, "$1 ");
  if (/^0\d{8}$/.test(c) && pays === "BE") return c.replace(/^(\d{3})(\d{2})(\d{2})(\d{2})$/, "$1 $2 $3 $4");
  if (/^\+33\d{9}$/.test(c)) return c.replace(/^\+33(\d)(\d{2})(\d{2})(\d{2})(\d{2})$/, "+33 $1 $2 $3 $4 $5");
  return t.trim();
}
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
