// Contenu dynamique des sites clients (base D1) et espace de l'artisan.
//
// Public, appelé par les sites clients :
//   GET  /api/sites/<site>/contenu       annonce, actualités, avis publiés (JSON, lisible par tous)
//   POST /api/sites/<site>/avis          avis d'un visiteur, publié après accord de l'artisan
//   POST /api/sites/<site>/rendez-vous   demande de rendez-vous
// Espace de l'artisan (mot de passe propre à chaque site) :
//   GET  /espace/<site>                  tableau de bord : rendez-vous, avis, actualités, annonce, messages
//   POST /espace/<site>/…                actions du tableau de bord
// Administration :
//   GET  /admin/espaces                  liste des sites et de leurs accès
//   POST /admin/espaces/<site>/acces     crée ou renouvelle le mot de passe de l'artisan (affiché une fois)

import { page, champ, echapper, html, redirection, envoyerEmail, egaliteConstante, ajouterParam, motDePasseBasic } from "./outils.js";

const STATUTS_RDV = { a_traiter: "À traiter", confirme: "Confirmé", refuse: "Refusé", fait: "Fait" };
const MOMENTS = ["Matin", "Après-midi", "Indifférent"];
const ITERATIONS = 100000; // maximum accepté par PBKDF2 sur Cloudflare Workers

const sitesConnus = (env) => JSON.parse(env.DESTINATAIRES || "{}");

// ---------- Aiguillage ----------

export async function routeDynamique(requete, env, url, marque) {
  const api = url.pathname.match(/^\/api\/sites\/([a-z0-9-]+)\/(contenu|avis|rendez-vous)$/);
  if (api) {
    const [, site, action] = api;
    if (!(site in sitesConnus(env))) return new Response("Site inconnu.", { status: 404, headers: cors() });
    if (requete.method === "OPTIONS") return new Response(null, { status: 204, headers: cors() });
    if (action === "contenu" && requete.method === "GET") return contenu(env, site);
    if (action === "avis" && requete.method === "POST") return nouvelAvis(requete, env, site);
    if (action === "rendez-vous" && requete.method === "POST") return nouveauRendezVous(requete, env, site);
    return new Response("Méthode refusée.", { status: 405 });
  }
  const espace = url.pathname.match(/^\/espace\/([a-z0-9-]+)(\/.*)?$/);
  if (espace) {
    const [, site, reste = ""] = espace;
    if (!(site in sitesConnus(env)) || !(await accesEspace(requete, env, site))) {
      return new Response("Accès réservé : identifiez-vous avec le mot de passe de votre espace.", {
        status: 401,
        headers: { "WWW-Authenticate": `Basic realm="espace-${site}", charset="UTF-8"` },
      });
    }
    if (requete.method === "POST" && requete.headers.get("Origin") !== url.origin) {
      return new Response("Origine refusée.", { status: 403 });
    }
    return espaceArtisan(requete, env, site, reste, marque);
  }
  return null;
}

