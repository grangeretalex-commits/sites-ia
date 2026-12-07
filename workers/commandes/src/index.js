import { pageGestion, ongletsAdmin, LIMITE, page, champ, echapper, html, redirection, envoyerEmail, egaliteConstante, ajouterParam, ipDe, compter, lireCompteur, tropDeTentatives } from "./outils.js";
import { routeDynamique, adminEspaces, creerAcces } from "./dynamique.js";
import { pageQuestionnaire, STYLES } from "./questionnaire.js";
import { courriel } from "./email.js";
import { apiModifications, declencher } from "./modifications.js";
import { adminDemos, textePourProspect } from "./demos.js";
import { adminRapport, envoyerRapports } from "./stats.js";
import { apiDomaines } from "./domaines.js";
import { siteDuCode, codePropre, recompenserParrain } from "./parrainage.js";
import { candidature, adminPartenaires, partenaireDuCode } from "./partenaires.js";
import { formuleDuSite, permis } from "./formules.js";
import { adminDepenses } from "./depenses.js";
import { adminSuppression } from "./suppression.js";
import { adminSuspension, suspendre, siteDeCommande } from "./suspension.js";
import { pagePartage, apiBoutique, webhookConnect, nettoyerReservations, publierArticlesModifies } from "./boutique.js";

// Worker « commandes » : questionnaire de commande public + espace d'administration.
//
//   GET  /                         questionnaire de commande
//   POST /commande                 enregistre la commande dans D1, puis page de confirmation
//   GET  /admin                    liste des commandes (mot de passe ADMIN_MOT_DE_PASSE)
//   GET  /admin/commande/<id>.json questionnaire au format de scripts/generer.mjs
//   POST /admin/commande/<id>/statut  change le statut (nouvelle, en_cours, livree, annulee)
//   POST /contact                  formulaire de contact des sites clients : message gardé en base,
//                                  puis transmis par e-mail (au client, ou à ALERTE_EMAIL si défini)
// Avec RESEND_API_KEY et ALERTE_EMAIL, chaque nouvelle commande est aussi signalée par e-mail.
//   GET  /admin/messages           messages de contact reçus
//   POST /admin/commande/<id>/paiement  crée le lien de paiement Stripe (création + abonnement mensuel)
//   POST /stripe/webhook           événements Stripe : paiement reçu, impayé, résiliation
//   POST /stripe/webhook-connect   événements des comptes Stripe des boutiques (voir boutique.js)
//   GET  /paiement/merci           page affichée au client après paiement
//   GET  /admin/api/a-generer      commandes à générer (pour la tâche GitHub de génération automatique)
//   POST /admin/api/commande/<id>/genere  résultat de la génération : adresse du site ou échec
//
// Contenu dynamique des sites et espace de chaque artisan : voir dynamique.js.
//
// Le nom commercial n'est pas encore choisi : il se règle avec la variable MARQUE.

// Pays acceptés dans le questionnaire (code postal attendu).
const PAYS = {
  FR: { nom: "France", cp: /^\d{5}$/, aide: "5 chiffres en France" },
  BE: { nom: "Belgique", cp: /^\d{4}$/, aide: "4 chiffres en Belgique" },
  LU: { nom: "Luxembourg", cp: /^\d{4}$/, aide: "4 chiffres au Luxembourg" },
};

const FORMULES = {
  essentiel: "Essentiel (création offerte, puis 19 €/mois)",
  pro: "Pro (99 € + 39 €/mois)",
  premium: "Premium (290 € + 69 €/mois)",
  boutique: "Boutique (création offerte, puis 59 €/mois)",
};
const STATUTS = ["nouvelle", "a_verifier", "en_cours", "livree", "payee", "impayee", "resiliee", "annulee"];
const LIBELLES_STATUTS = {
  nouvelle: "Nouvelle", a_verifier: "À vérifier", en_cours: "Site en ligne, à valider", livree: "Livrée",
  payee: "Payée", impayee: "Impayée", resiliee: "Résiliée", annulee: "Annulée",
};
const TONS_STATUTS = { nouvelle: "att", a_verifier: "ko", en_cours: "att", livree: "info", payee: "ok", impayee: "ko", resiliee: "", annulee: "" };
const badge = (ton, texte) => `<span class="badge ${ton || ""}">${echapper(texte)}</span>`;
// Montants Stripe en centimes : frais de création (une fois) + abonnement mensuel.
const TARIFS = {
  essentiel: { creation: 0, mensuel: 1900 },
  pro: { creation: 9900, mensuel: 3900 },
  premium: { creation: 29000, mensuel: 6900 },
  boutique: { creation: 0, mensuel: 5900 },
};

