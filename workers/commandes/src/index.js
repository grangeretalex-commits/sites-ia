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
//   GET  /paiement/merci           page affichée au client après paiement
//   GET  /admin/api/a-generer      commandes à générer (pour la tâche GitHub de génération automatique)
//   POST /admin/api/commande/<id>/genere  résultat de la génération : adresse du site ou échec
//
// Le nom commercial n'est pas encore choisi : il se règle avec la variable MARQUE.

const FORMULES = {
  essentiel: "Essentiel (190 € + 19 €/mois)",
  pro: "Pro (490 € + 49 €/mois)",
  premium: "Premium (1 290 € + 99 €/mois)",
};
const STATUTS = ["nouvelle", "a_verifier", "en_cours", "livree", "payee", "impayee", "resiliee", "annulee"];
// Montants Stripe en centimes : frais de création (une fois) + abonnement mensuel.
const TARIFS = {
  essentiel: { creation: 19000, mensuel: 1900 },
  pro: { creation: 49000, mensuel: 4900 },
  premium: { creation: 129000, mensuel: 9900 },
};
const LIMITE = 2000; // caractères max par champ texte

export default {
  async fetch(requete, env) {
    const url = new URL(requete.url);
    const marque = env.MARQUE || "Votre site pro en 48 h";
    try {
      if (url.pathname === "/" && requete.method === "GET") {
        return html(pageQuestionnaire(marque, url.searchParams.get("formule")));
      }
      if (url.pathname === "/commande" && requete.method === "POST") {
        return await enregistrer(requete, env, marque);
      }
      if (url.pathname === "/stripe/webhook" && requete.method === "POST") {
        return await webhookStripe(requete, env);
      }
      if (url.pathname === "/paiement/merci" && requete.method === "GET") {
        return html(page(marque, "Paiement reçu", "<p>Merci ! Votre paiement est bien enregistré. Nous mettons votre site en ligne et vous tenons au courant.</p>"));
      }
      if (url.pathname === "/contact" && requete.method === "POST") {
        return await contact(requete, env);
      }
      if (url.pathname.startsWith("/admin")) {
        if (!autorise(requete, env)) {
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
    code_postal: req("code_postal", "code postal"),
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
  if (entreprise.code_postal && !/^\d{5}$/.test(entreprise.code_postal)) erreurs.push("code postal à 5 chiffres");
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

  const couleur = (v, defaut) => (/^#[0-9a-f]{6}$/i.test(v) ? v : defaut);
  const questionnaire = {
    formule,
    entreprise,
    couleurs: { principale: couleur(champ(f, "couleur_principale"), "#1f4e79"), accent: couleur(champ(f, "couleur_accent"), "#f2a900") },
    style: ["moderne", "chaleureux", "epure"].includes(champ(f, "style")) ? champ(f, "style") : "moderne",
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
  };

  const res = await env.DB.prepare(
    `INSERT INTO commandes (formule, nom_entreprise, email, telephone, questionnaire) VALUES (?, ?, ?, ?, ?)`,
  )
    .bind(formule, entreprise.nom, entreprise.email, entreprise.telephone, JSON.stringify(questionnaire))
    .run();

  // Lance tout de suite la génération automatique du site (workflow GitHub).
  if (env.GITHUB_DECLENCHEUR) {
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

  await envoyerEmail(env, {
    a: env.ALERTE_EMAIL,
    repondreA: entreprise.email,
    sujet: `Nouvelle commande n°${res.meta.last_row_id} : ${entreprise.nom} (${FORMULES[formule]})`,
    texte: `${entreprise.nom} · ${entreprise.metier} · ${entreprise.ville}\nTéléphone : ${entreprise.telephone}\nE-mail : ${entreprise.email}\n\nVoir la commande : ${new URL(requete.url).origin}/admin`,
  }).catch((e) => console.error(e)); // une alerte qui échoue ne bloque pas la commande

  return html(
    page(marque, "Commande bien reçue",
      `<p>Merci ${echapper(entreprise.nom)} ! Votre demande n°${res.meta.last_row_id} (formule ${echapper(FORMULES[formule])}) est enregistrée.</p>
       <p>Nous vous recontactons sous 24 h ouvrées au ${echapper(entreprise.telephone)} ou par e-mail pour valider le contenu avant la mise en ligne.
       Aucun paiement n'est demandé à cette étape.</p>`),
  );
}

// ---------- Formulaires de contact des sites clients ----------

async function contact(requete, env) {
  const f = await requete.formData();
  const retour = requete.headers.get("Referer") || "";
  if (champ(f, "site_web")) return redirection(ajouterParam(retour, "envoye", "1")); // robot

  // DESTINATAIRES : {"slug": "email du client"}, généré au déploiement depuis clients/*.site.json.
  const destinataires = JSON.parse(env.DESTINATAIRES || "{}");
  const site = champ(f, "site");
  if (!(site in destinataires)) return new Response("Site inconnu.", { status: 400 });

  const nom = champ(f, "nom").slice(0, 100);
  const telephone = champ(f, "telephone").slice(0, 30);
  const email = champ(f, "email").slice(0, 200);
  const message = champ(f, "message");
  if (!nom || !telephone || !message) return redirection(ajouterParam(retour, "erreur", "champs"));

  const { meta } = await env.DB.prepare(
    "INSERT INTO messages (site, nom, telephone, email, message) VALUES (?, ?, ?, ?, ?)",
  )
    .bind(site, nom, telephone, email || null, message)
    .run();

  // Sans domaine vérifié chez Resend, ALERTE_EMAIL reçoit tout (copie pour le gérant).
  const ok = await envoyerEmail(env, {
    a: env.ALERTE_EMAIL || destinataires[site],
    repondreA: email,
    sujet: env.ALERTE_EMAIL ? `[${site}] Nouvelle demande de ${nom}` : `Nouvelle demande de ${nom} via votre site`,
    texte: `${env.ALERTE_EMAIL ? `Site : ${site} (client : ${destinataires[site]})\n` : ""}Nom : ${nom}\nTéléphone : ${telephone}\nE-mail : ${email || "non renseigné"}\n\n${message}`,
  });
  if (ok !== null) {
    await env.DB.prepare("UPDATE messages SET envoi = ? WHERE id = ?").bind(ok ? "envoye" : "echec", meta.last_row_id).run();
  }
  // Le message est conservé même si l'e-mail échoue : le visiteur n'a pas à recommencer.
  return redirection(ajouterParam(retour, "envoye", "1"));
}

// Envoi via Resend. Renvoie null si l'envoi d'e-mails n'est pas configuré, sinon true/false.
async function envoyerEmail(env, { a, repondreA, sujet, texte }) {
  if (!env.RESEND_API_KEY || !a) return null;
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env.EXPEDITEUR || "Sites <onboarding@resend.dev>",
      to: [a],
      ...(repondreA && { reply_to: repondreA }),
      subject: sujet,
      text: texte,
    }),
  });
  if (!r.ok) console.error("Envoi impossible", r.status, await r.text());
  return r.ok;
}

function ajouterParam(adresse, cle, valeur) {
  try {
    const u = new URL(adresse);
    u.searchParams.set(cle, valeur);
    u.hash = "contact";
    return u.toString();
  } catch {
    return "/";
  }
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

function egaliteConstante(a, b) {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

async function admin(requete, env, url, marque) {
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
  const genere = url.pathname.match(/^\/admin\/api\/commande\/(\d+)\/genere$/);
  if (genere && requete.method === "POST") {
    const { ok, site } = await requete.json();
    const id = Number(genere[1]);
    await env.DB.prepare("UPDATE commandes SET statut = ?, site = ? WHERE id = ?")
      .bind(ok ? "en_cours" : "a_verifier", ok ? site : null, id)
      .run();
    const c = await env.DB.prepare("SELECT nom_entreprise FROM commandes WHERE id = ?").bind(id).first();
    await envoyerEmail(env, {
      a: env.ALERTE_EMAIL,
      sujet: ok ? `Site en ligne : ${c?.nom_entreprise} (commande n°${id})` : `Génération à vérifier : commande n°${id}`,
      texte: ok
        ? `Le site de ${c?.nom_entreprise} est en ligne : ${site}\n\nRelis-le, puis crée le lien de paiement dans ${url.origin}/admin et envoie les deux au client.`
        : `La génération automatique de la commande n°${id} a échoué. Voir les journaux GitHub Actions.`,
    }).catch(() => {});
    return Response.json({ ok: true });
  }
  const paiement = url.pathname.match(/^\/admin\/commande\/(\d+)\/paiement$/);
  if (paiement && requete.method === "POST") {
    await creerLienPaiement(env, Number(paiement[1]), url.origin, marque);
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
        (m) => `<tr><td>${m.id}</td><td>${echapper(m.recu_le)}</td><td>${echapper(m.site)}</td>
          <td>${echapper(m.nom)}<br><a href="tel:${echapper(m.telephone)}">${echapper(m.telephone)}</a>
          ${m.email ? `<br><a href="mailto:${echapper(m.email)}">${echapper(m.email)}</a>` : ""}</td>
          <td style="white-space:pre-wrap">${echapper(m.message)}</td><td>${echapper(m.envoi)}</td></tr>`,
      )
      .join("");
    return html(
      page(marque, "Messages de contact",
        `<p><a href="/admin">← Commandes</a></p>` +
          (results.length
            ? `<table><tr><th>N°</th><th>Reçu le (UTC)</th><th>Site</th><th>Visiteur</th><th>Message</th><th>E-mail au client</th></tr>${lignes}</table>`
            : "<p>Aucun message pour l'instant.</p>")),
    );
  }
  if (url.pathname === "/admin" && requete.method === "GET") {
    const { results } = await env.DB.prepare(
      "SELECT id, recue_le, formule, nom_entreprise, email, telephone, statut, lien_paiement, site FROM commandes ORDER BY id DESC LIMIT 200",
    ).all();
    const lignes = results
      .map(
        (c) => `<tr>
          <td>${c.id}</td><td>${echapper(c.recue_le)}</td><td>${echapper(c.nom_entreprise)}</td>
          <td>${echapper(c.formule)}</td><td><a href="tel:${echapper(c.telephone)}">${echapper(c.telephone)}</a><br>
          <a href="mailto:${echapper(c.email)}">${echapper(c.email)}</a></td>
          <td><form method="post" action="/admin/commande/${c.id}/statut">
            <select name="statut" onchange="this.form.submit()">${STATUTS.map(
              (s) => `<option ${s === c.statut ? "selected" : ""}>${s}</option>`,
            ).join("")}</select></form></td>
          <td><a href="/admin/commande/${c.id}.json">Questionnaire</a>${c.site ? `<br><a href="${echapper(c.site)}" target="_blank">Voir le site</a>` : ""}</td>
          <td>${
            c.statut === "payee" || c.statut === "resiliee"
              ? "Payé"
              : c.lien_paiement
                ? `<a href="${echapper(c.lien_paiement)}" target="_blank">Lien de paiement</a><br><small>à envoyer au client</small>`
                : env.STRIPE_SECRET_KEY
                  ? `<form method="post" action="/admin/commande/${c.id}/paiement"><button>Créer le lien de paiement</button></form>`
                  : "<small>Stripe non configuré</small>"
          }</td></tr>`,
      )
      .join("");
    return html(
      page(marque, "Commandes",
        `<p><a href="/admin/messages">Messages de contact des sites →</a></p>` +
        (results.length
          ? `<table><tr><th>N°</th><th>Reçue le (UTC)</th><th>Entreprise</th><th>Formule</th><th>Contact</th><th>Statut</th><th></th><th>Paiement</th></tr>${lignes}</table>
             <p class="aide">Le questionnaire téléchargé se donne tel quel à <code>node scripts/generer.mjs</code>.</p>`
          : "<p>Aucune commande pour l'instant.</p>")),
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
  const c = await env.DB.prepare("SELECT id, formule, nom_entreprise, email FROM commandes WHERE id = ?").bind(id).first();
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
    "line_items[1][quantity]": "1",
    "line_items[1][price_data][currency]": "eur",
    "line_items[1][price_data][unit_amount]": String(tarif.creation),
    "line_items[1][price_data][product_data][name]": `${marque} · Création du site (${nomFormule})`,
    "metadata[commande]": String(c.id),
    "subscription_data[metadata][commande]": String(c.id),
    "subscription_data[description]": `Site de ${c.nom_entreprise}`,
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
    await envoyerEmail(env, {
      a: env.ALERTE_EMAIL,
      sujet: `Paiement reçu : commande n°${id} (${(o.amount_total / 100).toFixed(2).replace(".", ",")} €)`,
      texte: `La commande n°${id} est payée. Le site peut être mis en ligne.`,
    }).catch(() => {});
  } else if (evenement.type === "invoice.payment_failed" && o.subscription) {
    await changer("impayee", "stripe_abonnement", o.subscription);
    await envoyerEmail(env, { a: env.ALERTE_EMAIL, sujet: "Paiement mensuel refusé", texte: `Abonnement ${o.subscription} : paiement refusé. Voir le tableau de bord Stripe.` }).catch(() => {});
  } else if (evenement.type === "invoice.paid" && o.subscription && o.billing_reason === "subscription_cycle") {
    await env.DB.prepare("UPDATE commandes SET statut = 'payee' WHERE stripe_abonnement = ? AND statut = 'impayee'").bind(o.subscription).run();
  } else if (evenement.type === "customer.subscription.deleted") {
    await changer("resiliee", "stripe_abonnement", o.id);
    await envoyerEmail(env, { a: env.ALERTE_EMAIL, sujet: "Abonnement résilié", texte: `Abonnement ${o.id} résilié : penser à mettre le site hors ligne.` }).catch(() => {});
  }
  return new Response("ok");
}

// ---------- Pages ----------

function pageQuestionnaire(marque, formuleChoisie) {
  const options = Object.entries(FORMULES)
    .map(([v, l]) => `<label class="choix"><input type="radio" name="formule" value="${v}" required ${v === (formuleChoisie || "pro") ? "checked" : ""}> ${l}</label>`)
    .join("");
  const t = (nom, libelle, attrs = "") => `<label>${libelle}<input name="${nom}" ${attrs}></label>`;
  const z = (nom, libelle, aide = "", attrs = "") =>
    `<label>${libelle}${aide ? `<small>${aide}</small>` : ""}<textarea name="${nom}" rows="3" maxlength="${LIMITE}" ${attrs}></textarea></label>`;
  return page(marque, "Commander votre site",
    `<p>Répondez à ces questions (10 minutes environ). Nous rédigeons le site à partir de vos réponses et vous le montrons avant toute mise en ligne.</p>
    <form method="post" action="/commande">
      <fieldset><legend>Formule</legend>${options}</fieldset>
      <fieldset><legend>Votre entreprise</legend>
        ${t("nom", "Nom de l'entreprise *", "required maxlength=120")}
        ${t("metier", "Métier *", 'required maxlength=120 placeholder="Plombier chauffagiste"')}
        ${t("adresse", "Adresse *", "required maxlength=200")}
        <div class="duo">${t("code_postal", "Code postal *", 'required inputmode="numeric" pattern="[0-9]{5}"')}${t("ville", "Ville *", "required maxlength=120")}</div>
        <div class="duo">${t("telephone", "Téléphone *", 'required type="tel" maxlength=30')}${t("email", "E-mail *", 'required type="email" maxlength=200')}</div>
        <div class="duo">${t("siret", "SIRET", "maxlength=20")}${t("forme_juridique", "Forme juridique", 'maxlength=80 placeholder="Micro-entreprise, SARL…"')}</div>
        ${t("dirigeant", "Nom du dirigeant", "maxlength=120")}
        ${z("horaires", "Horaires", "Une ligne par créneau, par exemple « Lundi au vendredi : 8h - 18h »")}
        ${z("zone_intervention", "Communes où vous intervenez", "Séparées par des virgules")}
      </fieldset>
      <fieldset><legend>Votre activité</legend>
        ${z("services", "Quels services proposez-vous ? *", "", "required")}
        ${z("ce_qui_vous_distingue", "Qu'est-ce qui vous distingue ?", "Délais, garanties, savoir-faire… Uniquement des faits vrais.")}
        ${z("clientele", "Qui sont vos clients ?")}
        ${z("questions_frequentes", "Quelles questions vos clients vous posent-ils souvent ?")}
        ${z("marques", "Marques ou matériaux utilisés")}
        ${t("ton_souhaite", "Ton souhaité", 'maxlength=120 placeholder="Simple, rassurant, professionnel"')}
      </fieldset>
      <fieldset><legend>Style du site</legend>
        <label class="choix"><input type="radio" name="style" value="moderne" checked> Moderne : contrasté, couleurs franches</label>
        <label class="choix"><input type="radio" name="style" value="chaleureux"> Chaleureux : tons crème, titres élégants</label>
        <label class="choix"><input type="radio" name="style" value="epure"> Épuré : blanc, sobre, grande typographie</label>
      </fieldset>
      <fieldset><legend>Couleurs</legend>
        <div class="duo"><label>Couleur principale<input type="color" name="couleur_principale" value="#1f4e79"></label>
        <label>Couleur d'accent<input type="color" name="couleur_accent" value="#f2a900"></label></div>
      </fieldset>
      ${z("commentaire", "Autre chose à nous dire ?")}
      <input class="cache" name="site_web" tabindex="-1" autocomplete="off" aria-hidden="true">
      <label class="choix"><input type="checkbox" name="consentement" value="oui" required>
        J'accepte que ces informations servent à créer mon site et à me recontacter. *</label>
      <button type="submit">Envoyer ma commande</button>
      <p class="aide">Aucun paiement à cette étape. * champs obligatoires.</p>
    </form>`);
}

function page(marque, titre, contenu) {
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${echapper(titre)} · ${echapper(marque)}</title>
<style>
  body{font-family:system-ui,sans-serif;max-width:46rem;margin:0 auto;padding:1.5rem;color:#1d2433;line-height:1.5}
  header{font-weight:700;color:#1f4e79;margin-bottom:1rem}
  h1{font-size:1.6rem;margin:.2rem 0 1rem}
  fieldset{border:1px solid #d5dbe5;border-radius:.6rem;margin:0 0 1.2rem;padding:1rem}
  legend{font-weight:700;padding:0 .4rem}
  label{display:block;margin:.6rem 0;font-weight:600}
  label small{display:block;font-weight:400;color:#5b6577}
  input,textarea,select{display:block;width:100%;box-sizing:border-box;margin-top:.25rem;padding:.55rem;border:1px solid #b9c2d0;border-radius:.4rem;font:inherit}
  input[type=color]{height:2.6rem;padding:.2rem}
  .choix{display:flex;gap:.5rem;align-items:center;font-weight:400}
  .choix input{width:auto;margin:0}
  .duo{display:grid;grid-template-columns:1fr 1fr;gap:0 1rem}
  .cache{position:absolute;left:-9999px}
  button{background:#1f4e79;color:#fff;border:0;border-radius:.5rem;padding:.8rem 1.4rem;font:inherit;font-weight:700;cursor:pointer}
  .aide{color:#5b6577;font-size:.9rem}
  table{border-collapse:collapse;width:100%;font-size:.9rem}
  td,th{border-bottom:1px solid #e3e7ee;padding:.45rem;text-align:left;vertical-align:top}
  td select{width:auto}
  @media (max-width:560px){.duo{grid-template-columns:1fr}}
</style></head><body><header>${echapper(marque)}</header><h1>${echapper(titre)}</h1>${contenu}</body></html>`;
}

// ---------- Utilitaires ----------

function champ(f, nom) {
  return String(f.get(nom) ?? "").trim().slice(0, LIMITE);
}
function echapper(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
function html(corps, status = 200) {
  return new Response(corps, { status, headers: { "Content-Type": "text/html; charset=utf-8" } });
}
function redirection(chemin) {
  return new Response(null, { status: 303, headers: { Location: chemin } });
}
