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

/** Calcul pur (testable) : créneaux libres à partir des réglages et des rendez-vous déjà pris. */
export function calculerCreneaux(agenda, pris, maintenant = new Date()) {
  if (!agenda?.actif) return null;
  const plages = JSON.parse(agenda.plages || "{}");
  const occupes = new Set(pris.map((r) => `${r.date_souhaitee} ${r.heure}`));
  const { date: aujourdhui, minutes } = maintenantParis(maintenant);
  const jours = [];
  for (let i = agenda.delai; i <= Math.max(agenda.delai, agenda.horizon); i++) {
    const date = ajouterJours(aujourdhui, i);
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
  return calculerCreneaux(agenda, results);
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

/** Carte « Agenda en ligne » de l'espace artisan. */
export function carteAgenda(site, agenda) {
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
    </form></section>`;
}
