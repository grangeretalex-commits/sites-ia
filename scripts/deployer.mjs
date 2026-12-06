// Construit et met en ligne les sites clients sur Cloudflare Pages.
//
// Usage :
//   node scripts/deployer.mjs                          -> tous les fichiers clients/*.site.json
//   node scripts/deployer.mjs clients/a.site.json ...  -> seulement ceux-là
//
// Variables requises : CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID.
// Variable optionnelle : FORM_ENDPOINT (URL du service de formulaires).
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { Site } from "./schema.mjs";

for (const v of ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"]) {
  if (!process.env[v]) {
    console.error(`Variable ${v} manquante.`);
    process.exit(1);
  }
}

const racine = path.resolve(".");
const wrangler = path.join(racine, "node_modules", "wrangler", "bin", "wrangler.js");

let fichiers = process.argv.slice(2).filter((f) => f.endsWith(".site.json"));
if (fichiers.length === 0) {
  fichiers = fs.readdirSync("clients").filter((f) => f.endsWith(".site.json")).map((f) => path.join("clients", f));
}
// Un fichier supprimé ne se déploie pas (sa suppression se gère à la main dans Cloudflare).
fichiers = fichiers.filter((f) => fs.existsSync(f));

const resultats = [];
for (const fichier of fichiers) {
  const site = Site.parse(JSON.parse(fs.readFileSync(fichier, "utf8")));
  const projet = site.projet_pages ?? `site-${site.slug}`.slice(0, 58);
  console.log(`\n=== ${site.entreprise.nom} (${fichier}) -> projet ${projet}`);

  execFileSync(process.execPath, [path.join(racine, "scripts", "construire.mjs"), fichier], { stdio: "inherit" });

  // Crée le projet s'il n'existe pas encore (une erreur « existe déjà » est normale).
  spawnSync(process.execPath, [wrangler, "pages", "project", "create", projet, "--production-branch=main"], {
    stdio: "inherit",
  });

  const deploiement = spawnSync(
    process.execPath,
    [wrangler, "pages", "deploy", path.join("dist", site.slug), `--project-name=${projet}`, "--branch=main", "--commit-dirty=true"],
    { encoding: "utf8" },
  );
  process.stdout.write(deploiement.stdout ?? "");
  process.stderr.write(deploiement.stderr ?? "");

  const adresse = (deploiement.stdout ?? "").match(/https:\/\/[a-z0-9.-]+\.pages\.dev/)?.[0];
  // L'adresse de production est celle sans le préfixe de déploiement (ex. 7d536235.).
  const production = adresse?.replace(/^https:\/\/[a-z0-9]+\.(?=[a-z0-9-]+\.pages\.dev)/, "https://");
  resultats.push({
    fichier,
    slug: site.slug,
    nom: site.entreprise.nom,
    projet,
    ok: deploiement.status === 0,
    adresse: production ?? "inconnue",
  });
}

const tableau = [
  "| Client | Projet | Résultat | Adresse |",
  "| --- | --- | --- | --- |",
  ...resultats.map((r) => `| ${r.nom} | ${r.projet} | ${r.ok ? "en ligne" : "ÉCHEC"} | ${r.adresse} |`),
].join("\n");
console.log(`\n${tableau}`);
if (process.env.GITHUB_STEP_SUMMARY) {
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Sites déployés\n\n${tableau}\n`);
}
// Résultats lisibles par un autre script (génération automatique).
if (process.env.RESULTATS_JSON) fs.writeFileSync(process.env.RESULTATS_JSON, JSON.stringify(resultats, null, 2));
if (resultats.some((r) => !r.ok)) process.exit(1);
