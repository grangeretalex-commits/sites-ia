// Surveillance en ligne : vérifie, depuis GitHub, que le service des commandes et chaque site client répondent.
// Lancée après chaque mise en ligne et toutes les 6 heures (workflow « Surveillance en ligne »).
// Lecture seule (aucune commande, aucun message envoyé). Un problème fait échouer l'exécution : GitHub prévient Alex.
//
// Usage : node scripts/surveiller.mjs   (variable optionnelle COMMANDES_URL)
import fs from "node:fs";
import path from "node:path";
import { Site } from "./schema.mjs";

const BASE = (process.env.COMMANDES_URL || "https://commandes.pingouin2311.workers.dev").replace(/\/$/, "");
const attendre = (ms) => new Promise((r) => setTimeout(r, ms));
const decoder = (t) => t.replace(/&#39;|&#x27;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

/** GET avec 3 essais (un site tout juste déployé peut mettre quelques secondes à répondre). */
async function lire(url) {
  let derniere;
  for (let essai = 0; essai < 3; essai++) {
    try {
      const r = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(15000), headers: { "User-Agent": "surveillance-sites" } });
      const texte = await r.text();
      if (r.status < 500) return { statut: r.status, texte };
      derniere = `HTTP ${r.status}`;
    } catch (e) {
      derniere = e.message;
    }
    if (essai < 2) await attendre(5000);
  }
  return { statut: 0, texte: "", erreur: derniere };
}

const lignes = [];
let problemes = 0;
function noter(quoi, url, ok, detail = "") {
  if (!ok) problemes++;
  lignes.push(`| ${ok ? "✅" : "❌"} | ${quoi} | ${url} | ${detail.replace(/\|/g, "/")} |`);
  console.log(`${ok ? "OK " : "KO "} ${quoi} ${url} ${detail}`);
}

// ---------- Service des commandes ----------
{
  const q = await lire(`${BASE}/`);
  noter("Questionnaire", `${BASE}/`, q.statut === 200 && q.texte.includes("<form"), q.erreur || `HTTP ${q.statut}`);
}

// ---------- Sites clients ----------
// Adresse réelle de chaque projet Pages (Cloudflare ajoute un suffixe quand le nom est déjà pris ailleurs,
// ex. demo-plomberie-bkz.pages.dev) : lue dans l'API Cloudflare si les accès sont fournis.
const sousDomaines = new Map();
if (process.env.CLOUDFLARE_API_TOKEN && process.env.CLOUDFLARE_ACCOUNT_ID) {
  for (let page = 1; page < 20; page++) {
    const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/pages/projects?page=${page}&per_page=10`, {
      headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` },
    }).then((x) => x.json()).catch(() => null);
    if (!r?.success) { console.warn("Liste des projets Cloudflare indisponible : adresses par défaut."); break; }
    for (const p of r.result) sousDomaines.set(p.name, p.subdomain);
    if (r.result.length < 10) break;
  }
}
const fiches = fs.readdirSync("clients").filter((f) => f.endsWith(".site.json")).sort();
for (const f of fiches) {
  const site = Site.parse(JSON.parse(fs.readFileSync(path.join("clients", f), "utf8")));
  const projet = site.projet_pages ?? `site-${site.slug}`.slice(0, 58);
  const adresse = `https://${sousDomaines.get(projet) ?? `${projet}.pages.dev`}`;
  const nom = site.entreprise.nom;
  const accueil = await lire(`${adresse}/`);
  const texte = decoder(accueil.texte);
  // Un site mis hors ligne (abonnement résilié) montre une page « momentanément indisponible » : c'est attendu.
  const horsLigne = texte.includes("Ce site est momentanément indisponible."); // texte exact de deployer.mjs (pageIndisponible)
  noter(nom, `${adresse}/`, accueil.statut === 200 && (texte.includes(nom) || horsLigne), accueil.erreur || `HTTP ${accueil.statut}${horsLigne ? " (hors ligne)" : ""}`);
  if (accueil.statut !== 200 || horsLigne) continue;

  if (site.formule === "boutique") {
    const api = await lire(`${BASE}/api/sites/${site.slug}/boutique`);
    let n = -1;
    try { n = JSON.parse(api.texte).articles.length; } catch {}
    noter(`${nom} · catalogue`, `${BASE}/api/sites/${site.slug}/boutique`, api.statut === 200 && n >= 0, api.erreur || `HTTP ${api.statut}, ${n} article(s)`);
    const page = await lire(`${adresse}/boutique/`);
    noter(`${nom} · boutique`, `${adresse}/boutique/`, page.statut === 200, page.erreur || `HTTP ${page.statut}`);
    // Première page article du plan du site (créée à la construction).
    const plan = await lire(`${adresse}/sitemap.xml`);
    const article = plan.texte.match(/<loc>([^<]+\/boutique\/\d+-[^<]*)<\/loc>/)?.[1];
    if (article) {
      const p = await lire(article);
      noter(`${nom} · page article`, article, p.statut === 200 && p.texte.includes('"Product"'), p.erreur || `HTTP ${p.statut}`);
    }
  }
  if (site.domaine) {
    const d = `https://${site.domaine.replace(/^https?:\/\//, "")}/`;
    const r = await lire(d);
    noter(`${nom} · domaine`, d, r.statut === 200, r.erreur || `HTTP ${r.statut}`);
  }
}

// ---------- Sauvegarde de nuit ----------
// Lancée chaque nuit par le cron du service des commandes : une sauvegarde réussie doit dater de moins de 48 h.
if (process.env.GITHUB_TOKEN && process.env.GITHUB_REPOSITORY) {
  const url = `https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/actions/workflows/sauvegarde.yml/runs?status=success&per_page=1`;
  const r = await fetch(url, { headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json" } }).then((x) => x.json()).catch(() => null);
  const derniere = r?.workflow_runs?.[0]?.created_at;
  const heures = derniere ? (Date.now() - Date.parse(derniere)) / 3600000 : Infinity;
  noter("Sauvegarde de la base", "workflow « Sauvegarde des données »", heures < 48, derniere ? `dernière réussie il y a ${Math.round(heures)} h` : "aucune sauvegarde réussie trouvée");
}

const resume = [
  `## Surveillance en ligne : ${problemes ? `${problemes} problème(s)` : "tout répond"}`,
  "",
  "| | Quoi | Adresse | Détail |",
  "| --- | --- | --- | --- |",
  ...lignes,
].join("\n");
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, resume + "\n");
if (problemes) {
  console.error(`\n${problemes} problème(s) détecté(s).`);
  process.exit(1);
}
