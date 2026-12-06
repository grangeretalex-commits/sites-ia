// Noms de domaine des clients : branche, suit et retire les domaines demandés depuis les espaces.
// Lancé par le workflow « Domaines des sites » (tout de suite après une demande, puis chaque heure).
//
// Variables : ADMIN_MOT_DE_PASSE, CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, COMMANDES_URL, FORM_ENDPOINT.
// Écrit dans GITHUB_OUTPUT : fichiers=<fiches clients modifiées>, à enregistrer dans le dépôt.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const BASE = (process.env.COMMANDES_URL || "https://commandes.pingouin2311.workers.dev").replace(/\/$/, "");
const entetes = {
  Authorization: `Basic ${Buffer.from(`generateur:${process.env.ADMIN_MOT_DE_PASSE}`).toString("base64")}`,
  "X-Generateur": "1",
};
const cf = (chemin, options = {}) =>
  fetch(`https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/pages/projects/${chemin}`, {
    ...options,
    headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}`, "Content-Type": "application/json" },
  }).then(async (r) => ({ statut: r.status, corps: await r.json().catch(() => ({})) }));
const signaler = (site, corps) =>
  fetch(`${BASE}/admin/api/domaine/${site}`, { method: "POST", headers: { ...entetes, "Content-Type": "application/json" }, body: JSON.stringify(corps) });

const ficheDe = (slug) =>
  fs.readdirSync("clients").filter((f) => f.endsWith(".site.json")).map((f) => path.join("clients", f))
    .find((f) => JSON.parse(fs.readFileSync(f, "utf8")).slug === slug);

/** Met à jour le champ « domaine » de la fiche, puis reconstruit et redéploie le site. */
function mettreAJour(fichier, domaine) {
  const site = JSON.parse(fs.readFileSync(fichier, "utf8"));
  if ((site.domaine || null) === (domaine || null)) return false;
  if (domaine) site.domaine = domaine;
  else delete site.domaine;
  fs.writeFileSync(fichier, JSON.stringify(site, null, 2) + "\n");
  const r = spawnSync(process.execPath, ["scripts/deployer.mjs", fichier], { stdio: "inherit" });
  if (r.status !== 0) throw new Error(`Déploiement de ${fichier} en échec`);
  return true;
}

/** État Cloudflare -> état de l'espace, avec une explication lisible. */
function lire(d) {
  if (d.status === "active") return { etat: "actif" };
  const msg = d.validation_data?.error_message || d.verification_data?.error_message || "";
  if (["error", "blocked", "deactivated"].includes(d.status)) return { etat: "erreur", detail: msg || `Statut Cloudflare : ${d.status}` };
  return { etat: "en_attente_dns", detail: msg ? `Cloudflare indique : ${msg}` : "" };
}

const reponse = await fetch(`${BASE}/admin/api/domaines`, { headers: entetes });
if (!reponse.ok) throw new Error(`Service de commandes : ${reponse.status}`);
const demandes = await reponse.json();
if (!demandes.length) console.log("Aucun domaine à traiter.");

const modifies = [];
for (const { site, domaine, etat, projet } of demandes) {
  console.log(`\n=== ${site} : ${domaine} (${etat})`);
  try {
    const fichier = ficheDe(site);
    if (!fichier) throw new Error("Fiche client introuvable dans clients/.");
    if (etat === "a_retirer") {
      const r = await cf(`${projet}/domains/${domaine}`, { method: "DELETE" });
      if (r.statut >= 400 && r.statut !== 404) throw new Error(r.corps.errors?.[0]?.message || `Cloudflare ${r.statut}`);
      if (mettreAJour(fichier, null)) modifies.push(fichier);
      await signaler(site, { etat: "retire" });
      continue;
    }
    if (etat === "a_brancher") {
      const r = await cf(`${projet}/domains`, { method: "POST", body: JSON.stringify({ name: domaine }) });
      const dejaLa = r.corps.errors?.some((e) => /already/i.test(e.message));
      if (!r.corps.success && !dejaLa) throw new Error(r.corps.errors?.[0]?.message || `Cloudflare ${r.statut}`);
      if (mettreAJour(fichier, domaine)) modifies.push(fichier);
    }
    const g = await cf(`${projet}/domains/${domaine}`);
    if (!g.corps.success) throw new Error(g.corps.errors?.[0]?.message || `Cloudflare ${g.statut}`);
    const etatCf = lire(g.corps.result);
    console.log(`Cloudflare : ${g.corps.result.status} -> ${etatCf.etat}`);
    await signaler(site, etatCf);
  } catch (e) {
    console.error(e);
    await signaler(site, { etat: "erreur", detail: String(e.message || e).slice(0, 300) });
  }
}

if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `fichiers=${modifies.join(" ")}\n`);
