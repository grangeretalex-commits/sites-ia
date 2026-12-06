// Charge le contenu du site passé par scripts/construire.mjs.
import fs from "node:fs";

const chemin = process.env.SITE_JSON;
if (!chemin) throw new Error("SITE_JSON manquant : lancez la construction via scripts/construire.mjs");

export const site = JSON.parse(fs.readFileSync(chemin, "utf8"));
export const formEndpoint = process.env.FORM_ENDPOINT ?? "";
