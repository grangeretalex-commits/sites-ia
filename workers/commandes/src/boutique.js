// Boutique en ligne (formule Boutique) : catalogue, panier, paiement, commandes, retours, codes promo.
//
// Le paiement passe par le compte Stripe du commerçant (Stripe Connect, « paiement direct ») : l'argent va
// directement chez lui, EasyWeb ne touche jamais les fonds et ne prend aucune commission.
//
// API publique des sites (CORS) :
//   GET  /api/sites/<site>/boutique                    catalogue, modes de livraison, paiement actif ou non
//   GET  /api/sites/<site>/boutique/photo/<id>         photo d'un article
//   POST /api/sites/<site>/boutique/promo              {code, sous_total} → remise
//   POST /api/sites/<site>/boutique/commande           panier + client → lien de paiement Stripe
//   POST /api/sites/<site>/boutique/reservation        panier + client → demande de réservation (tant que le paiement n'est pas ouvert)
//   GET  /api/sites/<site>/boutique/vente/<id>?cle=…   suivi de la commande (vérifie le paiement au retour de Stripe)
//   POST /api/sites/<site>/boutique/retour             demande de retour (n° de commande + e-mail)
// Stripe (comptes connectés) :
//   POST /stripe/webhook-connect                       checkout.session.completed / expired
// Espace du commerçant : /espace/<site>/boutique…     (accès vérifié par dynamique.js)
import { champ, echapper, html, redirection, envoyerEmail, ipDe, compter, pageGestion, egaliteConstante } from "./outils.js";
import { courriel } from "./email.js";
import { declencher } from "./modifications.js";
import fiches from "./fiches.json" with { type: "json" };

const TYPES_PHOTO = ["image/jpeg", "image/png", "image/webp"];
const TAILLE_MAX_PHOTO = 1.5 * 1024 * 1024;
const MAX_ARTICLES = 500;
const MAX_PHOTOS_ARTICLE = 6;
const MAX_LIGNES_PANIER = 30;
const TAILLES_COURANTES = ["XS", "S", "M", "L", "XL", "XXL"];
/** Tailles proposées à la saisie d'une pièce unique (le commerçant peut écrire autre chose). */
const TAILLES_PROPOSEES = [...TAILLES_COURANTES, "34", "36", "38", "40", "42", "44", "46", "48", "Taille unique", "3 ans", "6 ans", "8 ans", "10 ans", "12 ans", "37", "38", "39", "40", "41", "42"];
export const ETATS = ["Neuf avec étiquette", "Neuf sans étiquette", "Très bon état", "Bon état", "Satisfaisant"];
/** Adresse publique du site (projet Cloudflare Pages). */
const adresseSite = (site) => `https://${fiches[site]?.projet || `site-${site}`.slice(0, 58)}.pages.dev`;
const SECONDE_MAIN = /fripe|friperie|seconde main|occasion|depot|dépôt|vintage|revente|troc/i;

export const STATUTS_VENTE = {
  en_attente: "Paiement en cours",
  payee: "Payée, à préparer",
  preparee: "Prête",
  expediee: "Expédiée",
  livree: "Livrée / retirée",
  annulee: "Annulée",
  remboursee: "Remboursée",
};
const STATUTS_RETOUR = { demande: "Demande reçue", accepte: "Accepté, en attente du colis", recu: "Colis reçu", rembourse: "Remboursé", refuse: "Refusé" };
const PAYS_LIVRAISON = { FR: "France", BE: "Belgique", LU: "Luxembourg" };

// Livraison par défaut, modifiable par le commerçant.
const LIVRAISON_DEFAUT = {
  retrait: { actif: true, libelle: "Retrait en boutique", prix: 0, delai: "Prête sous 24 h, nous vous prévenons" },
  domicile: { actif: true, libelle: "Livraison à domicile", prix: 590, delai: "2 à 4 jours ouvrés" },
  gratuite_des: 6000,
  pays: ["FR"],
  retours_jours: 14,
};

// ---------- Outils ----------

export const euros = (c) => `${(Number(c || 0) / 100).toFixed(2).replace(".", ",").replace(",00", "")} €`;
/** « 29,90 », « 29.9 €», « 30 » → centimes ; null si illisible. */
export function centimes(texte) {
  const t = String(texte ?? "").replace(/\s|€/g, "").replace(",", ".");
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}
const cors = () => ({ "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type" });
const json = (donnees, status = 200) => Response.json(donnees, { status, headers: { ...cors(), "Cache-Control": "no-store" } });
const aleatoire = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");
const sitesConnus = (env) => JSON.parse(env.DESTINATAIRES || "{}");

async function reglage(env, site, cle) {
  return (await env.DB.prepare("SELECT valeur FROM reglages WHERE site = ? AND cle = ?").bind(site, cle).first("valeur")) || null;
}
async function ecrire(env, site, cle, valeur) {
  if (!valeur) return env.DB.prepare("DELETE FROM reglages WHERE site = ? AND cle = ?").bind(site, cle).run();
  return env.DB.prepare(
    "INSERT INTO reglages (site, cle, valeur) VALUES (?, ?, ?) ON CONFLICT (site, cle) DO UPDATE SET valeur = excluded.valeur, modifie_le = datetime('now')",
  ).bind(site, cle, valeur).run();
}
/**
 * « stock » : articles en plusieurs tailles et couleurs, avec quantités.
 * « unique » : pièces uniques (seconde main) : une taille par article, vendu dès qu'il est acheté.
 * Sans choix du commerçant : déduit du métier du site.
 */
export async function modeBoutique(env, site) {
  const choisi = await reglage(env, site, "boutique_mode");
  if (choisi === "unique" || choisi === "stock") return { mode: choisi, choisi: true };
  return { mode: SECONDE_MAIN.test(fiches[site]?.metier || "") ? "unique" : "stock", choisi: false };
}

/** Rend le stock réservé par une vente non payée (paiement abandonné ou impossible). Sans effet la 2e fois. */
async function libererReservation(env, id) {
  const maj = await env.DB.prepare("UPDATE ventes SET reserve = 0 WHERE id = ? AND reserve = 1 AND statut IN ('en_attente', 'annulee')").bind(id).run();
  if (!maj.meta.changes) return;
  const { results } = await env.DB.prepare("SELECT declinaison, quantite FROM lignes_ventes WHERE vente = ?").bind(id).all();
  for (const l of results) await env.DB.prepare("UPDATE declinaisons SET stock = stock + ? WHERE id = ?").bind(l.quantite, l.declinaison).run();
}
async function annulerVente(env, id, note) {
  await env.DB.prepare("UPDATE ventes SET statut = 'annulee', note = ? WHERE id = ? AND statut = 'en_attente'").bind(note, id).run();
  await libererReservation(env, id);
}

/** Réglages par défaut : livraison dans le pays de la boutique ; sans magasin, pas de retrait. */
function livraisonParDefaut(site) {
  const f = fiches[site] || {};
  return {
    ...LIVRAISON_DEFAUT,
    retrait: { ...LIVRAISON_DEFAUT.retrait, actif: !f.en_ligne_seulement },
    pays: [f.pays && PAYS_LIVRAISON[f.pays] ? f.pays : "FR"],
  };
}
export async function livraisonDuSite(env, site) {
  const defaut = livraisonParDefaut(site);
  try {
    return { ...defaut, ...JSON.parse((await reglage(env, site, "boutique_livraison")) || "{}") };
  } catch {
    return defaut;
  }
}
/** Modes de livraison proposés, avec leur prix pour ce sous-total. */
export function modesLivraison(l, sousTotal) {
  return ["retrait", "domicile"]
    .filter((id) => l[id]?.actif)
    .map((id) => ({ id, libelle: l[id].libelle, delai: l[id].delai, prix: id === "domicile" && l.gratuite_des && sousTotal >= l.gratuite_des ? 0 : l[id].prix }));
}

/** Remise d'un code promo pour ce sous-total, ou une erreur lisible. */
export function calculerRemise(code, sousTotal, aujourdhui = new Date().toISOString().slice(0, 10)) {
  if (!code || !code.actif) return { erreur: "Ce code n'existe pas." };
  if (code.fin && code.fin < aujourdhui) return { erreur: "Ce code a expiré." };
  if (code.max_utilisations && code.utilisations >= code.max_utilisations) return { erreur: "Ce code a déjà été utilisé le nombre de fois prévu." };
  if (code.minimum && sousTotal < code.minimum) return { erreur: `Ce code est valable dès ${euros(code.minimum)} d'achat.` };
  const remise = code.type === "pourcent" ? Math.round((sousTotal * Math.min(code.valeur, 100)) / 100) : Math.min(code.valeur, sousTotal);
  return { remise, libelle: code.type === "pourcent" ? `-${code.valeur} %` : `-${euros(code.valeur)}` };
}

async function stripeConnect(env, chemin, { params, compte, methode = "POST" } = {}) {
  if (!env.STRIPE_SECRET_KEY) throw new Error("Paiement non configuré.");
  const r = await fetch(`https://api.stripe.com/v1/${chemin}`, {
    method: methode,
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      ...(params && { "Content-Type": "application/x-www-form-urlencoded" }),
      ...(compte && { "Stripe-Account": compte }),
    },
    ...(params && { body: new URLSearchParams(params) }),
  });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error?.message || `Stripe ${r.status}`);
  return d;
}

async function articlesDuSite(env, site, { tous = false } = {}) {
  const [articles, declinaisons, photos] = await Promise.all([
    env.DB.prepare(`SELECT id, nom, description, categorie, prix, prix_barre, actif, etat, marque FROM articles WHERE site = ? ${tous ? "" : "AND actif = 1"} ORDER BY ordre, id DESC LIMIT ${MAX_ARTICLES}`).bind(site).all(),
    env.DB.prepare("SELECT id, article, taille, couleur, stock FROM declinaisons WHERE site = ? ORDER BY id").bind(site).all(),
    env.DB.prepare("SELECT id, article FROM photos_articles WHERE site = ? ORDER BY ordre, id").bind(site).all(),
  ]);
  return articles.results.map((a) => ({
    ...a,
    declinaisons: declinaisons.results.filter((d) => d.article === a.id).map(({ article, ...d }) => d),
    photos: photos.results.filter((p) => p.article === a.id).map((p) => p.id),
  }));
}

// ---------- API publique ----------

export async function apiBoutique(requete, env, url, marque) {
  const m = url.pathname.match(/^\/api\/sites\/([a-z0-9-]+)\/boutique(\/.*)?$/);
  if (!m) return null;
  const [, site, reste = ""] = m;
  if (!(site in sitesConnus(env))) return json({ erreur: "Site inconnu." }, 404);
  if (requete.method === "OPTIONS") return new Response(null, { status: 204, headers: cors() });

  if (reste === "" && requete.method === "GET") {
    const [articles, l, compte, { mode }] = await Promise.all([articlesDuSite(env, site), livraisonDuSite(env, site), reglage(env, site, "stripe_compte_actif"), modeBoutique(env, site)]);
    // Pièces uniques : un article vendu (ou réservé pendant un paiement) disparaît de la boutique.
    const visibles = mode === "unique" ? articles.filter((a) => a.declinaisons.some((d) => d.stock > 0)) : articles;
    return json({
      mode,
      partage: `${url.origin}/partage/${site}/`,
      articles: visibles.map(({ actif, ...a }) => a),
      livraison: { modes: modesLivraison(l, 0), gratuite_des: l.gratuite_des || null, pays: l.pays, retours_jours: l.retours_jours },
      paiement: !!compte && !!env.STRIPE_SECRET_KEY,
    });
  }
  const photo = reste.match(/^\/photo\/(\d+)$/);
  if (photo && requete.method === "GET") {
    const p = await env.DB.prepare("SELECT type, donnees FROM photos_articles WHERE id = ? AND site = ?").bind(Number(photo[1]), site).first();
    if (!p) return new Response("Photo introuvable.", { status: 404, headers: cors() });
    return new Response(new Uint8Array(p.donnees), { headers: { "Content-Type": p.type, "Cache-Control": "public, max-age=31536000, immutable", ...cors() } });
  }
  if (reste === "/promo" && requete.method === "POST") {
    if ((await compter(env, `promo:${ipDe(requete)}`, 15)) > 30) return json({ erreur: "Trop d'essais, réessayez dans un moment." }, 429);
    const { code, sous_total } = await requete.json().catch(() => ({}));
    const ligne = await env.DB.prepare("SELECT * FROM codes_promo WHERE site = ? AND code = ?").bind(site, String(code || "").trim().toUpperCase()).first();
    const r = calculerRemise(ligne, Number(sous_total) || 0);
    return json(r.erreur ? { erreur: r.erreur } : { code: ligne.code, ...r });
  }
  if (reste === "/commande" && requete.method === "POST") return nouvelleVente(requete, env, site);
  if (reste === "/reservation" && requete.method === "POST") return demandeReservation(requete, env, site, marque);
  const abandon = reste.match(/^\/vente\/(\d+)\/abandon$/);
  if (abandon && requete.method === "POST") return abandonVente(requete, env, site, Number(abandon[1]));
  const vente = reste.match(/^\/vente\/(\d+)$/);
  if (vente && requete.method === "GET") return suiviVente(env, site, Number(vente[1]), url.searchParams.get("cle") || "");
  if (reste === "/retour" && requete.method === "POST") return demandeRetour(requete, env, site, marque);
  return json({ erreur: "Méthode refusée." }, 405);
}