export default {
  // Le 1er de chaque mois à 7 h (UTC) : rapports du mois écoulé.
  async scheduled(evenement, env, ctx) {
    // Le 1er du mois : rapports de fréquentation.
    if (evenement.cron === "0 7 1 * *") return ctx.waitUntil(envoyerRapports(env, env.ORIGINE || "https://commandes.pingouin2311.workers.dev"));
    // Chaque heure : réservations de boutique restées bloquées ; vers 3 h (Paris), sauvegarde de la base.
    // Le planning de GitHub saute parfois des passages : le cron de Cloudflare, lui, est fiable.
    // Puis les boutiques dont les articles ont changé sont reconstruites (pages articles pour Google).
    ctx.waitUntil(nettoyerReservations(env).then(() => publierArticlesModifies(env)).catch((e) => console.error(e)));
    const heure = new Date(evenement.scheduledTime).getUTCHours();
    if (heure === 1) ctx.waitUntil(declencher(env, "sauvegarde"));
    // Toutes les 6 h : surveillance en ligne des sites (workflow GitHub, lecture seule).
    if (heure % 6 === 3) ctx.waitUntil(declencher(env, "surveillance"));
  },
  async fetch(requete, env) {
    const url = new URL(requete.url);
    const marque = env.MARQUE || "Votre site pro";
    try {
      if (url.pathname === "/" && requete.method === "GET") {
        return html(pageQuestionnaire(marque, FORMULES, url.searchParams.get("formule")));
      }
      if (url.pathname === "/commande" && requete.method === "POST") {
        return await enregistrer(requete, env, marque);
      }
      if (url.pathname === "/stripe/webhook" && requete.method === "POST") {
        return await webhookStripe(requete, env);
      }
      if (url.pathname === "/stripe/webhook-connect" && requete.method === "POST") {
        return await webhookConnect(requete, env, signatureValide, marque);
      }
      if (url.pathname.startsWith("/partage/") && requete.method === "GET") return pagePartage(env, url);
      const boutique = await apiBoutique(requete, env, url, marque);
      if (boutique) return boutique;
      if (url.pathname === "/paiement/merci" && requete.method === "GET") {
        return html(page(marque, "Paiement reçu", "<p>Merci ! Votre paiement est bien enregistré. Nous mettons votre site en ligne et vous tenons au courant.</p>"));
      }
      if (url.pathname === "/partenaires/candidature" && requete.method === "POST") {
        return await candidature(requete, env, marque);
      }
      if (url.pathname === "/contact" && requete.method === "POST") {
        return await contact(requete, env);
      }
      const dynamique = await routeDynamique(requete, env, url, marque);
      if (dynamique) return dynamique;
      if (url.pathname.startsWith("/admin")) {
        // Mot de passe essayé : 20 échecs par quart d'heure et par adresse IP, puis blocage.
        const cleConnexion = `connexion:${ipDe(requete)}`;
        if ((await lireCompteur(env, cleConnexion, 15)) >= 20) return tropDeTentatives();
        if (!autorise(requete, env)) {
          if (requete.headers.get("Authorization")) await compter(env, cleConnexion, 15);
          return new Response("Accès réservé.", {
            status: 401,
            headers: { "WWW-Authenticate": 'Basic realm="admin", charset="UTF-8"' },
          });
        }
        // Les actions d'administration ne sont acceptées que depuis l'espace lui-même.
        // Exception : la tâche de génération (en-tête personnalisé, impossible à envoyer depuis un autre site).
        const tache = url.pathname.startsWith("/admin/api/") && requete.headers.get("X-Generateur") === "1";
        if (requete.method === "POST" && !tache && requete.headers.get("Origin") !== url.origin) {
          return new Response("Origine refusée.", { status: 403 });
        }
        return await admin(requete, env, url, marque);
      }
      return new Response("Page introuvable.", { status: 404 });
    } catch (e) {
      console.error(e);
      return html(page(marque, "Erreur", "<p>Un problème est survenu. Réessayez dans quelques minutes.</p>"), 500);
    }
  },
};

// ---------- Commande ----------

