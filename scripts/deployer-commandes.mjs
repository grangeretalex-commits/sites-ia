// Met en ligne le Worker « commandes » (questionnaire + espace d'administration) et sa base D1.
//
// Variables d'environnement requises : CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, ADMIN_MOT_DE_PASSE.
// Optionnelle : MARQUE (nom affiché en haut des pages).
// Le jeton doit avoir les droits Workers Scripts : Edit et D1 : Edit.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

for (const v of ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID", "ADMIN_MOT_DE_PASSE"]) {
  if (!process.env[v]) {
    console.error(`Variable manquante : ${v}`);
    process.exit(1);
  }
}

const dossier = path.resolve("workers/commandes");
const wrangler = (args, options = {}) =>
  execFileSync("npx", ["wrangler", ...args], { cwd: dossier, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], ...options });

// 1. Trouver la base « commandes », ou la créer au premier passage.
const NOM_BASE = "commandes";
const listerBases = () => JSON.parse(wrangler(["d1", "list", "--json"]));
let base = listerBases().find((b) => b.name === NOM_BASE);
if (!base) {
  console.log(`Création de la base D1 « ${NOM_BASE} »…`);
  wrangler(["d1", "create", NOM_BASE], { stdio: "inherit" });
  base = listerBases().find((b) => b.name === NOM_BASE);
}
if (!base?.uuid) throw new Error("Base D1 introuvable après création.");
console.log(`Base D1 : ${base.uuid}`);

// 2. Configuration générée avec l'identifiant de la base (fichier ignoré par git).
const config = fs.readFileSync(path.join(dossier, "wrangler.toml"), "utf8").replace("A_RENSEIGNER", base.uuid);
const configGeneree = path.join(dossier, "wrangler.genere.toml");
fs.writeFileSync(configGeneree, config);

// 3. Tables : applique les migrations pas encore passées.
wrangler(["d1", "migrations", "apply", NOM_BASE, "--remote", "--config", configGeneree], { stdio: "inherit" });

// 4. Déploiement, avec le mot de passe d'administration passé en secret (fichier temporaire hors du dépôt).
const secrets = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "secrets-")), "secrets.json");
fs.writeFileSync(secrets, JSON.stringify({ ADMIN_MOT_DE_PASSE: process.env.ADMIN_MOT_DE_PASSE }), { mode: 0o600 });
const args = ["deploy", "--config", configGeneree, "--secrets-file", secrets];
if (process.env.MARQUE) args.push("--var", `MARQUE:${process.env.MARQUE}`);
let sortie;
try {
  sortie = wrangler(args);
} finally {
  fs.rmSync(path.dirname(secrets), { recursive: true, force: true });
}
console.log(sortie);

const adresse = sortie.match(/https:\/\/\S+\.workers\.dev/)?.[0];
console.log(adresse ? `Questionnaire en ligne : ${adresse}\nAdministration : ${adresse}/admin` : "Adresse non trouvée dans la sortie.");
if (process.env.GITHUB_STEP_SUMMARY && adresse) {
  fs.appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    `## Commandes en ligne\n\n- Questionnaire : ${adresse}\n- Administration : ${adresse}/admin\n`,
  );
}