async function nouvelleVente(requete, env, site) {
  if ((await compter(env, `vente:${ipDe(requete)}`, 60)) > 20) return json({ erreur: "Trop de commandes en peu de temps, réessayez plus tard." }, 429);
  const corps = await requete.json().catch(() => null);
  if (!corps) return json({ erreur: "Commande illisible." }, 400);
  const compte = await reglage(env, site, "stripe_compte_actif");
  if (!compte || !env.STRIPE_SECRET_KEY) return json({ erreur: "Le paiement en ligne n'est pas encore ouvert sur cette boutique." }, 400);

  // Client
  const c = corps.client || {};
  const texte = (v, max = 200) => String(v ?? "").trim().slice(0, max);
  const client = { nom: texte(c.nom, 120), email: texte(c.email), telephone: texte(c.telephone, 30), adresse: texte(c.adresse), code_postal: texte(c.code_postal, 10), ville: texte(c.ville, 120), pays: texte(c.pays, 2) || "FR" };
  if (!client.nom || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(client.email)) return json({ erreur: "Indiquez votre nom et une adresse e-mail valide." }, 400);

  // Panier : prix et stock relus en base, jamais pris du navigateur.
  const lignes = (Array.isArray(corps.lignes) ? corps.lignes : []).slice(0, MAX_LIGNES_PANIER)
    .map((l) => ({ declinaison: Number(l.declinaison), quantite: Math.max(1, Math.min(20, Math.floor(Number(l.quantite) || 1))) }))
    .filter((l) => l.declinaison > 0);
  if (!lignes.length) return json({ erreur: "Votre panier est vide." }, 400);
  const { mode: modeVente } = await modeBoutique(env, site);
  if (modeVente === "unique") for (const l of lignes) l.quantite = 1;
  const details = [];
  for (const l of lignes) {
    const d = await env.DB.prepare(
      "SELECT d.id, d.taille, d.couleur, d.stock, a.id AS article, a.nom, a.prix FROM declinaisons d JOIN articles a ON a.id = d.article WHERE d.id = ? AND d.site = ? AND a.actif = 1",
    ).bind(l.declinaison, site).first();
    if (!d) return json({ erreur: "Un article de votre panier n'est plus en vente. Retirez-le puis réessayez." }, 409);
    if (modeVente === "unique" && d.stock < 1) return json({ erreur: `« ${d.nom} » vient d'être vendu (ou un autre client est en train de le payer). Retirez-le de votre panier.`, vendu: d.id }, 409);
    if (d.stock < l.quantite) return json({ erreur: d.stock > 0 ? `Il ne reste que ${d.stock} « ${d.nom} »${d.taille ? ` en ${d.taille}` : ""}.` : `« ${d.nom} »${d.taille ? ` en ${d.taille}` : ""} vient d'être épuisé.` }, 409);
    details.push({ ...d, quantite: l.quantite });
  }
  const sousTotal = details.reduce((s, d) => s + d.prix * d.quantite, 0);

  // Livraison
  const l = await livraisonDuSite(env, site);
  const mode = modesLivraison(l, sousTotal).find((x) => x.id === corps.livraison);
  if (!mode) return json({ erreur: "Choisissez un mode de livraison." }, 400);
  if (mode.id === "domicile") {
    if (!client.adresse || !client.code_postal || !client.ville) return json({ erreur: "Indiquez votre adresse de livraison complète." }, 400);
    if (!l.pays.includes(client.pays)) return json({ erreur: `Livraison possible en : ${l.pays.map((p) => PAYS_LIVRAISON[p]).join(", ")}.` }, 400);
  }

  // Code promo
  let remise = 0, codePromo = null;
  if (corps.code) {
    const ligne = await env.DB.prepare("SELECT * FROM codes_promo WHERE site = ? AND code = ?").bind(site, String(corps.code).trim().toUpperCase()).first();
    const r = calculerRemise(ligne, sousTotal);
    if (r.erreur) return json({ erreur: r.erreur }, 400);
    remise = r.remise;
    codePromo = ligne.code;
  }
  const total = sousTotal - remise + mode.prix;

  // Réservation : le stock est retiré tout de suite, pour que deux clients ne paient pas la même pièce.
  // Il est rendu si le paiement est abandonné, expire (30 min) ou ne peut pas démarrer.
  const reserves = [];
  for (const d of details) {
    const r = await env.DB.prepare("UPDATE declinaisons SET stock = stock - ? WHERE id = ? AND stock >= ?").bind(d.quantite, d.id, d.quantite).run();
    if (!r.meta.changes) {
      for (const x of reserves) await env.DB.prepare("UPDATE declinaisons SET stock = stock + ? WHERE id = ?").bind(x.quantite, x.id).run();
      return json({ erreur: `« ${d.nom} »${d.taille ? ` en ${d.taille}` : ""} vient d'être pris par un autre client.`, vendu: d.id }, 409);
    }
    reserves.push(d);
  }

  const cle = aleatoire(16);
  const v = await env.DB.prepare(
    `INSERT INTO ventes (site, cle, nom, email, telephone, adresse, code_postal, ville, pays, livraison, livraison_libelle, frais_livraison, sous_total, remise, code_promo, total, reserve)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
  ).bind(site, cle, client.nom, client.email, client.telephone, client.adresse, client.code_postal, client.ville, client.pays, mode.id, mode.libelle, mode.prix, sousTotal, remise, codePromo, total).run();
  const id = v.meta.last_row_id;
  for (const d of details) {
    await env.DB.prepare("INSERT INTO lignes_ventes (vente, article, declinaison, nom, taille, couleur, prix, quantite) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(id, d.article, d.id, d.nom, d.taille, d.couleur, d.prix, d.quantite).run();
  }

  // Paiement Stripe sur le compte du commerçant.
  const origine = /^https:\/\/[a-z0-9.-]+$/i.test(requete.headers.get("Origin") || "") ? requete.headers.get("Origin") : adresseSite(site);
  const params = {
    mode: "payment",
    locale: "fr",
    customer_email: client.email,
    success_url: `${origine}/commande/?n=${id}&cle=${cle}`,
    cancel_url: `${origine}/panier/?annule=1&n=${id}&cle=${cle}`,
    expires_at: String(Math.floor(Date.now() / 1000) + 30 * 60),
    "metadata[vente]": String(id),
    "metadata[site]": site,
    "payment_intent_data[metadata][vente]": String(id),
    "payment_intent_data[description]": `Commande n°${id}`,
  };
  details.forEach((d, i) => {
    params[`line_items[${i}][quantity]`] = String(d.quantite);
    params[`line_items[${i}][price_data][currency]`] = "eur";
    params[`line_items[${i}][price_data][unit_amount]`] = String(d.prix);
    params[`line_items[${i}][price_data][product_data][name]`] = [d.nom, d.taille, d.couleur].filter(Boolean).join(" · ");
  });
  if (mode.prix > 0) {
    const i = details.length;
    params[`line_items[${i}][quantity]`] = "1";
    params[`line_items[${i}][price_data][currency]`] = "eur";
    params[`line_items[${i}][price_data][unit_amount]`] = String(mode.prix);
    params[`line_items[${i}][price_data][product_data][name]`] = mode.libelle;
  }
  try {
    if (remise > 0) {
      const coupon = await stripeConnect(env, "coupons", { compte, params: { amount_off: String(remise), currency: "eur", duration: "once", max_redemptions: "1", name: `Code ${codePromo}` } });
      params["discounts[0][coupon]"] = coupon.id;
    }
    const session = await stripeConnect(env, "checkout/sessions", { compte, params });
    await env.DB.prepare("UPDATE ventes SET stripe_session = ? WHERE id = ?").bind(session.id, id).run();
    return json({ url: session.url, vente: id });
  } catch (e) {
    console.error(e);
    await annulerVente(env, id, `Paiement impossible : ${e.message}`.slice(0, 300));
    return json({ erreur: "Le paiement n'a pas pu démarrer. Réessayez dans un instant." }, 502);
  }
}

/** Passe une vente à « payée » une seule fois : stock, code promo, alertes. */
export async function finaliserVente(env, id, paiement, marque) {
  const maj = await env.DB.prepare("UPDATE ventes SET statut = 'payee', payee_le = datetime('now'), stripe_paiement = ? WHERE id = ? AND statut IN ('en_attente', 'annulee')")
    .bind(paiement || null, id).run();
  if (!maj.meta.changes) return false;
  const v = await env.DB.prepare("SELECT * FROM ventes WHERE id = ?").bind(id).first();
  const { results: lignes } = await env.DB.prepare("SELECT * FROM lignes_ventes WHERE vente = ?").bind(id).all();
  // Stock déjà retiré à la réservation ; sinon (paiement arrivé après l'abandon), on le retire maintenant.
  const manquants = [];
  if (v.reserve) {
    await env.DB.prepare("UPDATE ventes SET reserve = 0 WHERE id = ?").bind(id).run();
  } else {
    for (const l of lignes) {
      const r = await env.DB.prepare("UPDATE declinaisons SET stock = stock - ? WHERE id = ? AND stock >= ?").bind(l.quantite, l.declinaison, l.quantite).run();
      if (!r.meta.changes) {
        manquants.push(l.nom);
        await env.DB.prepare("UPDATE declinaisons SET stock = 0 WHERE id = ?").bind(l.declinaison).run();
      }
    }
  }
  if (v.code_promo) await env.DB.prepare("UPDATE codes_promo SET utilisations = utilisations + 1 WHERE site = ? AND code = ?").bind(v.site, v.code_promo).run();

  const detail = lignes.map((l) => [`${l.quantite} × ${l.nom}${l.taille ? ` (${l.taille}${l.couleur ? `, ${l.couleur}` : ""})` : l.couleur ? ` (${l.couleur})` : ""}`, euros(l.prix * l.quantite)]);
  const recap = [...detail, ...(v.remise ? [[`Code ${v.code_promo}`, `-${euros(v.remise)}`]] : []), [v.livraison_libelle, v.frais_livraison ? euros(v.frais_livraison) : "Offerte"], ["Total payé", euros(v.total)]];
  const commercant = sitesConnus(env)[v.site];
  // Au commerçant (copie à l'administrateur tant que les e-mails ne partent qu'à son adresse).
  await envoyerEmail(env, {
    a: env.ALERTE_EMAIL || commercant,
    repondreA: v.email,
    ...courriel({
      marque: marque || env.MARQUE || "Votre site pro",
      sujet: `${env.ALERTE_EMAIL ? `[${v.site}] ` : ""}Nouvelle commande n°${id} : ${euros(v.total)}`,
      etiquette: "Nouvelle vente",
      ton: "succes",
      titre: `${v.nom} a commandé pour ${euros(v.total)}`,
      intro: (manquants.length ? `Attention : ${manquants.join(", ")} n'était plus disponible (paiement arrivé après l'expiration de la réservation). Prévenez le client et remboursez depuis votre espace. ` : "")
        + (v.livraison === "retrait" ? "Retrait en boutique : préparez la commande puis prévenez le client." : "À expédier : passez la commande à « Expédiée » avec le numéro de suivi depuis votre espace."),
      details: [...recap, ["Client", `${v.nom} · ${v.email}${v.telephone ? ` · ${v.telephone}` : ""}`], ...(v.livraison === "domicile" ? [["Adresse", `${v.adresse}, ${v.code_postal} ${v.ville}, ${PAYS_LIVRAISON[v.pays] || v.pays}`]] : [])],
      boutons: [{ texte: "Voir la commande", url: `${env.ADRESSE_SERVICE || "https://commandes.pingouin2311.workers.dev"}/espace/${v.site}/boutique#ventes` }],
    }),
  }).catch(() => {});
  // Au client, seulement quand les e-mails peuvent partir à d'autres adresses (domaine vérifié).
  if (env.EXPEDITEUR) {
    await envoyerEmail(env, {
      a: v.email,
      repondreA: commercant,
      ...courriel({ marque: marque || env.MARQUE || "Votre site pro", sujet: `Votre commande n°${id} est confirmée`, etiquette: "Commande confirmée", ton: "succes", titre: `Merci ${v.nom} !`, intro: "Nous avons bien reçu votre paiement. Vous recevrez un message dès l'envoi ou quand votre commande sera prête.", details: recap }),
    }).catch(() => {});
  }
  return true;
}