async function enregistrer(requete, env, marque) {
  const f = await requete.formData();
  if (champ(f, "site_web")) return redirection("/?merci"); // pot de miel anti-robots

  const erreurs = [];
  const req = (nom, libelle) => {
    const v = champ(f, nom);
    if (!v) erreurs.push(libelle);
    return v;
  };
  const entreprise = {
    nom: req("nom", "nom de l'entreprise"),
    metier: req("metier", "métier"),
    ville: req("ville", "ville"),
    code_postal: req("code_postal", "code postal").replace(/^[a-z]{1,2}\s*-\s*/i, "").trim(),
    pays: PAYS[champ(f, "pays")] ? champ(f, "pays") : "FR",
    ...(champ(f, "formule") === "boutique" && champ(f, "magasin") !== "oui" && { en_ligne_seulement: true }),
    adresse: req("adresse", "adresse"),
    telephone: req("telephone", "téléphone"),
    email: req("email", "e-mail"),
    siret: champ(f, "siret") || undefined,
    forme_juridique: champ(f, "forme_juridique") || undefined,
    dirigeant: champ(f, "dirigeant") || undefined,
    horaires: champ(f, "horaires")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const [jours, ...reste] = l.split(":");
        return { jours: jours.trim(), heures: reste.join(":").trim() || "Sur rendez-vous" };
      }),
    zone_intervention: champ(f, "zone_intervention")
      .split(/[,\n]/)
      .map((v) => v.trim())
      .filter(Boolean),
  };
  const formule = champ(f, "formule");
  if (!FORMULES[formule]) erreurs.push("formule");
  if (entreprise.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(entreprise.email)) erreurs.push("e-mail valide");
  if (entreprise.code_postal && !PAYS[entreprise.pays].cp.test(entreprise.code_postal)) erreurs.push(`code postal (${PAYS[entreprise.pays].aide})`);
  if (!champ(f, "services")) erreurs.push("services proposés");
  if (champ(f, "consentement") !== "oui") erreurs.push("accord sur l'utilisation des données");

  if (erreurs.length) {
    return html(
      page(marque, "Il manque des informations",
        `<p>Merci de compléter : <strong>${erreurs.map(echapper).join(", ")}</strong>.</p>
         <p><a href="javascript:history.back()">Revenir au formulaire</a> (vos réponses sont conservées).</p>`),
      400,
    );
  }

  // Code de parrainage : gardé seulement s'il existe (premier mois offert au filleul).
  const parrain = (await siteDuCode(env, champ(f, "parrain"))) ? codePropre(champ(f, "parrain")) : null;
  // Lien d'un revendeur : la commande lui est attribuée (commission).
  const partenaire = (await partenaireDuCode(env, champ(f, "partenaire")))?.code || null;
  const couleur = (v, defaut) => (/^#[0-9a-f]{6}$/i.test(v) ? v : defaut);
  const questionnaire = {
    formule,
    entreprise,
    couleurs: { principale: couleur(champ(f, "couleur_principale"), "#1f4e79"), accent: couleur(champ(f, "couleur_accent"), "#f2a900") },
    style: Object.hasOwn(STYLES, champ(f, "style")) ? champ(f, "style") : "auto",
    animation: champ(f, "animation") === "3d" ? "3d" : "aucune",
    reponses: {
      services: champ(f, "services"),
      ce_qui_vous_distingue: champ(f, "ce_qui_vous_distingue"),
      clientele: champ(f, "clientele"),
      questions_frequentes_des_clients: champ(f, "questions_frequentes"),
      marques: champ(f, "marques"),
      ton_souhaite: champ(f, "ton_souhaite"),
    },
    avis: [],
    commentaire: champ(f, "commentaire") || undefined,
    parrain: parrain || undefined,
    partenaire: partenaire || undefined,
  };

  // Anti-abus : chaque commande déclenche une rédaction payante par l'API Claude.
  // Au-delà de 3 commandes par adresse IP ou de 20 au total en 24 h, la commande est gardée
  // mais attend ta vérification (statut « à vérifier ») au lieu d'être générée automatiquement.
  const parIp = await compter(env, `commande:${ipDe(requete)}`, 24 * 60);
  const auTotal = await compter(env, "commandes:jour", 24 * 60);
  const suspecte = parIp > 3 || auTotal > 20;
  const res = await env.DB.prepare(
    `INSERT INTO commandes (formule, nom_entreprise, email, telephone, questionnaire, statut, parrain, partenaire) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(formule, entreprise.nom, entreprise.email, entreprise.telephone, JSON.stringify(questionnaire), suspecte ? "a_verifier" : "nouvelle", parrain, partenaire)
    .run();

  // Lance tout de suite la génération automatique du site (workflow GitHub).
  if (env.GITHUB_DECLENCHEUR && !suspecte) {
    await fetch(`https://api.github.com/repos/${env.GITHUB_DEPOT || "grangeretalex-commits/sites-ia"}/dispatches`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.GITHUB_DECLENCHEUR}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "service-commandes",
      },
      body: JSON.stringify({ event_type: "nouvelle-commande" }),
    }).catch((e) => console.error(e));
  }

  const n = res.meta.last_row_id;
  await envoyerEmail(env, {
    a: env.ALERTE_EMAIL,
    repondreA: entreprise.email,
    ...courriel({
      marque,
      sujet: `Nouvelle commande n°${n} : ${entreprise.nom} (${FORMULES[formule]})`,
      etiquette: `Nouvelle commande n°${n}`,
      titre: `${entreprise.nom} veut son site !`,
      ton: suspecte ? "alerte" : "succes",
      intro: suspecte
        ? "Beaucoup de commandes sont arrivées en 24 h : celle-ci n'est pas générée automatiquement, pour protéger ton crédit Claude. Vérifie-la, puis relance-la avec le workflow « Génération automatique des sites » si elle est sérieuse."
        : env.GITHUB_DECLENCHEUR
          ? "La génération automatique est lancée : tu recevras un e-mail dès que le site sera en ligne, en général dans la minute."
          : "La commande attend d'être générée.",
      details: [
        ["Formule", FORMULES[formule]],
        ["Métier", entreprise.metier],
        ["Ville", `${entreprise.code_postal} ${entreprise.ville}${entreprise.pays === "FR" ? "" : `, ${PAYS[entreprise.pays].nom}`}`],
        ["Téléphone", entreprise.telephone],
        ["E-mail", entreprise.email],
        ["Style", STYLES[questionnaire.style]?.nom],
        ["Animation 3D", questionnaire.animation === "3d" ? "Oui" : ""],
      ],
      citation: questionnaire.commentaire,
      boutons: [{ texte: "Voir la commande", url: `${new URL(requete.url).origin}/admin` }],
      repondre: entreprise.nom,
    }),
  }).catch((e) => console.error(e)); // une alerte qui échoue ne bloque pas la commande

  return html(
    page(marque, "Commande bien reçue",
      `<p>Merci ${echapper(entreprise.nom)} ! Votre demande n°${res.meta.last_row_id} (formule ${echapper(FORMULES[formule])}) est enregistrée.</p>
       <p>Votre site est en cours de création : il est en général en ligne d'ici quelques minutes, à une adresse provisoire.
       Nous vous envoyons son adresse et l'accès à votre espace au ${echapper(entreprise.telephone)} ou par e-mail, pour que vous le découvriez et le validiez.
       Aucun paiement n'est demandé à cette étape.</p>`),
  );
}

