// Construit et met en ligne les sites clients sur Cloudflare Pages.
//
// Usage :
//   node scripts/deployer.mjs                          -> tous les fichiers clients/*.site.json
//   node scripts/deployer.mjs clients/a.site.json ...  -> seulement ceux-là
//   node scripts/deployer.mjs mon-slug ...             -> les fiches de ces sites (slug)
//
// Variables requises : CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID.
// Variables optionnelles : FORM_ENDPOINT (URL du service de formulaires) ;
// ADMIN_MOT_DE_PASSE et COMMANDES_URL pour connaître les sites mis hors ligne (abonnement résilié) :
// ceux-là reçoivent une page « momentanément indisponible » au lieu du site.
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

const toutes = () => fs.readdirSync("clients").filter((f) => f.endsWith(".site.json")).map((f) => path.join("clients", f));
const args = process.argv.slice(2);
const slugs = args.filter((a) => /^[a-z0-9-]+$/.test(a));
let fichiers = [
  ...args.filter((f) => f.endsWith(".site.json")),
  ...toutes().filter((f) => slugs.includes(JSON.parse(fs.readFileSync(f, "utf8")).slug)),
];
if (args.length === 0) fichiers = toutes();
if (slugs.length && !fichiers.length) console.log(`Aucune fiche pour : ${slugs.join(", ")}`);
// Un fichier supprimé ne se déploie pas (sa suppression se gère à la main dans Cloudflare).
fichiers = fichiers.filter((f) => fs.existsSync(f));

const suspendus = await sitesSuspendus();

const resultats = [];
for (const fichier of fichiers) {
  const site = Site.parse(JSON.parse(fs.readFileSync(fichier, "utf8")));
  const projet = site.projet_pages ?? `site-${site.slug}`.slice(0, 58);
  const horsLigne = suspendus.has(site.slug);
  console.log(`\n=== ${site.entreprise.nom} (${fichier}) -> projet ${projet}${horsLigne ? " [HORS LIGNE]" : ""}`);

  if (horsLigne) pageIndisponible(site);
  else execFileSync(process.execPath, [path.join(racine, "scripts", "construire.mjs"), fichier], { stdio: "inherit" });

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
    hors_ligne: horsLigne,
  });
}

const tableau = [
  "| Client | Projet | Résultat | Adresse |",
  "| --- | --- | --- | --- |",
  ...resultats.map((r) => `| ${r.nom} | ${r.projet} | ${!r.ok ? "ÉCHEC" : r.hors_ligne ? "hors ligne" : "en ligne"} | ${r.adresse} |`),
].join("\n");
console.log(`\n${tableau}`);
if (process.env.GITHUB_STEP_SUMMARY) {
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Sites déployés\n\n${tableau}\n`);
}
// Résultats lisibles par un autre script (génération automatique).
if (process.env.RESULTATS_JSON) fs.writeFileSync(process.env.RESULTATS_JSON, JSON.stringify(resultats, null, 2));
if (resultats.some((r) => !r.ok)) process.exit(1);

// Sites mis hors ligne depuis le service de commandes. Sans réponse, on s'arrête plutôt que de
// remettre en ligne par erreur un site résilié (sauf si le service n'est pas configuré, en local).
async function sitesSuspendus() {
  if (!process.env.ADMIN_MOT_DE_PASSE) return new Set();
  const base = (process.env.COMMANDES_URL || "https://commandes.pingouin2311.workers.dev").replace(/\/$/, "");
  const entetes = {
    Authorization: `Basic ${Buffer.from(`generateur:${process.env.ADMIN_MOT_DE_PASSE}`).toString("base64")}`,
    "X-Generateur": "1",
  };
  for (let essai = 1; essai <= 4; essai++) {
    try {
      const r = await fetch(`${base}/admin/api/suspendus`, { headers: entetes });
      if (r.ok) return new Set((await r.json()).map((x) => x.site));
      // Service plus ancien que cette fonction (déployé en même temps) : aucun site n'est encore hors ligne.
      if (r.status === 404) return new Set();
      console.error(`Sites hors ligne : réponse ${r.status}`);
    } catch (e) {
      console.error(`Sites hors ligne : ${e.message}`);
    }
    await new Promise((ok) => setTimeout(ok, essai * 3000));
  }
  console.error("Impossible de savoir quels sites sont hors ligne : mise en ligne annulée.");
  process.exit(1);
}

// Page unique « momentanément indisponible », non indexée, servie pour toutes les adresses du site.
function pageIndisponible(site) {
  const dossier = path.join("dist", site.slug);
  fs.rmSync(dossier, { recursive: true, force: true });
  fs.mkdirSync(dossier, { recursive: true });
  const e = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const tel = site.entreprise.telephone;
  const page = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${e(site.entreprise.nom)}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:17px/1.6 system-ui,sans-serif;background:#f5f5f4;color:#1c1917;padding:24px;box-sizing:border-box}
main{max-width:460px;text-align:center}h1{font-size:1.5rem;margin:0 0 8px}p{margin:0 0 12px;color:#57534e}a{color:inherit;font-weight:600}</style></head>
<body><main><h1>${e(site.entreprise.nom)}</h1><p>Ce site est momentanément indisponible.</p>
${tel ? `<p>Pour nous joindre : <a href="tel:${e(tel.replace(/[^+0-9]/g, ""))}">${e(tel)}</a></p>` : ""}</main></body></html>
`;
  fs.writeFileSync(path.join(dossier, "index.html"), page);
  fs.writeFileSync(path.join(dossier, "404.html"), page);
  fs.writeFileSync(path.join(dossier, "_headers"), "/*\n  X-Robots-Tag: noindex\n  Cache-Control: no-store\n");
  fs.writeFileSync(path.join(dossier, "robots.txt"), "User-agent: *\nDisallow: /\n");
}
