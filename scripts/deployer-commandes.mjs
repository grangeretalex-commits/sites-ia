// Met en ligne le Worker « commandes » (questionnaire + espace d'administration) et sa base D1.
//
// Variables d'environnement requises : CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, ADMIN_MOT_DE_PASSE.
// Optionnelles : MARQUE (nom affiché en haut des pages), RESEND_API_KEY et EXPEDITEUR
// (envoi par e-mail des messages de contact ; sans eux, les messages restent visibles dans /admin/messages).
// Le jeton doit avoir les droits Workers Scripts : Edit et D1 : Edit.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { ficheDepuisSite } from "../workers/commandes/src/assistant.js";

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

// 2. Configuration générée (fichier ignoré par git) : identifiant de la base et variables.
//    DESTINATAIRES associe chaque site client à l'e-mail qui reçoit ses messages de contact.
//    fiches.json (non versionné avec son contenu réel) : informations de chaque site pour l'assistant IA.
const destinataires = {};
const fiches = {};
for (const f of fs.existsSync("clients") ? fs.readdirSync("clients") : []) {
  if (!f.endsWith(".site.json")) continue;
  const site = JSON.parse(fs.readFileSync(path.join("clients", f), "utf8"));
  destinataires[site.slug] = site.entreprise.email;
  fiches[site.slug] = ficheDepuisSite(site);
}
fs.writeFileSync(path.join(dossier, "src", "fiches.json"), JSON.stringify(fiches));
console.log(`Sites acceptés par le formulaire de contact : ${Object.keys(destinataires).join(", ") || "aucun"}`);
const vars = { DESTINATAIRES: JSON.stringify(destinataires) };
if (process.env.MARQUE) vars.MARQUE = process.env.MARQUE;
if (process.env.EXPEDITEUR) vars.EXPEDITEUR = process.env.EXPEDITEUR;
if (process.env.ALERTE_EMAIL) vars.ALERTE_EMAIL = process.env.ALERTE_EMAIL;
const config =
  fs.readFileSync(path.join(dossier, "wrangler.toml"), "utf8").replace("A_RENSEIGNER", base.uuid) +
  "\n[vars]\n" +
  Object.entries(vars).map(([k, v]) => `${k} = ${JSON.stringify(v)}`).join("\n") +
  "\n";
const configGeneree = path.join(dossier, "wrangler.genere.toml");
fs.writeFileSync(configGeneree, config);

// 3. Tables : applique les migrations pas encore passées.
wrangler(["d1", "migrations", "apply", NOM_BASE, "--remote", "--config", configGeneree], { stdio: "inherit" });

// 4. Déploiement, avec le mot de passe d'administration passé en secret (fichier temporaire hors du dépôt).
const secrets = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "secrets-")), "secrets.json");
const valeursSecretes = { ADMIN_MOT_DE_PASSE: process.env.ADMIN_MOT_DE_PASSE };
if (process.env.RESEND_API_KEY) valeursSecretes.RESEND_API_KEY = process.env.RESEND_API_KEY;
if (process.env.STRIPE_SECRET_KEY) valeursSecretes.STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY;
// Assistant IA des sites (Claude Haiku, plafonné) : même clé que la génération des sites.
if (process.env.ANTHROPIC_API_KEY) valeursSecretes.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
// GitHub interdit les noms de secret commençant par GITHUB_ : on accepte plusieurs noms côté dépôt.
const nomsJeton = ["JETON_DECLENCHEUR", "DECLENCHEUR_GITHUB", "DECLENCHEUR", "JETON_GITHUB"];
const nomJeton = nomsJeton.find((n) => process.env[n]);
if (nomJeton) {
  valeursSecretes.GITHUB_DECLENCHEUR = process.env[nomJeton];
  console.log(`Jeton de déclenchement trouvé (secret ${nomJeton}) : génération immédiate activée.`);
} else {
  console.log("Pas de jeton de déclenchement : génération toutes les heures.");
}
fs.writeFileSync(secrets, JSON.stringify(valeursSecretes), { mode: 0o600 });
const args = ["deploy", "--config", configGeneree, "--secrets-file", secrets];
let sortie;
try {
  sortie = wrangler(args);
} finally {
  fs.rmSync(path.dirname(secrets), { recursive: true, force: true });
}
console.log(sortie);