// ---------- Formulaires de contact des sites clients ----------

async function contact(requete, env) {
  const f = await requete.formData();
  const retour = requete.headers.get("Referer") || "";
  if (champ(f, "site_web")) return redirection(ajouterParam(retour, "envoye", "1")); // robot
  if ((await compter(env, `contact:${ipDe(requete)}`, 60)) > 10) return redirection(ajouterParam(retour, "erreur", "champs"));

  // DESTINATAIRES : {"slug": "email du client"}, généré au déploiement depuis clients/*.site.json.
  const destinataires = JSON.parse(env.DESTINATAIRES || "{}");
  const site = champ(f, "site");
  if (!(site in destinataires)) return new Response("Site inconnu.", { status: 400 });

  const nom = champ(f, "nom").slice(0, 100);
  const telephone = champ(f, "telephone").slice(0, 30);
  const email = champ(f, "email").slice(0, 200);
  const message = champ(f, "message");
  const prestation = champ(f, "prestation").slice(0, 120);
  if (!nom || !telephone || !message) return redirection(ajouterParam(retour, "erreur", "champs"));
  // Photos jointes (demande de devis) : 3 au plus, réduites dans le navigateur avant l'envoi.
  // (comprises à partir de la formule Pro ; sinon ignorées)
  const avecPhotos = permis(await formuleDuSite(env, site), "devis_photos");
  const photos = avecPhotos ? f.getAll("photos").filter((p) => typeof p !== "string" && p.size > 0).slice(0, 3) : [];
  if (photos.some((p) => !["image/jpeg", "image/png", "image/webp"].includes(p.type) || p.size > 1.5 * 1024 * 1024)) {
    return redirection(ajouterParam(retour, "erreur", "photos"));
  }

  const { meta } = await env.DB.prepare(
    "INSERT INTO messages (site, nom, telephone, email, message, prestation) VALUES (?, ?, ?, ?, ?, ?)",
  )
    .bind(site, nom, telephone, email || null, message, prestation || null)
    .run();
  for (const p of photos) {
    await env.DB.prepare("INSERT INTO pieces_jointes (message_id, site, type, donnees) VALUES (?, ?, ?, ?)")
      .bind(meta.last_row_id, site, p.type, await p.arrayBuffer())
      .run();
  }

  // Sans domaine vérifié chez Resend, ALERTE_EMAIL reçoit tout (copie pour le gérant).
  const ok = await envoyerEmail(env, {
    a: env.ALERTE_EMAIL || destinataires[site],
    repondreA: email,
    ...courriel({
      marque: env.MARQUE || "Votre site pro",
      sujet: env.ALERTE_EMAIL ? `[${site}] Nouvelle demande de ${nom}` : `Nouvelle demande de ${nom} via votre site`,
      etiquette: prestation || photos.length ? "Demande de devis" : "Nouveau message",
      ton: "info",
      titre: `${nom} vous a écrit depuis votre site`,
      intro: env.ALERTE_EMAIL ? `Site ${site} (client : ${destinataires[site]})` : "Un visiteur attend votre réponse : rappelez-le vite, c'est souvent ce qui fait la différence.",
      details: [["Nom", nom], ["Téléphone", telephone], ["E-mail", email || "non renseigné"], ["Prestation", prestation], ["Photos jointes", photos.length ? String(photos.length) : ""]],
      citation: message,
      boutons: [
        { texte: `Appeler ${nom}`, url: `tel:${telephone.replace(/[^\d+]/g, "")}` },
        ...(photos.length ? [{ texte: "Voir les photos", url: `${new URL(requete.url).origin}/espace/${site}#messages` }] : []),
        ...(email ? [{ texte: "Répondre par e-mail", url: `mailto:${email}` }] : []),
      ],
      repondre: email ? nom : "",
    }),
  });
  if (ok !== null) {
    await env.DB.prepare("UPDATE messages SET envoi = ? WHERE id = ?").bind(ok ? "envoye" : "echec", meta.last_row_id).run();
  }
  // Le message est conservé même si l'e-mail échoue : le visiteur n'a pas à recommencer.
  return redirection(ajouterParam(retour, "envoye", "1"));
}

// ---------- Administration ----------

function autorise(requete, env) {
  if (!env.ADMIN_MOT_DE_PASSE) return false;
  const entete = requete.headers.get("Authorization") || "";
  if (!entete.startsWith("Basic ")) return false;
  let decode = "";
  try {
    decode = new TextDecoder().decode(Uint8Array.from(atob(entete.slice(6)), (c) => c.charCodeAt(0)));
  } catch {
    return false;
  }
  const mdp = decode.slice(decode.indexOf(":") + 1);
  return egaliteConstante(mdp, env.ADMIN_MOT_DE_PASSE);
}

