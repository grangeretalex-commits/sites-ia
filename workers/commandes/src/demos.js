// Démos personnalisées pour un prospect : nom, métier, ville (+ téléphone) -> site d'aperçu en ligne
// en une minute environ, avec un bandeau « Aperçu créé pour … » et un bouton vers la commande.
//
//   GET  /admin/demos   formulaire + liste des démos
//   POST /admin/demos   crée la démo (commande marquée demo = 1) et lance la génération
import { pageGestion, ongletsAdmin, champ, echapper, html, redirection, compter } from "./outils.js";
import { SUGGESTIONS, METIERS, STYLES } from "./questionnaire.js";
import { declencher } from "./modifications.js";

// Chaque démo coûte une rédaction par l'API Claude : 15 par jour au plus.
const DEMOS_PAR_JOUR = 15;

const sansAccents = (s) => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function servicesProposes(metier) {
  const m = sansAccents(metier);
  const cle = Object.keys(SUGGESTIONS).find((k) => m.includes(k));
  return cle ? SUGGESTIONS[cle] : [];
}

/** Commune officielle (code postal) et communes voisines, depuis geo.api.gouv.fr. */
export async function commune(ville) {
  try {
    const r = await fetch(
      `https://geo.api.gouv.fr/communes?nom=${encodeURIComponent(ville)}&fields=nom,code,codesPostaux,centre&boost=population&limit=1`,
    );
    const [c] = await r.json();
    if (!c) return null;
    let voisines = [];
    if (c.centre) {
      const dep = c.code.startsWith("97") ? c.code.slice(0, 3) : c.code.slice(0, 2);
      const toutes = await (await fetch(`https://geo.api.gouv.fr/departements/${dep}/communes?fields=nom,centre`)).json();
      const [x, y] = c.centre.coordinates;
      const d = (v) => Math.hypot((v.centre.coordinates[0] - x) * Math.cos((y * Math.PI) / 180), v.centre.coordinates[1] - y);
      voisines = toutes.filter((v) => v.centre && v.code !== c.code).sort((a, b) => d(a) - d(b)).slice(0, 7).map((v) => v.nom);
    }
    return { nom: c.nom, code_postal: c.codesPostaux?.[0] || "", voisines };
  } catch {
    return null;
  }
}

/** Questionnaire d'une démo (même format que le questionnaire de commande). */
export function questionnaireDemo({ nom, metier, ville, code_postal, telephone, voisines = [], style, animation }) {
  const services = servicesProposes(metier);
  return {
    formule: "pro",
    demo: { pour: nom },
    entreprise: {
      nom,
      metier,
      ville,
      code_postal,
      adresse: "",
      telephone,
      email: "",
      horaires: [{ jours: "Du lundi au vendredi", heures: "Sur rendez-vous" }],
      zone_intervention: [ville, ...voisines],
    },
    couleurs: { principale: "#1f4e79", accent: "#f2a900" },
    style: Object.hasOwn(STYLES, style) ? style : "auto",
    animation: animation === "3d" ? "3d" : "aucune",
    reponses: {
      services: services.join(", ") || `Les prestations habituelles d'un ${metier}`,
      ce_qui_vous_distingue: "",
      clientele: "Particuliers et professionnels",
      questions_frequentes_des_clients: "",
      marques: "",
      ton_souhaite: "Simple, rassurant, professionnel",
    },
    avis: [],
    commentaire:
      "Démo de prospection : l'entreprise n'a rien rempli. N'écris que des généralités vraies pour ce métier, sans aucun fait inventé (ni années, ni chiffres, ni garanties).",
  };
}

const LIBELLES = { nouvelle: "En préparation", a_verifier: "Échec, à relancer", en_cours: "En ligne" };

