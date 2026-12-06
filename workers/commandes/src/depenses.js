// Suivi de la dépense IA : coût estimé de chaque appel à l'API Claude, et page /admin/ia.
import { pageGestion, ongletsAdmin, champ, echapper, html, redirection } from "./outils.js";

// Prix publics en dollars par million de jetons (entrée, sortie). À mettre à jour si les prix changent.
export const PRIX_IA = {
  "claude-opus-5-5": [4, 20],
  "claude-haiku-5-5": [0.1, 0.5],
  "claude-sonnet-5-5": [2, 10],
};
// Crédit acheté (réglage global de l'administration).
const lireCredit = (env) => env.DB.prepare("SELECT valeur FROM reglages WHERE site = '_admin' AND cle = 'credit_ia'").first("valeur");
const ecrireCredit = (env, valeur) =>
  env.DB.prepare("INSERT INTO reglages (site, cle, valeur) VALUES ('_admin', 'credit_ia', ?) ON CONFLICT (site, cle) DO UPDATE SET valeur = excluded.valeur, modifie_le = datetime('now')").bind(valeur).run();

export const SOURCES = { generation: "Création de sites", modification: "Modifications demandées", assistant: "Assistant des sites" };

/** Coût en millionièmes de dollar (les jetons lus ou écrits en cache sont comptés au prix d'entrée : estimation haute). */
export function coutIA(modele, usage = {}) {
  const [e, s] = PRIX_IA[modele] ?? PRIX_IA["claude-opus-5-5"];
  const entree = (usage.input_tokens || 0) + (usage.cache_read_input_tokens || 0) + (usage.cache_creation_input_tokens || 0);
  return Math.round(entree * e + (usage.output_tokens || 0) * s);
}

export async function noterDepense(env, { source, site, modele, usage }) {
  if (!SOURCES[source] || !usage) return;
  const entree = (usage.input_tokens || 0) + (usage.cache_read_input_tokens || 0) + (usage.cache_creation_input_tokens || 0);
  await env.DB.prepare("INSERT INTO depenses_ia (source, site, modele, entree, sortie, cout) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(source, site || null, String(modele).slice(0, 60), entree, usage.output_tokens || 0, coutIA(modele, usage))
    .run();
}

const dollars = (micro) => `${(micro / 1e6).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;

/** POST /admin/api/depense-ia (tâches GitHub) et page /admin/ia. Renvoie null si le chemin ne correspond pas. */
export async function adminDepenses(requete, env, url, marque) {
  if (url.pathname === "/admin/api/depense-ia" && requete.method === "POST") {
    const d = await requete.json().catch(() => ({}));
    await noterDepense(env, { source: d.source, site: d.site, modele: d.modele, usage: d.usage });
    return new Response(null, { status: 204 });
  }
  if (url.pathname === "/admin/ia" && requete.method === "POST") {
    const f = await requete.formData();
    const brut = String(champ(f, "credit")).replace(",", ".").trim();
    const credit = Number(brut);
    if (brut && credit >= 0 && credit < 100000) await ecrireCredit(env, String(credit));
    return redirection("/admin/ia");
  }
  if (url.pathname !== "/admin/ia" || requete.method !== "GET") return null;

  const [total, mois, parSource, derniers, credit] = await Promise.all([
    env.DB.prepare("SELECT COALESCE(SUM(cout), 0) AS c, COUNT(*) AS n FROM depenses_ia").first(),
    env.DB.prepare("SELECT COALESCE(SUM(cout), 0) AS c, COUNT(*) AS n FROM depenses_ia WHERE quand >= date('now', 'start of month')").first(),
    env.DB.prepare("SELECT source, COUNT(*) AS n, SUM(cout) AS c FROM depenses_ia WHERE quand >= date('now', 'start of month') GROUP BY source ORDER BY c DESC").all(),
    env.DB.prepare("SELECT quand, source, site, modele, entree, sortie, cout FROM depenses_ia ORDER BY id DESC LIMIT 40").all(),
    lireCredit(env),
  ]);
  const creditMicro = credit ? Number(credit) * 1e6 : null;
  const reste = creditMicro === null ? null : creditMicro - total.c;
  const kpi = (valeur, libelle, alerte) => `<div class="kpi${alerte ? " alerte" : ""}"><b>${valeur}</b><span>${libelle}</span></div>`;
  const lignesSources = parSource.results.map((x) => `<tr><td>${SOURCES[x.source] || echapper(x.source)}</td><td>${x.n}</td><td><strong>${dollars(x.c)}</strong></td><td>${dollars(x.c / x.n)}</td></tr>`).join("");
  const lignes = derniers.results.map((x) => `<tr><td class="doux">${echapper(x.quand)}</td><td>${SOURCES[x.source] || echapper(x.source)}</td><td>${echapper(x.site || "")}</td><td class="doux">${echapper(x.modele)}<br>${x.entree.toLocaleString("fr-FR")} + ${x.sortie.toLocaleString("fr-FR")} jetons</td><td>${dollars(x.cout)}</td></tr>`).join("");
  return html(
    pageGestion({ marque, sousTitre: "Administration", titre: "Dépense IA", onglets: ongletsAdmin("ia"),
      contenu: `<p class="doux">Coût estimé de chaque appel à l'IA (création des sites, modifications, assistant des visiteurs), calculé avec les prix publics en dollars. Le montant exact figure dans votre console Anthropic (Billing).</p>
      <div class="kpis">
        ${kpi(dollars(mois.c), `ce mois-ci (${mois.n} appels)`)}
        ${kpi(dollars(total.c), `depuis le début (${total.n} appels)`)}
        ${reste !== null ? kpi(dollars(Math.max(0, reste)), "crédit restant estimé", reste < creditMicro * 0.2) : ""}
      </div>
      <section class="carte"><h2>Ce mois-ci, par usage</h2>
        ${lignesSources ? `<div class="tableau"><table><tr><th>Usage</th><th>Appels</th><th>Total</th><th>Par appel</th></tr>${lignesSources}</table></div>` : "<p>Aucun appel ce mois-ci.</p>"}</section>
      <section class="carte"><h2>Crédit acheté</h2>
        <form method="post" action="/admin/ia" class="actions"><label>Total du crédit acheté depuis le début, en dollars<input name="credit" inputmode="decimal" value="${echapper(credit || "")}" placeholder="Ex. : 50"></label><button>Enregistrer</button></form>
        <p class="doux">Sert seulement à estimer ce qu'il reste. Le suivi a commencé le jour de sa mise en route : les appels plus anciens ne sont pas comptés.</p></section>
      <section class="carte"><h2>Derniers appels</h2>
        ${lignes ? `<div class="tableau"><table><tr><th>Quand (UTC)</th><th>Usage</th><th>Site</th><th>Détail</th><th>Coût</th></tr>${lignes}</table></div>` : "<p>Aucun appel enregistré pour l'instant.</p>"}</section>` }),
  );
}
