// Nom de domaine du client (ex. www.plomberie-dupont.fr) branché sur son site.
// L'artisan l'indique dans son espace ; la tâche GitHub « Domaines des sites » l'ajoute au projet
// Cloudflare Pages, reconstruit le site avec la bonne adresse, puis suit la validation.
// L'achat d'un domaine reste à la charge du client (ou d'Alex) : rien n'est acheté ici.
//
//   Espace : POST /espace/<site>/domaine (champ domaine), POST /espace/<site>/domaine/retirer
//   Tâche  : GET /admin/api/domaines, POST /admin/api/domaine/<site> {etat, detail}
import { echapper, champ, redirection, envoyerEmail } from "./outils.js";
import { lireReglage, ecrireReglage } from "./dynamique.js";
import { declencher } from "./modifications.js";
import { courriel } from "./email.js";
import fiches from "./fiches.json" with { type: "json" };

export const ETATS = {
  a_brancher: "Branchement en cours",
  en_attente_dns: "En attente de votre réglage",
  actif: "Actif",
  a_retirer: "Retrait en cours",
  erreur: "Problème",
};

/** Nom de domaine valide (minuscules, sans http ni chemin), ou null. */
export function domaineValide(texte) {
  const d = String(texte || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/\.$/, "");
  if (d.length > 253 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(d)) return null;
  if (/\.(pages\.dev|workers\.dev)$/.test(d)) return null;
  return d;
}

export const projetDe = (site) => fiches[site]?.projet || `site-${site}`.slice(0, 58);

export async function actionDomaine(env, site, reste, f) {
  if (reste === "/domaine") {
    const d = domaineValide(champ(f, "domaine"));
    if (!d) return redirection(`/espace/${site}?domaine=invalide#domaine`);
    await ecrireReglage(env, site, "domaine", d);
    await ecrireReglage(env, site, "domaine_etat", "a_brancher");
    await ecrireReglage(env, site, "domaine_detail", null);
    await declencher(env, "brancher-domaine");
    return redirection(`/espace/${site}#domaine`);
  }
  if (reste === "/domaine/retirer") {
    if (await lireReglage(env, site, "domaine")) {
      await ecrireReglage(env, site, "domaine_etat", "a_retirer");
      await declencher(env, "brancher-domaine");
    }
    return redirection(`/espace/${site}#domaine`);
  }
  return null;
}

export async function carteDomaine(env, site, url) {
  const [domaine, etat, detail] = await Promise.all([
    lireReglage(env, site, "domaine"), lireReglage(env, site, "domaine_etat"), lireReglage(env, site, "domaine_detail"),
  ]);
  const cible = `${projetDe(site)}.pages.dev`;
  const erreur = url.searchParams.get("domaine") === "invalide" ? '<p class="badge ko">Ce nom de domaine n\'est pas valide. Exemple : www.mon-entreprise.fr</p>' : "";
  if (!domaine) {
    return `<section class="carte" id="domaine"><h2>Votre nom de domaine</h2>
      <p>Votre site est en ligne à l'adresse <a href="https://${cible}" target="_blank" rel="noopener">${cible}</a>. Vous avez votre propre nom de domaine (ex. www.mon-entreprise.fr) ? Branchez-le ici.</p>
      ${erreur}
      <form method="post" action="/espace/${site}/domaine">
        <label>Nom de domaine <small>Avec « www. » devant : c'est la forme que tous les hébergeurs de noms de domaine acceptent.</small>
        <input name="domaine" required maxlength="253" placeholder="www.mon-entreprise.fr"></label>
        <button>Brancher mon domaine</button>
      </form>
      <p class="doux">Pas encore de nom de domaine ? Nous pouvons l'acheter à votre nom : demandez-le-nous.</p></section>`;
  }
  const ton = { actif: "ok", erreur: "ko", en_attente_dns: "att", a_brancher: "info", a_retirer: "info" }[etat] || "";
  const hote = domaine.split(".").length > 2 ? domaine.split(".")[0] : "@";
  const instructions = etat === "actif" ? `<p>Votre site répond à l'adresse <a href="https://${echapper(domaine)}" target="_blank" rel="noopener">https://${echapper(domaine)}</a>, avec un cadenas de sécurité (HTTPS).</p>`
    : `<p>Chez l'entreprise où vous avez acheté votre nom de domaine (OVH, Gandi, IONOS, Google…), dans la « zone DNS », ajoutez cet enregistrement :</p>
       <div class="secret" style="font-family:ui-monospace,monospace;font-size:.95rem">Type : <strong>CNAME</strong><br>Nom (ou sous-domaine) : <strong>${echapper(hote)}</strong><br>Cible (ou valeur) : <strong>${echapper(cible)}</strong></div>
       <p class="doux">La validation prend de quelques minutes à quelques heures. L'état ci-dessus se met à jour automatiquement : vous n'avez rien d'autre à faire.${hote === "@" ? " Un domaine sans « www » ne peut pas toujours recevoir un CNAME : en cas de doute, utilisez la version avec « www. »." : ""}</p>`;
  return `<section class="carte" id="domaine"><h2>Votre nom de domaine</h2>
    <p><strong>${echapper(domaine)}</strong> <span class="badge ${ton}">${ETATS[etat] || echapper(etat || "")}</span></p>
    ${detail && etat !== "actif" ? `<p class="doux">${echapper(detail)}</p>` : ""}
    ${instructions}
    ${etat === "a_retirer" ? "" : `<form method="post" action="/espace/${site}/domaine/retirer" onsubmit="return confirm('Débrancher ce nom de domaine ? Votre site restera en ligne à son adresse ${cible}.')"><button class="secondaire">Débrancher ce domaine</button></form>`}</section>`;
}