let adresse = sortie.match(/https:\/\/\S+\.workers\.dev/)?.[0];

// 5. Stripe : crée une seule fois les points de réception des événements (webhooks), puis redéploie
//    avec leurs secrets. Stripe ne redonne jamais un secret : on ne crée un point que s'il n'existe pas.
//    - /stripe/webhook : paiements et abonnements des clients d'EasyWeb ;
//    - /stripe/webhook-connect : ventes des boutiques, encaissées sur les comptes Stripe des commerçants
//      (demande Stripe Connect activé ; sinon la boutique vérifie quand même le paiement au retour du client).
if (process.env.STRIPE_SECRET_KEY && adresse) {
  const auth = { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}` };
  const liste = await (await fetch("https://api.stripe.com/v1/webhook_endpoints?limit=100", { headers: auth })).json();
  if (liste.error) throw new Error(`Stripe : ${liste.error.message}`);
  const points = [
    { chemin: "/stripe/webhook", secret: "STRIPE_WEBHOOK_SECRET", description: "Commandes : paiements et abonnements",
      evenements: ["checkout.session.completed", "invoice.paid", "invoice.payment_failed", "customer.subscription.deleted"] },
    { chemin: "/stripe/webhook-connect", secret: "STRIPE_CONNECT_WEBHOOK_SECRET", description: "Boutiques : ventes des commerçants", connect: true, facultatif: true,
      evenements: ["checkout.session.completed", "checkout.session.async_payment_succeeded", "checkout.session.expired", "account.updated"] },
  ];
  const nouveaux = {};
  for (const p of points) {
    const cible = `${adresse}${p.chemin}`;
    if (liste.data.some((w) => w.url === cible)) {
      console.log(`Webhook Stripe déjà en place : ${cible}`);
      continue;
    }
    const params = new URLSearchParams({ url: cible, description: p.description });
    if (p.connect) params.append("connect", "true");
    for (const e of p.evenements) params.append("enabled_events[]", e);
    const w = await (await fetch("https://api.stripe.com/v1/webhook_endpoints", { method: "POST", headers: auth, body: params })).json();
    if (w.error) {
      if (p.facultatif) { console.log(`Webhook ${p.chemin} non créé (${w.error.message}) : à refaire quand Stripe Connect sera activé.`); continue; }
      throw new Error(`Stripe : ${w.error.message}`);
    }
    nouveaux[p.secret] = w.secret;
    console.log(`Webhook Stripe créé : ${cible}`);
  }
  if (Object.keys(nouveaux).length) {
    const dossierSecrets = fs.mkdtempSync(path.join(os.tmpdir(), "secrets-"));
    const fichier = path.join(dossierSecrets, "secrets.json");
    fs.writeFileSync(fichier, JSON.stringify({ ...valeursSecretes, ...nouveaux }), { mode: 0o600 });
    try {
      wrangler(["deploy", "--config", configGeneree, "--secrets-file", fichier]);
    } finally {
      fs.rmSync(dossierSecrets, { recursive: true, force: true });
    }
  }
}

console.log(adresse ? `Questionnaire en ligne : ${adresse}\nAdministration : ${adresse}/admin` : "Adresse non trouvée dans la sortie.");
if (process.env.GITHUB_STEP_SUMMARY && adresse) {
  fs.appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    `## Commandes en ligne\n\n- Questionnaire : ${adresse}\n- Administration : ${adresse}/admin\n- Formulaires de contact (FORM_ENDPOINT) : ${adresse}/contact\n`,
  );
}
