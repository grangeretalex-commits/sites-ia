// Mesure d'audience sans cookie ni identifiant (exemptée de consentement) et rapport mensuel.
//
//   POST /api/sites/<site>/stat      corps « vue » ou « appel » (envoyé par navigator.sendBeacon)
//   Tâche planifiée, le 1er du mois : rapport du mois écoulé (artisans + récapitulatif pour l'administrateur)
//   GET  /admin/rapport[?site=<slug>] aperçu des rapports du mois écoulé (ou du mois en cours avec ?mois=courant)
import { courriel } from "./email.js";
import { envoyerEmail, pageGestion, ongletsAdmin, echapper, html } from "./outils.js";

const ROBOTS = /bot|crawl|spider|slurp|preview|headless|lighthouse|facebookexternalhit|curl|wget|python|monitor/i;
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

export async function enregistrerStat(requete, env, site) {
  const type = (await requete.text()).trim();
  const ua = requete.headers.get("User-Agent") || "";
  if ((type === "vue" || type === "appel") && ua && !ROBOTS.test(ua)) {
    const col = type === "vue" ? "vues" : "appels";
    await env.DB.prepare(
      `INSERT INTO stats (site, jour, ${col}) VALUES (?, date('now'), 1) ON CONFLICT (site, jour) DO UPDATE SET ${col} = ${col} + 1`,
    ).bind(site).run();
  }
  return new Response(null, { status: 204, headers: { "Access-Control-Allow-Origin": "*" } });
}

/** Début et fin (exclue) d'un mois : décalage 0 = mois en cours, -1 = mois dernier. */
export function bornesMois(decalage, maintenant = new Date()) {
  const debut = new Date(Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth() + decalage, 1));
  const fin = new Date(Date.UTC(debut.getUTCFullYear(), debut.getUTCMonth() + 1, 1));
  const j = (d) => d.toISOString().slice(0, 10);
  return { debut: j(debut), fin: j(fin), nom: `${MOIS[debut.getUTCMonth()]} ${debut.getUTCFullYear()}` };
}

/** Chiffres d'un site sur une période [debut, fin). */
export async function chiffres(env, site, { debut, fin }) {
  const q = (sql) => env.DB.prepare(sql).bind(site, debut, fin);
  const [s, messages, rdv, avis] = await Promise.all([
    q("SELECT COALESCE(SUM(vues), 0) AS vues, COALESCE(SUM(appels), 0) AS appels FROM stats WHERE site = ? AND jour >= ? AND jour < ?").first(),
    q("SELECT COUNT(*) AS n FROM messages WHERE site = ? AND recu_le >= ? AND recu_le < ?").first("n"),
    q("SELECT COUNT(*) AS n FROM rendez_vous WHERE site = ? AND recu_le >= ? AND recu_le < ?").first("n"),
    q("SELECT COUNT(*) AS n FROM avis WHERE site = ? AND recu_le >= ? AND recu_le < ?").first("n"),
  ]);
  return { vues: s?.vues || 0, appels: s?.appels || 0, messages: messages || 0, rdv: rdv || 0, avis: avis || 0 };
}

const evolution = (a, b) => (b ? ` (${a >= b ? "+" : ""}${Math.round(((a - b) / b) * 100)} %)` : "");

/** E-mail du rapport mensuel d'un site. */
export function emailRapport({ marque, site, nomMois, c, avant, origine }) {
  const contacts = c.appels + c.messages + c.rdv;
  return courriel({
    marque,
    sujet: `Votre site en ${nomMois} : ${c.vues} visites, ${contacts} contacts`,
    etiquette: `Rapport mensuel · ${nomMois}`,
    ton: "info",
    titre: `Votre site en ${nomMois}`,
    intro:
      c.vues === 0
        ? "Votre site n'a pas encore reçu de visites ce mois-ci. Pensez à donner son adresse à vos clients, sur vos devis, vos factures et votre fiche Google."
        : `${c.vues} visites et ${contacts} prises de contact grâce à votre site. Voici le détail.`,
    details: [
      ["Visites", `${c.vues}${evolution(c.vues, avant.vues)}`],
      ["Clics sur votre numéro", String(c.appels)],
      ["Messages reçus", String(c.messages)],
      ["Demandes de rendez-vous", String(c.rdv)],
      ["Avis déposés", String(c.avis)],
    ],
    boutons: [{ texte: "Ouvrir mon espace", url: `${origine}/espace/${site}` }],
    note: "Les visites sont comptées sans cookie ni donnée personnelle. Les robots des moteurs de recherche ne sont pas comptés.",
  });
}

/** Tâche planifiée : rapports du mois écoulé. */
export async function envoyerRapports(env, origine) {
  const marque = env.MARQUE || "Votre site pro";
  const sites = JSON.parse(env.DESTINATAIRES || "{}");
  const periode = bornesMois(-1), precedente = bornesMois(-2);
  const lignes = [];
  for (const [site, email] of Object.entries(sites)) {
    if (site.startsWith("demo-")) continue;
    const c = await chiffres(env, site, periode);
    const avant = await chiffres(env, site, precedente);
    lignes.push([site, `${c.vues} visites · ${c.appels} appels · ${c.messages} messages · ${c.rdv} rendez-vous`]);
    // Envoi direct à l'artisan seulement avec un domaine d'envoi vérifié (sinon Resend refuse).
    if (env.EXPEDITEUR && email && !/example\.|exemple\./.test(email)) {
      await envoyerEmail(env, { a: email, ...emailRapport({ marque, site, nomMois: periode.nom, c, avant, origine }) }).catch(() => {});
    }
  }
  if (lignes.length && env.ALERTE_EMAIL) {
    await envoyerEmail(env, {
      a: env.ALERTE_EMAIL,
      ...courriel({
        marque,
        sujet: `Rapports de ${periode.nom} : ${lignes.length} sites`,
        etiquette: "Rapports mensuels",
        titre: `Les sites clients en ${periode.nom}`,
        intro: env.EXPEDITEUR
          ? "Chaque client a reçu son rapport. Récapitulatif :"
          : "Les clients ne reçoivent pas encore leur rapport (il faut un domaine d'envoi vérifié chez Resend). Récapitulatif :",
        details: lignes,
        boutons: [{ texte: "Voir les rapports", url: `${origine}/admin/rapport` }],
      }),
    }).catch(() => {});
  }
}