async function admin(requete, env, url, marque) {
  const espaces = await adminEspaces(requete, env, url, marque);
  if (espaces) return espaces;
  const demos = await adminDemos(requete, env, url, marque);
  if (demos) return demos;
  const partenaires = await adminPartenaires(requete, env, url, marque, TARIFS);
  if (partenaires) return partenaires;
  const depenses = await adminDepenses(requete, env, url, marque);
  if (depenses) return depenses;
  const suppression = await adminSuppression(requete, env, url, marque);
  if (suppression) return suppression;
  const suspension = await adminSuspension(requete, env, url);
  if (suspension) return suspension;
  if (requete.method === "GET") {
    const rapport = await adminRapport(env, url, marque);
    if (rapport) return rapport;
  }
  const json = url.pathname.match(/^\/admin\/commande\/(\d+)\.json$/);
  if (json && requete.method === "GET") {
    const ligne = await env.DB.prepare("SELECT questionnaire FROM commandes WHERE id = ?").bind(Number(json[1])).first();
    if (!ligne) return new Response("Commande introuvable.", { status: 404 });
    return new Response(JSON.stringify(JSON.parse(ligne.questionnaire), null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="commande-${json[1]}.questionnaire.json"`,
      },
    });
  }
  if (url.pathname === "/admin/api/a-generer" && requete.method === "GET") {
    const { results } = await env.DB.prepare(
      "SELECT id, questionnaire FROM commandes WHERE statut = 'nouvelle' ORDER BY id LIMIT 10",
    ).all();
    return Response.json(results.map((c) => ({ id: c.id, questionnaire: JSON.parse(c.questionnaire) })));
  }
  const modifs = await apiModifications(requete, env, url);
  if (modifs) return modifs;
  const domaines = await apiDomaines(requete, env, url, marque);
  if (domaines) return domaines;
  const genere = url.pathname.match(/^\/admin\/api\/commande\/(\d+)\/genere$/);
  if (genere && requete.method === "POST") {
    const { ok, site, slug } = await requete.json();
    const id = Number(genere[1]);
    await env.DB.prepare("UPDATE commandes SET statut = ?, site = ? WHERE id = ?")
      .bind(ok ? "en_cours" : "a_verifier", ok ? site : null, id)
      .run();
    const c = await env.DB.prepare("SELECT nom_entreprise, demo, questionnaire FROM commandes WHERE id = ?").bind(id).first();
    // Démo de prospection : pas d'espace client, un e-mail avec le message à envoyer au prospect.
    if (c?.demo) {
      const e = JSON.parse(c.questionnaire).entreprise;
      const commander = `${url.origin}/?${new URLSearchParams({ nom: e.nom, metier: e.metier, ville: e.ville, pays: e.pays || "FR", code_postal: e.code_postal, telephone: e.telephone })}`;
      await envoyerEmail(env, {
        a: env.ALERTE_EMAIL,
        ...courriel({
          marque,
          sujet: ok ? `Démo prête : ${c.nom_entreprise}` : `Démo à relancer : ${c.nom_entreprise}`,
          etiquette: "Démo prospect",
          ton: ok ? "succes" : "alerte",
          titre: ok ? `La démo de ${c.nom_entreprise} est en ligne` : "La démo n'a pas pu être créée",
          intro: ok
            ? "Relis-la, puis envoie ce message au prospect (SMS ou e-mail) :"
            : "Les journaux GitHub Actions donnent la cause. Tu peux créer la démo à nouveau depuis l'administration.",
          ...(ok && { citation: textePourProspect(c.nom_entreprise, site, commander) }),
          boutons: ok ? [{ texte: "Voir la démo", url: site }, { texte: "Mes démos", url: `${url.origin}/admin/demos` }] : [{ texte: "Mes démos", url: `${url.origin}/admin/demos` }],
        }),
      }).catch(() => {});
      return Response.json({ ok: true });
    }
    // Accès à l'espace de l'artisan créé d'office (une seule fois) et transmis dans l'e-mail.
    let acces = null;
    if (ok && /^[a-z0-9-]{1,60}$/.test(slug || "")) {
      const existe = await env.DB.prepare("SELECT 1 FROM espaces WHERE site = ?").bind(slug).first();
      if (!existe) {
        const mdp = await creerAcces(env, slug);
        acces = { titre: "Espace du client (rendez-vous, avis, photos, actualités)", lignes: [["Adresse", `${url.origin}/espace/${slug}`], ["Identifiant", slug], ["Mot de passe", mdp]] };
      }
    }
    await envoyerEmail(env, {
      a: env.ALERTE_EMAIL,
      ...(ok
        ? courriel({
            marque,
            sujet: `Site en ligne : ${c?.nom_entreprise} (commande n°${id})`,
            etiquette: `Commande n°${id} · en ligne`,
            ton: "succes",
            titre: `Le site de ${c?.nom_entreprise} est en ligne`,
            intro: "Relis-le, puis crée le lien de paiement et envoie les deux au client avec ses accès.",
            details: [["Adresse du site", site]],
            encadre: acces,
            boutons: [
              { texte: "Voir le site", url: site },
              { texte: "Créer le lien de paiement", url: `${url.origin}/admin` },
            ],
            note: acces ? `Mot de passe à transmettre au client. Tu peux en créer un nouveau dans ${url.origin}/admin/espaces.` : "",
          })
        : courriel({
            marque,
            sujet: `Génération à vérifier : commande n°${id}`,
            etiquette: `Commande n°${id} · à vérifier`,
            ton: "alerte",
            titre: "La génération automatique a échoué",
            intro: `Le site de ${c?.nom_entreprise || `la commande n°${id}`} n'a pas pu être créé. Les journaux GitHub Actions donnent la cause ; la commande peut être relancée avec le workflow « Génération automatique des sites ».`,
            boutons: [{ texte: "Ouvrir les journaux", url: `https://github.com/${env.GITHUB_DEPOT || "grangeretalex-commits/sites-ia"}/actions` }],
          })),
    }).catch(() => {});
    return Response.json({ ok: true });
  }
  const paiement = url.pathname.match(/^\/admin\/commande\/(\d+)\/paiement$/);
  if (paiement && requete.method === "POST") {
    await creerLienPaiement(env, Number(paiement[1]), url.origin, marque);
    return redirection("/admin");
  }
  // Changement de formule (après accord du client ; le prix de l'abonnement se change dans Stripe).
  const formule = url.pathname.match(/^\/admin\/commande\/(\d+)\/formule$/);
  if (formule && requete.method === "POST") {
    const nouvelle = champ(await requete.formData(), "formule");
    if (nouvelle in FORMULES) await env.DB.prepare("UPDATE commandes SET formule = ? WHERE id = ?").bind(nouvelle, Number(formule[1])).run();
    return redirection("/admin");
  }
  const statut = url.pathname.match(/^\/admin\/commande\/(\d+)\/statut$/);
  if (statut && requete.method === "POST") {
    const nouveau = champ(await requete.formData(), "statut");
    if (STATUTS.includes(nouveau)) {
      await env.DB.prepare("UPDATE commandes SET statut = ? WHERE id = ?").bind(nouveau, Number(statut[1])).run();
    }
    return redirection("/admin");
  }
  if (url.pathname === "/admin/messages" && requete.method === "GET") {
    const { results } = await env.DB.prepare(
      "SELECT id, recu_le, site, nom, telephone, email, message, envoi FROM messages ORDER BY id DESC LIMIT 200",
    ).all();
    const lignes = results
      .map(
        (m) => `<tr><td class="doux">${echapper(m.recu_le.slice(0, 16))}</td><td><a href="/espace/${echapper(m.site)}">${echapper(m.site)}</a></td>
          <td><strong>${echapper(m.nom)}</strong><br><a href="tel:${echapper(m.telephone)}">${echapper(m.telephone)}</a>
          ${m.email ? `<br><a href="mailto:${echapper(m.email)}">${echapper(m.email)}</a>` : ""}</td>
          <td style="white-space:pre-wrap">${echapper(m.message)}</td><td>${badge(m.envoi === "envoye" ? "ok" : m.envoi === "echec" ? "ko" : "", { envoye: "E-mail envoyé", echec: "Échec e-mail", non_envoye: "Non envoyé" }[m.envoi] || m.envoi)}</td></tr>`,
      )
      .join("");
    return html(
      pageGestion({ marque, sousTitre: "Administration", titre: "Messages des sites clients", onglets: ongletsAdmin("messages"),
        contenu: results.length
          ? `<div class="carte tableau"><table><tr><th>Reçu (UTC)</th><th>Site</th><th>Visiteur</th><th>Message</th><th>E-mail</th></tr>${lignes}</table></div>`
          : `<div class="carte vide">Aucun message pour l'instant.</div>` }),
    );
  }
  if (url.pathname === "/admin" && requete.method === "GET") {
    const [commandes, rdv, avis, messages] = await Promise.all([
      env.DB.prepare("SELECT id, recue_le, formule, nom_entreprise, email, telephone, statut, lien_paiement, site FROM commandes WHERE demo = 0 ORDER BY id DESC LIMIT 200").all(),
      env.DB.prepare("SELECT COUNT(*) AS n FROM rendez_vous WHERE statut = 'a_traiter'").first("n"),
      env.DB.prepare("SELECT COUNT(*) AS n FROM avis WHERE statut = 'en_attente'").first("n"),
      env.DB.prepare("SELECT COUNT(*) AS n FROM messages WHERE recu_le > datetime('now', '-7 days')").first("n"),
    ]);
    const c = commandes.results;
    const aTraiter = c.filter((x) => ["nouvelle", "a_verifier", "en_cours"].includes(x.statut)).length;
    const payees = c.filter((x) => x.statut === "payee");
    const mensuel = payees.reduce((s, x) => s + (TARIFS[x.formule]?.mensuel || 0), 0) / 100;
    const enLigne = c.filter((x) => x.site && !["annulee", "resiliee"].includes(x.statut)).length;
    const kpi = (valeur, libelle, lien, alerte) =>
      `<a class="kpi${alerte ? " alerte" : ""}" href="${lien}"><b>${valeur}</b><span>${libelle}</span></a>`;
    const lignes = c
      .map(
        (x) => `<tr${["nouvelle", "a_verifier", "en_cours"].includes(x.statut) ? ' class="neuf"' : ""}>
          <td><strong>n°${x.id}</strong><br><span class="doux">${echapper(x.recue_le.slice(0, 10).split("-").reverse().join("/"))}</span></td>
          <td><strong>${echapper(x.nom_entreprise)}</strong><br>
            <form method="post" action="/admin/commande/${x.id}/formule" style="margin-top:6px"><select name="formule" onchange="this.form.submit()" aria-label="Changer la formule">${Object.keys(FORMULES).map(
              (k) => `<option value="${k}" ${k === x.formule ? "selected" : ""}>${FORMULES[k].split(" (")[0]}</option>`,
            ).join("")}</select></form></td>
          <td><a href="tel:${echapper(x.telephone)}">${echapper(x.telephone)}</a><br><a href="mailto:${echapper(x.email)}" class="doux">${echapper(x.email)}</a></td>
          <td>${x.site ? `<a href="${echapper(x.site)}" target="_blank" rel="noopener">Voir le site ↗</a><br>` : '<span class="doux">Pas encore de site</span><br>'}
            <a href="/admin/commande/${x.id}.json" class="doux">Questionnaire</a></td>
          <td>${badge(TONS_STATUTS[x.statut], LIBELLES_STATUTS[x.statut] || x.statut)}
            <form method="post" action="/admin/commande/${x.id}/statut" style="margin-top:6px">
            <select name="statut" onchange="this.form.submit()" aria-label="Changer le statut">${STATUTS.map(
              (st) => `<option value="${st}" ${st === x.statut ? "selected" : ""}>${LIBELLES_STATUTS[st]}</option>`,
            ).join("")}</select></form></td>
          <td>${
            x.statut === "payee" || x.statut === "resiliee"
              ? badge("ok", "Payé")
              : x.lien_paiement
                ? `<a href="${echapper(x.lien_paiement)}" target="_blank" rel="noopener">Lien de paiement ↗</a><br><span class="doux">à envoyer au client</span>`
                : env.STRIPE_SECRET_KEY
                  ? `<form method="post" action="/admin/commande/${x.id}/paiement"><button class="petit">Créer le lien</button></form>`
                  : '<span class="doux">Stripe non configuré</span>'
          }</td></tr>`,
      )
      .join("");
    return html(
      pageGestion({ marque, sousTitre: "Administration", titre: "Tableau de bord", onglets: ongletsAdmin("tableau", aTraiter),
        contenu: `<div class="kpis">
            ${kpi(aTraiter, "commandes à traiter", "#commandes", aTraiter > 0)}
            ${kpi(enLigne, "sites en ligne", "#commandes")}
            ${kpi(payees.length, "clients payants", "#commandes")}
            ${kpi(mensuel.toLocaleString("fr-FR") + " €", "revenu mensuel récurrent", "#commandes")}
            ${kpi(rdv, "rendez-vous à traiter (tous sites)", "/admin/espaces", rdv > 0)}
            ${kpi(avis, "avis à valider (tous sites)", "/admin/espaces", avis > 0)}
            ${kpi(messages, "messages reçus en 7 jours", "/admin/messages")}
          </div>
          <div class="carte tableau" id="commandes"><h2>Commandes</h2>${
            c.length
              ? `<table><tr><th>Commande</th><th>Entreprise</th><th>Contact</th><th>Site</th><th>Statut</th><th>Paiement</th></tr>${lignes}</table>`
              : `<p class="doux">Aucune commande pour l'instant. Le questionnaire : <a href="/">${echapper(url.origin)}</a></p>`
          }</div>
          <p class="doux">Questionnaire de commande à partager : <a href="/" target="_blank">${echapper(url.origin)}/</a></p>` }),
    );
  }
  return new Response("Page introuvable.", { status: 404 });
}

// ---------- Paiement Stripe ----------

// Appel à l'API Stripe (format formulaire, comme l'attend Stripe).
async function stripe(env, chemin, params) {
  const r = await fetch(`https://api.stripe.com/v1/${chemin}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
  });
  const donnees = await r.json();
  if (!r.ok) throw new Error(`Stripe ${r.status} : ${donnees.error?.message}`);
  return donnees;
}

