// Agenda en ligne : plages d'ouverture de l'artisan -> créneaux libres réservables depuis son site.
import { champ, echapper } from "./outils.js";

export const JOURS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
export const DUREES = [30, 45, 60, 90, 120];
const STATUTS_OCCUPES = ["a_traiter", "confirme"];

// "09:00-12:00, 14h-18h30" -> [[540, 720], [840, 1110]] (minutes depuis minuit). Les plages invalides sont ignorées.
export function lirePlages(texte) {
  const plages = [];
  for (const morceau of String(texte || "").split(/[,;\n]/)) {
    const m = morceau.trim().match(/^(\d{1,2})(?:[:h](\d{2})?)?\s*[-–à]\s*(\d{1,2})(?:[:h](\d{2})?)?$/i);
    if (!m) continue;
    const debut = Number(m[1]) * 60 + Number(m[2] || 0);
    const fin = Number(m[3]) * 60 + Number(m[4] || 0);
    if (debut < fin && fin <= 24 * 60) plages.push([debut, fin]);
  }
  return plages.sort((a, b) => a[0] - b[0]);
}

const hhmm = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

// Date et heure actuelles à Paris (les Workers tournent en UTC).
function maintenantParis(maintenant = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(maintenant)
      .map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

function ajouterJours(iso, n) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const jourSemaine = (iso) => ((new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7) + 1; // 1 = lundi
const libelleJour = (iso) =>
  new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`));

/** Vrai si la date (AAAA-MM-JJ) tombe dans un jour de fermeture. */
export const estFerme = (fermetures, date) => (fermetures || []).some((f) => f.du <= date && date <= f.au);

const dateCourte = (iso) => new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`));

/** Bandeau automatique : fermeture en cours ou qui commence dans les 10 jours. */
export function bandeauFermeture(fermetures, maintenant = new Date()) {
  const { date: aujourdhui } = maintenantParis(maintenant);
  const limite = ajouterJours(aujourdhui, 10);
  const f = (fermetures || []).filter((x) => x.au >= aujourdhui && x.du <= limite).sort((a, b) => (a.du < b.du ? -1 : 1))[0];
  if (!f) return null;
  const periode = f.du === f.au ? `le ${dateCourte(f.du)}` : `du ${dateCourte(f.du)} au ${dateCourte(f.au)}`;
  const reouverture = dateCourte(ajouterJours(f.au, 1));
  return `${f.du <= aujourdhui ? "Actuellement fermé" : "Fermeture"} ${periode}${f.motif ? ` (${f.motif})` : ""}. Réouverture le ${reouverture}.`;
}

export async function fermeturesDuSite(env, site) {
  const { results } = await env.DB.prepare("SELECT id, du, au, motif FROM fermetures WHERE site = ? AND au >= date('now', '-1 day') ORDER BY du").bind(site).all();
  return results;
}

/** Calcul pur (testable) : créneaux libres à partir des réglages, des rendez-vous déjà pris et des jours de fermeture. */
export function calculerCreneaux(agenda, pris, maintenant = new Date(), fermetures = []) {
  if (!agenda?.actif) return null;
  const plages = JSON.parse(agenda.plages || "{}");
  const occupes = new Set(pris.map((r) => `${r.date_souhaitee} ${r.heure}`));
  const { date: aujourdhui, minutes } = maintenantParis(maintenant);
  const jours = [];
  for (let i = agenda.delai; i <= Math.max(agenda.delai, agenda.horizon); i++) {
    const date = ajouterJours(aujourdhui, i);
    if (estFerme(fermetures, date)) continue;
    const heures = [];
    for (const [debut, fin] of lirePlages(plages[jourSemaine(date)])) {
      for (let t = debut; t + agenda.duree <= fin; t += agenda.duree) {
        if (i === 0 && t <= minutes + 60) continue; // pas de créneau dans l'heure qui vient
        const h = hhmm(t);
        if (!occupes.has(`${date} ${h}`)) heures.push(h);
      }
    }
    if (heures.length) jours.push({ date, libelle: libelleJour(date), heures });
  }
  return { duree: agenda.duree, jours };
}

export async function creneauxLibres(env, site) {
  const agenda = await env.DB.prepare("SELECT * FROM agendas WHERE site = ?").bind(site).first();
  if (!agenda?.actif) return null;
  const { results } = await env.DB.prepare(
    `SELECT date_souhaitee, heure FROM rendez_vous WHERE site = ? AND heure IS NOT NULL AND statut IN (${STATUTS_OCCUPES.map(() => "?").join(",")}) AND date_souhaitee >= date('now', '-1 day')`,
  )
    .bind(site, ...STATUTS_OCCUPES)
    .all();
  return calculerCreneaux(agenda, results, new Date(), await fermeturesDuSite(env, site));
}

/** Vrai si le créneau demandé est proposé et encore libre. */
export async function creneauDisponible(env, site, date, heure) {
  const libres = await creneauxLibres(env, site);
  return !!libres?.jours.some((j) => j.date === date && j.heures.includes(heure));
}

export async function enregistrerAgenda(env, site, f) {
  const plages = {};
  JOURS.forEach((_, i) => {
    const texte = champ(f, `plages_${i + 1}`).slice(0, 120);
    if (lirePlages(texte).length) plages[i + 1] = texte;
  });
  const duree = DUREES.includes(Number(champ(f, "duree"))) ? Number(champ(f, "duree")) : 60;
  const delai = Math.min(14, Math.max(0, Number(champ(f, "delai")) || 0));
  const horizon = Math.min(90, Math.max(7, Number(champ(f, "horizon")) || 21));
  await env.DB.prepare(
    `INSERT INTO agendas (site, actif, duree, plages, delai, horizon) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(site) DO UPDATE SET actif = excluded.actif, duree = excluded.duree, plages = excluded.plages,
       delai = excluded.delai, horizon = excluded.horizon, modifie_le = datetime('now')`,
  )
    .bind(site, champ(f, "actif") === "1" ? 1 : 0, duree, JSON.stringify(plages), delai, horizon)
    .run();
}

