// Modifications demandées par écrit par les artisans (espace client -> « Modifier mon site »).
//
// MODE=proposer : chaque demande en attente -> Claude modifie la fiche du site -> aperçu en ligne
//                 (branche Cloudflare Pages « apercu-<n> ») -> l'artisan publie ou annule depuis son espace.
// MODE=publier  : chaque modification acceptée -> fiche écrite dans clients/ (le workflow la pousse,
//                 puis « Mise en ligne des sites » la déploie).
//
// Variables : ANTHROPIC_API_KEY, ADMIN_MOT_DE_PASSE, CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, COMMANDES_URL.
// Écrit dans GITHUB_OUTPUT : fichiers=<fiches modifiées> (mode publier).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { Site, TextesIA, TextesPremium } from "./schema.mjs";
import { OPTIONS, miseEnPage } from "./mise-en-page.mjs";
import { noterDepense } from "./depense-ia.mjs";

// Mise en page à enregistrer : seulement les choix demandés (ou déjà imposés), le reste reste automatique.
function retenue(actuel, sortie) {
  const courant = miseEnPage(actuel);
  const auto = miseEnPage({ ...actuel, style: sortie.style, mise_en_page: undefined });
  const garde = {};
  for (const [k, v] of Object.entries(sortie.mise_en_page)) {
    const voulu = v !== courant[k] || actuel.mise_en_page?.[k] === v;
    if (voulu && v !== auto[k]) garde[k] = v;
  }
  return Object.keys(garde).length ? garde : undefined;
}

const MODE = process.env.MODE === "publier" ? "publier" : "proposer";
const BASE = (process.env.COMMANDES_URL || "https://commandes.pingouin2311.workers.dev").replace(/\/$/, "");
const entetes = {
  Authorization: `Basic ${Buffer.from(`generateur:${process.env.ADMIN_MOT_DE_PASSE}`).toString("base64")}`,
  "X-Generateur": "1",
};
const signaler = (id, corps) =>
  fetch(`${BASE}/admin/api/modification/${id}`, { method: "POST", headers: { ...entetes, "Content-Type": "application/json" }, body: JSON.stringify(corps) });

const reponse = await fetch(`${BASE}/admin/api/modifications?statut=${MODE === "publier" ? "a_publier" : "en_attente"}`, { headers: entetes });
if (!reponse.ok) throw new Error(`Service de commandes : ${reponse.status}`);
const demandes = await reponse.json();
if (demandes.length === 0) {
  console.log("Aucune demande.");
  process.exit(0);
}
const fiche = (slug) => path.join("clients", `${slug}.site.json`);

// ---------- Publication ----------
if (MODE === "publier") {
  const ecrits = [];
  for (const d of demandes) {
    try {
      const site = Site.parse(JSON.parse(d.proposition));
      if (site.slug !== d.site || !fs.existsSync(fiche(d.site))) throw new Error("fiche introuvable");
      const avant = fs.readFileSync(fiche(d.site), "utf8");
      fs.writeFileSync(fiche(d.site), JSON.stringify(site, null, 2));
      // Mise en ligne tout de suite (un push fait par le workflow ne relance pas « Mise en ligne des sites »).
      const dep = spawnSync(process.execPath, ["scripts/deployer.mjs", fiche(d.site)], { stdio: "inherit" });
      if (dep.status !== 0) {
        fs.writeFileSync(fiche(d.site), avant);
        throw new Error("mise en ligne impossible");
      }
      ecrits.push(fiche(d.site));
      await signaler(d.id, { statut: "publiee", explication: "C'est en ligne : votre site est à jour." });
    } catch (e) {
      console.error(`Modification n°${d.id} :`, e.message);
      await signaler(d.id, { statut: "echec", explication: "La publication a échoué. Notre équipe est prévenue et s'en occupe." });
    }
  }
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `fichiers=${ecrits.join(" ")}\n`);
  process.exit(0);
}

// ---------- Proposition ----------
if (!process.env.ANTHROPIC_API_KEY) {
  console.log("ANTHROPIC_API_KEY absent : modifications désactivées.");
  process.exit(0);
}
const client = new Anthropic();
const racine = path.resolve(".");
const wrangler = path.join(racine, "node_modules", "wrangler", "bin", "wrangler.js");

const SYSTEME = `Tu modifies le site vitrine d'une petite entreprise française à la demande de son gérant.
Tu reçois la fiche actuelle du site (JSON) et la demande, écrite vite, parfois sans ponctuation.
Règles :
- Applique la demande, et seulement elle : ne réécris pas ce qui n'est pas concerné.
- Tu peux modifier les textes, les horaires, la zone d'intervention, les couleurs (#rrggbb), le style, l'animation et la mise en page
  (hero : carte, centre, magazine ou plein ; services : grille, liste ou colonne ; entete : classique, centre ou flottant ;
  decor : droit, vague, biseau ou defilant ; ordre : classique, presentation ou confiance).
- Garde le même ton, une orthographe soignée, et le référencement local (ville, zone).
- N'invente aucun fait que le gérant n'a pas donné (prix, chiffres, certifications, avis).
- Refuse (acceptee = false) si la demande : change le téléphone, l'adresse, l'e-mail, le nom ou les photos (notre équipe s'en charge) ;
  demande une fonction qui n'existe pas (boutique en ligne, paiement, espace membre…) ; est trompeuse, illégale ou insultante ;
  ou n'est pas compréhensible. Dans ce cas, renvoie le contenu inchangé.
- « explication » : 1 à 2 phrases au gérant, en le vouvoyant, qui disent ce qui a changé (ou pourquoi ce n'est pas possible).`;