// Lien Stripe Checkout : frais de création + abonnement mensuel, dans un seul paiement.
async function creerLienPaiement(env, id, origine, marque) {
  const c = await env.DB.prepare("SELECT id, formule, nom_entreprise, email, parrain FROM commandes WHERE id = ?").bind(id).first();
  const tarif = c && TARIFS[c.formule];
  if (!tarif || !env.STRIPE_SECRET_KEY) return;
  const nomFormule = c.formule[0].toUpperCase() + c.formule.slice(1);
  const session = await stripe(env, "checkout/sessions", {
    mode: "subscription",
    customer_email: c.email,
    client_reference_id: String(c.id),
    locale: "fr",
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "eur",
    "line_items[0][price_data][unit_amount]": String(tarif.mensuel),
    "line_items[0][price_data][recurring][interval]": "month",
    "line_items[0][price_data][product_data][name]": `${marque} · Abonnement ${nomFormule}`,
    // Création du site : ligne ajoutée seulement quand elle n'est pas offerte.
    ...(tarif.creation > 0 && {
      "line_items[1][quantity]": "1",
      "line_items[1][price_data][currency]": "eur",
      "line_items[1][price_data][unit_amount]": String(tarif.creation),
      "line_items[1][price_data][product_data][name]": `${marque} · Création du site (${nomFormule})`,
    }),
    "metadata[commande]": String(c.id),
    "subscription_data[metadata][commande]": String(c.id),
    "subscription_data[description]": `Site de ${c.nom_entreprise}`,
    // Filleul : premier mois d'abonnement offert (la création du site, si elle est payante, reste due).
    ...(c.parrain && { "subscription_data[trial_period_days]": "30" }),
    success_url: `${origine}/paiement/merci`,
    cancel_url: `${origine}/`,
  });
  await env.DB.prepare("UPDATE commandes SET lien_paiement = ? WHERE id = ?").bind(session.url, id).run();
}