/** Ajoute ou supprime un jour (ou une période) de fermeture. Renvoie un message d'erreur, ou "" si tout va bien. */
export async function enregistrerFermeture(env, site, f) {
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  const du = champ(f, "du");
  const au = champ(f, "au") || du;
  if (!iso.test(du) || !iso.test(au) || au < du) return "dates";
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM fermetures WHERE site = ? AND au >= date('now')").bind(site).first();
  if (n >= 30) return "trop";
  await env.DB.prepare("INSERT INTO fermetures (site, du, au, motif) VALUES (?, ?, ?, ?)").bind(site, du, au, champ(f, "motif").slice(0, 60) || null).run();
  return "";
}
export async function supprimerFermeture(env, site, id) {
  await env.DB.prepare("DELETE FROM fermetures WHERE id = ? AND site = ?").bind(id, site).run();
}

const dateLongue = (iso) => new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`));

/** Carte « Agenda en ligne » de l'espace artisan (avec les jours de fermeture). */
export function carteAgenda(site, agenda, fermetures = [], erreur = "") {
  const plages = JSON.parse(agenda?.plages || "{}");
  const defaut = { 1: "09:00-12:00, 14:00-18:00", 2: "09:00-12:00, 14:00-18:00", 3: "09:00-12:00, 14:00-18:00", 4: "09:00-12:00, 14:00-18:00", 5: "09:00-12:00, 14:00-18:00" };
  const valeurs = agenda ? plages : defaut;
  const duree = agenda?.duree || 60;
  return `<section class="carte" id="agenda"><h2>Agenda en ligne ${agenda?.actif ? '<span class="badge ok">Activé</span>' : '<span class="badge">Désactivé</span>'}</h2>
    <p class="doux">Vos clients choisissent eux-mêmes un créneau libre sur votre site. Un créneau réservé n'est plus proposé ; s'il est refusé, il redevient libre.</p>
    <form method="post" action="/espace/${site}/agenda">
      <label style="display:flex;gap:10px;align-items:center;font-weight:600"><input type="checkbox" name="actif" value="1" style="width:auto;margin:0" ${agenda?.actif ? "checked" : ""}> Proposer la réservation en ligne sur mon site</label>
      <div class="tableau"><table><tr><th>Jour</th><th>Plages d'ouverture <small class="doux">(ex. 09:00-12:00, 14:00-18:00 ; vide = fermé)</small></th></tr>
      ${JOURS.map((j, i) => `<tr><td>${j}</td><td><input name="plages_${i + 1}" value="${echapper(valeurs[i + 1] || "")}" placeholder="Fermé" maxlength="120"></td></tr>`).join("")}
      </table></div>
      <div class="duo">
        <label>Durée d'un créneau<select name="duree">${DUREES.map((d) => `<option value="${d}" ${d === duree ? "selected" : ""}>${d < 60 ? `${d} min` : `${Math.floor(d / 60)} h${d % 60 ? String(d % 60) : ""}`}</option>`).join("")}</select></label>
        <label>Réservable à partir de<select name="delai">${[0, 1, 2, 3, 7].map((d) => `<option value="${d}" ${d === (agenda?.delai ?? 1) ? "selected" : ""}>${d === 0 ? "aujourd'hui" : d === 1 ? "demain" : `${d} jours`}</option>`).join("")}</select></label>
      </div>
      <label>Jusqu'à<select name="horizon">${[7, 14, 21, 30, 60].map((d) => `<option value="${d}" ${d === (agenda?.horizon ?? 21) ? "selected" : ""}>${d} jours à l'avance</option>`).join("")}</select></label>
      <button>Enregistrer l'agenda</button>
    </form>
    <h3 id="fermetures" style="margin-top:28px">Jours de fermeture</h3>
    <p class="doux">Congés, jour férié, formation : ces jours-là, personne ne peut réserver, et un bandeau prévient vos visiteurs 10 jours avant.</p>
    ${erreur === "dates" ? '<p class="badge ko">Dates invalides : la date de fin doit être après la date de début.</p>' : erreur === "trop" ? '<p class="badge ko">30 fermetures au plus : supprimez-en une ancienne.</p>' : ""}
    ${fermetures.length ? `<ul class="liste">${fermetures.map((x) => `<li style="display:flex;justify-content:space-between;gap:12px;align-items:center"><span><strong>${x.du === x.au ? `Le ${dateLongue(x.du)}` : `Du ${dateLongue(x.du)} au ${dateLongue(x.au)}`}</strong>${x.motif ? ` · ${echapper(x.motif)}` : ""}</span>
      <form method="post" action="/espace/${site}/fermeture/${x.id}/supprimer" style="margin:0"><button class="secondaire" style="padding:6px 12px">Supprimer</button></form></li>`).join("")}</ul>` : '<p class="doux">Aucune fermeture prévue.</p>'}
    <form method="post" action="/espace/${site}/fermeture">
      <div class="duo">
        <label>Du<input type="date" name="du" required></label>
        <label>Au (inclus) <small class="doux">vide = un seul jour</small><input type="date" name="au"></label>
      </div>
      <label>Motif <small class="doux">(facultatif, affiché aux visiteurs)</small><input name="motif" maxlength="60" placeholder="Ex. : congés d'été"></label>
      <button>Ajouter la fermeture</button>
    </form></section>`;
}
