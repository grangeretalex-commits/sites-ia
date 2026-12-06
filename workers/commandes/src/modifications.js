// Modifications du site par simple demande écrite :
// l'artisan écrit ce qu'il veut changer -> Claude prépare une version (workflow GitHub « Modifications des sites »)
// -> aperçu en ligne -> l'artisan publie ou annule. Quota mensuel selon la formule.
import { champ, echapper, redirection, envoyerEmail } from "./outils.js";
import { courriel } from "./email.js";

export const QUOTAS = { essentiel: 5, pro: 20, premium: 60 };
const QUOTA_DEFAUT = 10;
const LIBELLES = {
  en_attente: ["att", "En préparation…"],
  prete: ["info", "Aperçu prêt"],
  a_publier: ["att", "Publication en cours…"],
  publiee: ["ok", "Publiée"],
  annulee: ["", "Annulée"],
  refusee: ["ko", "Non réalisable"],
  echec: ["ko", "Échec"],
};

// Lance un workflow GitHub (repository_dispatch). Sans jeton, le passage horaire du workflow prend le relais.
export async function declencher(env, type, client_payload) {
  if (!env.GITHUB_DECLENCHEUR) return;
  await fetch(`https://api.github.com/repos/${env.GITHUB_DEPOT || "grangeretalex-commits/sites-ia"}/dispatches`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.GITHUB_DECLENCHEUR}`, Accept: "application/vnd.github+json", "User-Agent": "service-commandes" },
    body: JSON.stringify({ event_type: type, ...(client_payload && { client_payload }) }),
  }).catch((e) => console.error(e));
}

async function quota(env, site) {
  const c = await env.DB.prepare("SELECT formule FROM commandes WHERE site LIKE ? ORDER BY id DESC LIMIT 1").bind(`%${site}%`).first();
  const limite = QUOTAS[c?.formule] ?? QUOTA_DEFAUT;
  const utilise = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM modifications WHERE site = ? AND statut NOT IN ('refusee', 'echec') AND cree_le >= date('now', 'start of month')",
  )
    .bind(site)
    .first("n");
  return { limite, utilise, reste: Math.max(0, limite - utilise) };
}

/** Actions POST de l'espace artisan (/espace/<site>/modifications…). Renvoie null si le chemin ne correspond pas. */
export async function actionModification(env, site, reste, f) {
  const retour = redirection(`/espace/${site}#modifier`);
  if (reste === "/modifications") {
    const demande = champ(f, "demande").slice(0, 1500);
    const enCours = await env.DB.prepare("SELECT COUNT(*) AS n FROM modifications WHERE site = ? AND statut IN ('en_attente', 'a_publier')").bind(site).first("n");
    if (demande.length >= 5 && enCours < 3 && (await quota(env, site)).reste > 0) {
      await env.DB.prepare("INSERT INTO modifications (site, demande) VALUES (?, ?)").bind(site, demande).run();
      await declencher(env, "modification-site");
    }
    return retour;
  }
  const m = reste.match(/^\/modifications\/(\d+)\/(publier|annuler)$/);
  if (!m) return null;
  const [de, vers] = m[2] === "publier" ? ["prete", "a_publier"] : ["prete", "annulee"];
  const r = await env.DB.prepare("UPDATE modifications SET statut = ? WHERE id = ? AND site = ? AND statut = ?").bind(vers, Number(m[1]), site, de).run();
  if (vers === "a_publier" && r.meta.changes) {
    // Chaque aperçu part de la fiche du moment : publier l'un rend les autres obsolètes
    // (sinon un aperçu plus ancien, publié ensuite, effacerait les changements du premier).
    await env.DB.prepare(
      "UPDATE modifications SET statut = 'annulee', explication = 'Remplacée par une modification publiée ensuite : refaites la demande si besoin.' WHERE site = ? AND statut = 'prete' AND id <> ?",
    )
      .bind(site, Number(m[1]))
      .run();
    await declencher(env, "publier-modification");
  }
  return retour;
}

