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

import { courriel } from "./email.js";
import { actionModification, carteModifications } from "./modifications.js";
import { enregistrerStat, carteFrequentation } from "./stats.js";
import { repondre } from "./assistant.js";
import { actionDomaine, carteDomaine } from "./domaines.js";
import { formuleDuSite, permis, carteVerrouillee, NOMS } from "./formules.js";
import { espaceBoutique, carteBoutique } from "./boutique.js";
import { carteParrainage } from "./parrainage.js";
import { creneauxLibres, creneauDisponible, enregistrerAgenda, carteAgenda, fermeturesDuSite, estFerme, bandeauFermeture, enregistrerFermeture, supprimerFermeture } from "./agenda.js";
import { pageGestion, ongletsAdmin, champ, echapper, html, redirection, envoyerEmail, egaliteConstante, ajouterParam, motDePasseBasic, ipDe, compter, lireCompteur, tropDeTentatives } from "./outils.js";

const STATUTS_RDV = { a_traiter: "À traiter", confirme: "Confirmé", refuse: "Refusé", fait: "Fait" };
const MOMENTS = ["Matin", "Après-midi", "Indifférent"];
const STATUTS_DEMANDE = { nouveau: "Nouveau", devis_envoye: "Devis envoyé", accepte: "Accepté", refuse: "Refusé", traite: "Traité" };
const TONS_DEMANDE = { nouveau: "att", devis_envoye: "info", accepte: "ok", refuse: "", traite: "" };
const TYPES_PHOTO = ["image/jpeg", "image/png", "image/webp"];
const TAILLE_MAX_PHOTO = 1.5 * 1024 * 1024; // une ligne D1 est limitée à 2 Mo
const MAX_PHOTOS = 24;
const ITERATIONS = 100000; // maximum accepté par PBKDF2 sur Cloudflare Workers

const sitesConnus = (env) => JSON.parse(env.DESTINATAIRES || "{}");

// ---------- Aiguillage ----------

