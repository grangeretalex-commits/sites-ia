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
export async function envoyerEmail(env, { a, repondreA, sujet, texte }) {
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
