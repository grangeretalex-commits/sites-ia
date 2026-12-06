// Revendeurs (agences, comptables, consultants, réseaux d'artisans) : ils recommandent nos sites
// à leurs clients avec leur lien partenaire et touchent une commission.
//
//   POST /partenaires/candidature   formulaire de la page « Revendeurs » du site commercial
//   GET  /admin/partenaires         candidatures, validation, liens et commissions
//   POST /admin/partenaires/<id>/(valider|refuser)
import { pageGestion, ongletsAdmin, champ, echapper, html, redirection, envoyerEmail, compter, ipDe, page } from "./outils.js";
import { courriel } from "./email.js";
import { nouveauCode, codePropre } from "./parrainage.js";

// Commission proposée (à ajuster librement) : part des frais de création, part de l'abonnement pendant N mois.
export const COMMISSION = { creation: 0.2, mensuel: 0.1, mois: 12 };

/** Partenaire actif pour un code, ou null. */
export async function partenaireDuCode(env, code) {
  const c = codePropre(code);
  if (!c) return null;
  return env.DB.prepare("SELECT id, code, societe FROM partenaires WHERE code = ? AND statut = 'actif'").bind(c).first();
}

/** Commission due pour une commande payée (en centimes), selon les mois d'abonnement écoulés. */
export function commission(tarif, moisPayes) {
  if (!tarif) return 0;
  return Math.round(tarif.creation * COMMISSION.creation + tarif.mensuel * COMMISSION.mensuel * Math.min(moisPayes, COMMISSION.mois));
}

export async function candidature(requete, env, marque) {
  const retour = requete.headers.get("Referer") || "";
  const f = await requete.formData();
  const vers = (ok) => {
    try {
      const u = new URL(retour);
      u.searchParams.set("candidature", ok ? "1" : "0");
      u.hash = "candidature";
      return redirection(u.toString());
    } catch {
      return html(page(marque, ok ? "Candidature reçue" : "Candidature incomplète", ok ? "<p>Merci ! Nous vous répondons sous 48 h.</p>" : "<p>Merci de compléter le nom, la société, l'e-mail et le téléphone.</p>"));
    }
  };
  if (champ(f, "site_web")) return vers(true);
  if ((await compter(env, `partenaire:${ipDe(requete)}`, 24 * 60)) > 5) return vers(false);
  const d = {
    nom: champ(f, "nom").slice(0, 100), societe: champ(f, "societe").slice(0, 120), email: champ(f, "email").slice(0, 200),
    telephone: champ(f, "telephone").slice(0, 30), activite: champ(f, "activite").slice(0, 120), message: champ(f, "message").slice(0, 1500),
  };
  if (!d.nom || !d.societe || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email) || !d.telephone) return vers(false);
  await env.DB.prepare("INSERT INTO partenaires (nom, societe, email, telephone, activite, message) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(d.nom, d.societe, d.email, d.telephone, d.activite, d.message).run();
  await envoyerEmail(env, {
    a: env.ALERTE_EMAIL,
    repondreA: d.email,
    ...courriel({
      marque,
      sujet: `Candidature revendeur : ${d.societe}`,
      etiquette: "Nouveau revendeur",
      ton: "info",
      titre: `${d.societe} veut revendre nos sites`,
      details: [["Contact", d.nom], ["Activité", d.activite], ["E-mail", d.email], ["Téléphone", d.telephone]],
      citation: d.message,
      boutons: [{ texte: "Valider ou refuser", url: `${new URL(requete.url).origin}/admin/partenaires` }],
      repondre: d.nom,
    }),
  }).catch(() => {});
  return vers(true);
}