for (const d of demandes) {
  console.log(`\n=== Modification n°${d.id} (${d.site}) : ${d.demande}`);
  try {
    if (!fs.existsSync(fiche(d.site))) throw new Error("fiche du site introuvable");
    const actuel = Site.parse(JSON.parse(fs.readFileSync(fiche(d.site), "utf8")));
    const Textes = actuel.textes.pages_services ? TextesPremium : TextesIA;
    const Reponse = z.object({
      acceptee: z.boolean(),
      explication: z.string(),
      horaires: Site.shape.entreprise.shape.horaires,
      zone_intervention: z.array(z.string()),
      couleurs: z.object({ principale: z.string().describe("#rrggbb"), accent: z.string().describe("#rrggbb") }),
      style: Site.shape.style.unwrap(),
      animation: Site.shape.animation.unwrap(),
      mise_en_page: z.object(Object.fromEntries(Object.entries(OPTIONS).map(([k, v]) => [k, z.enum(v)]))),
      textes: Textes,
    });
    const { $schema, ...schema } = z.toJSONSchema(Reponse);
    const modifiable = {
      horaires: actuel.entreprise.horaires,
      zone_intervention: actuel.entreprise.zone_intervention,
      couleurs: actuel.couleurs,
      style: actuel.style,
      animation: actuel.animation,
      mise_en_page: miseEnPage(actuel),
      textes: actuel.textes,
    };
    const r = await client.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 20000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: { type: "json_schema", schema } },
      system: SYSTEME,
      messages: [
        {
          role: "user",
          content: `Entreprise : ${actuel.entreprise.nom}, ${actuel.entreprise.metier} à ${actuel.entreprise.ville}.\n\nContenu actuel :\n${JSON.stringify(modifiable, null, 2)}\n\nDemande du gérant :\n${d.demande}`,
        },
      ],
    });
    await noterDepense({ source: "modification", site: d.site, modele: r.model || "claude-opus-5-5", usage: r.usage });
    if (r.stop_reason !== "end_turn") throw new Error(`réponse incomplète (${r.stop_reason})`);
    const sortie = Reponse.parse(JSON.parse(r.content.filter((b) => b.type === "text").map((b) => b.text).join("")));
    console.log(`Jetons : ${r.usage.input_tokens} en entrée, ${r.usage.output_tokens} en sortie.`);
    if (!sortie.acceptee) {
      await signaler(d.id, { statut: "refusee", explication: sortie.explication });
      continue;
    }
    const hex = (v, defaut) => (/^#[0-9a-f]{6}$/i.test(v) ? v : defaut);
    // Les faits (nom, contact, adresse, photos, avis, adresse du site) ne changent jamais ici.
    const propose = Site.parse({
      ...actuel,
      entreprise: { ...actuel.entreprise, horaires: sortie.horaires, zone_intervention: sortie.zone_intervention },
      couleurs: { principale: hex(sortie.couleurs.principale, actuel.couleurs.principale), accent: hex(sortie.couleurs.accent, actuel.couleurs.accent) },
      style: sortie.style,
      animation: sortie.animation,
      mise_en_page: retenue(actuel, sortie),
      textes: sortie.textes,
    });

    // Aperçu : même projet Pages, branche dédiée (adresse apercu-<n>.<projet>.pages.dev, non indexée).
    const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "modif-")), `${d.site}.site.json`);
    fs.writeFileSync(tmp, JSON.stringify(propose, null, 2));
    execFileSync(process.execPath, [path.join(racine, "scripts", "construire.mjs"), tmp], { stdio: "inherit" });
    const projet = propose.projet_pages ?? `site-${propose.slug}`.slice(0, 58);
    const branche = `apercu-${d.id}`;
    const dep = spawnSync(process.execPath, [wrangler, "pages", "deploy", path.join("dist", propose.slug), `--project-name=${projet}`, `--branch=${branche}`, "--commit-dirty=true"], { encoding: "utf8" });
    process.stdout.write(dep.stdout ?? "");
    process.stderr.write(dep.stderr ?? "");
    if (dep.status !== 0) throw new Error("mise en ligne de l'aperçu impossible");
    await signaler(d.id, { statut: "prete", explication: sortie.explication, apercu: `https://${branche}.${projet}.pages.dev`, proposition: propose });
  } catch (e) {
    console.error(`Modification n°${d.id} :`, e.message);
    await signaler(d.id, { statut: "echec", explication: "La modification n'a pas pu être préparée. Notre équipe est prévenue et s'en occupe." });
  }
}