function cors() {
  return { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST", "Access-Control-Max-Age": "86400" };
}

// ---------- API publique ----------

async function contenu(env, site) {
  const [annonce, actualites, avis] = await Promise.all([
    env.DB.prepare("SELECT texte FROM annonces WHERE site = ?").bind(site).first(),
    env.DB.prepare("SELECT titre, texte, publie_le FROM actualites WHERE site = ? ORDER BY id DESC LIMIT 6").bind(site).all(),
    env.DB.prepare("SELECT auteur, note, texte, recu_le FROM avis WHERE site = ? AND statut = 'publie' ORDER BY id DESC LIMIT 12").bind(site).all(),
  ]);
  return Response.json(
    { annonce: annonce?.texte || null, actualites: actualites.results, avis: avis.results },
    { headers: { ...cors(), "Cache-Control": "public, max-age=30" } },
  );
}

async function nouvelAvis(requete, env, site) {
  const f = await requete.formData();
  const retour = requete.headers.get("Referer") || "";
  if (champ(f, "site_web")) return redirection(ajouterParam(retour, "avis", "1", "avis")); // robot
  const auteur = champ(f, "auteur").slice(0, 80);
  const note = Number(champ(f, "note"));
  const texte = champ(f, "texte").slice(0, 1000);
  if (!auteur || !texte || !(note >= 1 && note <= 5)) return redirection(ajouterParam(retour, "avis", "erreur", "avis"));
  await env.DB.prepare("INSERT INTO avis (site, auteur, note, texte) VALUES (?, ?, ?, ?)").bind(site, auteur, Math.round(note), texte).run();
  await alerter(env, site, `Nouvel avis (${note}/5) à valider`, `${auteur} a laissé un avis :\n\n« ${texte} »\n\nPubliez-le ou refusez-le depuis votre espace : ${new URL(requete.url).origin}/espace/${site}`);
  return redirection(ajouterParam(retour, "avis", "1", "avis"));
}

async function nouveauRendezVous(requete, env, site) {
  const f = await requete.formData();
  const retour = requete.headers.get("Referer") || "";
  if (champ(f, "site_web")) return redirection(ajouterParam(retour, "rdv", "1", "rendez-vous"));
  const r = {
    nom: champ(f, "nom").slice(0, 100),
    telephone: champ(f, "telephone").slice(0, 30),
    email: champ(f, "email").slice(0, 200) || null,
    date: champ(f, "date"),
    moment: MOMENTS.includes(champ(f, "moment")) ? champ(f, "moment") : "Indifférent",
    prestation: champ(f, "prestation").slice(0, 200) || null,
    message: champ(f, "message").slice(0, 1500) || null,
  };
  if (!r.nom || !r.telephone || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) {
    return redirection(ajouterParam(retour, "rdv", "erreur", "rendez-vous"));
  }
  await env.DB.prepare(
    "INSERT INTO rendez_vous (site, nom, telephone, email, date_souhaitee, moment, prestation, message) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(site, r.nom, r.telephone, r.email, r.date, r.moment, r.prestation, r.message)
    .run();
  await alerter(
    env,
    site,
    `Demande de rendez-vous de ${r.nom}`,
    `${r.nom} souhaite un rendez-vous le ${dateFr(r.date)} (${r.moment.toLowerCase()}).\n` +
      `Téléphone : ${r.telephone}\nE-mail : ${r.email || "non renseigné"}\nPrestation : ${r.prestation || "non précisée"}\n\n${r.message || ""}\n\n` +
      `Confirmez-le depuis votre espace : ${new URL(requete.url).origin}/espace/${site}`,
    r.email,
  );
  return redirection(ajouterParam(retour, "rdv", "1", "rendez-vous"));
}

// Sans domaine vérifié chez Resend, ALERTE_EMAIL reçoit tout (copie pour le gérant), comme pour /contact.
async function alerter(env, site, sujet, texte, repondreA) {
  const client = sitesConnus(env)[site];
  await envoyerEmail(env, {
    a: env.ALERTE_EMAIL || client,
    repondreA,
    sujet: env.ALERTE_EMAIL ? `[${site}] ${sujet}` : sujet,
    texte: env.ALERTE_EMAIL ? `Site : ${site} (client : ${client})\n\n${texte}` : texte,
  }).catch(() => {});
}

// ---------- Mots de passe des espaces ----------

async function hacher(motDePasse, sel) {
  const cle = await crypto.subtle.importKey("raw", new TextEncoder().encode(motDePasse), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: hex(sel), iterations: ITERATIONS }, cle, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const hex = (s) => Uint8Array.from(s.match(/../g), (h) => parseInt(h, 16));
const aleatoireHex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");

async function accesEspace(requete, env, site) {
  const mdp = motDePasseBasic(requete);
  if (!mdp) return false;
  // L'administrateur peut ouvrir tous les espaces avec son propre mot de passe.
  if (env.ADMIN_MOT_DE_PASSE && egaliteConstante(mdp, env.ADMIN_MOT_DE_PASSE)) return true;
  const ligne = await env.DB.prepare("SELECT hash, sel FROM espaces WHERE site = ?").bind(site).first();
  return !!ligne && egaliteConstante(await hacher(mdp, ligne.sel), ligne.hash);
}

// Mot de passe lisible au téléphone : 3 groupes de 4 caractères sans lettres ambiguës.
function nouveauMotDePasse() {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const v = crypto.getRandomValues(new Uint8Array(12));
  const c = [...v].map((x) => alphabet[x % alphabet.length]).join("");
  return `${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8)}`;
}

// ---------- Administration des accès ----------

export async function adminEspaces(requete, env, url, marque) {
  const acces = url.pathname.match(/^\/admin\/espaces\/([a-z0-9-]+)\/acces$/);
  if (acces && requete.method === "POST") {
    const site = acces[1];
    if (!(site in sitesConnus(env))) return new Response("Site inconnu.", { status: 404 });
    const mdp = nouveauMotDePasse();
    const sel = aleatoireHex(16);
    await env.DB.prepare(
      "INSERT INTO espaces (site, hash, sel) VALUES (?, ?, ?) ON CONFLICT (site) DO UPDATE SET hash = excluded.hash, sel = excluded.sel, cree_le = datetime('now')",
    )
      .bind(site, await hacher(mdp, sel), sel)
      .run();
    const adresse = `${url.origin}/espace/${site}`;
    return html(
      page(marque, `Accès de ${site}`,
        `<p>À transmettre à l'artisan (ce mot de passe ne sera plus affiché) :</p>
         <p style="font-size:1.15rem">Adresse : <a href="${adresse}">${adresse}</a><br>
         Identifiant : <strong>${echapper(site)}</strong><br>Mot de passe : <strong><code>${mdp}</code></strong></p>
         <p class="aide">Un nouveau clic sur « Créer l'accès » remplace ce mot de passe.</p>
         <p><a href="/admin/espaces">← Espaces clients</a></p>`),
    );
  }
  if (url.pathname === "/admin/espaces" && requete.method === "GET") {
    const { results } = await env.DB.prepare(
      `SELECT s.site, s.cree_le,
         (SELECT COUNT(*) FROM rendez_vous r WHERE r.site = s.site AND r.statut = 'a_traiter') AS rdv,
         (SELECT COUNT(*) FROM avis a WHERE a.site = s.site AND a.statut = 'en_attente') AS avis
       FROM espaces s`,
    ).all();
    const infos = Object.fromEntries(results.map((r) => [r.site, r]));
    const lignes = Object.entries(sitesConnus(env))
      .map(([site, email]) => {
        const i = infos[site];
        return `<tr><td><strong>${echapper(site)}</strong><br><small>${echapper(email)}</small></td>
          <td>${i ? `Créé le ${echapper(i.cree_le)}` : "Pas encore d'accès"}</td>
          <td>${i ? `${i.rdv} rendez-vous à traiter<br>${i.avis} avis à valider` : ""}</td>
          <td><a href="/espace/${site}">Ouvrir l'espace</a>
            <form method="post" action="/admin/espaces/${site}/acces"><button>${i ? "Nouveau mot de passe" : "Créer l'accès"}</button></form></td></tr>`;
      })
      .join("");
    return html(
      page(marque, "Espaces clients",
        `<p><a href="/admin">← Commandes</a></p>
         <p>Chaque artisan a son espace pour gérer ses rendez-vous, ses avis, ses actualités et le bandeau d'information de son site.</p>
         <table><tr><th>Site</th><th>Accès</th><th>En attente</th><th></th></tr>${lignes}</table>`),
    );
  }
  return null;
}

// ---------- Espace de l'artisan ----------

async function espaceArtisan(requete, env, site, reste, marque) {
  const retour = redirection(`/espace/${site}`);
  if (requete.method === "POST") {
    const f = requete.headers.get("Content-Type") ? await requete.formData() : new FormData();
    if (reste === "/annonce") {
      const texte = champ(f, "texte").slice(0, 300);
      if (texte) {
        await env.DB.prepare(
          "INSERT INTO annonces (site, texte) VALUES (?, ?) ON CONFLICT (site) DO UPDATE SET texte = excluded.texte, modifie_le = datetime('now')",
        ).bind(site, texte).run();
      } else {
        await env.DB.prepare("DELETE FROM annonces WHERE site = ?").bind(site).run();
      }
      return retour;
    }
    if (reste === "/actualites") {
      const titre = champ(f, "titre").slice(0, 120);
      const texte = champ(f, "texte").slice(0, 1500);
      if (titre && texte) await env.DB.prepare("INSERT INTO actualites (site, titre, texte) VALUES (?, ?, ?)").bind(site, titre, texte).run();
      return retour;
    }
    let m = reste.match(/^\/actualites\/(\d+)\/supprimer$/);
    if (m) {
      await env.DB.prepare("DELETE FROM actualites WHERE id = ? AND site = ?").bind(Number(m[1]), site).run();
      return retour;
    }
    m = reste.match(/^\/avis\/(\d+)\/(publie|refuse|en_attente)$/);
    if (m) {
      await env.DB.prepare("UPDATE avis SET statut = ? WHERE id = ? AND site = ?").bind(m[2], Number(m[1]), site).run();
      return retour;
    }
    m = reste.match(/^\/rendez-vous\/(\d+)$/);
    if (m) {
      const statut = champ(f, "statut");
      if (statut in STATUTS_RDV) {
        await env.DB.prepare("UPDATE rendez_vous SET statut = ? WHERE id = ? AND site = ?").bind(statut, Number(m[1]), site).run();
      }
      return retour;
    }
    return new Response("Action inconnue.", { status: 404 });
  }
  if (reste !== "" && reste !== "/") return new Response("Page introuvable.", { status: 404 });

  const q = (sql) => env.DB.prepare(sql).bind(site);
  const [annonce, rdv, avis, actualites, messages] = await Promise.all([
    q("SELECT texte FROM annonces WHERE site = ?").first(),
    q("SELECT * FROM rendez_vous WHERE site = ? ORDER BY statut = 'a_traiter' DESC, date_souhaitee, id DESC LIMIT 100").all(),
    q("SELECT * FROM avis WHERE site = ? ORDER BY statut = 'en_attente' DESC, id DESC LIMIT 100").all(),
    q("SELECT * FROM actualites WHERE site = ? ORDER BY id DESC LIMIT 50").all(),
    q("SELECT recu_le, nom, telephone, email, message FROM messages WHERE site = ? ORDER BY id DESC LIMIT 50").all(),
  ]);

  const lignesRdv = rdv.results
    .map(
      (r) => `<tr${r.statut === "a_traiter" ? ' class="neuf"' : ""}><td><strong>${dateFr(r.date_souhaitee)}</strong><br>${echapper(r.moment)}</td>
        <td>${echapper(r.nom)}<br><a href="tel:${echapper(r.telephone)}">${echapper(r.telephone)}</a>${r.email ? `<br><a href="mailto:${echapper(r.email)}">${echapper(r.email)}</a>` : ""}</td>
        <td>${echapper(r.prestation || "")}${r.message ? `<br><small style="white-space:pre-wrap">${echapper(r.message)}</small>` : ""}</td>
        <td><form method="post" action="/espace/${site}/rendez-vous/${r.id}"><select name="statut" onchange="this.form.submit()">${Object.entries(STATUTS_RDV)
          .map(([k, v]) => `<option value="${k}" ${k === r.statut ? "selected" : ""}>${v}</option>`)
          .join("")}</select></form></td></tr>`,
    )
    .join("");
  const lignesAvis = avis.results
    .map((a) => {
      const bouton = (statut, libelle) => `<form method="post" action="/espace/${site}/avis/${a.id}/${statut}" style="display:inline"><button class="petit">${libelle}</button></form>`;
      const etat = { en_attente: "<strong>À valider</strong>", publie: "En ligne", refuse: "Refusé" }[a.statut];
      return `<tr${a.statut === "en_attente" ? ' class="neuf"' : ""}><td>${"★".repeat(a.note)}${"☆".repeat(5 - a.note)}<br>${echapper(a.auteur)}</td>
        <td style="white-space:pre-wrap">${echapper(a.texte)}</td><td>${etat}<br>
        ${a.statut !== "publie" ? bouton("publie", "Publier") : ""} ${a.statut !== "refuse" ? bouton("refuse", a.statut === "publie" ? "Retirer" : "Refuser") : ""}</td></tr>`;
    })
    .join("");
  const listeActus = actualites.results
    .map(
      (a) => `<li><strong>${echapper(a.titre)}</strong> <small>(${dateFr(a.publie_le.slice(0, 10))})</small>
        <form method="post" action="/espace/${site}/actualites/${a.id}/supprimer" style="display:inline" onsubmit="return confirm('Supprimer cette actualité ?')"><button class="petit">Supprimer</button></form>
        <br><span style="white-space:pre-wrap">${echapper(a.texte)}</span></li>`,
    )
    .join("");
  const lignesMessages = messages.results
    .map(
      (m) => `<tr><td>${echapper(m.recu_le)}</td><td>${echapper(m.nom)}<br><a href="tel:${echapper(m.telephone)}">${echapper(m.telephone)}</a>${m.email ? `<br><a href="mailto:${echapper(m.email)}">${echapper(m.email)}</a>` : ""}</td><td style="white-space:pre-wrap">${echapper(m.message)}</td></tr>`,
    )
    .join("");
  const aTraiter = rdv.results.filter((r) => r.statut === "a_traiter").length;
  const aValider = avis.results.filter((a) => a.statut === "en_attente").length;

  return html(
    page(`${marque} · Espace client`, "Mon site",
      `<style>body{max-width:60rem}.neuf{background:#fff8e6}.petit{padding:.3rem .7rem;font-size:.85rem;margin:.2rem 0}
        section{margin:2rem 0}h2{font-size:1.25rem;border-bottom:2px solid #1f4e79;padding-bottom:.3rem}ul.actus{padding-left:1.1rem}ul.actus li{margin-bottom:1rem}
        .resume{display:flex;gap:1rem;flex-wrap:wrap}.resume a{flex:1;min-width:10rem;background:#f2f5f9;border-radius:.6rem;padding:1rem;text-decoration:none;color:inherit}.resume strong{font-size:1.6rem;display:block}</style>
      <div class="resume">
        <a href="#rendez-vous"><strong>${aTraiter}</strong>rendez-vous à traiter</a>
        <a href="#avis"><strong>${aValider}</strong>avis à valider</a>
        <a href="#messages"><strong>${messages.results.length}</strong>messages reçus</a>
      </div>

      <section id="rendez-vous"><h2>Demandes de rendez-vous</h2>
        ${lignesRdv ? `<table><tr><th>Date souhaitée</th><th>Client</th><th>Demande</th><th>État</th></tr>${lignesRdv}</table>` : "<p>Aucune demande pour l'instant.</p>"}
        <p class="aide">Appelez le client pour fixer l'heure, puis passez la demande à « Confirmé ».</p></section>

      <section id="avis"><h2>Avis clients</h2>
        ${lignesAvis ? `<table><tr><th>Note</th><th>Avis</th><th>État</th></tr>${lignesAvis}</table>` : "<p>Aucun avis pour l'instant.</p>"}
        <p class="aide">Un avis n'apparaît sur votre site qu'après avoir cliqué sur « Publier ».</p></section>

      <section id="actualites"><h2>Actualités</h2>
        <form method="post" action="/espace/${site}/actualites">
          <label>Titre<input name="titre" maxlength="120" required placeholder="Ex. : Nouveau : pose de pompes à chaleur"></label>
          <label>Texte<textarea name="texte" rows="4" maxlength="1500" required></textarea></label>
          <button>Publier sur le site</button></form>
        ${listeActus ? `<ul class="actus">${listeActus}</ul>` : ""}</section>

      <section id="annonce"><h2>Bandeau d'information</h2>
        <form method="post" action="/espace/${site}/annonce">
          <label>Message affiché en haut du site <small>Ex. : « Fermé du 23 au 31 décembre, urgences au 06… ». Videz le champ pour le retirer.</small>
          <input name="texte" maxlength="300" value="${echapper(annonce?.texte || "")}"></label>
          <button>Enregistrer</button></form></section>

      <section id="messages"><h2>Messages de contact</h2>
        ${lignesMessages ? `<table><tr><th>Reçu le (UTC)</th><th>Visiteur</th><th>Message</th></tr>${lignesMessages}</table>` : "<p>Aucun message pour l'instant.</p>"}</section>`),
  );
}

function dateFr(iso) {
  const [a, m, j] = String(iso).split("-");
  return a && m && j ? `${j}/${m}/${a}` : echapper(iso);
}