export async function adminPartenaires(requete, env, url, marque, tarifs) {
  const action = url.pathname.match(/^\/admin\/partenaires\/(\d+)\/(valider|refuser)$/);
  if (action && requete.method === "POST") {
    const [, id, quoi] = action;
    if (quoi === "valider") {
      const p = await env.DB.prepare("SELECT code FROM partenaires WHERE id = ?").bind(Number(id)).first();
      await env.DB.prepare("UPDATE partenaires SET statut = 'actif', code = ? WHERE id = ?").bind(p?.code || `P${nouveauCode()}`, Number(id)).run();
    } else {
      await env.DB.prepare("UPDATE partenaires SET statut = 'refuse' WHERE id = ?").bind(Number(id)).run();
    }
    return redirection("/admin/partenaires");
  }
  if (url.pathname !== "/admin/partenaires" || requete.method !== "GET") return null;

  const { results: partenaires } = await env.DB.prepare("SELECT * FROM partenaires ORDER BY statut = 'en_attente' DESC, id DESC").all();
  const { results: ventes } = await env.DB.prepare(
    "SELECT partenaire, formule, statut, recue_le FROM commandes WHERE partenaire IS NOT NULL AND demo = 0",
  ).all();
  const maintenant = Date.now();
  const lignes = partenaires.map((p) => {
    const siennes = ventes.filter((v) => v.partenaire === p.code);
    const payees = siennes.filter((v) => ["payee", "resiliee"].includes(v.statut));
    const du = payees.reduce((s, v) => s + commission(tarifs[v.formule], Math.max(1, Math.ceil((maintenant - Date.parse(v.recue_le + "Z")) / (30 * 864e5)))), 0);
    const lien = p.code ? `${url.origin}/?partenaire=${p.code}` : "";
    return `<tr${p.statut === "en_attente" ? ' class="neuf"' : ""}>
      <td><strong>${echapper(p.societe)}</strong><br>${echapper(p.nom)}<br><span class="doux">${echapper(p.activite || "")}</span></td>
      <td><a href="mailto:${echapper(p.email)}">${echapper(p.email)}</a><br><a href="tel:${echapper(p.telephone)}">${echapper(p.telephone)}</a>
        ${p.message ? `<details><summary class="doux">Message</summary><p style="white-space:pre-wrap">${echapper(p.message)}</p></details>` : ""}</td>
      <td>${p.statut === "actif" ? `<span class="badge ok">Actif</span><br><code>${echapper(p.code)}</code><br><button type="button" class="petit secondaire" data-copier="${echapper(lien)}">Copier son lien</button>`
        : p.statut === "refuse" ? '<span class="badge">Refusé</span>'
        : `<div class="actions"><form class="enligne" method="post" action="/admin/partenaires/${p.id}/valider"><button class="petit">Valider</button></form>
           <form class="enligne" method="post" action="/admin/partenaires/${p.id}/refuser"><button class="petit danger">Refuser</button></form></div>`}</td>
      <td>${siennes.length} commande${siennes.length > 1 ? "s" : ""}<br>${payees.length} payée${payees.length > 1 ? "s" : ""}</td>
      <td><strong>${(du / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR" })}</strong><br><span class="doux">cumul estimé</span></td></tr>`;
  }).join("");
  return html(pageGestion({
    marque, sousTitre: "Administration", titre: "Revendeurs", onglets: ongletsAdmin("partenaires"),
    contenu: `<p class="doux">Commission proposée : ${COMMISSION.creation * 100} % des frais de création, puis ${COMMISSION.mensuel * 100} % de l'abonnement pendant ${COMMISSION.mois} mois, pour chaque client payant venu par le lien du revendeur. Le cumul est une estimation à vérifier dans Stripe avant de payer la commission.</p>
      <div class="carte tableau">${partenaires.length
        ? `<table><tr><th>Revendeur</th><th>Contact</th><th>Statut et lien</th><th>Ventes</th><th>Commission</th></tr>${lignes}</table>`
        : `<p class="doux">Aucune candidature pour l'instant. La page « Revendeurs » du site commercial les recueille.</p>`}</div>
      <script>document.querySelectorAll("[data-copier]").forEach((b) => b.onclick = async () => { await navigator.clipboard.writeText(b.dataset.copier); b.textContent = "Copié ✓"; });</script>`,
  }));
}