async function suiviVente(env, site, id, cle) {
  let v = await env.DB.prepare("SELECT * FROM ventes WHERE id = ? AND site = ?").bind(id, site).first();
  if (!v || !egaliteConstante(cle, v.cle)) return json({ erreur: "Commande introuvable." }, 404);
  // Retour de Stripe avant le webhook : on vérifie directement le paiement.
  if (v.statut === "en_attente" && v.stripe_session) {
    const compte = await reglage(env, site, "stripe_compte");
    try {
      const s = await stripeConnect(env, `checkout/sessions/${v.stripe_session}`, { compte, methode: "GET" });
      if (s.payment_status === "paid") {
        await finaliserVente(env, id, s.payment_intent);
        v = await env.DB.prepare("SELECT * FROM ventes WHERE id = ?").bind(id).first();
      }
    } catch (e) { console.error(e); }
  }
  const { results: lignes } = await env.DB.prepare("SELECT nom, taille, couleur, prix, quantite FROM lignes_ventes WHERE vente = ?").bind(id).all();
  return json({
    numero: v.id, statut: v.statut, libelle: STATUTS_VENTE[v.statut], lignes,
    sous_total: v.sous_total, remise: v.remise, code_promo: v.code_promo, livraison: v.livraison_libelle, frais_livraison: v.frais_livraison, total: v.total, suivi: v.suivi,
  });
}

/** Empreinte de ce que montrent les pages articles du site (nom, prix, photos, disponibilité…). */
export async function empreinteCatalogue(env, site) {
  const [articles, { mode }] = await Promise.all([articlesDuSite(env, site), modeBoutique(env, site)]);
  const visibles = mode === "unique" ? articles.filter((a) => a.declinaisons.some((d) => d.stock > 0)) : articles;
  const texte = JSON.stringify([mode, visibles.map((a) => [a.id, a.nom, a.description, a.categorie, a.prix, a.prix_barre, a.etat, a.marque, a.photos, a.declinaisons.map((d) => [d.taille, d.couleur, d.stock > 0])])]);
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texte));
  return [...new Uint8Array(h)].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Cron horaire : chaque site dont les articles ont changé depuis la dernière construction est reconstruit
 * (une page par article pour Google, plan du site à jour). Au premier passage on note seulement l'empreinte :
 * le déploiement qui vient d'avoir lieu contient déjà les articles.
 */
export async function publierArticlesModifies(env) {
  const { results } = await env.DB.prepare("SELECT DISTINCT site FROM articles").all();
  const connus = sitesConnus(env);
  const relances = [];
  for (const { site } of results) {
    if (!(site in connus)) continue;
    const empreinte = await empreinteCatalogue(env, site);
    const avant = await reglage(env, site, "articles_publies");
    if (avant === empreinte) continue;
    await ecrire(env, site, "articles_publies", empreinte);
    if (avant) {
      await declencher(env, "publier-articles", { site });
      relances.push(site);
      // Un seul site par passage : GitHub ne garde qu'une mise en ligne en attente, les autres passeront l'heure suivante.
      break;
    }
  }
  return relances;
}

/**
 * Filet de sécurité (cron horaire du worker) : une vente restée « en attente » plus d'une heure garde ses
 * articles réservés si le webhook d'expiration de Stripe s'est perdu. On relit la session : payée → vente
 * finalisée, sinon paiement fermé et articles rendus. Une erreur Stripe laisse la vente pour le passage suivant.
 */
export async function nettoyerReservations(env) {
  const { results } = await env.DB.prepare(
    "SELECT id, site, stripe_session FROM ventes WHERE statut = 'en_attente' AND reserve = 1 AND cree_le < datetime('now', '-1 hour') ORDER BY id LIMIT 50",
  ).all();
  let rendues = 0;
  for (const v of results) {
    try {
      if (v.stripe_session && env.STRIPE_SECRET_KEY) {
        const compte = await reglage(env, v.site, "stripe_compte");
        const s = await stripeConnect(env, `checkout/sessions/${v.stripe_session}`, { compte, methode: "GET" });
        if (s.payment_status === "paid") { await finaliserVente(env, v.id, s.payment_intent); continue; }
        if (s.status === "open") await stripeConnect(env, `checkout/sessions/${v.stripe_session}/expire`, { compte });
      }
      await annulerVente(env, v.id, "Paiement non terminé");
      rendues++;
    } catch (e) {
      console.error(`vente ${v.id}`, e);
    }
  }
  return rendues;
}

/** Retour du client depuis Stripe sans payer : on ferme le paiement et on rend les articles réservés. */
async function abandonVente(requete, env, site, id) {
  const { cle } = await requete.json().catch(() => ({}));
  const v = await env.DB.prepare("SELECT * FROM ventes WHERE id = ? AND site = ?").bind(id, site).first();
  if (!v || !egaliteConstante(String(cle || ""), v.cle)) return json({ erreur: "Commande introuvable." }, 404);
  if (v.statut !== "en_attente") return json({ ok: true, statut: v.statut });
  try {
    const compte = await reglage(env, site, "stripe_compte");
    if (v.stripe_session) {
      const s = await stripeConnect(env, `checkout/sessions/${v.stripe_session}`, { compte, methode: "GET" });
      if (s.payment_status === "paid") { await finaliserVente(env, id, s.payment_intent); return json({ ok: true, statut: "payee" }); }
      // Le paiement est fermé avant de rendre les articles : impossible de payer ensuite une pièce revendue.
      if (s.status === "open") await stripeConnect(env, `checkout/sessions/${v.stripe_session}/expire`, { compte });
    }
    await annulerVente(env, id, "Paiement abandonné");
    return json({ ok: true, statut: "annulee" });
  } catch (e) {
    console.error(e);
    return json({ ok: false, statut: v.statut }, 502); // la réservation tombera à l'expiration (30 min)
  }
}

export const RESERVATION = "Réservation boutique";

/**
 * Tant que le commerçant n'a pas lié son compte Stripe, le panier envoie une demande de réservation :
 * elle arrive dans « Demandes » de son espace (et par e-mail), il rappelle le client pour le paiement.
 * Aucun stock n'est retenu : le commerçant confirme ou non.
 */