export async function routeDynamique(requete, env, url, marque) {
  const photo = url.pathname.match(/^\/api\/sites\/([a-z0-9-]+)\/photos\/(\d+)$/);
  if (photo && requete.method === "GET") return imagePhoto(env, photo[1], Number(photo[2]));
  const api = url.pathname.match(/^\/api\/sites\/([a-z0-9-]+)\/(contenu|avis|rendez-vous|creneaux|stat|assistant)$/);
  if (api) {
    const [, site, action] = api;
    if (!(site in sitesConnus(env))) return new Response("Site inconnu.", { status: 404, headers: cors() });
    if (requete.method === "OPTIONS") return new Response(null, { status: 204, headers: cors() });
    if (action === "contenu" && requete.method === "GET") return contenu(env, site);
    if (action === "creneaux" && requete.method === "GET") {
      return Response.json((await creneauxLibres(env, site)) || { jours: [] }, { headers: { ...cors(), "Cache-Control": "no-store" } });
    }
    if (action === "stat" && requete.method === "POST") return enregistrerStat(requete, env, site);
    if (action === "assistant" && requete.method === "POST")
      return repondre(requete, env, site, (await lireReglage(env, site, "assistant")) === "oui" && permis(await formuleDuSite(env, site), "assistant"));
    if (action === "avis" && requete.method === "POST") return nouvelAvis(requete, env, site);
    if (action === "rendez-vous" && requete.method === "POST") return nouveauRendezVous(requete, env, site);
    return new Response("Méthode refusée.", { status: 405 });
  }
  const espace = url.pathname.match(/^\/espace\/([a-z0-9-]+)(\/.*)?$/);
  if (espace) {
    const [, site, reste = ""] = espace;
    const cleConnexion = `connexion:${ipDe(requete)}`;
    if ((await lireCompteur(env, cleConnexion, 15)) >= 20) return tropDeTentatives();
    if (!(site in sitesConnus(env)) || !(await accesEspace(requete, env, site))) {
      if (requete.headers.get("Authorization")) await compter(env, cleConnexion, 15);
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

// ---------- Réglages du site ----------

export async function lireReglage(env, site, cle) {
  return (await env.DB.prepare("SELECT valeur FROM reglages WHERE site = ? AND cle = ?").bind(site, cle).first("valeur")) || null;
}
export async function ecrireReglage(env, site, cle, valeur) {
  if (!valeur) return env.DB.prepare("DELETE FROM reglages WHERE site = ? AND cle = ?").bind(site, cle).run();
  return env.DB.prepare(
    "INSERT INTO reglages (site, cle, valeur) VALUES (?, ?, ?) ON CONFLICT (site, cle) DO UPDATE SET valeur = excluded.valeur, modifie_le = datetime('now')",
  ).bind(site, cle, valeur).run();
}

/** Lien vers la fiche ou le formulaire d'avis Google : seules les adresses Google sont acceptées. */
export function lienGoogleValide(texte) {
  try {
    const u = new URL(String(texte).trim());
    if (u.protocol !== "https:") return null;
    if (!/(^|\.)(google\.(com|fr|be|ch|lu|ca|re)|g\.page|goo\.gl)$/.test(u.hostname)) return null;
    return u.toString().slice(0, 500);
  } catch {
    return null;
  }
}

// ---------- API publique ----------

async function contenu(env, site) {
  const [annonce, actualites, avis, photos, tarifs, google, assistant, fermetures] = await Promise.all([
    env.DB.prepare("SELECT texte FROM annonces WHERE site = ?").bind(site).first(),
    env.DB.prepare("SELECT titre, texte, publie_le FROM actualites WHERE site = ? ORDER BY id DESC LIMIT 6").bind(site).all(),
    env.DB.prepare("SELECT auteur, note, texte, recu_le FROM avis WHERE site = ? AND statut = 'publie' ORDER BY id DESC LIMIT 12").bind(site).all(),
    env.DB.prepare("SELECT id, legende FROM photos WHERE site = ? ORDER BY id DESC LIMIT 24").bind(site).all(),
    env.DB.prepare("SELECT categorie, intitule, prix, detail FROM tarifs WHERE site = ? ORDER BY ordre, id LIMIT 80").bind(site).all(),
    lireReglage(env, site, "avis_google"),
    lireReglage(env, site, "assistant"),
    fermeturesDuSite(env, site),
  ]);
  // Seul ce que comprend la formule du site est affiché.
  const formule = await formuleDuSite(env, site);
  const vide = { results: [] };
  return Response.json(
    // Le bandeau écrit par l'artisan passe avant celui de fermeture.
    { annonce: annonce?.texte || bandeauFermeture(fermetures), actualites: (permis(formule, "actualites") ? actualites : vide).results, avis: avis.results,
      photos: (permis(formule, "photos") ? photos : vide).results, tarifs: (permis(formule, "tarifs") ? tarifs : vide).results, avis_google: google,
      assistant: assistant === "oui" && !!env.ANTHROPIC_API_KEY && permis(formule, "assistant") },
    { headers: { ...cors(), "Cache-Control": "public, max-age=30" } },
  );
}

async function imagePhoto(env, site, id) {
  const p = await env.DB.prepare("SELECT type, donnees FROM photos WHERE id = ? AND site = ?").bind(id, site).first();
  if (!p) return new Response("Photo introuvable.", { status: 404 });
  // Une photo n'est jamais modifiée (un nouvel envoi = un nouveau numéro) : cache long.
  return new Response(new Uint8Array(p.donnees), {
    headers: { "Content-Type": p.type, "Cache-Control": "public, max-age=31536000, immutable", ...cors() },
  });
}

async function nouvelAvis(requete, env, site) {
  const f = await requete.formData();
  const retour = requete.headers.get("Referer") || "";
  if (champ(f, "site_web")) return redirection(ajouterParam(retour, "avis", "1", "avis")); // robot
  if ((await compter(env, `avis:${ipDe(requete)}`, 60)) > 5) return redirection(ajouterParam(retour, "avis", "erreur", "avis"));
  const auteur = champ(f, "auteur").slice(0, 80);
  const note = Number(champ(f, "note"));
  const texte = champ(f, "texte").slice(0, 1000);
  if (!auteur || !texte || !(note >= 1 && note <= 5)) return redirection(ajouterParam(retour, "avis", "erreur", "avis"));
  await env.DB.prepare("INSERT INTO avis (site, auteur, note, texte) VALUES (?, ?, ?, ?)").bind(site, auteur, Math.round(note), texte).run();
  const n = Math.round(note);
  await alerter(env, site, {
    sujet: `Nouvel avis (${n}/5) à valider`,
    etiquette: "Avis à valider",
    ton: "attente",
    titre: `${auteur} vous a laissé ${"★".repeat(n)}${"☆".repeat(5 - n)}`,
    intro: "Un nouvel avis attend votre accord avant d'apparaître sur votre site.",
    citation: texte,
    boutons: [{ texte: "Publier ou refuser", url: `${new URL(requete.url).origin}/espace/${site}` }],
  });
  return redirection(ajouterParam(retour, "avis", "1", "avis"));
}

async function nouveauRendezVous(requete, env, site) {
  const f = await requete.formData();
  const retour = requete.headers.get("Referer") || "";
  if (champ(f, "site_web")) return redirection(ajouterParam(retour, "rdv", "1", "rendez-vous"));
  if ((await compter(env, `rdv:${ipDe(requete)}`, 60)) > 5) return redirection(ajouterParam(retour, "rdv", "erreur", "rendez-vous"));
  const r = {
    nom: champ(f, "nom").slice(0, 100),
    telephone: champ(f, "telephone").slice(0, 30),
    email: champ(f, "email").slice(0, 200) || null,
    date: champ(f, "date"),
    moment: MOMENTS.includes(champ(f, "moment")) ? champ(f, "moment") : "Indifférent",
    heure: /^\d{2}:\d{2}$/.test(champ(f, "heure")) ? champ(f, "heure") : null,
    prestation: champ(f, "prestation").slice(0, 200) || null,
    message: champ(f, "message").slice(0, 1500) || null,
  };
  if (!r.nom || !r.telephone || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) {
    return redirection(ajouterParam(retour, "rdv", "erreur", "rendez-vous"));
  }
  // Créneau précis : il doit être proposé et encore libre (deux visiteurs ne peuvent pas prendre le même).
  if (estFerme(await fermeturesDuSite(env, site), r.date)) return redirection(ajouterParam(retour, "rdv", "ferme", "rendez-vous"));
  if (r.heure) {
    if (!(await creneauDisponible(env, site, r.date, r.heure))) return redirection(ajouterParam(retour, "rdv", "pris", "rendez-vous"));
    r.moment = r.heure.replace(":", "h");
  }
  await env.DB.prepare(
    "INSERT INTO rendez_vous (site, nom, telephone, email, date_souhaitee, moment, heure, prestation, message) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(site, r.nom, r.telephone, r.email, r.date, r.moment, r.heure, r.prestation, r.message)
    .run();
  await alerter(
    env,
    site,
    {
      sujet: `Demande de rendez-vous de ${r.nom}`,
      etiquette: "Rendez-vous demandé",
      ton: "info",
      titre: r.heure ? `${r.nom} a réservé un créneau` : `${r.nom} souhaite un rendez-vous`,
      intro: r.heure
        ? `Le ${dateFr(r.date)} à ${r.moment}, choisi dans votre agenda en ligne. Confirmez-le depuis votre espace (ou refusez-le pour libérer le créneau).`
        : `Le ${dateFr(r.date)}, ${r.moment.toLowerCase()}. Confirmez-le ou proposez un autre créneau depuis votre espace.`,
      details: [["Téléphone", r.telephone], ["E-mail", r.email || "non renseigné"], ["Prestation", r.prestation || "non précisée"]],
      citation: r.message || "",
      boutons: [
        { texte: "Confirmer le rendez-vous", url: `${new URL(requete.url).origin}/espace/${site}` },
        { texte: `Appeler ${r.nom}`, url: `tel:${r.telephone.replace(/[^\d+]/g, "")}` },
      ],
      repondre: r.email ? r.nom : "",
    },
    r.email,
  );
  return redirection(ajouterParam(retour, "rdv", "1", "rendez-vous"));
}

// Sans domaine vérifié chez Resend, ALERTE_EMAIL reçoit tout (copie pour le gérant), comme pour /contact.
async function alerter(env, site, message, repondreA) {
  const client = sitesConnus(env)[site];
  const copie = env.ALERTE_EMAIL ? { titre: `Copie gérant · site ${site}`, lignes: [["Client", client || "inconnu"]] } : undefined;
  await envoyerEmail(env, {
    a: env.ALERTE_EMAIL || client,
    repondreA,
    ...courriel({
      marque: env.MARQUE || "Votre site pro",
      ...message,
      sujet: env.ALERTE_EMAIL ? `[${site}] ${message.sujet}` : message.sujet,
      encadre: copie,
    }),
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

// Crée (ou remplace) le mot de passe de l'espace d'un site. Renvoie le mot de passe en clair, à transmettre une fois.
export async function creerAcces(env, site) {
  const mdp = nouveauMotDePasse();
  await enregistrerMotDePasse(env, site, mdp);
  return mdp;
}

async function enregistrerMotDePasse(env, site, mdp) {
  const sel = aleatoireHex(16);
  await env.DB.prepare(
    "INSERT INTO espaces (site, hash, sel) VALUES (?, ?, ?) ON CONFLICT (site) DO UPDATE SET hash = excluded.hash, sel = excluded.sel, cree_le = datetime('now')",
  )
    .bind(site, await hacher(mdp, sel), sel)
    .run();
}

export async function adminEspaces(requete, env, url, marque) {
  const acces = url.pathname.match(/^\/admin\/espaces\/([a-z0-9-]+)\/acces$/);
  if (acces && requete.method === "POST") {
    const site = acces[1];
    if (!(site in sitesConnus(env))) return new Response("Site inconnu.", { status: 404 });
    const mdp = await creerAcces(env, site);
    const adresse = `${url.origin}/espace/${site}`;
    return html(
      pageGestion({ marque, sousTitre: "Administration", titre: `Accès de ${site}`, onglets: ongletsAdmin("espaces"),
        contenu: `<div class="carte"><p>À transmettre à l'artisan. Ce mot de passe ne sera plus affiché.</p>
         <div class="secret">Adresse : <a href="${adresse}">${adresse}</a><br>
         Identifiant : <strong>${echapper(site)}</strong><br>Mot de passe : <strong><code>${mdp}</code></strong></div>
         <p class="doux">Un nouveau clic sur « Nouveau mot de passe » remplace celui-ci.</p>
         <p><a class="bouton secondaire" href="/admin/espaces">← Espaces clients</a></p></div>` }),
    );
  }
  if (url.pathname === "/admin/espaces" && requete.method === "GET") {
    const compte = (table, statut) =>
      env.DB.prepare(`SELECT site, COUNT(*) AS n FROM ${table} WHERE statut = ? GROUP BY site`).bind(statut).all();
    const [espaces, rdv, avis, photos, actus, suspendus] = await Promise.all([
      env.DB.prepare("SELECT site, cree_le FROM espaces").all(),
      compte("rendez_vous", "a_traiter"),
      compte("avis", "en_attente"),
      env.DB.prepare("SELECT site, COUNT(*) AS n FROM photos GROUP BY site").all(),
      env.DB.prepare("SELECT site, COUNT(*) AS n FROM actualites GROUP BY site").all(),
      env.DB.prepare("SELECT site, valeur FROM reglages WHERE cle = 'suspendu'").all(),
    ]);
    const horsLigne = Object.fromEntries(suspendus.results.map((x) => [x.site, x.valeur]));
    const parSite = (r) => Object.fromEntries(r.results.map((x) => [x.site, x.n ?? x.cree_le]));
    const [e, r, a, p, n] = [parSite(espaces), parSite(rdv), parSite(avis), parSite(photos), parSite(actus)];
    const lignes = Object.entries(sitesConnus(env))
      .map(([site, email]) => `<tr><td><strong>${echapper(site)}</strong><br><span class="doux">${echapper(email)}</span></td>
          <td>${horsLigne[site] ? `<span class="badge ko">Hors ligne${horsLigne[site] === "resiliation" ? " (résilié)" : ""}</span><br>` : ""}${e[site] ? '<span class="badge ok">Accès créé</span>' : '<span class="badge">Pas d\'accès</span>'}</td>
          <td>${r[site] ? `<span class="badge att">${r[site]} rendez-vous</span> ` : ""}${a[site] ? `<span class="badge att">${a[site]} avis</span>` : ""}${!r[site] && !a[site] ? '<span class="doux">Rien en attente</span>' : ""}</td>
          <td class="doux">${p[site] || 0} photo(s) · ${n[site] || 0} actualité(s)</td>
          <td><div class="actions"><a class="bouton secondaire" href="/espace/${site}">Ouvrir</a>
            <form class="enligne" method="post" action="/admin/espaces/${site}/acces"><button class="secondaire">${e[site] ? "Nouveau mot de passe" : "Créer l'accès"}</button></form>
            <form class="enligne" method="post" action="/admin/espaces/${site}/suspension">${horsLigne[site]
              ? '<input type="hidden" name="action" value="reactiver"><button class="secondaire">Remettre en ligne</button>'
              : `<input type="hidden" name="action" value="suspendre"><button class="secondaire" onclick="return confirm('Mettre le site ${site} hors ligne ? Ses données sont gardées et vous pourrez le remettre en ligne.')">Mettre hors ligne</button>`}</form>
            <a class="bouton-lien" style="color:var(--ko)" href="/admin/supprimer/${site}">Supprimer le site</a></div></td></tr>`)
      .join("");
    return html(
      pageGestion({ marque, sousTitre: "Administration", titre: "Espaces clients", onglets: ongletsAdmin("espaces"),
        contenu: `${{ suspendu: '<p class="badge att">Le site passe hors ligne d\'ici quelques minutes.</p>', reactive: '<p class="badge ok">Le site revient en ligne d\'ici quelques minutes.</p>' }[url.searchParams.get("suspension")] || ""}
          <p class="doux">Chaque artisan gère son site depuis son espace : rendez-vous, avis, photos, actualités et bandeau d'information. Votre mot de passe d'administration ouvre tous les espaces. Un abonnement résilié dans Stripe met le site hors ligne automatiquement ; ses données sont gardées.</p>
          <div class="carte tableau"><table><tr><th>Site</th><th>Accès</th><th>En attente</th><th>Contenu</th><th></th></tr>${lignes}</table></div>` }),
    );
  }
  return null;
}

// ---------- Espace de l'artisan ----------

async function espaceArtisan(requete, env, site, reste, marque) {
  const retour = redirection(`/espace/${site}`);
  if (reste.startsWith("/boutique")) {
    if (!permis(await formuleDuSite(env, site), "boutique")) return new Response("La boutique en ligne fait partie de la formule Boutique.", { status: 403 });
    return espaceBoutique(requete, env, site, reste, marque, new URL(requete.url));
  }
  if (requete.method === "POST") {
    const f = requete.headers.get("Content-Type") ? await requete.formData() : new FormData();
    // Ajouts réservés à certaines formules (retirer ou désactiver reste toujours possible).
    const formule = await formuleDuSite(env, site);
    const reserve = { "/photos": "photos", "/actualites": "actualites", "/tarifs": "tarifs", "/domaine": "domaine" }[reste]
      ?? (reste === "/assistant" && champ(f, "actif") === "oui" ? "assistant" : null);
    if (reserve && !permis(formule, reserve)) return new Response(`Cette fonction n'est pas comprise dans la formule ${NOMS[formule]}.`, { status: 403 });
    if (reste === "/mot-de-passe") {
      const nouveau = champ(f, "nouveau");
      const erreur = nouveau.length < 10 ? "court" : nouveau !== champ(f, "confirmation") ? "different" : nouveau.includes(":") ? "caractere" : null;
      if (erreur) return redirection(`/espace/${site}?mdp=${erreur}#compte`);
      await enregistrerMotDePasse(env, site, nouveau);
      // Le navigateur garde l'ancien mot de passe : on lui demande de s'identifier à nouveau.
      return html(pageGestion({ marque, sousTitre: "Espace client", titre: "Mot de passe changé",
        contenu: `<section class="carte"><p class="badge ok">Votre nouveau mot de passe est enregistré ✓</p>
          <p>Votre navigateur va vous demander de vous identifier à nouveau : identifiant <strong>${echapper(site)}</strong> et votre nouveau mot de passe.</p>
          <p><a class="bouton" href="/espace/${site}">Retourner à mon espace</a></p></section>` }));
    }
    if (reste === "/formule") {
      const voulue = champ(f, "voulue");
      if (NOMS[voulue] && voulue !== formule) {
        await alerter(env, site, {
          sujet: `Demande de passage en formule ${NOMS[voulue]}`,
          etiquette: "Changement de formule",
          ton: "info",
          titre: `Le client du site ${site} veut passer en ${NOMS[voulue]}`,
          intro: `Formule actuelle : ${NOMS[formule]}. Créez un nouveau lien de paiement ou modifiez l'abonnement dans Stripe, puis changez la formule de la commande dans l'admin.`,
          details: [["Site", site]],
        });
        await ecrireReglage(env, site, "formule_demandee", voulue);
      }
      return redirection(`/espace/${site}?formule=demandee`);
    }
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
    const dom = await actionDomaine(env, site, reste, f);
    if (dom) return dom;
    if (reste === "/assistant") {
      await ecrireReglage(env, site, "assistant", champ(f, "actif") === "oui" ? "oui" : null);
      return redirection(`/espace/${site}#assistant`);
    }
    if (reste === "/avis-google") {
      const brut = champ(f, "lien");
      const lien = lienGoogleValide(brut);
      if (brut && !lien) return redirection(`/espace/${site}?google=invalide#avis`);
      await ecrireReglage(env, site, "avis_google", lien);
      return redirection(`/espace/${site}${lien ? "?google=ok" : ""}#avis`);
    }
    if (reste === "/actualites") {
      const titre = champ(f, "titre").slice(0, 120);
      const texte = champ(f, "texte").slice(0, 1500);
      if (titre && texte) await env.DB.prepare("INSERT INTO actualites (site, titre, texte) VALUES (?, ?, ?)").bind(site, titre, texte).run();
      return retour;
    }
    const modif = await actionModification(env, site, reste, f);
    if (modif) return modif;
    if (reste === "/tarifs") {
      const intitule = champ(f, "intitule").slice(0, 120);
      const prix = champ(f, "prix").slice(0, 40);
      const nombre = await env.DB.prepare("SELECT COUNT(*) AS n FROM tarifs WHERE site = ?").bind(site).first("n");
      if (intitule && prix && nombre < 80) {
        await env.DB.prepare("INSERT INTO tarifs (site, categorie, intitule, prix, detail, ordre) VALUES (?, ?, ?, ?, ?, ?)")
          .bind(site, champ(f, "categorie").slice(0, 60) || null, intitule, prix, champ(f, "detail").slice(0, 300) || null, nombre)
          .run();
      }
      return redirection(`/espace/${site}#tarifs`);
    }
    const t = reste.match(/^\/tarifs\/(\d+)\/(supprimer|monter|descendre)$/);
    if (t) {
      const id = Number(t[1]);
      if (t[2] === "supprimer") {
        await env.DB.prepare("DELETE FROM tarifs WHERE id = ? AND site = ?").bind(id, site).run();
      } else {
        // Échange de place avec la ligne voisine.
        const { results } = await env.DB.prepare("SELECT id FROM tarifs WHERE site = ? ORDER BY ordre, id").bind(site).all();
        const ids = results.map((r) => r.id);
        const i = ids.indexOf(id), j = t[2] === "monter" ? i - 1 : i + 1;
        if (i >= 0 && j >= 0 && j < ids.length) {
          [ids[i], ids[j]] = [ids[j], ids[i]];
          await env.DB.batch(ids.map((x, k) => env.DB.prepare("UPDATE tarifs SET ordre = ? WHERE id = ? AND site = ?").bind(k, x, site)));
        }
      }
      return redirection(`/espace/${site}#tarifs`);
    }
    if (reste === "/photos") {
      const fichier = f.get("photo");
      const nombre = await env.DB.prepare("SELECT COUNT(*) AS n FROM photos WHERE site = ?").bind(site).first("n");
      if (!fichier || typeof fichier === "string" || !TYPES_PHOTO.includes(fichier.type)) return new Response("Format non accepté (JPEG, PNG ou WebP).", { status: 400 });
      if (fichier.size > TAILLE_MAX_PHOTO) return new Response("Photo trop lourde (1,5 Mo maximum).", { status: 400 });
      if (nombre >= MAX_PHOTOS) return new Response(`${MAX_PHOTOS} photos maximum : supprimez-en une d'abord.`, { status: 400 });
      await env.DB.prepare("INSERT INTO photos (site, type, donnees, legende) VALUES (?, ?, ?, ?)")
        .bind(site, fichier.type, await fichier.arrayBuffer(), champ(f, "legende").slice(0, 120))
        .run();
      return retour;
    }
    let m = reste.match(/^\/photos\/(\d+)\/supprimer$/);
    if (m) {
      await env.DB.prepare("DELETE FROM photos WHERE id = ? AND site = ?").bind(Number(m[1]), site).run();
      return retour;
    }
    m = reste.match(/^\/actualites\/(\d+)\/supprimer$/);
    if (m) {
      await env.DB.prepare("DELETE FROM actualites WHERE id = ? AND site = ?").bind(Number(m[1]), site).run();
      return retour;
    }
    m = reste.match(/^\/avis\/(\d+)\/(publie|refuse|en_attente)$/);
    if (m) {
      await env.DB.prepare("UPDATE avis SET statut = ? WHERE id = ? AND site = ?").bind(m[2], Number(m[1]), site).run();
      return retour;
    }
    if (reste === "/agenda") {
      await enregistrerAgenda(env, site, f);
      return redirection(`/espace/${site}#agenda`);
    }
    if (reste === "/fermeture") {
      const erreur = await enregistrerFermeture(env, site, f);
      return redirection(`/espace/${site}${erreur ? `?fermeture=${erreur}` : ""}#fermetures`);
    }
    m = reste.match(/^\/fermeture\/(\d+)\/supprimer$/);
    if (m) {
      await supprimerFermeture(env, site, Number(m[1]));
      return redirection(`/espace/${site}#fermetures`);
    }
    m = reste.match(/^\/rendez-vous\/(\d+)$/);
    if (m) {
      const statut = champ(f, "statut");
      if (statut in STATUTS_RDV) {
        await env.DB.prepare("UPDATE rendez_vous SET statut = ? WHERE id = ? AND site = ?").bind(statut, Number(m[1]), site).run();
      }
      return retour;
    }
    m = reste.match(/^\/messages\/(\d+)\/statut$/);
    if (m) {
      const statut = champ(f, "statut");
      if (statut in STATUTS_DEMANDE) {
        await env.DB.prepare("UPDATE messages SET statut = ? WHERE id = ? AND site = ?").bind(statut, Number(m[1]), site).run();
      }
      return redirection(`/espace/${site}#messages`);
    }
    return new Response("Action inconnue.", { status: 404 });
  }
  // Photos jointes à une demande : visibles seulement dans l'espace (données des visiteurs).
  const piece = reste.match(/^\/pieces\/(\d+)$/);
  if (piece) {
    const p = await env.DB.prepare("SELECT type, donnees FROM pieces_jointes WHERE id = ? AND site = ?").bind(Number(piece[1]), site).first();
    if (!p) return new Response("Photo introuvable.", { status: 404 });
    return new Response(new Uint8Array(p.donnees), { headers: { "Content-Type": p.type, "Cache-Control": "private, max-age=86400" } });
  }
  if (reste !== "" && reste !== "/") return new Response("Page introuvable.", { status: 404 });

  const q = (sql) => env.DB.prepare(sql).bind(site);
  const [annonce, rdv, avis, actualites, messages, photos, agenda, tarifs, google] = await Promise.all([
    q("SELECT texte FROM annonces WHERE site = ?").first(),
    q("SELECT * FROM rendez_vous WHERE site = ? ORDER BY statut = 'a_traiter' DESC, date_souhaitee, id DESC LIMIT 100").all(),
    q("SELECT * FROM avis WHERE site = ? ORDER BY statut = 'en_attente' DESC, id DESC LIMIT 100").all(),
    q("SELECT * FROM actualites WHERE site = ? ORDER BY id DESC LIMIT 50").all(),
    q("SELECT id, recu_le, nom, telephone, email, message, prestation, statut FROM messages WHERE site = ? ORDER BY statut = 'nouveau' DESC, id DESC LIMIT 50").all(),
    q("SELECT id, legende FROM photos WHERE site = ? ORDER BY id DESC").all(),
    q("SELECT * FROM agendas WHERE site = ?").first(),
    q("SELECT * FROM tarifs WHERE site = ? ORDER BY ordre, id").all(),
    lireReglage(env, site, "avis_google"),
  ]);
  const fermetures = await fermeturesDuSite(env, site);
  const { results: pieces } = await q("SELECT id, message_id FROM pieces_jointes WHERE site = ? ORDER BY id").all();
  const assistantActif = (await lireReglage(env, site, "assistant")) === "oui";
  const carteModif = await carteModifications(env, site);
  const frequentation = await carteFrequentation(env, site);
  const formule = await formuleDuSite(env, site);
  const demandee = await lireReglage(env, site, "formule_demandee");
  const domaine = permis(formule, "domaine")
    ? await carteDomaine(env, site, new URL(requete.url))
    : carteVerrouillee({ id: "domaine", titre: "Votre nom de domaine", droit: "domaine", site, demandee, texte: "Branchez votre propre adresse (ex. www.votre-entreprise.fr) à la place de l'adresse en .pages.dev." });
  const parrainage = await carteParrainage(env, site, new URL(requete.url).origin, marque);
  const lignesTarifs = tarifs.results
    .map(
      (t, i, tout) => `<tr><td>${echapper(t.categorie || "")}</td><td><strong>${echapper(t.intitule)}</strong>${t.detail ? `<br><small class="doux">${echapper(t.detail)}</small>` : ""}</td><td><strong>${echapper(t.prix)}</strong></td>
        <td style="white-space:nowrap">${i > 0 ? `<form method="post" action="/espace/${site}/tarifs/${t.id}/monter" style="display:inline"><button class="petit" title="Monter">↑</button></form>` : ""}${i < tout.length - 1 ? ` <form method="post" action="/espace/${site}/tarifs/${t.id}/descendre" style="display:inline"><button class="petit" title="Descendre">↓</button></form>` : ""}
        <form method="post" action="/espace/${site}/tarifs/${t.id}/supprimer" style="display:inline" onsubmit="return confirm('Retirer ce tarif du site ?')"><button class="petit danger">Supprimer</button></form></td></tr>`,
    )
    .join("");
  const vignettes = photos.results
    .map(
      (p) => `<figure class="vignette"><img src="/api/sites/${site}/photos/${p.id}" alt="" loading="lazy">
        <figcaption>${echapper(p.legende) || "<em>Sans légende</em>"}</figcaption>
        <form method="post" action="/espace/${site}/photos/${p.id}/supprimer" onsubmit="return confirm('Supprimer cette photo du site ?')"><button class="petit danger">Supprimer</button></form></figure>`,
    )
    .join("");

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
    .map((m) => {
      const photosM = pieces.filter((p) => p.message_id === m.id);
      // Demande de réservation venue de la boutique : réponse de confirmation, pas de devis.
      const reservation = m.prestation === "Réservation boutique";
      const corps = reservation
        ? `Bonjour ${m.nom},\n\nMerci pour votre demande de réservation. Vos articles vous sont réservés.\n\nPour le paiement : \n\nÀ très vite,\nCordialement`
        : `Bonjour ${m.nom},\n\nSuite à votre demande${m.prestation ? ` (${m.prestation})` : ""}, voici ma proposition :\n\nTravaux : \nMontant : € TTC\nDélai : \n\nJe reste à votre disposition.\nCordialement`;
      const sujet = reservation ? "Votre réservation" : m.prestation ? `Votre devis : ${m.prestation}` : "Votre demande";
      const mailto = m.email ? `mailto:${m.email}?subject=${encodeURIComponent(sujet)}&body=${encodeURIComponent(corps)}` : "";
      return `<tr${m.statut === "nouveau" ? ' class="neuf"' : ""}><td>${echapper(m.recu_le.slice(0, 16))}</td>
        <td><strong>${echapper(m.nom)}</strong><br><a href="tel:${echapper(m.telephone)}">${echapper(m.telephone)}</a>${m.email ? `<br><a href="mailto:${echapper(m.email)}">${echapper(m.email)}</a>` : ""}</td>
        <td>${m.prestation ? `<span class="badge info">${echapper(m.prestation)}</span><br>` : ""}<span style="white-space:pre-wrap">${echapper(m.message)}</span>
          ${photosM.length ? `<div class="vignettes" style="grid-template-columns:repeat(auto-fill,minmax(90px,1fr));margin-top:10px">${photosM.map((p) => `<a href="/espace/${site}/pieces/${p.id}" target="_blank"><img src="/espace/${site}/pieces/${p.id}" alt="Photo jointe" loading="lazy" style="width:100%;aspect-ratio:1;object-fit:cover;border-radius:8px"></a>`).join("")}</div>` : ""}</td>
        <td><span class="badge ${TONS_DEMANDE[m.statut] || ""}">${STATUTS_DEMANDE[m.statut] || echapper(m.statut)}</span>
          <form method="post" action="/espace/${site}/messages/${m.id}/statut" style="margin-top:6px"><select name="statut" onchange="this.form.submit()" aria-label="Suivi">${Object.entries(STATUTS_DEMANDE).map(([v, l]) => `<option value="${v}" ${v === m.statut ? "selected" : ""}>${l}</option>`).join("")}</select></form>
          <div class="actions" style="margin-top:6px"><a class="bouton-lien" href="tel:${echapper(m.telephone.replace(/[^\d+]/g, ""))}">Appeler</a>${mailto ? `<a class="bouton-lien" href="${echapper(mailto)}">${reservation ? "Confirmer par e-mail" : "Répondre avec un devis"}</a>` : ""}</div></td></tr>`;
    })
    .join("");
  const demandesNouvelles = messages.results.filter((m) => m.statut === "nouveau").length;
  const aTraiter = rdv.results.filter((r) => r.statut === "a_traiter").length;
  const aValider = avis.results.filter((a) => a.statut === "en_attente").length;

  const kpi = (valeur, libelle, lien, alerte) => `<a class="kpi${alerte ? " alerte" : ""}" href="${lien}"><b>${valeur}</b><span>${libelle}</span></a>`;
  const erreurMdp = { court: "Le mot de passe doit faire au moins 10 caractères.", different: "Les deux mots de passe ne sont pas identiques.", caractere: "Le caractère « : » n'est pas accepté." }[new URL(requete.url).searchParams.get("mdp")];
  const etatGoogle = { ok: '<p class="badge ok">Bouton Google ajouté à votre site ✓</p>', invalide: '<p class="badge ko">Ce lien n\'est pas une adresse Google. Copiez le lien depuis votre fiche Google.</p>' }[new URL(requete.url).searchParams.get("google")] || "";
  return html(
    pageGestion({ marque, sousTitre: "Espace client", titre: `Mon site · ${site}`,
      onglets: [
        ...(permis(formule, "boutique") ? [{ href: `/espace/${site}/boutique`, libelle: "Ma boutique" }] : []),
        // Boutique : pas de prise de rendez-vous (le site vend en ligne).
        ...(permis(formule, "boutique") ? [] : [{ href: "#rendez-vous", libelle: "Rendez-vous", nombre: aTraiter }]),
        { href: "#frequentation", libelle: "Fréquentation" },
        { href: "#modifier", libelle: "Modifier mon site" },
        { href: "#agenda", libelle: "Agenda" },
        { href: "#assistant", libelle: "Assistant" },
        { href: "#avis", libelle: "Avis", nombre: aValider },
        { href: "#photos", libelle: "Photos" },
        { href: "#tarifs", libelle: "Tarifs" },
        { href: "#actualites", libelle: "Actualités" },
        { href: "#annonce", libelle: "Bandeau" },
        { href: "#domaine", libelle: "Domaine" },
        { href: "#parrainage", libelle: "Parrainage" },
        { href: "#messages", libelle: "Demandes et devis", nombre: demandesNouvelles },
        { href: "#compte", libelle: "Mot de passe" },
      ],
      contenu: `<p class="doux">Votre formule : <strong>${NOMS[formule]}</strong></p>
      ${permis(formule, "boutique") ? await carteBoutique(env, site) : ""}
      <div class="kpis">
        ${permis(formule, "boutique") ? "" : kpi(aTraiter, "rendez-vous à traiter", "#rendez-vous", aTraiter > 0)}
        ${kpi(aValider, "avis à valider", "#avis", aValider > 0)}
        ${kpi(demandesNouvelles, "demandes et devis à traiter", "#messages", demandesNouvelles > 0)}
        ${kpi(photos.results.length, "photos en ligne", "#photos")}
      </div>

      ${frequentation}

      ${permis(formule, "boutique") ? "" : `<section class="carte" id="rendez-vous"><h2>Demandes de rendez-vous</h2>
        ${lignesRdv ? `<div class="tableau"><table><tr><th>Date souhaitée</th><th>Client</th><th>Demande</th><th>État</th></tr>${lignesRdv}</table></div>` : "<p>Aucune demande pour l'instant.</p>"}
        <p class="doux">Sans heure précise, appelez le client pour la fixer, puis passez la demande à « Confirmé ».</p></section>`}

      ${carteModif}

      ${carteAgenda(site, agenda, fermetures, new URL(requete.url).searchParams.get("fermeture"))}

      ${permis(formule, "assistant") ? `<section class="carte" id="assistant"><h2>Assistant sur votre site</h2>
        <p>Un assistant répond aux questions de vos visiteurs, jour et nuit, à partir des informations de votre site (services, horaires, zone, questions fréquentes, tarifs). Il ne donne jamais de prix ou de date qui n'y figurent pas et propose toujours de vous appeler ou de demander un devis.</p>
        <form method="post" action="/espace/${site}/assistant" class="actions">
          <input type="hidden" name="actif" value="${assistantActif ? "non" : "oui"}">
          <span class="badge ${assistantActif ? "ok" : ""}">${assistantActif ? "Activé" : "Désactivé"}</span>
          <button${assistantActif ? ' class="secondaire"' : ""}>${assistantActif ? "Désactiver l'assistant" : "Activer l'assistant"}</button>
        </form>
        ${env.ANTHROPIC_API_KEY ? "" : '<p class="doux">Le service n\'est pas encore disponible : il le sera dès sa mise en route.</p>'}</section>` : carteVerrouillee({ id: "assistant", titre: "Assistant sur votre site", droit: "assistant", site, demandee, texte: "Un assistant répond aux questions de vos visiteurs jour et nuit, à partir des informations de votre site, et les invite à vous appeler ou à demander un devis." })}

      <section class="carte" id="avis"><h2>Avis clients</h2>
        ${lignesAvis ? `<div class="tableau"><table><tr><th>Note</th><th>Avis</th><th>État</th></tr>${lignesAvis}</table></div>` : "<p>Aucun avis pour l'instant.</p>"}
        <p class="doux">Un avis n'apparaît sur votre site qu'après avoir cliqué sur « Publier ».</p>
        <form method="post" action="/espace/${site}/avis-google" style="margin-top:22px;padding-top:18px;border-top:1px solid var(--l)">
          <h3 style="margin:0 0 6px">Avis Google</h3>
          ${etatGoogle}
          <label>Lien vers votre fiche Google <small>Sur Google Maps, ouvrez votre fiche d'entreprise, touchez « Demander des avis » (ou « Partager le formulaire d'avis ») et collez le lien ici. Votre site affichera un bouton « Laisser un avis Google », et chaque client qui laisse un avis sur votre site sera invité à le publier aussi sur Google.</small>
          <input name="lien" type="url" maxlength="500" placeholder="https://g.page/r/…/review" value="${echapper(google || "")}"></label>
          <button>${google ? "Mettre à jour" : "Ajouter le bouton"}</button>${google ? ` <a class="bouton-lien" href="${echapper(google)}" target="_blank" rel="noopener">Tester le lien ↗</a>` : ""}
          <p class="doux">Laissez vide puis enregistrez pour retirer le bouton.</p>
        </form></section>

      ${permis(formule, "photos") ? `<section class="carte" id="photos"><h2>Photos de vos réalisations</h2>
        <form method="post" action="/espace/${site}/photos" enctype="multipart/form-data" id="envoi-photo">
          <label>Photo <small>Prise avec votre téléphone, elle est réduite automatiquement avant l'envoi.</small>
          <input type="file" name="photo" accept="image/*" required></label>
          <label>Légende <small>Ex. : « Salle de bain refaite à Sète »</small><input name="legende" maxlength="120"></label>
          <button>Ajouter au site</button> <span id="etat-photo" class="doux"></span></form>
        ${vignettes ? `<div class="vignettes">${vignettes}</div>` : "<p>Aucune photo pour l'instant. Les photos de chantiers rendent un site beaucoup plus convaincant.</p>"}
        <script>
          // Réduit la photo (1600 px, JPEG) avant l'envoi : rapide sur mobile et léger pour le site.
          document.getElementById("envoi-photo").addEventListener("submit", async (ev) => {
            ev.preventDefault();
            const form = ev.target, etat = document.getElementById("etat-photo");
            const fichier = form.photo.files[0];
            if (!fichier) return;
            etat.textContent = "Préparation…";
            try {
              const img = await createImageBitmap(fichier);
              const r = Math.min(1, 1600 / Math.max(img.width, img.height));
              const c = new OffscreenCanvas(Math.round(img.width * r), Math.round(img.height * r));
              c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
              const blob = await c.convertToBlob({ type: "image/jpeg", quality: 0.82 });
              const fd = new FormData();
              fd.append("photo", blob, "photo.jpg");
              fd.append("legende", form.legende.value);
              etat.textContent = "Envoi…";
              const rep = await fetch(form.action, { method: "POST", body: fd, credentials: "same-origin" });
              if (!rep.ok && !rep.redirected) throw new Error(await rep.text());
              location.reload();
            } catch (e) { etat.textContent = "Échec : " + (e.message || "réessayez avec une autre photo"); }
          });
        </script></section>` : carteVerrouillee({ id: "photos", titre: "Photos de vos réalisations", droit: "photos", site, demandee, texte: "Ajoutez vous-même les photos de vos réalisations depuis votre téléphone : elles apparaissent aussitôt sur votre site." })}

      ${permis(formule, "tarifs") ? `<section class="carte" id="tarifs"><h2>Tarifs affichés sur le site</h2>
        <p class="doux">Les prix clairs rassurent les clients et attirent plus de demandes. Écrivez le prix comme vous voulez : « 89 € », « à partir de 120 € », « sur devis ».</p>
        <form method="post" action="/espace/${site}/tarifs">
          <div class="duo"><label>Prestation<input name="intitule" maxlength="120" required placeholder="Ex. : Débouchage de canalisation"></label>
          <label>Prix<input name="prix" maxlength="40" required placeholder="Ex. : à partir de 90 €"></label></div>
          <div class="duo"><label>Catégorie <small>(facultatif)</small><input name="categorie" maxlength="60" list="categories-tarifs" placeholder="Ex. : Dépannage"></label>
          <label>Précision <small>(facultatif)</small><input name="detail" maxlength="300" placeholder="Ex. : déplacement inclus dans un rayon de 15 km"></label></div>
          <datalist id="categories-tarifs">${[...new Set(tarifs.results.map((t) => t.categorie).filter(Boolean))].map((c) => `<option value="${echapper(c)}">`).join("")}</datalist>
          <button>Ajouter au site</button></form>
        ${lignesTarifs ? `<div class="tableau" style="margin-top:18px"><table><tr><th>Catégorie</th><th>Prestation</th><th>Prix</th><th></th></tr>${lignesTarifs}</table></div>` : "<p>Aucun tarif pour l'instant : la rubrique « Tarifs » reste masquée sur le site.</p>"}</section>` : carteVerrouillee({ id: "tarifs", titre: "Tarifs affichés sur le site", droit: "tarifs", site, demandee, texte: "Affichez vos prix sur votre site et changez-les quand vous voulez, depuis votre téléphone." })}

      ${permis(formule, "actualites") ? `<section class="carte" id="actualites"><h2>Actualités</h2>
        <form method="post" action="/espace/${site}/actualites">
          <label>Titre<input name="titre" maxlength="120" required placeholder="Ex. : Nouveau : pose de pompes à chaleur"></label>
          <label>Texte<textarea name="texte" rows="4" maxlength="1500" required></textarea></label>
          <button>Publier sur le site</button></form>
        ${listeActus ? `<ul class="actus" style="padding-left:18px;margin-top:18px">${listeActus}</ul>` : ""}</section>` : carteVerrouillee({ id: "actualites", titre: "Actualités", droit: "actualites", site, demandee, texte: "Publiez vos nouveautés, promotions et chantiers récents en quelques secondes." })}

      ${domaine}

      ${parrainage}

      <section class="carte" id="annonce"><h2>Bandeau d'information</h2>
        <form method="post" action="/espace/${site}/annonce">
          <label>Message affiché en haut du site <small>Ex. : « Fermé du 23 au 31 décembre, urgences au 06… ». Videz le champ pour le retirer.</small>
          <input name="texte" maxlength="300" value="${echapper(annonce?.texte || "")}"></label>
          <button>Enregistrer</button></form></section>

      <section class="carte" id="messages"><h2>Demandes et devis</h2>
        ${lignesMessages ? `<div class="tableau"><table><tr><th>Reçu le (UTC)</th><th>Visiteur</th><th>Demande</th><th>Suivi</th></tr>${lignesMessages}</table></div>` : "<p>Aucune demande pour l'instant.</p>"}
        <p class="doux">« Répondre avec un devis » ouvre votre messagerie avec un modèle prêt à compléter. Pensez à passer la demande à « Devis envoyé », puis « Accepté » ou « Refusé ».</p></section>

      <section class="carte" id="compte"><h2>Mon mot de passe</h2>
        ${erreurMdp ? `<p class="badge ko">${erreurMdp}</p>` : ""}
        <form method="post" action="/espace/${site}/mot-de-passe">
          <label>Nouveau mot de passe <small>Au moins 10 caractères. Une phrase courte que vous retenez facilement fait un très bon mot de passe.</small>
          <input type="password" name="nouveau" minlength="10" maxlength="200" autocomplete="new-password" required></label>
          <label>Confirmez-le<input type="password" name="confirmation" minlength="10" maxlength="200" autocomplete="new-password" required></label>
          <button>Changer mon mot de passe</button></form></section>` }),
  );
}

function dateFr(iso) {
  const [a, m, j] = String(iso).split("-");
  return a && m && j ? `${j}/${m}/${a}` : echapper(iso);
}
