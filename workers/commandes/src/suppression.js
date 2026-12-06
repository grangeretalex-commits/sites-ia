// Suppression d'un site client, depuis l'administration :
//   GET/POST /admin/supprimer/<site>       page de confirmation (le nom du site doit être retapé)
//   GET  /admin/api/suppressions           sites à supprimer (pour la tâche GitHub « Suppression des sites »)
//   POST /admin/api/suppression/<site>     {"ok": true} une fois le site hors ligne et sa fiche retirée du dépôt
// La tâche GitHub supprime le projet Cloudflare Pages et la fiche ; ensuite, ici, toutes les données du site sont effacées.
import { pageGestion, ongletsAdmin, champ, echapper, html, redirection, envoyerEmail } from "./outils.js";
import { lireReglage, ecrireReglage } from "./dynamique.js";
import { declencher } from "./modifications.js";
import { projetDe } from "./domaines.js";
import { courriel } from "./email.js";

// Tables qui gardent des données d'un site (la dépense IA est gardée pour la comptabilité).
const TABLES = ["annonces", "actualites", "avis", "rendez_vous", "messages", "pieces_jointes", "photos", "agendas", "tarifs", "espaces", "stats", "fermetures", "modifications", "reglages"];

export async function adminSuppression(requete, env, url, marque) {
  if (url.pathname === "/admin/api/suppressions" && requete.method === "GET") {
    const { results } = await env.DB.prepare("SELECT site FROM reglages WHERE cle = 'suppression' AND valeur = 'a_supprimer'").all();
    return Response.json(results.map((r) => ({ site: r.site, projet: projetDe(r.site) })));
  }
  const api = url.pathname.match(/^\/admin\/api\/suppression\/([a-z0-9-]+)$/);
  if (api && requete.method === "POST") {
    const site = api[1];
    const { ok, detail } = await requete.json().catch(() => ({}));
    if (!ok) {
      await ecrireReglage(env, site, "suppression", "erreur");
      await ecrireReglage(env, site, "suppression_detail", String(detail || "").slice(0, 300) || null);
    } else {
      for (const t of TABLES) await env.DB.prepare(`DELETE FROM ${t} WHERE site = ?`).bind(site).run();
      await env.DB.prepare("UPDATE commandes SET statut = 'annulee' WHERE site LIKE ? AND statut NOT IN ('resiliee', 'annulee')").bind(`%${site}%`).run();
    }
    await envoyerEmail(env, {
      a: env.ALERTE_EMAIL,
      ...courriel({
        marque,
        sujet: ok ? `Site supprimé : ${site}` : `Suppression du site ${site} à vérifier`,
        etiquette: "Suppression de site",
        ton: ok ? "succes" : "alerte",
        titre: ok ? `Le site ${site} est supprimé` : `Le site ${site} n'a pas pu être supprimé`,
        intro: ok
          ? "Le site est hors ligne, sa fiche est retirée et ses données (rendez-vous, avis, messages, photos…) sont effacées. Pensez à résilier son abonnement dans Stripe s'il en a un."
          : String(detail || "Voir les journaux de la tâche « Suppression des sites »."),
      }),
    }).catch(() => {});
    return Response.json({ ok: true });
  }

  const page = url.pathname.match(/^\/admin\/supprimer\/([a-z0-9-]+)$/);
  if (!page) return null;
  const site = page[1];
  const connus = JSON.parse(env.DESTINATAIRES || "{}");
  if (!(site in connus)) return new Response("Site inconnu.", { status: 404 });
  if (requete.method === "POST") {
    const f = await requete.formData();
    if (champ(f, "confirmation").trim().toLowerCase() !== site) return redirection(`/admin/supprimer/${site}?erreur=1`);
    await ecrireReglage(env, site, "suppression", "a_supprimer");
    await declencher(env, "supprimer-site");
    return redirection(`/admin/supprimer/${site}`);
  }
  const etat = await lireReglage(env, site, "suppression");
  const detail = await lireReglage(env, site, "suppression_detail");
  const erreur = url.searchParams.get("erreur") ? '<p class="badge ko">Le nom retapé ne correspond pas : rien n\'a été supprimé.</p>' : "";
  const contenu =
    etat === "a_supprimer"
      ? `<section class="carte"><p class="badge att">Suppression en cours</p><p>Le site <strong>${echapper(site)}</strong> sera hors ligne d'ici quelques minutes. Vous recevrez un e-mail quand ce sera fait.</p><p><a href="/admin/espaces">← Retour aux espaces clients</a></p></section>`
      : `<section class="carte"><h2>Supprimer le site ${echapper(site)}</h2>
        ${etat === "erreur" ? `<p class="badge ko">La dernière tentative a échoué${detail ? ` : ${echapper(detail)}` : ""}</p>` : ""}
        <p>Cette action est <strong>définitive</strong> :</p>
        <ul><li>le site <a href="https://${echapper(projetDe(site))}.pages.dev" target="_blank" rel="noopener">${echapper(projetDe(site))}.pages.dev</a> est mis hors ligne et son adresse libérée ;</li>
        <li>sa fiche et ses photos sont retirées du dépôt (elles restent dans l'historique de GitHub) ;</li>
        <li>ses rendez-vous, avis, messages, photos, tarifs, actualités et l'accès à son espace sont effacés (la sauvegarde de la nuit précédente les garde 30 jours) ;</li>
        <li>sa commande passe à « Annulée ». L'abonnement Stripe, s'il existe, est à résilier dans Stripe.</li></ul>
        ${erreur}
        <form method="post" action="/admin/supprimer/${echapper(site)}">
          <label>Pour confirmer, tapez le nom du site : <strong>${echapper(site)}</strong><input name="confirmation" autocomplete="off" required></label>
          <button class="danger">Supprimer définitivement</button> <a class="bouton-lien" href="/admin/espaces">Annuler</a>
        </form></section>`;
  return html(pageGestion({ marque, sousTitre: "Administration", titre: "Supprimer un site", onglets: ongletsAdmin("espaces"), contenu }));
}