/** API de la tâche GitHub (authentifiée comme l'administration). Renvoie null si le chemin ne correspond pas. */
export async function apiModifications(requete, env, url) {
  if (url.pathname === "/admin/api/modifications" && requete.method === "GET") {
    const statut = url.searchParams.get("statut") === "a_publier" ? "a_publier" : "en_attente";
    const { results } = await env.DB.prepare("SELECT id, site, demande, proposition FROM modifications WHERE statut = ? ORDER BY id LIMIT 10").bind(statut).all();
    return Response.json(results);
  }
  const m = url.pathname.match(/^\/admin\/api\/modification\/(\d+)$/);
  if (m && requete.method === "POST") {
    const { statut, explication, apercu, proposition } = await requete.json();
    if (!["prete", "publiee", "refusee", "echec"].includes(statut)) return new Response("Statut inconnu.", { status: 400 });
    await env.DB.prepare(
      "UPDATE modifications SET statut = ?, explication = COALESCE(?, explication), apercu = COALESCE(?, apercu), proposition = COALESCE(?, proposition), traite_le = datetime('now') WHERE id = ?",
    )
      .bind(statut, explication ?? null, apercu ?? null, proposition ? JSON.stringify(proposition) : null, Number(m[1]))
      .run();
    if (statut === "echec") {
      const d = await env.DB.prepare("SELECT site, demande FROM modifications WHERE id = ?").bind(Number(m[1])).first();
      await envoyerEmail(env, {
        a: env.ALERTE_EMAIL,
        ...courriel({
          marque: env.MARQUE || "Votre site pro",
          sujet: `Modification n°${m[1]} à reprendre (${d?.site})`,
          etiquette: "Modification en échec",
          ton: "alerte",
          titre: "Une modification demandée par un client a échoué",
          details: [["Site", d?.site || ""]],
          citation: d?.demande || "",
          boutons: [{ texte: "Ouvrir les journaux", url: `https://github.com/${env.GITHUB_DEPOT || "grangeretalex-commits/sites-ia"}/actions` }],
        }),
      }).catch(() => {});
    }
    return Response.json({ ok: true });
  }
  return null;
}

/** Carte « Modifier mon site » de l'espace artisan. */
export async function carteModifications(env, site) {
  const [{ results }, q] = await Promise.all([
    env.DB.prepare("SELECT id, demande, statut, explication, apercu, cree_le FROM modifications WHERE site = ? ORDER BY id DESC LIMIT 10").bind(site).all(),
    quota(env, site),
  ]);
  const enCours = results.some((x) => x.statut === "en_attente" || x.statut === "a_publier");
  const lignes = results
    .map((x) => {
      const [ton, libelle] = LIBELLES[x.statut] || ["", x.statut];
      const actions =
        x.statut === "prete"
          ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
              ${x.apercu ? `<a class="bouton-lien" href="${echapper(x.apercu)}" target="_blank" rel="noopener">Voir l'aperçu ↗</a>` : ""}
              <form method="post" action="/espace/${site}/modifications/${x.id}/publier"><button>Publier sur mon site</button></form>
              <form method="post" action="/espace/${site}/modifications/${x.id}/annuler"><button class="secondaire">Annuler</button></form></div>`
          : "";
      return `<li style="padding:14px 0;border-top:1px solid #e3e8ee;list-style:none">
        <span class="badge ${ton}">${libelle}</span> <small class="doux">${echapper(x.cree_le.slice(0, 16).replace("T", " "))}</small>
        <div style="margin-top:6px;white-space:pre-wrap">« ${echapper(x.demande)} »</div>
        ${x.explication ? `<div class="doux" style="margin-top:6px">${echapper(x.explication)}</div>` : ""}${actions}</li>`;
    })
    .join("");
  return `<section class="carte" id="modifier"><h2>Modifier mon site</h2>
    <p class="doux">Écrivez simplement ce que vous voulez changer. Votre site est préparé en quelques minutes : vous voyez un aperçu, puis vous décidez de le publier ou non.</p>
    <form method="post" action="/espace/${site}/modifications">
      <label>Votre demande <small>Ex. : « Ajoute que nous posons aussi des pompes à chaleur » · « Le samedi nous sommes ouverts de 9 h à 12 h » · « Mets le site en vert »</small>
      <textarea name="demande" rows="3" maxlength="1500" minlength="5" required ${q.reste ? "" : "disabled"}></textarea></label>
      <button ${q.reste ? "" : "disabled"}>Préparer la modification</button>
      <span class="doux" style="margin-left:10px">${q.reste} demande${q.reste > 1 ? "s" : ""} restante${q.reste > 1 ? "s" : ""} ce mois-ci (sur ${q.limite})</span>
    </form>
    ${lignes ? `<ul style="padding:0;margin:18px 0 0">${lignes}</ul>` : ""}
    ${enCours ? `<script>setTimeout(() => location.reload(), 20000)</script>` : ""}
    <p class="doux" style="margin-top:14px">Les changements de téléphone, d'adresse ou de photos se font sur simple message à notre équipe.</p></section>`;
}
