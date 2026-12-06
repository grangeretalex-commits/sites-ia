// Outils partagés par le Worker « commandes » (pages HTML, formulaires, e-mails).

export const LIMITE = 2000; // caractères max par champ texte

export function page(marque, titre, contenu) {
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${echapper(titre)} · ${echapper(marque)}</title>
<style>
  body{font-family:system-ui,sans-serif;max-width:46rem;margin:0 auto;padding:1.5rem;color:#1d2433;line-height:1.5}
  header{font-weight:700;color:#1f4e79;margin-bottom:1rem}
  h1{font-size:1.6rem;margin:.2rem 0 1rem}
  fieldset{border:1px solid #d5dbe5;border-radius:.6rem;margin:0 0 1.2rem;padding:1rem}
  legend{font-weight:700;padding:0 .4rem}
  label{display:block;margin:.6rem 0;font-weight:600}
  label small{display:block;font-weight:400;color:#5b6577}
  input,textarea,select{display:block;width:100%;box-sizing:border-box;margin-top:.25rem;padding:.55rem;border:1px solid #b9c2d0;border-radius:.4rem;font:inherit}
  input[type=color]{height:2.6rem;padding:.2rem}
  .choix{display:flex;gap:.5rem;align-items:center;font-weight:400}
  .choix input{width:auto;margin:0}
  .duo{display:grid;grid-template-columns:1fr 1fr;gap:0 1rem}
  .cache{position:absolute;left:-9999px}
  button{background:#1f4e79;color:#fff;border:0;border-radius:.5rem;padding:.8rem 1.4rem;font:inherit;font-weight:700;cursor:pointer}
  .aide{color:#5b6577;font-size:.9rem}
  table{border-collapse:collapse;width:100%;font-size:.9rem}
  td,th{border-bottom:1px solid #e3e7ee;padding:.45rem;text-align:left;vertical-align:top}
  td select{width:auto}
  @media (max-width:560px){.duo{grid-template-columns:1fr}}
</style></head><body><header>${echapper(marque)}</header><h1>${echapper(titre)}</h1>${contenu}</body></html>`;
}

// Envoi via Resend. Renvoie null si l'envoi d'e-mails n'est pas configuré, sinon true/false.
export async function envoyerEmail(env, { a, repondreA, sujet, texte, html }) {
  if (!env.RESEND_API_KEY || !a) return null;
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env.EXPEDITEUR || "Sites <onboarding@resend.dev>",
      to: [a],
      ...(repondreA && { reply_to: repondreA }),
      subject: sujet,
      text: texte,
      ...(html && { html }),
    }),
  });
  if (!r.ok) console.error("Envoi impossible", r.status, await r.text());
  return r.ok;
}

export function egaliteConstante(a, b) {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

// ---------- Utilitaires ----------

export function champ(f, nom) {
  return String(f.get(nom) ?? "").trim().slice(0, LIMITE);
}
export function echapper(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
export function html(corps, status = 200) {
  return new Response(corps, { status, headers: { "Content-Type": "text/html; charset=utf-8" } });
}
export function redirection(chemin) {
  return new Response(null, { status: 303, headers: { Location: chemin } });
}

// Ajoute un paramètre à l'adresse de retour (page du site client) et vise une ancre.
export function ajouterParam(adresse, cle, valeur, ancre = "contact") {
  try {
    const u = new URL(adresse);
    u.searchParams.set(cle, valeur);
    u.hash = ancre;
    return u.toString();
  } catch {
    return "/";
  }
}

// Mot de passe d'un en-tête « Authorization: Basic … » (identifiant ignoré), ou null.
export function motDePasseBasic(requete) {
  const entete = requete.headers.get("Authorization") || "";
  if (!entete.startsWith("Basic ")) return null;
  try {
    const decode = new TextDecoder().decode(Uint8Array.from(atob(entete.slice(6)), (c) => c.charCodeAt(0)));
    return decode.slice(decode.indexOf(":") + 1);
  } catch {
    return null;
  }
}

// Mise en page des espaces de gestion (administration et espace de l'artisan).
// onglets : [{ href, libelle, actif, nombre }]
export function pageGestion({ marque, sousTitre = "", titre, onglets = [], contenu }) {
  const nav = onglets
    .map((o) => `<a href="${o.href}"${o.actif ? ' class="actif"' : ""}>${echapper(o.libelle)}${o.nombre ? ` <span class="compteur">${o.nombre}</span>` : ""}</a>`)
    .join("");
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${echapper(titre)} · ${echapper(marque)}</title>
<style>${CSS_GESTION}</style></head><body>
<header class="g-haut"><div class="g-c"><span class="g-marque">${echapper(marque)}${sousTitre ? ` <small>${echapper(sousTitre)}</small>` : ""}</span>
<nav>${nav}</nav></div></header>
<main class="g-c"><h1>${echapper(titre)}</h1>${contenu}</main></body></html>`;
}

const CSS_GESTION = `
:root{--p:#1f4e79;--a:#f2a900;--t:#14202e;--d:#5b6677;--l:#e3e8ef;--f:#f4f6f9;--ok:#15803d;--ko:#b91c1c;--att:#b45309}
*{box-sizing:border-box}body{margin:0;font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif;background:var(--f);color:var(--t);line-height:1.5;font-size:15px}
.g-c{max-width:1180px;margin:0 auto;padding:0 20px}
.g-haut{background:#fff;border-bottom:1px solid var(--l);position:sticky;top:0;z-index:10}
.g-haut .g-c{display:flex;align-items:center;gap:28px;min-height:62px;flex-wrap:wrap}
.g-marque{font-weight:800;color:var(--p);font-size:1.1rem}.g-marque small{color:var(--d);font-weight:500;font-size:.85rem}
.g-haut nav{display:flex;gap:4px;overflow-x:auto}
.g-haut nav a{padding:8px 14px;border-radius:8px;color:var(--d);text-decoration:none;font-weight:600;white-space:nowrap}
.g-haut nav a:hover{background:var(--f);color:var(--t)}.g-haut nav a.actif{background:color-mix(in srgb,var(--p) 10%,#fff);color:var(--p)}
.compteur{display:inline-block;min-width:20px;padding:0 6px;border-radius:999px;background:var(--a);color:#14202e;font-size:.75rem;text-align:center}
main{padding-top:28px;padding-bottom:60px}h1{font-size:1.6rem;margin:0 0 22px;letter-spacing:-.01em}
h2{font-size:1.15rem;margin:0 0 14px}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:14px;margin-bottom:26px}
.kpi{background:#fff;border:1px solid var(--l);border-radius:14px;padding:16px 18px;text-decoration:none;color:inherit;display:block}
a.kpi:hover{border-color:var(--p)}
.kpi b{display:block;font-size:1.8rem;letter-spacing:-.02em}.kpi span{color:var(--d);font-size:.88rem}
.kpi.alerte{border-color:var(--a);background:color-mix(in srgb,var(--a) 8%,#fff)}
.carte{background:#fff;border:1px solid var(--l);border-radius:14px;padding:20px;margin-bottom:20px}
.carte.vide{text-align:center;color:var(--d);padding:40px}
table{border-collapse:collapse;width:100%}th{font-size:.78rem;text-transform:uppercase;letter-spacing:.06em;color:var(--d);font-weight:600;text-align:left;padding:10px;border-bottom:1px solid var(--l)}
td{padding:12px 10px;border-bottom:1px solid var(--l);vertical-align:top}tr:last-child td{border-bottom:0}
tr.neuf td{background:#fffaf0}
.tableau{overflow-x:auto}
.badge{display:inline-block;padding:3px 10px;border-radius:999px;font-size:.78rem;font-weight:700;background:var(--f);color:var(--d);white-space:nowrap}
.carte.verrou{border:1.5px dashed var(--l);background:var(--f)}.carte.verrou h2 .badge{vertical-align:middle;margin-left:6px}.badge.ok{background:#dcfce7;color:var(--ok)}.badge.ko{background:#fee2e2;color:var(--ko)}.badge.att{background:#fef3c7;color:var(--att)}.badge.info{background:#dbeafe;color:#1d4ed8}
a{color:var(--p)}.doux{color:var(--d);font-size:.88rem}
label{display:block;font-weight:600;margin:0 0 14px}label small{display:block;font-weight:400;color:var(--d)}
input,textarea,select{display:block;width:100%;margin-top:6px;padding:10px 12px;border:1.5px solid var(--l);border-radius:9px;font:inherit;background:#fff}
input:focus,textarea:focus,select:focus{outline:none;border-color:var(--p)}
td select{width:auto;margin:0;padding:6px 8px}
button,.bouton{display:inline-block;background:var(--p);color:#fff;border:0;border-radius:9px;padding:10px 18px;font:inherit;font-weight:700;cursor:pointer;text-decoration:none}
button.secondaire,.bouton.secondaire{background:#fff;color:var(--t);box-shadow:inset 0 0 0 1.5px var(--l)}
button.petit{padding:5px 11px;font-size:.82rem;border-radius:7px}button.danger{background:#fff;color:var(--ko);box-shadow:inset 0 0 0 1.5px #fecaca}
.bouton-lien{display:inline-block;padding:10px 16px;border-radius:9px;background:#eef2ff;color:#3730a3;font-weight:700;text-decoration:none}button:disabled{opacity:.5;cursor:not-allowed}
form.enligne{display:inline}
.actions{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.grille2{display:grid;grid-template-columns:1fr 1fr;gap:20px}@media(max-width:860px){.grille2{grid-template-columns:1fr}}
.vignettes{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:12px;margin-top:16px}
.vignette{margin:0;background:var(--f);border-radius:10px;overflow:hidden}.vignette img{width:100%;aspect-ratio:4/3;object-fit:cover;display:block}
.vignette figcaption{padding:6px 8px;font-size:.82rem}.vignette form{padding:0 8px 8px}
.secret{background:var(--f);border:1px dashed var(--p);border-radius:10px;padding:14px 16px;font-size:1.05rem}
`;

// Onglets de l'administration.
export const ongletsAdmin = (actif, aTraiter = 0) => [
  { href: "/admin", libelle: "Tableau de bord", actif: actif === "tableau", nombre: aTraiter },
  { href: "/admin/messages", libelle: "Messages", actif: actif === "messages" },
  { href: "/admin/espaces", libelle: "Espaces clients", actif: actif === "espaces" },
  { href: "/admin/demos", libelle: "Démos prospects", actif: actif === "demos" },
  { href: "/admin/rapport", libelle: "Rapports", actif: actif === "rapports" },
  { href: "/admin/partenaires", libelle: "Revendeurs", actif: actif === "partenaires" },
  { href: "/admin/ia", libelle: "Dépense IA", actif: actif === "ia" },
  { href: "/", libelle: "Questionnaire ↗" },
];


// ---------- Anti-abus ----------
// Compteur sur une fenêtre glissante simple : remis à zéro quand la fenêtre est passée.
export const ipDe = (requete) => requete.headers.get("CF-Connecting-IP") || "inconnue";

/** Ajoute 1 au compteur et renvoie sa nouvelle valeur. */
export async function compter(env, cle, minutes) {
  const fenetre = `-${minutes} minutes`;
  return env.DB.prepare(
    `INSERT INTO limites (cle, nb, debut) VALUES (?, 1, datetime('now'))
     ON CONFLICT(cle) DO UPDATE SET
       nb = CASE WHEN debut < datetime('now', ?) THEN 1 ELSE nb + 1 END,
       debut = CASE WHEN debut < datetime('now', ?) THEN datetime('now') ELSE debut END
     RETURNING nb`,
  )
    .bind(cle, fenetre, fenetre)
    .first("nb");
}

/** Valeur actuelle du compteur (0 si la fenêtre est passée), sans l'augmenter. */
export async function lireCompteur(env, cle, minutes) {
  const nb = await env.DB.prepare("SELECT nb FROM limites WHERE cle = ? AND debut >= datetime('now', ?)").bind(cle, `-${minutes} minutes`).first("nb");
  return nb ?? 0;
}

export const tropDeTentatives = () =>
  new Response("Trop de tentatives. Réessayez dans un quart d'heure.", { status: 429, headers: { "Retry-After": "900" } });
