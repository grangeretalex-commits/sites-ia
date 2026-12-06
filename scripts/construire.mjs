// site.json -> site statique prêt à déployer dans dist/<slug>/
//
// Usage : node scripts/construire.mjs sites/plombier-dupont-lyon.site.json
// Variable optionnelle : FORM_ENDPOINT (URL du Worker de formulaires).
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { Site } from "./schema.mjs";

const fichier = process.argv[2];
if (!fichier) {
  console.error("Usage : node scripts/construire.mjs <site.json>");
  process.exit(1);
}

// Valide le contenu avant de construire : un champ manquant arrête tout.
const site = Site.parse(JSON.parse(fs.readFileSync(fichier, "utf8")));
const racine = path.resolve(".");
const outDir = path.join(racine, "dist", site.slug);
// Adresse publique (URL canoniques, plan du site) : le domaine du client, sinon l'adresse Cloudflare Pages.
const adresse = site.domaine ? `https://${site.domaine.replace(/^https?:\/\//, "")}` : `https://${site.projet_pages ?? `site-${site.slug}`.slice(0, 58)}.pages.dev`;

execFileSync(
  process.execPath,
  [path.join(racine, "node_modules", "astro", "bin", "astro.mjs"), "build", "--root", path.join(racine, "templates", "artisan")],
  {
    stdio: "inherit",
    env: { ...process.env, SITE_JSON: path.resolve(fichier), OUT_DIR: outDir, SITE_URL: process.env.SITE_URL || adresse },
  },
);

// Photos du client : clients/photos/<slug>/ -> dist/<slug>/photos/
const photos = path.join(racine, "clients", "photos", site.slug);
if (fs.existsSync(photos)) fs.cpSync(photos, path.join(outDir, "photos"), { recursive: true });
console.log(`\nSite construit : ${outDir}`);
