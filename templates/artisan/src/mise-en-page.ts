// Mise en page retenue pour ce site (voir scripts/mise-en-page.mjs).
import { site } from "./site";
import { miseEnPage } from "../../../scripts/mise-en-page.mjs";

export const mp = miseEnPage(site) as {
  hero: "carte" | "centre" | "magazine" | "plein";
  services: "grille" | "liste" | "colonne";
  entete: "classique" | "centre" | "flottant";
  decor: "droit" | "vague" | "biseau" | "defilant";
  ordre: "classique" | "presentation" | "confiance";
};
