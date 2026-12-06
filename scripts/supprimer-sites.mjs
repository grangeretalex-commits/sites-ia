// Supprime les sites demandés depuis l'administration (/admin/supprimer/<site>) :
// projet Cloudflare Pages, fiche clients/<…>.site.json et photos clients/photos/<slug>/.
// Lancé par le workflow « Suppression des sites » (tout de suite après la demande, puis chaque heure).
// Variables : ADMIN_MOT_DE_PASSE, CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, COMMANDES_URL.
// Écrit dans GITHUB_OUTPUT : sites=<sites supprimés>, pour enregistrer le retrait des fiches dans le dépôt.
import fs from "node:fs";
import path from "node:path";

const BASE = (process.env.COMMANDES_URL || "https://commandes.pingouin2311.workers.dev").replace(/\/$/, "");
const entetes = {
  Authorization: `Basic ${Buffer.from(`generateur:${process.env.ADMIN_MOT_DE_PASSE}`).toString("base64")}`,
  "X-Generateur": "1",
};
const signaler = (site, corps) =>
  fetch(`${BASE}/admin/api/suppression/${site}`, { method: "POST", headers: { ...entetes, "Content-Type": "application/json" }, body: JSON.stringify(corps) });

const reponse = await fetch(`${BASE}/admin/api/suppressions`, { headers: entetes });
if (!reponse.ok) throw new Error(`Service de commandes : ${reponse.status}`);
const demandes = await reponse.json();
if (!demandes.length) console.log("Aucun site à supprimer.");

const supprimes = [];
for (const { site } of demandes) {
  console.log(`\n=== Suppression de ${site}`);
  try {
    const fichier = fs.readdirSync("clients").filter((f) => f.endsWith(".site.json")).map((f) => path.join("clients", f))
      .find((f) => JSON.parse(fs.readFileSync(f, "utf8")).slug === site);
    const fiche = fichier ? JSON.parse(fs.readFileSync(fichier, "utf8")) : null;
    const projet = fiche?.projet_pages ?? `site-${site}`.slice(0, 58);
    // Projet Pages (et son adresse .pages.dev) ; déjà absent : rien à faire.
    const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/pages/projects/${projet}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` },
    });
    if (!r.ok && r.status !== 404) {
      const corps = await r.json().catch(() => ({}));
      throw new Error(corps.errors?.[0]?.message || `Cloudflare ${r.status}`);
    }
    console.log(`Projet Pages ${projet} : ${r.status === 404 ? "déjà absent" : "supprimé"}`);
    if (fichier) fs.rmSync(fichier);
    fs.rmSync(path.join("clients", "photos", site), { recursive: true, force: true });
    supprimes.push(site);
    await signaler(site, { ok: true });
  } catch (e) {
    console.error(`Échec : ${e.message}`);
    await signaler(site, { ok: false, detail: e.message });
  }
}
if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `sites=${supprimes.join(" ")}\n`);
