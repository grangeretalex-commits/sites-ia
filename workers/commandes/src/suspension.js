// Mise hors ligne d'un site (abonnement résilié, ou à la main depuis l'administration) et remise en ligne.
//   POST /admin/espaces/<site>/suspension     action=suspendre | reactiver
//   GET  /admin/api/suspendus                 sites hors ligne (lu par scripts/deployer.mjs à chaque mise en ligne)
// Le site n'est pas supprimé : ses données restent, et sa page est remplacée par « momentanément indisponible »
// jusqu'à la remise en ligne. La mise en ligne passe par le workflow « Mise en ligne des sites ».
import { champ, redirection } from "./outils.js";
import { lireReglage, ecrireReglage } from "./dynamique.js";
import { declencher } from "./modifications.js";
import { projetDe } from "./domaines.js";

const sitesConnus = (env) => JSON.parse(env.DESTINATAIRES || "{}");

export const estSuspendu = async (env, site) => !!(await lireReglage(env, site, "suspendu"));

/** Met le site hors ligne (raison : « resiliation » ou « manuel ») et lance son redéploiement. */
export async function suspendre(env, site, raison) {
  await ecrireReglage(env, site, "suspendu", raison);
  await declencher(env, "suspension-site", { site });
}

export async function reactiver(env, site) {
  await ecrireReglage(env, site, "suspendu", null);
  await declencher(env, "suspension-site", { site });
}

/** Retrouve le site (slug) d'une commande à partir de son adresse enregistrée. */
export function siteDeCommande(env, adresse) {
  if (!adresse) return null;
  const sites = Object.keys(sitesConnus(env));
  return sites.find((s) => adresse.includes(`//${projetDe(s)}.`)) || sites.find((s) => adresse.includes(s)) || null;
}

export async function adminSuspension(requete, env, url) {
  if (url.pathname === "/admin/api/suspendus" && requete.method === "GET") {
    const { results } = await env.DB.prepare("SELECT site, valeur FROM reglages WHERE cle = 'suspendu'").all();
    return Response.json(results.map((r) => ({ site: r.site, raison: r.valeur })));
  }
  const m = url.pathname.match(/^\/admin\/espaces\/([a-z0-9-]+)\/suspension$/);
  if (!m || requete.method !== "POST") return null;
  const site = m[1];
  if (!(site in sitesConnus(env))) return new Response("Site inconnu.", { status: 404 });
  const action = champ(await requete.formData(), "action");
  if (action === "suspendre") await suspendre(env, site, "manuel");
  else if (action === "reactiver") await reactiver(env, site);
  return redirection(`/admin/espaces?suspension=${action === "reactiver" ? "reactive" : "suspendu"}`);
}