async function demandeReservation(requete, env, site, marque) {
  if ((await compter(env, `reservation:${ipDe(requete)}`, 60)) > 5) return json({ erreur: "Trop de demandes en peu de temps, réessayez plus tard." }, 429);
  const corps = await requete.json().catch(() => null);
  if (!corps) return json({ erreur: "Demande illisible." }, 400);
  const c = corps.client || {};
  const texte = (v, max = 200) => String(v ?? "").trim().slice(0, max);
  const client = { nom: texte(c.nom, 100), email: texte(c.email), telephone: texte(c.telephone, 30), adresse: texte(c.adresse), code_postal: texte(c.code_postal, 10), ville: texte(c.ville, 120), pays: texte(c.pays, 2) || "FR" };
  if (!client.nom || !client.telephone) return json({ erreur: "Indiquez votre nom et votre téléphone pour que la boutique vous rappelle." }, 400);
  if (client.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(client.email)) return json({ erreur: "Cette adresse e-mail ne semble pas valide." }, 400);

  const { mode: modeVente } = await modeBoutique(env, site);
  const lignes = (Array.isArray(corps.lignes) ? corps.lignes : []).slice(0, MAX_LIGNES_PANIER)
    .map((l) => ({ declinaison: Number(l.declinaison), quantite: modeVente === "unique" ? 1 : Math.max(1, Math.min(20, Math.floor(Number(l.quantite) || 1))) }))
    .filter((l) => l.declinaison > 0);
  if (!lignes.length) return json({ erreur: "Votre panier est vide." }, 400);
  const details = [];
  for (const l of lignes) {
    const d = await env.DB.prepare(
      "SELECT d.id, d.taille, d.couleur, d.stock, a.nom, a.prix FROM declinaisons d JOIN articles a ON a.id = d.article WHERE d.id = ? AND d.site = ? AND a.actif = 1",
    ).bind(l.declinaison, site).first();
    if (!d) return json({ erreur: "Un article de votre panier n'est plus en vente. Retirez-le puis réessayez." }, 409);
    if (d.stock < 1) return json({ erreur: `« ${d.nom} » vient d'être vendu. Retirez-le de votre panier.`, vendu: d.id }, 409);
    details.push({ ...d, quantite: Math.min(l.quantite, d.stock) });
  }
  const sousTotal = details.reduce((s, d) => s + d.prix * d.quantite, 0);
  const l = await livraisonDuSite(env, site);
  const mode = modesLivraison(l, sousTotal).find((x) => x.id === corps.livraison) || modesLivraison(l, sousTotal)[0];
  if (mode?.id === "domicile" && (!client.adresse || !client.code_postal || !client.ville)) return json({ erreur: "Indiquez votre adresse de livraison complète." }, 400);

  const articles = details.map((d) => `• ${d.nom}${[d.taille, d.couleur].filter(Boolean).length ? ` (${[d.taille, d.couleur].filter(Boolean).join(", ")})` : ""}${d.quantite > 1 ? ` × ${d.quantite}` : ""} : ${euros(d.prix * d.quantite)}`);
  const message = [
    "Demande de réservation depuis la boutique :",
    ...articles,
    `Sous-total : ${euros(sousTotal)}`,
    ...(mode ? [`${mode.libelle} : ${mode.prix ? euros(mode.prix) : "offert"}`] : []),
    ...(mode?.id === "domicile" ? [`Adresse : ${client.adresse}, ${client.code_postal} ${client.ville} (${PAYS_LIVRAISON[client.pays] || client.pays})`] : []),
    ...(corps.code ? [`Code promo indiqué : ${texte(corps.code, 30).toUpperCase()}`] : []),
    `Total estimé : ${euros(sousTotal + (mode?.prix || 0))}`,
    ...(texte(corps.message, 500) ? ["", `Message : ${texte(corps.message, 500)}`] : []),
  ].join("\n");

  await env.DB.prepare("INSERT INTO messages (site, nom, telephone, email, message, prestation) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(site, client.nom, client.telephone, client.email || null, message, RESERVATION).run();
  await envoyerEmail(env, {
    a: env.ALERTE_EMAIL || sitesConnus(env)[site],
    repondreA: client.email || undefined,
    ...courriel({
      marque: marque || env.MARQUE || "Votre site pro",
      sujet: `${env.ALERTE_EMAIL ? `[${site}] ` : ""}Demande de réservation de ${client.nom} : ${euros(sousTotal)}`,
      etiquette: "Réservation", ton: "info",
      titre: `${client.nom} souhaite réserver ${details.length > 1 ? `${details.length} articles` : "un article"}`,
      intro: "Le paiement en ligne n'est pas encore ouvert : rappelez votre client pour confirmer la réservation et convenir du paiement. Pensez à marquer les pièces vendues dans votre espace.",
      details: [["Articles", articles.join("\n")], ["Livraison", mode?.libelle || ""], ["Téléphone", client.telephone], ["E-mail", client.email || "non renseigné"]],
      boutons: [{ texte: `Appeler ${client.nom}`, url: `tel:${client.telephone.replace(/[^\d+]/g, "")}` }, ...(client.email ? [{ texte: "Répondre par e-mail", url: `mailto:${client.email}` }] : [])],
    }),
  }).catch(() => {});
  return json({ ok: true, message: "Votre demande de réservation est envoyée. La boutique vous rappelle rapidement pour la confirmer et convenir du paiement." });
}

async function demandeRetour(requete, env, site, marque) {
  if ((await compter(env, `retour:${ipDe(requete)}`, 60)) > 10) return json({ erreur: "Trop de demandes, réessayez plus tard." }, 429);
  const c = await requete.json().catch(() => ({}));
  const id = Number(String(c.numero || "").replace(/\D/g, ""));
  const v = id && (await env.DB.prepare("SELECT * FROM ventes WHERE id = ? AND site = ?").bind(id, site).first());
  if (!v || String(c.email || "").trim().toLowerCase() !== v.email.toLowerCase()) return json({ erreur: "Aucune commande ne correspond à ce numéro et cet e-mail." }, 404);
  if (!["payee", "preparee", "expediee", "livree"].includes(v.statut)) return json({ erreur: "Cette commande ne peut pas faire l'objet d'un retour." }, 400);
  const l = await livraisonDuSite(env, site);
  // Délai de rétractation à partir de la réception : on laisse 15 jours d'acheminement en plus.
  const limite = new Date(`${v.payee_le.replace(" ", "T")}Z`).getTime() + (l.retours_jours + 15) * 86400000;
  if (Date.now() > limite) return json({ erreur: `Le délai de retour (${l.retours_jours} jours après réception) est dépassé. Contactez la boutique.` }, 400);
  const articles = String(c.articles || "").trim().slice(0, 1000);
  if (!articles) return json({ erreur: "Indiquez les articles que vous renvoyez." }, 400);
  await env.DB.prepare("INSERT INTO retours (site, vente, articles, motif) VALUES (?, ?, ?, ?)").bind(site, id, articles, String(c.motif || "").trim().slice(0, 500)).run();
  await envoyerEmail(env, {
    a: env.ALERTE_EMAIL || sitesConnus(env)[site],
    repondreA: v.email,
    ...courriel({ marque: marque || env.MARQUE || "Votre site pro", sujet: `${env.ALERTE_EMAIL ? `[${site}] ` : ""}Demande de retour, commande n°${id}`, etiquette: "Retour", ton: "attente", titre: `${v.nom} souhaite renvoyer des articles`, intro: "Acceptez ou refusez la demande depuis votre espace, puis remboursez une fois le colis reçu.", details: [["Articles", articles], ["Motif", c.motif || ""], ["Commande", `n°${id} · ${euros(v.total)}`]] }),
  }).catch(() => {});
  return json({ ok: true, message: "Votre demande de retour est enregistrée. La boutique vous recontacte avec l'adresse de renvoi." });
}

// ---------- Partage d'un article (Facebook, Instagram, WhatsApp…) ----------

/**
 * Page d'aperçu d'un article : titre, prix et photo lus par les réseaux sociaux (balises Open Graph),
 * puis redirection immédiate vers la fiche de l'article sur le site.
 */
export async function pagePartage(env, url) {
  const m = url.pathname.match(/^\/partage\/([a-z0-9-]+)\/(\d+)\/?$/);
  if (!m || !(m[1] in sitesConnus(env))) return new Response("Article introuvable.", { status: 404 });
  const [, site, id] = m;
  const a = (await articlesDuSite(env, site)).find((x) => x.id === Number(id));
  const cible = `${adresseSite(site)}/boutique/${a ? `#article-${a.id}` : ""}`;
  if (!a) return Response.redirect(cible, 302);
  const boutiqueNom = fiches[site]?.nom || "la boutique";
  const vendu = !a.declinaisons.some((d) => d.stock > 0);
  const taille = a.declinaisons.length === 1 ? a.declinaisons[0].taille : "";
  const detail = [taille && (/^taille/i.test(taille) ? taille : `Taille ${taille}`), a.etat, a.marque, vendu && "Déjà vendu"].filter(Boolean).join(" · ");
  const titre = `${a.nom} · ${euros(a.prix)}`;
  const image = a.photos[0] ? `${url.origin}/api/sites/${site}/boutique/photo/${a.photos[0]}` : "";
  return new Response(`<!doctype html><html lang="fr"><head><meta charset="utf-8">
<title>${echapper(titre)} | ${echapper(boutiqueNom)}</title>
<meta name="robots" content="noindex">
<meta property="og:type" content="product"><meta property="og:site_name" content="${echapper(boutiqueNom)}">
<meta property="og:title" content="${echapper(titre)}">
<meta property="og:description" content="${echapper(`${detail ? `${detail}. ` : ""}${(a.description || "").slice(0, 160)}`)}">
${image ? `<meta property="og:image" content="${image}"><meta name="twitter:card" content="summary_large_image">` : ""}
<meta property="og:url" content="${echapper(cible)}"><link rel="canonical" href="${echapper(cible)}">
<meta http-equiv="refresh" content="0;url=${echapper(cible)}">
</head><body style="font-family:system-ui,sans-serif;text-align:center;padding:40px">
<p><a href="${echapper(cible)}">Voir « ${echapper(a.nom)} » sur ${echapper(boutiqueNom)}</a></p>
<script>location.replace(${JSON.stringify(cible)})</script></body></html>`, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=300" } });
}

/** Bouton « Partager » : partage natif sur téléphone, sinon lien copié. */
const SCRIPT_PARTAGE = `<script>
document.addEventListener("click", async (ev) => {
  const b = ev.target.closest("[data-partage]");
  if (!b) return;
  const url = b.dataset.partage, titre = b.dataset.titre || "";
  try {
    if (navigator.share) await navigator.share({ title: titre, url });
    else { await navigator.clipboard.writeText(url); b.textContent = "Lien copié ✓"; }
  } catch {}
});
</script>`;
const boutonPartage = (url, site, a, classe = "petit secondaire") =>
  `<button type="button" class="${classe}" data-partage="${url.origin}/partage/${site}/${a.id}" data-titre="${echapper(`${a.nom} · ${euros(a.prix)}`)}">Partager</button>`;

// ---------- Webhook Stripe des comptes connectés ----------

export async function webhookConnect(requete, env, signatureValide, marque) {
  const corps = await requete.text();
  const secret = env.STRIPE_CONNECT_WEBHOOK_SECRET;
  if (!secret || !(await signatureValide(corps, requete.headers.get("Stripe-Signature") || "", secret))) return new Response("Signature invalide.", { status: 400 });
  const e = JSON.parse(corps);
  const o = e.data.object;
  const id = Number(o.metadata?.vente);
  if (e.type === "checkout.session.completed" && id && o.payment_status === "paid") {
    await finaliserVente(env, id, o.payment_intent, marque);
  } else if (e.type === "checkout.session.async_payment_succeeded" && id) {
    await finaliserVente(env, id, o.payment_intent, marque);
  } else if (e.type === "checkout.session.expired" && id) {
    await annulerVente(env, id, "Paiement abandonné");
  } else if (e.type === "account.updated" && e.account) {
    const site = (await env.DB.prepare("SELECT site FROM reglages WHERE cle = 'stripe_compte' AND valeur = ?").bind(e.account).first("site"));
    if (site) await ecrire(env, site, "stripe_compte_actif", o.charges_enabled ? e.account : null);
  }
  return new Response("ok");
}

// ---------- Espace du commerçant ----------

const lien = (site, suite = "") => `/espace/${site}/boutique${suite}`;

export async function espaceBoutique(requete, env, site, reste, marque, url) {
  const chemin = reste.replace(/^\/boutique/, "");
  if (requete.method === "POST") return actionBoutique(requete, env, site, chemin, url);

  if (chemin === "/stripe") return relierStripe(env, site, url);
  if (chemin === "" ) return tableauBoutique(requete, env, site, marque, url);
  const art = chemin.match(/^\/article\/(\d+)$/);
  if (art) return pageArticle(env, site, Number(art[1]), marque, url);
  return new Response("Page introuvable.", { status: 404 });
}

// Création du compte Stripe du commerçant (le sien, à son nom) puis formulaire Stripe pour le compléter.
async function relierStripe(env, site, url) {
  if (!env.STRIPE_SECRET_KEY) return new Response("Le paiement n'est pas encore configuré sur la plateforme. Prévenez-nous.", { status: 503 });
  try {
    let compte = await reglage(env, site, "stripe_compte");
    if (!compte) {
      const a = await stripeConnect(env, "accounts", { params: { type: "standard", email: sitesConnus(env)[site] || "", "metadata[site]": site } });
      compte = a.id;
      await ecrire(env, site, "stripe_compte", compte);
    }
    const lienStripe = await stripeConnect(env, "account_links", {
      params: { account: compte, type: "account_onboarding", refresh_url: `${url.origin}${lien(site, "/stripe")}`, return_url: `${url.origin}${lien(site, "?stripe=retour")}` },
    });
    return Response.redirect(lienStripe.url, 303);
  } catch (e) {
    console.error(e);
    return html(pageGestion({ marque: env.MARQUE || "Votre site pro", sousTitre: "Espace client", titre: "Paiement en ligne",
      contenu: `<section class="carte"><p class="badge ko">Stripe a refusé la demande : ${echapper(e.message)}</p><p>Nous sommes prévenus. Réessayez plus tard ou contactez-nous.</p><p><a href="${lien(site)}">← Ma boutique</a></p></section>` }), 502);
  }
}

async function etatStripe(env, site) {
  const compte = await reglage(env, site, "stripe_compte");
  if (!compte || !env.STRIPE_SECRET_KEY) return { compte, actif: false };
  try {
    const a = await stripeConnect(env, `accounts/${compte}`, { methode: "GET" });
    await ecrire(env, site, "stripe_compte_actif", a.charges_enabled ? compte : null);
    return { compte, actif: !!a.charges_enabled, details: !!a.details_submitted };
  } catch (e) {
    return { compte, actif: !!(await reglage(env, site, "stripe_compte_actif")), erreur: e.message };
  }
}

const ongletsBoutique = (site) => [
  { href: `/espace/${site}`, libelle: "← Mon site" },
  { href: "#paiement", libelle: "Paiement" },
  { href: "#ventes", libelle: "Commandes" },
  { href: "#articles", libelle: "Articles" },
  { href: "#retours", libelle: "Retours" },
  { href: "#promos", libelle: "Codes promo" },
  { href: "#livraison", libelle: "Livraison" },
];

async function tableauBoutique(requete, env, site, marque, url) {
  const [stripe, articles, ventes, retours, promos, l, { mode, choisi }, enPaiement] = await Promise.all([
    etatStripe(env, site),
    articlesDuSite(env, site, { tous: true }),
    env.DB.prepare("SELECT * FROM ventes WHERE site = ? AND statut != 'en_attente' ORDER BY id DESC LIMIT 100").bind(site).all(),
    env.DB.prepare("SELECT r.*, v.nom, v.email, v.total FROM retours r JOIN ventes v ON v.id = r.vente WHERE r.site = ? ORDER BY r.id DESC LIMIT 50").bind(site).all(),
    env.DB.prepare("SELECT * FROM codes_promo WHERE site = ? ORDER BY id DESC").bind(site).all(),
    livraisonDuSite(env, site),
    modeBoutique(env, site),
    env.DB.prepare("SELECT l.declinaison FROM lignes_ventes l JOIN ventes v ON v.id = l.vente WHERE v.site = ? AND v.reserve = 1 AND v.statut = 'en_attente'").bind(site).all(),
  ]);
  const unique = mode === "unique";
  const reservees = new Set(enPaiement.results.map((r) => r.declinaison));
  const { results: lignes } = ventes.results.length
    ? await env.DB.prepare(`SELECT * FROM lignes_ventes WHERE vente IN (${ventes.results.map(() => "?").join(",")})`).bind(...ventes.results.map((v) => v.id)).all()
    : { results: [] };
  const p = url.searchParams;
  const aPreparer = ventes.results.filter((v) => v.statut === "payee").length;
  const retoursOuverts = retours.results.filter((r) => ["demande", "accepte", "recu"].includes(r.statut)).length;
  const vendus = unique ? articles.filter((a) => a.declinaisons.length && a.declinaisons.every((d) => d.stock <= 0 && !reservees.has(d.id))).length : 0;
  const stockBas = unique ? 0 : articles.filter((a) => a.actif && a.declinaisons.length && a.declinaisons.every((d) => d.stock <= 0)).length;
  const ca = ventes.results.filter((v) => !["annulee", "remboursee"].includes(v.statut)).reduce((s, v) => s + v.total, 0);
  const messages = {
    stripe: { retour: stripe.actif ? '<p class="badge ok">Votre compte Stripe est relié : la boutique accepte les paiements ✓</p>' : '<p class="badge att">Stripe vérifie encore vos informations. Revenez dans quelques minutes ; si un élément manque, cliquez sur « Terminer la configuration ».</p>' },
    article: { supprime: '<p class="badge ok">Article supprimé.</p>', invalide: '<p class="badge ko">Indiquez au moins un titre et un prix (ex. : 12,50).</p>' },
    mode: { ok: '<p class="badge ok">Type de boutique enregistré ✓</p>' },
    promo: { existe: '<p class="badge ko">Ce code existe déjà.</p>', invalide: '<p class="badge ko">Code ou valeur invalide.</p>' },
    livraison: { ok: '<p class="badge ok">Livraison enregistrée ✓</p>', invalide: '<p class="badge ko">Prix invalide : écrivez par exemple 5,90.</p>' },
    remboursement: { ok: '<p class="badge ok">Remboursement envoyé ✓</p>', erreur: `<p class="badge ko">Remboursement refusé par Stripe${p.get("detail") ? ` : ${echapper(p.get("detail"))}` : ""}.</p>` },
  };
  const ajoutee = p.get("ajoute") && articles.find((a) => a.id === Number(p.get("ajoute")));
  const bandeau = Object.entries(messages).map(([k, v]) => v[p.get(k)] || "").join("")
    + (ajoutee ? `<p class="badge ok" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">« ${echapper(ajoutee.nom)} » est en ligne ✓ ${boutonPartage(url, site, ajoutee)} <span>Au suivant !</span></p>` : "");

  const kpi = (valeur, libelle, ancre, alerte) => `<a class="kpi${alerte ? " alerte" : ""}" href="${ancre}"><b>${valeur}</b><span>${libelle}</span></a>`;

  const cartePaiement = `<section class="carte" id="paiement"><h2>Paiement en ligne</h2>
    ${stripe.actif
      ? `<p class="badge ok">Paiements activés ✓</p><p>Les paiements arrivent directement sur votre compte Stripe, puis sur votre compte bancaire. Remboursements et virements se suivent dans <a href="https://dashboard.stripe.com" target="_blank" rel="noopener">votre tableau de bord Stripe</a>.</p>`
      : `<p>Pour vendre en ligne, reliez votre compte Stripe : <strong>l'argent de vos ventes arrive directement chez vous</strong>, sans commission de notre part (seuls les frais de Stripe s'appliquent, environ 1,5 % + 0,25 € par carte européenne).</p>
         <p class="doux">Stripe vous demande votre identité, votre SIRET et votre IBAN : c'est obligatoire pour encaisser. Comptez 5 minutes.</p>
         <p><a class="bouton" href="${lien(site, "/stripe")}">${stripe.compte ? "Terminer la configuration Stripe" : "Relier mon compte Stripe"}</a></p>
         ${stripe.erreur ? `<p class="doux">Dernière vérification impossible : ${echapper(stripe.erreur)}</p>` : ""}
         ${!env.STRIPE_SECRET_KEY ? '<p class="badge att">Paiement pas encore configuré sur la plateforme : nous vous prévenons dès que c\'est prêt.</p>' : ""}`}
  </section>`;

  const lignesVentes = ventes.results.map((v) => {
    const contenu = lignes.filter((l) => l.vente === v.id).map((l) => `${l.quantite} × ${echapper(l.nom)}${l.taille || l.couleur ? ` <span class="doux">(${echapper([l.taille, l.couleur].filter(Boolean).join(", "))})</span>` : ""}`).join("<br>");
    const ton = { payee: "att", preparee: "info", expediee: "info", livree: "ok", annulee: "", remboursee: "ko" }[v.statut] ?? "";
    return `<tr${v.statut === "payee" ? ' class="neuf"' : ""}><td><strong>n°${v.id}</strong><br><span class="doux">${echapper(v.cree_le.slice(0, 16))}</span></td>
      <td>${echapper(v.nom)}<br><a href="mailto:${echapper(v.email)}">${echapper(v.email)}</a>${v.telephone ? `<br><a href="tel:${echapper(v.telephone.replace(/[^\d+]/g, ""))}">${echapper(v.telephone)}</a>` : ""}</td>
      <td>${contenu}<br><span class="doux">${echapper(v.livraison_libelle)}${v.livraison === "domicile" ? ` · ${echapper(`${v.adresse}, ${v.code_postal} ${v.ville}${v.pays !== "FR" ? `, ${PAYS_LIVRAISON[v.pays] || v.pays}` : ""}`)}` : ""}</span></td>
      <td><strong>${euros(v.total)}</strong>${v.remise ? `<br><span class="doux">Code ${echapper(v.code_promo)} : -${euros(v.remise)}</span>` : ""}</td>
      <td><span class="badge ${ton}">${STATUTS_VENTE[v.statut]}</span>
        ${["payee", "preparee", "expediee", "livree"].includes(v.statut) ? `<form method="post" action="${lien(site, `/vente/${v.id}/statut`)}" style="margin-top:8px">
          <select name="statut" aria-label="État">${["payee", "preparee", "expediee", "livree"].map((s) => `<option value="${s}" ${s === v.statut ? "selected" : ""}>${STATUTS_VENTE[s]}</option>`).join("")}</select>
          ${v.livraison === "domicile" ? `<input name="suivi" placeholder="N° de suivi du colis" value="${echapper(v.suivi || "")}" maxlength="200" style="margin-top:6px">` : ""}
          <button class="petit" style="margin-top:6px">Enregistrer</button></form>
          <details style="margin-top:6px"><summary class="doux">Rembourser</summary><form method="post" action="${lien(site, `/vente/${v.id}/rembourser`)}" onsubmit="return confirm('Rembourser ce montant au client ? Le remboursement part tout de suite.')">
            <label>Montant <small>Vide = tout (${euros(v.total)})</small><input name="montant" placeholder="${euros(v.total).replace(" €", "")}"></label><button class="petit danger">Rembourser</button></form></details>` : ""}
      </td></tr>`;
  }).join("");

  const etatPiece = (a) => {
    const d = a.declinaisons[0];
    if (d && d.stock > 0) return a.actif ? '<span class="badge ok">En vente</span>' : '<span class="badge">Masqué</span>';
    if (d && reservees.has(d.id)) return '<span class="badge att">Paiement en cours</span>';
    return `<span class="badge ko">Vendu</span><form class="enligne" method="post" action="${lien(site, `/article/${a.id}/remettre`)}"><button class="petit secondaire">Remettre en vente</button></form>`;
  };
  const lignesArticles = articles.map((a) => {
    const stock = a.declinaisons.reduce((s, d) => s + Math.max(0, d.stock), 0);
    if (unique) {
      const d = a.declinaisons[0];
      // Liste en cartes : lisible sur téléphone.
      return `<div style="display:flex;gap:12px;align-items:center;padding:12px 0;border-bottom:1px solid #e5e7eb">
        <a href="${lien(site, `/article/${a.id}`)}" style="flex:none">${a.photos[0] ? `<img src="/api/sites/${site}/boutique/photo/${a.photos[0]}" alt="" style="width:60px;height:75px;object-fit:cover;border-radius:8px;display:block">` : '<span class="doux" style="display:grid;place-items:center;width:60px;height:75px;border-radius:8px;background:#f1f5f9;font-size:.75rem">Photo</span>'}</a>
        <div style="flex:1;min-width:0"><a href="${lien(site, `/article/${a.id}`)}"><strong>${echapper(a.nom)}</strong></a>
          <div class="doux" style="font-size:.9rem">${echapper([d?.taille && (/^taille/i.test(d.taille) ? d.taille : `Taille ${d.taille}`), a.etat, a.marque].filter(Boolean).join(" · "))}</div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:4px"><strong>${euros(a.prix)}</strong> ${etatPiece(a)} ${a.actif && d && d.stock > 0 ? boutonPartage(url, site, a) : ""}</div></div></div>`;
    }
    return `<tr><td>${a.photos[0] ? `<img src="/api/sites/${site}/boutique/photo/${a.photos[0]}" alt="" style="width:56px;height:56px;object-fit:cover;border-radius:8px">` : '<span class="doux">Sans photo</span>'}</td>
      <td><a href="${lien(site, `/article/${a.id}`)}"><strong>${echapper(a.nom)}</strong></a><br><span class="doux">${echapper(a.categorie || "Sans catégorie")}</span></td>
      <td>${euros(a.prix)}${a.prix_barre ? ` <s class="doux">${euros(a.prix_barre)}</s>` : ""}</td>
      <td>${stock > 0 ? `${stock} en stock` : '<span class="badge ko">Épuisé</span>'}</td>
      <td>${a.actif ? '<span class="badge ok">En ligne</span>' : '<span class="badge">Masqué</span>'}</td>
      <td><div class="actions"><a class="bouton secondaire" href="${lien(site, `/article/${a.id}`)}">Modifier</a>${a.actif && stock > 0 ? boutonPartage(url, site, a) : ""}</div></td></tr>`;
  }).join("");
  const categories = [...new Set(articles.map((a) => a.categorie).filter(Boolean))];

  const lignesRetours = retours.results.map((r) => `<tr><td>Commande n°${r.vente}<br><span class="doux">${echapper(r.cree_le.slice(0, 10))}</span></td>
    <td>${echapper(r.nom)}<br><span class="doux">${echapper(r.email)}</span></td><td>${echapper(r.articles)}${r.motif ? `<br><span class="doux">Motif : ${echapper(r.motif)}</span>` : ""}</td>
    <td><form method="post" action="${lien(site, `/retour/${r.id}`)}"><select name="statut" onchange="this.form.submit()" aria-label="État du retour">${Object.entries(STATUTS_RETOUR).map(([k, l]) => `<option value="${k}" ${k === r.statut ? "selected" : ""}>${l}</option>`).join("")}</select></form>
    <p class="doux" style="margin:6px 0 0">Remboursez depuis la commande n°${r.vente} une fois le colis reçu.</p></td></tr>`).join("");

  const lignesPromos = promos.results.map((c) => `<tr><td><strong>${echapper(c.code)}</strong></td><td>${c.type === "pourcent" ? `-${c.valeur} %` : `-${euros(c.valeur)}`}${c.minimum ? `<br><span class="doux">dès ${euros(c.minimum)}</span>` : ""}</td>
    <td>${c.utilisations}${c.max_utilisations ? ` / ${c.max_utilisations}` : ""}</td><td>${c.fin ? `jusqu'au ${echapper(c.fin.split("-").reverse().join("/"))}` : "Sans limite"}</td>
    <td><div class="actions"><form class="enligne" method="post" action="${lien(site, `/promo/${c.id}/basculer`)}"><button class="petit secondaire">${c.actif ? "Désactiver" : "Activer"}</button></form>
    <form class="enligne" method="post" action="${lien(site, `/promo/${c.id}/supprimer`)}" onsubmit="return confirm('Supprimer ce code ?')"><button class="petit danger">Supprimer</button></form></div></td></tr>`).join("");

  // Premiers pas : affichés tant que la boutique n'est pas complètement lancée.
  const google = await reglage(env, site, "avis_google");
  const etapes = [
    [stripe.actif, "Relier votre compte Stripe pour encaisser", "#paiement"],
    [articles.length >= 3, unique ? "Mettre en vente vos 3 premières pièces" : "Ajouter vos 3 premiers articles", unique ? "#ajouter" : "#articles"],
    [!!google, "Créer votre fiche Google (gratuit) et coller son lien dans votre espace", `/espace/${site}#avis`],
    [ventes.results.length > 0, "Partager vos articles sur Facebook, Instagram ou WhatsApp avec le bouton « Partager »", "#articles"],
  ];
  const premiersPas = etapes.every(([fait]) => fait) ? "" : `<section class="carte" style="border-color:var(--p)"><h2>Premiers pas</h2>
    <ol style="padding-left:20px;margin:0">${etapes.map(([fait, texte, ancre]) => `<li style="margin:8px 0">${fait ? `<s class="doux">${texte}</s> ✓` : `<a href="${ancre}">${texte}</a>`}</li>`).join("")}</ol></section>`;
  return html(pageGestion({ marque, sousTitre: "Espace client", titre: "Ma boutique", onglets: ongletsBoutique(site),
    contenu: `${SCRIPT_PARTAGE}${bandeau}${premiersPas}
    <div class="kpis">
      ${kpi(aPreparer, "commandes à préparer", "#ventes", aPreparer > 0)}
      ${kpi(retoursOuverts, "retours en cours", "#retours", retoursOuverts > 0)}
      ${unique
        ? kpi(articles.filter((a) => a.actif && a.declinaisons.some((d) => d.stock > 0)).length, "pièces en vente", "#articles")
        : kpi(articles.filter((a) => a.actif).length, "articles en ligne", "#articles")}
      ${unique ? kpi(vendus, "pièces vendues", "#articles") : ""}
      ${kpi(euros(ca), "de ventes (100 dernières)", "#ventes")}
      ${stockBas ? kpi(stockBas, "articles épuisés", "#articles", true) : ""}
    </div>
    ${cartePaiement}

    <section class="carte" id="ventes"><h2>Commandes</h2>
      ${lignesVentes ? `<div class="tableau"><table><tr><th>N°</th><th>Client</th><th>Articles et livraison</th><th>Total</th><th>État</th></tr>${lignesVentes}</table></div>` : "<p>Aucune commande pour l'instant.</p>"}
      <p class="doux">Passez la commande à « Expédiée » avec le numéro de suivi : le client le retrouve sur la page de sa commande.</p></section>

    ${!choisi && !articles.length ? carteMode(site, mode) : ""}
    ${unique ? sectionPiecesUniques(site, lignesArticles, categories) : `<section class="carte" id="articles"><h2>Articles</h2>
      ${lignesArticles ? `<div class="tableau"><table><tr><th></th><th>Article</th><th>Prix</th><th>Stock</th><th>Site</th><th></th></tr>${lignesArticles}</table></div>` : "<p>Votre boutique est vide : ajoutez votre premier article ci-dessous.</p>"}
      <h2 style="margin-top:24px">Ajouter un article</h2>
      <form method="post" action="${lien(site, "/article")}">
        <div class="grille2"><label>Nom de l'article *<input name="nom" required maxlength="120" placeholder="Ex. : Robe portefeuille en lin"></label>
        <label>Catégorie <small>Pour ranger la boutique : « Robes », « Pantalons »…</small><input name="categorie" maxlength="60" list="categories"><datalist id="categories">${categories.map((c) => `<option value="${echapper(c)}">`).join("")}</datalist></label></div>
        <div class="grille2"><label>Prix TTC *<input name="prix" required inputmode="decimal" placeholder="Ex. : 49,90"></label>
        <label>Ancien prix <small>Facultatif : affiché barré pendant les soldes</small><input name="prix_barre" inputmode="decimal"></label></div>
        <label>Description <small>Matière, coupe, entretien… Ce qui aide à choisir.</small><textarea name="description" rows="3" maxlength="2000"></textarea></label>
        <label>Tailles <small>Séparées par des virgules. Vide = taille unique.</small><input name="tailles" value="${TAILLES_COURANTES.slice(1, 5).join(", ")}" maxlength="200"></label>
        <label>Couleurs <small>Séparées par des virgules. Vide = une seule couleur.</small><input name="couleurs" maxlength="200" placeholder="Ex. : Écru, Noir"></label>
        <label>Stock de départ par taille et couleur<input name="stock" inputmode="numeric" value="1" style="max-width:120px"></label>
        <button>Ajouter, puis ajouter les photos</button></form>
      ${choisi || articles.length ? formulaireMode(site, mode) : ""}</section>`}

    <section class="carte" id="retours"><h2>Retours</h2>
      <p class="doux">Vos clients ont ${l.retours_jours} jours après réception pour changer d'avis (droit de rétractation). Ils font leur demande depuis la page « Retours » de votre site.</p>
      ${lignesRetours ? `<div class="tableau"><table><tr><th>Commande</th><th>Client</th><th>Articles</th><th>État</th></tr>${lignesRetours}</table></div>` : "<p>Aucune demande de retour.</p>"}</section>

    <section class="carte" id="promos"><h2>Codes promo</h2>
      ${lignesPromos ? `<div class="tableau"><table><tr><th>Code</th><th>Remise</th><th>Utilisé</th><th>Validité</th><th></th></tr>${lignesPromos}</table></div>` : ""}
      <form method="post" action="${lien(site, "/promo")}" style="margin-top:14px">
        <div class="grille2"><label>Code *<input name="code" required maxlength="30" placeholder="Ex. : BIENVENUE10" style="text-transform:uppercase"></label>
        <label>Remise *<div class="actions"><input name="valeur" required inputmode="decimal" placeholder="10" style="max-width:120px"><select name="type" style="max-width:160px"><option value="pourcent">%</option><option value="montant">€</option></select></div></label></div>
        <div class="grille2"><label>Achat minimum <small>Facultatif, en €</small><input name="minimum" inputmode="decimal"></label>
        <label>Valable jusqu'au <small>Facultatif</small><input type="date" name="fin"></label></div>
        <label>Nombre d'utilisations maximum <small>Facultatif</small><input name="max" inputmode="numeric" style="max-width:120px"></label>
        <button>Créer le code</button></form></section>

    <section class="carte" id="livraison"><h2>Livraison et retours</h2>
      <form method="post" action="${lien(site, "/livraison")}">
        <label class="choix" style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="retrait_actif" value="oui" ${l.retrait.actif ? "checked" : ""} style="width:auto;margin:0"> Retrait en boutique (gratuit)</label>
        <label>Délai annoncé pour le retrait<input name="retrait_delai" value="${echapper(l.retrait.delai)}" maxlength="120"></label>
        <label class="choix" style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="domicile_actif" value="oui" ${l.domicile.actif ? "checked" : ""} style="width:auto;margin:0"> Livraison à domicile</label>
        <div class="grille2"><label>Prix de la livraison (€)<input name="domicile_prix" value="${euros(l.domicile.prix).replace(" €", "")}" inputmode="decimal"></label>
        <label>Livraison offerte dès (€) <small>Vide = jamais offerte</small><input name="gratuite_des" value="${l.gratuite_des ? euros(l.gratuite_des).replace(" €", "") : ""}" inputmode="decimal"></label></div>
        <label>Délai annoncé<input name="domicile_delai" value="${echapper(l.domicile.delai)}" maxlength="120"></label>
        <label>Pays livrés</label><div class="actions" style="margin-bottom:14px">${Object.entries(PAYS_LIVRAISON).map(([k, n]) => `<label style="display:flex;gap:6px;align-items:center;margin:0 12px 0 0;font-weight:500"><input type="checkbox" name="pays" value="${k}" ${l.pays.includes(k) ? "checked" : ""} style="width:auto;margin:0">${n}</label>`).join("")}</div>
        <label>Délai de retour (jours après réception) <small>14 jours minimum (droit de rétractation)</small><input name="retours_jours" type="number" min="14" max="100" value="${l.retours_jours}" style="max-width:120px"></label>
        <button>Enregistrer</button></form></section>` }));
}

const optionsTailles = () => `<datalist id="tailles">${[...new Set(TAILLES_PROPOSEES)].map((t) => `<option value="${t}">`).join("")}</datalist>`;
const optionsEtats = (choisi = "Très bon état") => ETATS.map((e) => `<option ${e === choisi ? "selected" : ""}>${e}</option>`).join("");

function carteMode(site, mode) {
  const choix = (valeur, titre, texte) => `<button name="mode" value="${valeur}" class="${valeur === mode ? "" : "secondaire"}" style="text-align:left;padding:18px;height:auto;white-space:normal;display:block;width:100%"><strong style="display:block;font-size:1.05rem">${titre}</strong><span style="font-weight:400">${texte}</span></button>`;
  return `<section class="carte" style="border-color:var(--p)"><h2>Comment vendez-vous ?</h2>
    <form method="post" action="${lien(site, "/mode")}" class="grille2">
      ${choix("unique", "Des pièces uniques", "Seconde main, dépôt-vente, vintage : chaque vêtement est unique, avec sa taille. Il disparaît de la boutique dès qu'il est vendu.")}
      ${choix("stock", "Des articles en stock", "Le même article en plusieurs tailles et couleurs, avec des quantités.")}
    </form><p class="doux">Vous pourrez changer plus tard.</p></section>`;
}
function formulaireMode(site, mode) {
  return `<form method="post" action="${lien(site, "/mode")}" class="actions" style="margin-top:22px;align-items:center">
    <span class="doux">Type de boutique : <strong>${mode === "unique" ? "pièces uniques" : "articles en stock"}</strong></span>
    <button class="petit secondaire" name="mode" value="${mode === "unique" ? "stock" : "unique"}">Passer en ${mode === "unique" ? "articles en stock (tailles et quantités)" : "pièces uniques (seconde main)"}</button></form>`;
}

/** Pièces uniques : ajout en 30 secondes depuis le téléphone (photos, titre, taille, état, prix), puis la liste. */
function sectionPiecesUniques(site, lignesArticles, categories) {
  return `<section class="carte" id="ajouter"><h2>Mettre une pièce en vente</h2>
    <form method="post" action="${lien(site, "/article")}" enctype="multipart/form-data" id="ajout-rapide">
      <label>Photos <small>La première est celle de la boutique. Lumière du jour, fond uni.</small><input type="file" name="photos" accept="image/*" multiple></label>
      <div id="apercu-photos" class="vignettes" style="margin-bottom:10px"></div>
      <label>Titre *<input name="nom" required maxlength="120" placeholder="Ex. : Veste en jean Levi's"></label>
      <div class="grille2"><label>Taille *<input name="taille" required maxlength="30" list="tailles" placeholder="Ex. : M ou 38" autocomplete="off">${optionsTailles()}</label>
      <label>État *<select name="etat">${optionsEtats()}</select></label></div>
      <div class="grille2"><label>Prix *<input name="prix" required inputmode="decimal" placeholder="Ex. : 18"></label>
      <label>Marque <small>Facultatif</small><input name="marque" maxlength="60"></label></div>
      <details><summary class="doux" style="margin-bottom:10px">Plus de détails (catégorie, description, ancien prix)</summary>
        <label>Catégorie <small>« Vestes », « Robes »… pour ranger la boutique</small><input name="categorie" maxlength="60" list="categories"><datalist id="categories">${categories.map((c) => `<option value="${echapper(c)}">`).join("")}</datalist></label>
        <label>Description <small>Matière, mesures, petit défaut éventuel…</small><textarea name="description" rows="3" maxlength="2000"></textarea></label>
        <label>Prix neuf ou ancien prix <small>Affiché barré</small><input name="prix_barre" inputmode="decimal"></label>
      </details>
      <button style="width:100%">Mettre en vente</button> <p id="etat-ajout" class="doux" aria-live="polite"></p></form>
    <script>
      // Photos réduites (1600 px, JPEG) sur le téléphone, puis envoyées une à une après la création de l'article.
      const formAjout = document.getElementById("ajout-rapide"), apercu = document.getElementById("apercu-photos");
      formAjout.photos.addEventListener("change", () => {
        apercu.replaceChildren(...[...formAjout.photos.files].slice(0, ${MAX_PHOTOS_ARTICLE}).map((f) => { const i = document.createElement("img"); i.src = URL.createObjectURL(f); i.style.cssText = "width:72px;height:90px;object-fit:cover;border-radius:8px"; return i; }));
      });
      formAjout.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        const etat = document.getElementById("etat-ajout"), bouton = formAjout.querySelector("button");
        bouton.disabled = true; etat.textContent = "Enregistrement…";
        try {
          const champs = new FormData(formAjout); champs.delete("photos");
          const rep = await fetch(formAjout.action, { method: "POST", body: new URLSearchParams(champs), credentials: "same-origin" });
          const m = rep.url.match(/\\/article\\/([0-9]+)/);
          if (!m) { location.href = rep.url; return; }
          const fichiers = [...formAjout.photos.files].slice(0, ${MAX_PHOTOS_ARTICLE});
          for (const [i, fichier] of fichiers.entries()) {
            etat.textContent = "Photo " + (i + 1) + "/" + fichiers.length + "…";
            const img = await createImageBitmap(fichier);
            const r = Math.min(1, 1600 / Math.max(img.width, img.height));
            const c = new OffscreenCanvas(Math.round(img.width * r), Math.round(img.height * r));
            c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
            const fd = new FormData();
            fd.append("photo", await c.convertToBlob({ type: "image/jpeg", quality: 0.84 }), "photo.jpg");
            await fetch(formAjout.action + "/" + m[1] + "/photo", { method: "POST", body: fd, credentials: "same-origin" });
          }
          location.href = "${lien(site, "?ajoute=")}" + m[1] + "#ajouter";
        } catch (e) { etat.textContent = "Échec : " + (e.message || "réessayez"); bouton.disabled = false; }
      });
    </script></section>

    <section class="carte" id="articles"><h2>Mes pièces</h2>
      ${lignesArticles ? `<div>${lignesArticles}</div>` : "<p>Aucune pièce pour l'instant : mettez la première en vente ci-dessus.</p>"}
      <p class="doux">Une pièce vendue en boutique ? Ouvrez-la et cliquez « Marquer comme vendue » pour la retirer du site.</p>
      ${formulaireMode(site, "unique")}</section>`;
}

async function pageArticle(env, site, id, marque, url) {
  const a = (await articlesDuSite(env, site, { tous: true })).find((x) => x.id === id);
  if (!a) return redirection(lien(site, "#articles"));
  const erreur = { prix: "Prix invalide : écrivez par exemple 49,90.", photo: "Photo refusée (JPEG, PNG ou WebP, 1,5 Mo maximum).", photos: `${MAX_PHOTOS_ARTICLE} photos maximum par article.` }[url.searchParams.get("erreur")];
  const { mode } = await modeBoutique(env, site);
  const unique = mode === "unique";
  const piece = a.declinaisons[0];
  const stocks = a.declinaisons.map((d) => `<tr><td>${echapper(d.taille || "Taille unique")}</td><td>${echapper(d.couleur || "—")}</td>
    <td><input name="stock_${d.id}" type="number" min="0" max="99999" value="${d.stock}" style="max-width:110px;margin:0"></td></tr>`).join("");
  return html(pageGestion({ marque, sousTitre: "Espace client", titre: a.nom, onglets: [{ href: lien(site, "#articles"), libelle: "← Ma boutique" }],
    contenu: `${SCRIPT_PARTAGE}${erreur ? `<p class="badge ko">${erreur}</p>` : ""}${url.searchParams.get("ok") ? '<p class="badge ok">Enregistré ✓</p>' : ""}
    ${a.actif && a.declinaisons.some((d) => d.stock > 0) ? `<p class="actions" style="align-items:center">${boutonPartage(url, site, a, "secondaire")} <span class="doux">Sur Facebook, Instagram ou WhatsApp, le lien affiche la photo et le prix.</span></p>` : ""}
    <section class="carte"><h2>Photos</h2>
      <p class="doux">La première photo est celle de la boutique. Photographiez l'article à la lumière du jour, sur fond uni.</p>
      <div class="vignettes">${a.photos.map((pid, i) => `<figure class="vignette"><img src="/api/sites/${site}/boutique/photo/${pid}" alt="Photo ${i + 1}">
        <form method="post" action="${lien(site, `/photo/${pid}/supprimer`)}" onsubmit="return confirm('Supprimer cette photo ?')"><button class="petit danger">Supprimer</button></form></figure>`).join("")}</div>
      ${a.photos.length < MAX_PHOTOS_ARTICLE ? `<form method="post" action="${lien(site, `/article/${id}/photo`)}" enctype="multipart/form-data" id="envoi-photo" style="margin-top:16px">
        <label>Ajouter des photos<input type="file" name="photo" accept="image/*" multiple required></label>
        <button>Envoyer</button> <span id="etat-photo" class="doux"></span></form>
      <script>
        // Photos réduites (1600 px, JPEG) avant l'envoi : rapide sur mobile et léger pour la boutique.
        document.getElementById("envoi-photo").addEventListener("submit", async (ev) => {
          ev.preventDefault();
          const form = ev.target, etat = document.getElementById("etat-photo");
          try {
            for (const [i, fichier] of [...form.photo.files].entries()) {
              etat.textContent = "Envoi " + (i + 1) + "/" + form.photo.files.length + "…";
              const img = await createImageBitmap(fichier);
              const r = Math.min(1, 1600 / Math.max(img.width, img.height));
              const c = new OffscreenCanvas(Math.round(img.width * r), Math.round(img.height * r));
              c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
              const fd = new FormData();
              fd.append("photo", await c.convertToBlob({ type: "image/jpeg", quality: 0.84 }), "photo.jpg");
              const rep = await fetch(form.action, { method: "POST", body: fd, credentials: "same-origin" });
              if (!rep.ok && !rep.redirected) throw new Error(await rep.text());
            }
            location.reload();
          } catch (e) { etat.textContent = "Échec : " + (e.message || "réessayez avec une autre photo"); }
        });
      </script>` : ""}</section>

    ${unique ? `<section class="carte"><h2>Vente</h2>
      ${piece && piece.stock > 0
        ? `<p class="badge ok">En vente sur le site</p><form method="post" action="${lien(site, `/article/${id}/vendu`)}"><button class="secondaire">Marquer comme vendue</button> <span class="doux">Vendue en boutique ou ailleurs : elle disparaît du site.</span></form>`
        : `<p class="badge ko">Vendue</p><form method="post" action="${lien(site, `/article/${id}/remettre`)}"><button class="secondaire">Remettre en vente</button> <span class="doux">Après un retour, par exemple.</span></form>`}</section>` : ""}
    <section class="carte"><h2>Informations</h2>
      <form method="post" action="${lien(site, `/article/${id}`)}">
        ${unique ? `<div class="grille2"><label>Taille *<input name="taille" required maxlength="30" list="tailles" value="${echapper(piece?.taille || "")}">${optionsTailles()}</label>
        <label>État<select name="etat">${optionsEtats(a.etat || "Très bon état")}</select></label></div>
        <label>Marque<input name="marque" maxlength="60" value="${echapper(a.marque)}"></label>` : ""}
        <div class="grille2"><label>Nom *<input name="nom" required maxlength="120" value="${echapper(a.nom)}"></label>
        <label>Catégorie<input name="categorie" maxlength="60" value="${echapper(a.categorie)}"></label></div>
        <div class="grille2"><label>Prix TTC *<input name="prix" required inputmode="decimal" value="${euros(a.prix).replace(" €", "")}"></label>
        <label>Ancien prix (barré)<input name="prix_barre" inputmode="decimal" value="${a.prix_barre ? euros(a.prix_barre).replace(" €", "") : ""}"></label></div>
        <label>Description<textarea name="description" rows="4" maxlength="2000">${echapper(a.description)}</textarea></label>
        <label class="choix" style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="actif" value="oui" ${a.actif ? "checked" : ""} style="width:auto;margin:0"> Visible sur le site</label>
        <button>Enregistrer</button></form></section>

    ${unique ? "" : `<section class="carte"><h2>Tailles, couleurs et stock</h2>
      <form method="post" action="${lien(site, `/article/${id}/stocks`)}">
        <div class="tableau"><table><tr><th>Taille</th><th>Couleur</th><th>En stock</th></tr>${stocks}</table></div>
        <button style="margin-top:12px">Enregistrer le stock</button></form>
      <form method="post" action="${lien(site, `/article/${id}/declinaison`)}" style="margin-top:20px">
        <div class="grille2"><label>Ajouter une taille<input name="taille" maxlength="30" placeholder="Ex. : XXL"></label><label>Couleur<input name="couleur" maxlength="40"></label></div>
        <label>Stock<input name="stock" type="number" min="0" value="1" style="max-width:110px"></label>
        <button class="secondaire">Ajouter</button></form></section>`}

    <section class="carte"><form method="post" action="${lien(site, `/article/${id}/supprimer`)}" onsubmit="return confirm('Supprimer définitivement cet article et ses photos ?')">
      <button class="danger">Supprimer l'article</button> <span class="doux">Pour le retirer seulement un temps, décochez plutôt « Visible sur le site ».</span></form></section>` }));
}

const listeSeparee = (t, max) => [...new Set(String(t || "").split(/[,;\n]/).map((x) => x.trim()).filter(Boolean))].slice(0, max);

async function actionBoutique(requete, env, site, chemin, url) {
  const f = requete.headers.get("Content-Type") ? await requete.formData() : new FormData();
  const retour = (suite = "") => redirection(lien(site, suite));
  let m;

  if (chemin === "/mode") {
    const mode = champ(f, "mode");
    if (mode === "unique" || mode === "stock") await ecrire(env, site, "boutique_mode", mode);
    return retour("?mode=ok#articles");
  }
  if (chemin === "/article") {
    const nombre = await env.DB.prepare("SELECT COUNT(*) AS n FROM articles WHERE site = ?").bind(site).first("n");
    if (nombre >= MAX_ARTICLES) return new Response(`${MAX_ARTICLES} articles maximum.`, { status: 400 });
    const prix = centimes(champ(f, "prix"));
    const nom = champ(f, "nom").slice(0, 120);
    if (!nom || !prix) return retour("?article=invalide#articles");
    const barre = centimes(champ(f, "prix_barre"));
    const { mode } = await modeBoutique(env, site);
    const etat = ETATS.includes(champ(f, "etat")) ? champ(f, "etat") : "";
    const r = await env.DB.prepare("INSERT INTO articles (site, nom, description, categorie, prix, prix_barre, etat, marque) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(site, nom, champ(f, "description").slice(0, 2000), champ(f, "categorie").slice(0, 60), prix, barre && barre > prix ? barre : null, mode === "unique" ? etat : "", champ(f, "marque").slice(0, 60)).run();
    const id = r.meta.last_row_id;
    if (mode === "unique") {
      // Une pièce = une taille, un exemplaire.
      await env.DB.prepare("INSERT INTO declinaisons (site, article, taille, couleur, stock) VALUES (?, ?, ?, '', 1)").bind(site, id, champ(f, "taille").slice(0, 30)).run();
      return retour(`/article/${id}`);
    }
    const tailles = listeSeparee(champ(f, "tailles"), 20);
    const couleurs = listeSeparee(champ(f, "couleurs"), 20);
    const stock = Math.max(0, Math.min(99999, Number.parseInt(champ(f, "stock"), 10) || 0));
    for (const t of tailles.length ? tailles : [""]) for (const c of couleurs.length ? couleurs : [""]) {
      await env.DB.prepare("INSERT INTO declinaisons (site, article, taille, couleur, stock) VALUES (?, ?, ?, ?, ?)").bind(site, id, t.slice(0, 30), c.slice(0, 40), stock).run();
    }
    return retour(`/article/${id}`);
  }
  if ((m = chemin.match(/^\/article\/(\d+)(\/[a-z]+)?$/))) {
    const id = Number(m[1]);
    const a = await env.DB.prepare("SELECT id FROM articles WHERE id = ? AND site = ?").bind(id, site).first();
    if (!a) return retour("#articles");
    const action = m[2] || "";
    if (action === "") {
      const prix = centimes(champ(f, "prix"));
      if (!prix || !champ(f, "nom")) return retour(`/article/${id}?erreur=prix`);
      const barre = centimes(champ(f, "prix_barre"));
      await env.DB.prepare("UPDATE articles SET nom = ?, categorie = ?, prix = ?, prix_barre = ?, description = ?, actif = ? WHERE id = ?")
        .bind(champ(f, "nom").slice(0, 120), champ(f, "categorie").slice(0, 60), prix, barre && barre > prix ? barre : null, champ(f, "description").slice(0, 2000), champ(f, "actif") === "oui" ? 1 : 0, id).run();
      if (f.has("taille")) {
        // Pièce unique : taille, état et marque modifiables ici.
        await env.DB.prepare("UPDATE articles SET etat = ?, marque = ? WHERE id = ?").bind(ETATS.includes(champ(f, "etat")) ? champ(f, "etat") : "", champ(f, "marque").slice(0, 60), id).run();
        await env.DB.prepare("UPDATE declinaisons SET taille = ? WHERE article = ? AND site = ?").bind(champ(f, "taille").slice(0, 30), id, site).run();
      }
    } else if (action === "/vendu") {
      await env.DB.prepare("UPDATE declinaisons SET stock = 0 WHERE article = ? AND site = ?").bind(id, site).run();
    } else if (action === "/remettre") {
      // Pas pendant qu'un client est en train de la payer.
      const enCours = await env.DB.prepare("SELECT 1 FROM lignes_ventes l JOIN ventes v ON v.id = l.vente WHERE l.article = ? AND v.reserve = 1 AND v.statut = 'en_attente'").bind(id).first();
      if (!enCours) await env.DB.prepare("UPDATE declinaisons SET stock = 1 WHERE article = ? AND site = ? AND stock <= 0").bind(id, site).run();
    } else if (action === "/stocks") {
      for (const [k, v] of f) {
        const d = k.match(/^stock_(\d+)$/);
        if (d) await env.DB.prepare("UPDATE declinaisons SET stock = ? WHERE id = ? AND article = ?").bind(Math.max(0, Math.min(99999, Number.parseInt(v, 10) || 0)), Number(d[1]), id).run();
      }
    } else if (action === "/declinaison") {
      const taille = champ(f, "taille").slice(0, 30), couleur = champ(f, "couleur").slice(0, 40);
      if (taille || couleur) {
        await env.DB.prepare("INSERT INTO declinaisons (site, article, taille, couleur, stock) VALUES (?, ?, ?, ?, ?)")
          .bind(site, id, taille, couleur, Math.max(0, Number.parseInt(champ(f, "stock"), 10) || 0)).run();
      }
    } else if (action === "/photo") {
      const fichier = f.get("photo");
      const nombre = await env.DB.prepare("SELECT COUNT(*) AS n FROM photos_articles WHERE article = ?").bind(id).first("n");
      if (nombre >= MAX_PHOTOS_ARTICLE) return new Response(`${MAX_PHOTOS_ARTICLE} photos maximum par article.`, { status: 400 });
      if (!fichier || typeof fichier === "string" || !TYPES_PHOTO.includes(fichier.type) || fichier.size > TAILLE_MAX_PHOTO) return new Response("Photo refusée (JPEG, PNG ou WebP, 1,5 Mo maximum).", { status: 400 });
      await env.DB.prepare("INSERT INTO photos_articles (site, article, type, donnees, ordre) VALUES (?, ?, ?, ?, ?)").bind(site, id, fichier.type, await fichier.arrayBuffer(), nombre).run();
    } else if (action === "/supprimer") {
      await env.DB.batch([
        env.DB.prepare("DELETE FROM photos_articles WHERE article = ? AND site = ?").bind(id, site),
        env.DB.prepare("DELETE FROM declinaisons WHERE article = ? AND site = ?").bind(id, site),
        env.DB.prepare("DELETE FROM articles WHERE id = ? AND site = ?").bind(id, site),
      ]);
      return retour("?article=supprime#articles");
    }
    return retour(`/article/${id}?ok=1`);
  }
  if ((m = chemin.match(/^\/photo\/(\d+)\/supprimer$/))) {
    const p = await env.DB.prepare("SELECT article FROM photos_articles WHERE id = ? AND site = ?").bind(Number(m[1]), site).first();
    if (p) await env.DB.prepare("DELETE FROM photos_articles WHERE id = ? AND site = ?").bind(Number(m[1]), site).run();
    return retour(p ? `/article/${p.article}` : "#articles");
  }
  if ((m = chemin.match(/^\/vente\/(\d+)\/statut$/))) {
    const id = Number(m[1]);
    const statut = champ(f, "statut");
    const v = await env.DB.prepare("SELECT * FROM ventes WHERE id = ? AND site = ?").bind(id, site).first();
    if (!v || !["payee", "preparee", "expediee", "livree"].includes(statut) || !["payee", "preparee", "expediee", "livree"].includes(v.statut)) return retour("#ventes");
    const suivi = champ(f, "suivi").slice(0, 200) || null;
    await env.DB.prepare("UPDATE ventes SET statut = ?, suivi = ? WHERE id = ?").bind(statut, suivi, id).run();
    // Le client est prévenu de l'envoi quand les e-mails peuvent lui parvenir (domaine vérifié).
    if (env.EXPEDITEUR && statut !== v.statut && ["preparee", "expediee"].includes(statut)) {
      await envoyerEmail(env, {
        a: v.email,
        repondreA: sitesConnus(env)[site],
        ...courriel({ marque: env.MARQUE || "Votre site pro", sujet: statut === "expediee" ? `Votre commande n°${id} est en route` : `Votre commande n°${id} est prête`, etiquette: STATUTS_VENTE[statut], ton: "info",
          titre: statut === "expediee" ? "Votre colis est parti" : "Votre commande vous attend", intro: statut === "expediee" ? (suivi ? `Numéro de suivi : ${suivi}` : "Il arrive dans les prochains jours.") : "Vous pouvez venir la retirer en boutique." }),
      }).catch(() => {});
    }
    return retour("#ventes");
  }
  if ((m = chemin.match(/^\/vente\/(\d+)\/rembourser$/))) {
    const id = Number(m[1]);
    const v = await env.DB.prepare("SELECT * FROM ventes WHERE id = ? AND site = ?").bind(id, site).first();
    if (!v || !v.stripe_paiement) return retour("?remboursement=erreur#ventes");
    const saisi = champ(f, "montant");
    const montant = saisi ? centimes(saisi) : v.total;
    if (!montant || montant > v.total) return retour("?remboursement=erreur&detail=montant%20invalide#ventes");
    try {
      await stripeConnect(env, "refunds", { compte: await reglage(env, site, "stripe_compte"), params: { payment_intent: v.stripe_paiement, amount: String(montant) } });
    } catch (e) {
      return retour(`?remboursement=erreur&detail=${encodeURIComponent(e.message.slice(0, 120))}#ventes`);
    }
    await env.DB.prepare("UPDATE ventes SET statut = ?, note = ? WHERE id = ?")
      .bind(montant >= v.total ? "remboursee" : v.statut, `Remboursé ${euros(montant)} le ${new Date().toISOString().slice(0, 10)}`, id).run();
    await env.DB.prepare("UPDATE retours SET statut = 'rembourse', montant_rembourse = ? WHERE vente = ? AND statut IN ('demande', 'accepte', 'recu')").bind(montant, id).run();
    return retour("?remboursement=ok#ventes");
  }
  if ((m = chemin.match(/^\/retour\/(\d+)$/))) {
    const statut = champ(f, "statut");
    if (STATUTS_RETOUR[statut]) await env.DB.prepare("UPDATE retours SET statut = ? WHERE id = ? AND site = ?").bind(statut, Number(m[1]), site).run();
    return retour("#retours");
  }
  if (chemin === "/promo") {
    const code = champ(f, "code").toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 30);
    const type = champ(f, "type") === "montant" ? "montant" : "pourcent";
    const valeur = type === "pourcent" ? Number.parseInt(champ(f, "valeur"), 10) : centimes(champ(f, "valeur"));
    if (!code || !valeur || valeur <= 0 || (type === "pourcent" && valeur > 100)) return retour("?promo=invalide#promos");
    const fin = /^\d{4}-\d{2}-\d{2}$/.test(champ(f, "fin")) ? champ(f, "fin") : null;
    try {
      await env.DB.prepare("INSERT INTO codes_promo (site, code, type, valeur, minimum, fin, max_utilisations) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .bind(site, code, type, valeur, centimes(champ(f, "minimum")) || 0, fin, Number.parseInt(champ(f, "max"), 10) || null).run();
    } catch {
      return retour("?promo=existe#promos");
    }
    return retour("#promos");
  }
  if ((m = chemin.match(/^\/promo\/(\d+)\/(basculer|supprimer)$/))) {
    const requeteSql = m[2] === "supprimer" ? "DELETE FROM codes_promo WHERE id = ? AND site = ?" : "UPDATE codes_promo SET actif = 1 - actif WHERE id = ? AND site = ?";
    await env.DB.prepare(requeteSql).bind(Number(m[1]), site).run();
    return retour("#promos");
  }
  if (chemin === "/livraison") {
    const prix = centimes(champ(f, "domicile_prix") || "0");
    const gratuite = champ(f, "gratuite_des") ? centimes(champ(f, "gratuite_des")) : 0;
    if (prix === null || gratuite === null) return retour("?livraison=invalide#livraison");
    const pays = f.getAll("pays").filter((p) => PAYS_LIVRAISON[p]);
    const l = {
      retrait: { actif: champ(f, "retrait_actif") === "oui", libelle: "Retrait en boutique", prix: 0, delai: champ(f, "retrait_delai").slice(0, 120) || LIVRAISON_DEFAUT.retrait.delai },
      domicile: { actif: champ(f, "domicile_actif") === "oui", libelle: "Livraison à domicile", prix, delai: champ(f, "domicile_delai").slice(0, 120) || LIVRAISON_DEFAUT.domicile.delai },
      gratuite_des: gratuite || 0,
      pays: pays.length ? pays : ["FR"],
      retours_jours: Math.max(14, Math.min(100, Number.parseInt(champ(f, "retours_jours"), 10) || 14)),
    };
    if (!l.retrait.actif && !l.domicile.actif) l.retrait.actif = true; // au moins un mode
    await ecrire(env, site, "boutique_livraison", JSON.stringify(l));
    return retour("?livraison=ok#livraison");
  }
  return new Response("Action inconnue.", { status: 404 });
}

/** Carte affichée dans l'espace du site pour ouvrir la boutique. */
export async function carteBoutique(env, site) {
  const [aPreparer, articles, compte] = await Promise.all([
    env.DB.prepare("SELECT COUNT(*) AS n FROM ventes WHERE site = ? AND statut = 'payee'").bind(site).first("n"),
    env.DB.prepare("SELECT COUNT(*) AS n FROM articles WHERE site = ? AND actif = 1").bind(site).first("n"),
    reglage(env, site, "stripe_compte_actif"),
  ]);
  return `<section class="carte" id="boutique" style="border-color:var(--p)"><h2>Ma boutique en ligne</h2>
    <p>${articles} article(s) en ligne · ${aPreparer ? `<strong>${aPreparer} commande(s) à préparer</strong>` : "aucune commande à préparer"} · paiement ${compte ? "activé ✓" : "<strong>à activer</strong>"}</p>
    <p><a class="bouton" href="/espace/${site}/boutique">Gérer ma boutique</a></p></section>`;
}