export async function apiDomaines(requete, env, url, marque) {
  if (url.pathname === "/admin/api/domaines" && requete.method === "GET") {
    const { results } = await env.DB.prepare(
      `SELECT d.site, d.valeur AS domaine, e.valeur AS etat FROM reglages d JOIN reglages e ON e.site = d.site AND e.cle = 'domaine_etat'
       WHERE d.cle = 'domaine' AND e.valeur IN ('a_brancher', 'en_attente_dns', 'a_retirer')`,
    ).all();
    return Response.json(results.map((r) => ({ ...r, projet: projetDe(r.site) })));
  }
  const m = url.pathname.match(/^\/admin\/api\/domaine\/([a-z0-9-]+)$/);
  if (m && requete.method === "POST") {
    const site = m[1];
    const { etat, detail } = await requete.json();
    if (etat === "retire") {
      for (const cle of ["domaine", "domaine_etat", "domaine_detail"]) await ecrireReglage(env, site, cle, null);
      return Response.json({ ok: true });
    }
    if (!(etat in ETATS)) return Response.json({ ok: false }, { status: 400 });
    const avant = await lireReglage(env, site, "domaine_etat");
    await ecrireReglage(env, site, "domaine_etat", etat);
    await ecrireReglage(env, site, "domaine_detail", detail ? String(detail).slice(0, 300) : null);
    if (etat !== avant && (etat === "actif" || etat === "erreur")) {
      const domaine = await lireReglage(env, site, "domaine");
      await envoyerEmail(env, {
        a: env.ALERTE_EMAIL,
        ...courriel({
          marque,
          sujet: etat === "actif" ? `Domaine actif : ${domaine}` : `Domaine à vérifier : ${domaine}`,
          etiquette: "Nom de domaine",
          ton: etat === "actif" ? "succes" : "alerte",
          titre: etat === "actif" ? `${domaine} est branché sur le site ${site}` : `Le domaine ${domaine} n'a pas pu être branché`,
          intro: etat === "actif" ? "Le site répond maintenant à cette adresse, en HTTPS." : String(detail || "Voir les journaux de la tâche « Domaines des sites »."),
          boutons: [{ texte: etat === "actif" ? "Ouvrir le site" : "Espace du client", url: etat === "actif" ? `https://${domaine}` : `${url.origin}/espace/${site}#domaine` }],
        }),
      }).catch(() => {});
    }
    return Response.json({ ok: true });
  }
  return null;
}
