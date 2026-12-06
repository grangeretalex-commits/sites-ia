// Génération automatique : nouvelles commandes -> textes rédigés par Claude -> sites en ligne.
//
// Lancé par le workflow « Génération automatique des sites » (toutes les 5 minutes).
// Variables : ANTHROPIC_API_KEY, ADMIN_MOT_DE_PASSE, CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID,
// COMMANDES_URL (adresse du service de commandes).
// Écrit dans GITHUB_OUTPUT : fichiers=<fichiers clients créés>, pour la suite du workflow.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const BASE = (process.env.COMMANDES_URL || "https://commandes.pingouin2311.workers.dev").replace(/\/$/, "");
if (!process.env.ANTHROPIC_API_KEY) {
  console.log("ANTHROPIC_API_KEY absent : génération automatique désactivée.");
  process.exit(0);
}
const entetes = {
  Authorization: `Basic ${Buffer.from(`generateur:${process.env.ADMIN_MOT_DE_PASSE}`).toString("base64")}`,
  "X-Generateur": "1",
};

// COMMANDE_ID : régénère une commande précise (même déjà traitée), sinon toutes les nouvelles.
const idForce = Number(process.env.COMMANDE_ID) || null;
const reponse = await fetch(idForce ? `${BASE}/admin/commande/${idForce}.json` : `${BASE}/admin/api/a-generer`, { headers: entetes });
if (!reponse.ok) throw new Error(`Service de commandes : ${reponse.status}`);
const commandes = idForce ? [{ id: idForce, questionnaire: await reponse.json() }] : await reponse.json();
if (commandes.length === 0) {
  console.log("Aucune nouvelle commande.");
  process.exit(0);
}

const slugify = (s) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

const signaler = (id, corps) =>
  fetch(`${BASE}/admin/api/commande/${id}/genere`, {
    method: "POST",
    headers: { ...entetes, "Content-Type": "application/json" },
    body: JSON.stringify(corps),
  });

const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "commandes-"));
const generes = []; // { id, fichier }
for (const { id, questionnaire: q } of commandes) {
  let slug = slugify(`${q.demo ? "demo-" : ""}${q.entreprise.nom}-${q.entreprise.ville}`).slice(0, 50) || `client-${id}`;
  // Régénération forcée : on garde la même adresse (le site existant est remplacé).
  if (!idForce && fs.existsSync(path.join("clients", `${slug}.site.json`))) slug = `${slug}-${id}`;
  const entree = path.join(dossier, `${id}.json`);
  fs.writeFileSync(entree, JSON.stringify({ ...q, slug }));
  console.log(`\n=== Commande n°${id} : ${q.entreprise.nom} -> ${slug}`);
  const r = spawnSync(process.execPath, ["scripts/generer.mjs", entree], { stdio: "inherit" });
  const fichier = path.join("clients", `${slug}.site.json`);
  if (r.status === 0 && fs.existsSync(fichier)) {
    generes.push({ id, fichier });
  } else {
    console.error(`Échec de la génération de la commande n°${id}`);
    await signaler(id, { ok: false });
  }
}

if (generes.length) {
  const resultats = path.join(dossier, "resultats.json");
  spawnSync(process.execPath, ["scripts/deployer.mjs", ...generes.map((g) => g.fichier)], {
    stdio: "inherit",
    env: { ...process.env, RESULTATS_JSON: resultats },
  });
  const deployes = fs.existsSync(resultats) ? JSON.parse(fs.readFileSync(resultats, "utf8")) : [];
  for (const g of generes) {
    const d = deployes.find((x) => x.fichier === g.fichier);
    await signaler(g.id, d?.ok ? { ok: true, site: d.adresse, slug: d.slug } : { ok: false });
  }
}

if (process.env.GITHUB_OUTPUT) {
  fs.appendFileSync(process.env.GITHUB_OUTPUT, `fichiers=${generes.map((g) => g.fichier).join(" ")}\n`);
}