export async function adminDemos(requete, env, url, marque) {
  if (url.pathname !== "/admin/demos") return null;

  if (requete.method === "POST") {
    const f = await requete.formData();
    const nom = champ(f, "nom"), metier = champ(f, "metier"), ville = champ(f, "ville");
    const telephone = champ(f, "telephone");
    if (!nom || !metier || !ville || !telephone) return redirection("/admin/demos?erreur=champs");
    if ((await compter(env, "demos:jour", 24 * 60)) > DEMOS_PAR_JOUR) return redirection("/admin/demos?erreur=limite");
    const c = await commune(ville);
    const q = questionnaireDemo({
      nom, metier, telephone,
      ville: c?.nom || ville,
      code_postal: c?.code_postal || "",
      voisines: c?.voisines || [],
      style: champ(f, "style"),
      animation: champ(f, "animation"),
    });
    await env.DB.prepare(
      "INSERT INTO commandes (formule, nom_entreprise, email, telephone, questionnaire, statut, demo) VALUES ('pro', ?, '', ?, ?, 'nouvelle', 1)",
    )
      .bind(nom, telephone, JSON.stringify(q))
      .run();
    await declencher(env, "nouvelle-commande");
    return redirection("/admin/demos?cree=1");
  }

  const { results } = await env.DB.prepare(
    "SELECT id, recue_le, nom_entreprise, telephone, statut, site, questionnaire FROM commandes WHERE demo = 1 ORDER BY id DESC LIMIT 100",
  ).all();
  const enCours = results.some((d) => d.statut === "nouvelle");
  const message = url.searchParams.has("cree")
    ? `<div class="carte" style="border-color:#86efac;background:#f0fdf4">Démo lancée. Elle sera en ligne dans une minute environ (tu reçois aussi un e-mail).</div>`
    : url.searchParams.get("erreur") === "limite"
      ? `<div class="carte" style="border-color:#fecaca;background:#fef2f2">Limite de ${DEMOS_PAR_JOUR} démos par jour atteinte (chaque démo utilise du crédit Claude). Réessaie demain.</div>`
      : url.searchParams.get("erreur")
        ? `<div class="carte" style="border-color:#fecaca;background:#fef2f2">Nom, métier, ville et téléphone sont nécessaires.</div>`
        : "";
  const lignes = results
    .map((d) => {
      const q = JSON.parse(d.questionnaire);
      const e = q.entreprise;
      const commander = `${url.origin}/?${new URLSearchParams({ nom: e.nom, metier: e.metier, ville: e.ville, code_postal: e.code_postal, telephone: e.telephone })}`;
      const ton = d.statut === "en_cours" ? "ok" : d.statut === "a_verifier" ? "ko" : "att";
      return `<tr><td><strong>${echapper(d.nom_entreprise)}</strong><br><span class="doux">${echapper(e.metier)} · ${echapper(e.ville)}</span></td>
        <td><a href="tel:${echapper(d.telephone)}">${echapper(d.telephone)}</a></td>
        <td><span class="badge ${ton}">${LIBELLES[d.statut] || echapper(d.statut)}</span></td>
        <td>${d.site ? `<a href="${echapper(d.site)}" target="_blank" rel="noopener">Voir la démo ↗</a>` : '<span class="doux">…</span>'}</td>
        <td>${d.site ? `<button class="petit secondaire" type="button" data-copier="${echapper(textePourProspect(e.nom, d.site, commander))}">Copier le message</button>` : ""}</td></tr>`;
    })
    .join("");
  return html(
    pageGestion({
      marque, sousTitre: "Administration", titre: "Démos pour les prospects", onglets: ongletsAdmin("demos"),
      contenu: `${message}
      <div class="grille2">
        <form class="carte" method="post" action="/admin/demos">
          <h2>Nouvelle démo</h2>
          <p class="doux">Montre à un artisan son futur site avant qu'il paie. Le site d'aperçu est marqué « démo », n'est pas indexé par Google et propose un bouton « Je le veux » qui ouvre le questionnaire déjà rempli.</p>
          <label>Nom de l'entreprise<input name="nom" required maxlength="80" placeholder="Ex. Plomberie Martin"></label>
          <label>Métier<input name="metier" required maxlength="60" list="metiers" placeholder="Ex. Plombier"></label>
          <datalist id="metiers">${METIERS.map((m) => `<option value="${echapper(m)}">`).join("")}</datalist>
          <label>Ville<input name="ville" required maxlength="60" placeholder="Ex. Montpellier"></label>
          <label>Téléphone de l'entreprise<small>Celui de sa fiche Google ou de ses cartes : il s'affiche sur la démo.</small><input name="telephone" required maxlength="20" type="tel"></label>
          <label>Style<select name="style">${Object.entries(STYLES).map(([v, s]) => `<option value="${v}">${echapper(s.nom)}</option>`).join("")}</select></label>
          <label style="display:flex;gap:8px;align-items:center;font-weight:600"><input type="checkbox" name="animation" value="3d" style="width:auto;margin:0"> Animation 3D en en-tête</label>
          <button>Créer la démo</button>
          <p class="doux">Environ une minute. ${DEMOS_PAR_JOUR} démos par jour au plus, chacune utilise un peu de crédit Claude.</p>
        </form>
        <div class="carte">
          <h2>Comment s'en servir</h2>
          <ol class="doux" style="padding-left:18px;margin:0">
            <li>Repère un artisan sans site (ou avec un site daté) sur Google Maps.</li>
            <li>Crée sa démo ici, puis ouvre-la pour la relire.</li>
            <li>Clique « Copier le message » et envoie-le par SMS ou par e-mail.</li>
            <li>S'il clique « Je le veux », il arrive sur le questionnaire déjà rempli.</li>
          </ol>
        </div>
      </div>
      <div class="carte tableau"><h2>Démos créées</h2>${
        results.length
          ? `<table><tr><th>Prospect</th><th>Téléphone</th><th>État</th><th>Démo</th><th>Message</th></tr>${lignes}</table>`
          : '<p class="doux">Aucune démo pour l\'instant.</p>'
      }</div>
      <script>
        document.querySelectorAll("[data-copier]").forEach((b) => b.onclick = async () => {
          await navigator.clipboard.writeText(b.dataset.copier); b.textContent = "Copié ✓"; setTimeout(() => b.textContent = "Copier le message", 2000);
        });
        ${enCours ? "setTimeout(() => location.reload(), 20000);" : ""}
      </script>`,
    }),
  );
}

export const textePourProspect = (nom, site, commander) =>
  `Bonjour, j'ai préparé gratuitement un aperçu du site internet de ${nom} : ${site}
Si vous l'aimez, vous pouvez le garder : ${commander}
Il sera relu et complété avec vos vraies informations (horaires, photos, avis). Bonne journée !`;
