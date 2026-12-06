// Parrainage : chaque client a un code. Le filleul a son premier mois d'abonnement offert
// (période d'essai Stripe de 30 jours) ; le parrain reçoit un mois offert (avoir Stripe)
// quand le filleul paie.
import { echapper, envoyerEmail } from "./outils.js";
import { lireReglage, ecrireReglage } from "./dynamique.js";
import { courriel } from "./email.js";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function nouveauCode() {
  const octets = crypto.getRandomValues(new Uint8Array(6));
  return [...octets].map((o) => ALPHABET[o % ALPHABET.length]).join("");
}

export const codePropre = (c) => String(c || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);

/** Site du parrain pour un code, ou null. */
export async function siteDuCode(env, code) {
  const c = codePropre(code);
  if (!c) return null;
  return env.DB.prepare("SELECT site FROM reglages WHERE cle = 'code_parrain' AND valeur = ?").bind(c).first("site");
}

async function codeDe(env, site) {
  let code = await lireReglage(env, site, "code_parrain");
  if (!code) {
    code = nouveauCode();
    await ecrireReglage(env, site, "code_parrain", code);
  }
  return code;
}

export async function carteParrainage(env, site, origine, marque) {
  const code = await codeDe(env, site);
  const lien = `${origine}/?parrain=${code}`;
  const [filleuls, gagnes] = await Promise.all([
    env.DB.prepare("SELECT COUNT(*) AS n FROM commandes WHERE parrain = ? AND demo = 0").bind(code).first("n"),
    env.DB.prepare("SELECT COUNT(*) AS n FROM commandes WHERE parrain = ? AND parrain_recompense > 0").bind(code).first("n"),
  ]);
  const message = `Je recommande ${marque} pour votre site internet : un site pro en ligne en quelques minutes, sans engagement. Avec mon lien, votre premier mois est offert : ${lien}`;
  return `<section class="carte" id="parrainage"><h2>Parrainez, gagnez des mois offerts</h2>
    <p>Recommandez-nous à un confrère ou un ami commerçant : <strong>son premier mois est offert</strong>, et <strong>vous gagnez un mois offert</strong> dès qu'il commande son site.</p>
    <div class="grille2">
      <div>
        <p class="doux" style="margin:0 0 6px">Votre code</p>
        <div class="secret" style="font-size:1.4rem;font-weight:800;letter-spacing:.12em">${echapper(code)}</div>
        <p class="doux" style="margin:14px 0 6px">Votre lien à partager</p>
        <input readonly value="${echapper(lien)}" onclick="this.select()">
        <div class="actions" style="margin-top:12px">
          <button type="button" class="secondaire" data-copier="${echapper(lien)}">Copier le lien</button>
          <a class="bouton-lien" href="sms:?&body=${encodeURIComponent(message)}">Par SMS</a>
          <a class="bouton-lien" href="https://wa.me/?text=${encodeURIComponent(message)}" target="_blank" rel="noopener">WhatsApp</a>
          <a class="bouton-lien" href="mailto:?subject=${encodeURIComponent("Un site pro en quelques minutes")}&body=${encodeURIComponent(message)}">E-mail</a>
        </div>
      </div>
      <div class="kpis" style="margin:0;align-content:start">
        <div class="kpi"><b>${filleuls || 0}</b><span>filleul${filleuls > 1 ? "s" : ""}</span></div>
        <div class="kpi"><b>${gagnes || 0}</b><span>mois offert${gagnes > 1 ? "s" : ""} gagné${gagnes > 1 ? "s" : ""}</span></div>
      </div>
    </div>
    <script>document.querySelectorAll("#parrainage [data-copier]").forEach((b) => b.onclick = async () => { await navigator.clipboard.writeText(b.dataset.copier); b.textContent = "Copié ✓"; });</script>
  </section>`;
}

/**
 * Paiement du filleul reçu : un mois offert au parrain, sous forme d'avoir sur son compte Stripe
 * (déduit automatiquement de sa prochaine facture). Sans compte Stripe, Alex est prévenu.
 */
export async function recompenserParrain(env, idFilleul, stripe, mensuels) {
  const f = await env.DB.prepare("SELECT id, nom_entreprise, parrain, parrain_recompense FROM commandes WHERE id = ?").bind(idFilleul).first();
  if (!f?.parrain || f.parrain_recompense) return;
  const site = await siteDuCode(env, f.parrain);
  const parrain = site
    ? await env.DB.prepare(
        "SELECT id, nom_entreprise, formule, stripe_client FROM commandes WHERE demo = 0 AND site LIKE ? AND stripe_client IS NOT NULL ORDER BY id DESC LIMIT 1",
      ).bind(`%${site}%`).first()
    : null;
  let fait = false;
  if (parrain?.stripe_client && mensuels[parrain.formule]) {
    try {
      await stripe(env, `customers/${parrain.stripe_client}/balance_transactions`, {
        amount: String(-mensuels[parrain.formule]),
        currency: "eur",
        description: `Parrainage : 1 mois offert (${f.nom_entreprise})`,
      });
      fait = true;
    } catch (e) {
      console.error("parrainage", e);
    }
  }
  await env.DB.prepare("UPDATE commandes SET parrain_recompense = ? WHERE id = ?").bind(fait ? 1 : 2, f.id).run();
  await envoyerEmail(env, {
    a: env.ALERTE_EMAIL,
    ...courriel({
      marque: env.MARQUE || "Votre site pro",
      sujet: fait ? `Parrainage : 1 mois offert à ${parrain.nom_entreprise}` : `Parrainage à traiter à la main (commande n°${f.id})`,
      etiquette: "Parrainage",
      ton: fait ? "succes" : "attente",
      titre: fait ? `${parrain.nom_entreprise} gagne un mois offert` : "Un mois offert à accorder",
      intro: fait
        ? `${f.nom_entreprise} a payé sa commande avec le code ${f.parrain}. L'avoir est enregistré sur le compte Stripe du parrain : il sera déduit de sa prochaine facture.`
        : `${f.nom_entreprise} a payé avec le code ${f.parrain} (site ${site || "inconnu"}), mais le parrain n'a pas d'abonnement Stripe actif. Accorde-lui le mois offert à la main.`,
    }),
  }).catch(() => {});
}