// Vérifie la signature Stripe (HMAC SHA-256 de « horodatage.corps »), tolérance 5 minutes.
async function signatureValide(corps, entete, secret) {
  const morceaux = Object.fromEntries(entete.split(",").map((x) => x.split("=")));
  const horodatage = Number(morceaux.t);
  if (!horodatage || Math.abs(Date.now() / 1000 - horodatage) > 300) return false;
  const signatures = entete.split(",").filter((x) => x.startsWith("v1=")).map((x) => x.slice(3));
  const cle = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", cle, new TextEncoder().encode(`${horodatage}.${corps}`));
  const attendu = [...new Uint8Array(mac)].map((o) => o.toString(16).padStart(2, "0")).join("");
  return signatures.some((s) => egaliteConstante(s, attendu));
}

async function webhookStripe(requete, env) {
  const corps = await requete.text();
  if (!env.STRIPE_WEBHOOK_SECRET || !(await signatureValide(corps, requete.headers.get("Stripe-Signature") || "", env.STRIPE_WEBHOOK_SECRET))) {
    return new Response("Signature invalide.", { status: 400 });
  }
  const evenement = JSON.parse(corps);
  const o = evenement.data.object;
  const changer = (statut, clause, valeur) =>
    env.DB.prepare(`UPDATE commandes SET statut = ? WHERE ${clause} = ?`).bind(statut, valeur).run();

  if (evenement.type === "checkout.session.completed" && o.metadata?.commande) {
    const id = Number(o.metadata.commande);
    await env.DB.prepare("UPDATE commandes SET statut = 'payee', stripe_client = ?, stripe_abonnement = ? WHERE id = ?")
      .bind(o.customer, o.subscription, id)
      .run();
    await recompenserParrain(env, id, stripe, Object.fromEntries(Object.entries(TARIFS).map(([k, v]) => [k, v.mensuel]))).catch((e) => console.error(e));
    await envoyerEmail(env, {
      a: env.ALERTE_EMAIL,
      ...courriel({
        marque: env.MARQUE || "Votre site pro",
        sujet: `Paiement reçu : commande n°${id} (${(o.amount_total / 100).toFixed(2).replace(".", ",")} €)`,
        etiquette: "Paiement reçu",
        ton: "succes",
        titre: `${(o.amount_total / 100).toFixed(2).replace(".", ",")} € encaissés`,
        intro: `La commande n°${id} est payée et l'abonnement mensuel est actif.`,
        details: [["Client", o.customer_details?.name || o.customer_details?.email || ""], ["E-mail", o.customer_details?.email || ""]],
      }),
    }).catch(() => {});
  } else if (evenement.type === "invoice.payment_failed" && o.subscription) {
    await changer("impayee", "stripe_abonnement", o.subscription);
    await envoyerEmail(env, { a: env.ALERTE_EMAIL, ...courriel({ marque: env.MARQUE || "Votre site pro", sujet: "Paiement mensuel refusé", etiquette: "Impayé", ton: "alerte", titre: "Un paiement mensuel a été refusé", intro: "Stripe va retenter le prélèvement. Préviens le client si cela se répète.", details: [["Abonnement", o.subscription], ["Client", o.customer_email || ""]], boutons: [{ texte: "Ouvrir Stripe", url: "https://dashboard.stripe.com/subscriptions" }] }) }).catch(() => {});
  } else if (evenement.type === "invoice.paid" && o.subscription && o.billing_reason === "subscription_cycle") {
    await env.DB.prepare("UPDATE commandes SET statut = 'payee' WHERE stripe_abonnement = ? AND statut = 'impayee'").bind(o.subscription).run();
  } else if (evenement.type === "customer.subscription.deleted") {
    await changer("resiliee", "stripe_abonnement", o.id);
    // Fin de l'abonnement (fin du mois payé, ou impayés) : le site passe hors ligne, ses données sont gardées.
    const c = await env.DB.prepare("SELECT id, nom_entreprise, site FROM commandes WHERE stripe_abonnement = ?").bind(o.id).first();
    const site = siteDeCommande(env, c?.site);
    if (site) await suspendre(env, site, "resiliation");
    await envoyerEmail(env, { a: env.ALERTE_EMAIL, ...courriel({ marque: env.MARQUE || "Votre site pro", sujet: "Abonnement résilié", etiquette: "Résiliation", ton: "attente", titre: "Un abonnement a été résilié",
      intro: site
        ? `Le site ${site} est mis hors ligne automatiquement (page « momentanément indisponible »). Ses données sont gardées : vous pouvez le remettre en ligne depuis Espaces clients, ou le supprimer.`
        : "Aucun site retrouvé pour cet abonnement : mettez le site hors ligne depuis Espaces clients.",
      details: [["Commande", c ? `n°${c.id} · ${c.nom_entreprise}` : ""], ["Abonnement", o.id]], boutons: [{ texte: "Espaces clients", url: `${new URL(requete.url).origin}/admin/espaces` }] }) }).catch(() => {});
  }
  return new Response("ok");
}

// ---------- Pages ----------

