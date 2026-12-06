// Ce que comprend chaque formule : les fonctions non comprises sont remplacées, dans l'espace de l'artisan,
// par une carte qui explique la formule nécessaire et permet de la demander.
import { echapper } from "./outils.js";
import fiches from "./fiches.json" with { type: "json" };

export const NOMS = { essentiel: "Essentiel", pro: "Pro", premium: "Premium", boutique: "Boutique" };
const PRO = ["photos", "actualites", "tarifs", "devis_photos", "assistant"];
const DROITS = {
  essentiel: new Set(),
  pro: new Set(PRO),
  premium: new Set([...PRO, "domaine", "pages_services", "animation_3d"]),
  // Boutique en ligne : tout le Pro, le domaine, et la vente (catalogue, panier, paiement).
  boutique: new Set([...PRO, "domaine", "boutique"]),
};

/** Vrai si la formule comprend la fonction (formule inconnue : tout est compris). */
export const permis = (formule, droit) => (DROITS[formule] ?? DROITS.premium).has(droit);
/** Formule la moins chère qui comprend la fonction. */
export const formuleMinimale = (droit) => (DROITS.pro.has(droit) ? "pro" : droit === "boutique" ? "boutique" : "premium");

/** Formule du site d'après sa dernière commande. Les sites de démonstration sans commande ont tout
 *  (une démo de boutique, marquée dans sa fiche, a la formule Boutique). */
export async function formuleDuSite(env, site) {
  const c = await env.DB.prepare("SELECT formule FROM commandes WHERE site LIKE ? ORDER BY id DESC LIMIT 1").bind(`%${site}%`).first();
  if (c && DROITS[c.formule]) return c.formule;
  return fiches[site]?.formule === "boutique" ? "boutique" : "premium";
}

/** Carte affichée à la place d'une fonction non comprise dans la formule. */
export function carteVerrouillee({ id, titre, droit, texte, site, demandee }) {
  const voulue = formuleMinimale(droit);
  return `<section class="carte verrou" id="${id}"><h2>${echapper(titre)} <span class="badge">Formule ${NOMS[voulue]}</span></h2>
    <p>${texte}</p>
    ${demandee === voulue
      ? `<p class="badge ok">Demande envoyée : nous vous recontactons pour passer à la formule ${NOMS[voulue]}.</p>`
      : `<form method="post" action="/espace/${site}/formule" class="actions"><input type="hidden" name="voulue" value="${voulue}"><button>Passer à la formule ${NOMS[voulue]}</button></form>`}
  </section>`;
}
