// Sauvegarde de la base D1 « commandes » (commandes, espaces, avis, rendez-vous, messages, photos…)
// dans un fichier SQL compressé : sauvegardes/commandes-AAAA-MM-JJ.sql.gz.
// Variables requises : CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID.
// Restauration (dans une base vide) : gunzip le fichier, puis
//   npx wrangler d1 execute <base> --remote --file commandes-AAAA-MM-JJ.sql
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { execFileSync } from "node:child_process";

for (const v of ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"]) {
  if (!process.env[v]) {
    console.error(`Variable manquante : ${v}`);
    process.exit(1);
  }
}
const wrangler = (args, options = {}) => execFileSync("npx", ["wrangler", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], ...options });

const base = JSON.parse(wrangler(["d1", "list", "--json"])).find((b) => b.name === "commandes");
if (!base?.uuid) throw new Error("Base D1 « commandes » introuvable.");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sauvegarde-"));
const config = path.join(tmp, "wrangler.toml");
fs.writeFileSync(config, `name = "sauvegarde"\ncompatibility_date = "2026-01-01"\n\n[[d1_databases]]\nbinding = "DB"\ndatabase_name = "commandes"\ndatabase_id = "${base.uuid}"\n`);
const sql = path.join(tmp, "commandes.sql");
wrangler(["d1", "export", "commandes", "--remote", "--output", sql, "--config", config], { stdio: "inherit" });

const contenu = fs.readFileSync(sql);
if (contenu.length < 100 || !contenu.includes("CREATE TABLE")) throw new Error("Sauvegarde vide ou incomplète.");
const jour = new Date().toISOString().slice(0, 10);
fs.mkdirSync("sauvegardes", { recursive: true });
const sortie = path.join("sauvegardes", `commandes-${jour}.sql.gz`);
fs.writeFileSync(sortie, zlib.gzipSync(contenu, { level: 9 }));
const tables = [...contenu.toString("utf8").matchAll(/CREATE TABLE (?:IF NOT EXISTS )?["`]?(\w+)/g)].map((m) => m[1]);
console.log(`Sauvegarde : ${sortie} (${(fs.statSync(sortie).size / 1024).toFixed(0)} Ko compressés, ${tables.length} tables : ${tables.join(", ")})`);