/** Page d'administration : aperçu des rapports. */
export async function adminRapport(env, url, marque) {
  if (url.pathname !== "/admin/rapport") return null;
  const courant = url.searchParams.get("mois") === "courant";
  const periode = bornesMois(courant ? 0 : -1), precedente = bornesMois(courant ? -1 : -2);
  const sites = Object.keys(JSON.parse(env.DESTINATAIRES || "{}")).filter((s) => !s.startsWith("demo-"));
  const choisi = url.searchParams.get("site");
  if (choisi && sites.includes(choisi)) {
    const c = await chiffres(env, choisi, periode), avant = await chiffres(env, choisi, precedente);
    return html(emailRapport({ marque, site: choisi, nomMois: periode.nom, c, avant, origine: url.origin }).html);
  }
  const lignes = [];
  for (const s of sites) {
    const c = await chiffres(env, s, periode);
    lignes.push(`<tr><td><strong>${echapper(s)}</strong></td><td>${c.vues}</td><td>${c.appels}</td><td>${c.messages}</td><td>${c.rdv}</td><td>${c.avis}</td>
      <td><a href="/admin/rapport?site=${echapper(s)}${courant ? "&mois=courant" : ""}" target="_blank">Voir l'e-mail ↗</a></td></tr>`);
  }
  return html(
    pageGestion({
      marque, sousTitre: "Administration", titre: `Rapports · ${periode.nom}`, onglets: ongletsAdmin("rapports"),
      contenu: `<p class="doux">Envoyés automatiquement le 1er de chaque mois. ${env.EXPEDITEUR ? "Chaque client reçoit le sien." : "Pour l'instant, toi seul reçois le récapitulatif : les clients recevront le leur quand un domaine d'envoi sera vérifié chez Resend."}
        <a href="/admin/rapport${courant ? "" : "?mois=courant"}">${courant ? "Voir le mois dernier" : "Voir le mois en cours"}</a></p>
        <div class="carte tableau">${
          lignes.length
            ? `<table><tr><th>Site</th><th>Visites</th><th>Appels</th><th>Messages</th><th>Rendez-vous</th><th>Avis</th><th></th></tr>${lignes.join("")}</table>`
            : '<p class="doux">Aucun site client pour l\'instant.</p>'
        }</div>`,
    }),
  );
}

/** Carte « Fréquentation » de l'espace artisan : mois en cours et mois dernier. */
export async function carteFrequentation(env, site) {
  const ce = bornesMois(0), dernier = bornesMois(-1);
  const [a, b] = await Promise.all([chiffres(env, site, ce), chiffres(env, site, dernier)]);
  const { results: jours } = await env.DB.prepare(
    "SELECT jour, vues FROM stats WHERE site = ? AND jour >= date('now', '-29 days') ORDER BY jour",
  ).bind(site).all();
  const parJour = Object.fromEntries(jours.map((j) => [j.jour, j.vues]));
  const serie = Array.from({ length: 30 }, (_, i) => {
    const d = new Date(Date.now() - (29 - i) * 86400000).toISOString().slice(0, 10);
    return [d, parJour[d] || 0];
  });
  const max = Math.max(1, ...serie.map(([, v]) => v));
  const barres = serie
    .map(([d, v]) => `<span title="${d.split("-").reverse().join("/")} : ${v} visite${v > 1 ? "s" : ""}" style="flex:1;background:var(--p);opacity:.85;border-radius:3px 3px 0 0;height:${Math.max(3, Math.round((v / max) * 100))}%"></span>`)
    .join("");
  const ligne = (libelle, x, y) => `<tr><td>${libelle}</td><td><strong>${x}</strong></td><td class="doux">${y}</td></tr>`;
  return `<section class="carte" id="frequentation"><h2>Fréquentation de votre site</h2>
    <div class="grille2"><div><table><tr><th></th><th>${echapper(ce.nom)}</th><th>${echapper(dernier.nom)}</th></tr>
      ${ligne("Visites", a.vues, b.vues)}${ligne("Clics sur votre numéro", a.appels, b.appels)}${ligne("Messages", a.messages, b.messages)}
      ${ligne("Demandes de rendez-vous", a.rdv, b.rdv)}${ligne("Avis déposés", a.avis, b.avis)}</table></div>
      <div><p class="doux" style="margin:0 0 8px">Visites des 30 derniers jours</p>
      <div style="display:flex;align-items:flex-end;gap:3px;height:120px;border-bottom:1px solid var(--l)">${barres}</div>
      <p class="doux">Comptées sans cookie. Un rapport vous est envoyé chaque mois.</p></div></div></section>`;
}
