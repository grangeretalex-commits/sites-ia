// Mise en page des e-mails : en-tête aux couleurs de la marque (logo, dégradé), carte blanche,
// détails en tableau, citation, boutons d'action, pied de page. Toujours accompagnée d'une version texte.
// HTML « à l'ancienne » (tableaux + styles en ligne) : c'est ce que Gmail, Outlook et Apple Mail affichent bien.
import { echapper } from "./outils.js";

const COULEURS = {
  principale: "#4f46e5",
  fonce: "#3730a3",
  rose: "#db2777",
  accent: "#f59e0b",
  texte: "#0f172a",
  doux: "#475569",
  trait: "#e2e8f0",
  fond: "#f1f5f9",
};

// Ton du bandeau sous l'en-tête : bonne nouvelle, alerte, information.
const TONS = {
  succes: { fond: "#ecfdf5", texte: "#047857", pastille: "#10b981" },
  alerte: { fond: "#fef2f2", texte: "#b91c1c", pastille: "#ef4444" },
  info: { fond: "#eef2ff", texte: "#3730a3", pastille: COULEURS.principale },
  attente: { fond: "#fffbeb", texte: "#b45309", pastille: COULEURS.accent },
};

const POLICE = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/**
 * Construit un e-mail. Renvoie { sujet, texte, html } à passer à envoyerEmail.
 * @param {object} o
 * @param {string} o.marque        nom de l'entreprise (logo + pied de page)
 * @param {string} o.sujet
 * @param {string} [o.etiquette]   petit libellé du bandeau (« Nouvelle commande »)
 * @param {keyof TONS} [o.ton]
 * @param {string} o.titre         grand titre
 * @param {string} [o.intro]       paragraphe d'introduction (texte brut)
 * @param {[string, string][]} [o.details]  lignes « libellé : valeur »
 * @param {string} [o.citation]    message du visiteur, avis…
 * @param {{titre: string, lignes: [string, string][]}} [o.encadre]  bloc mis en valeur (accès, identifiants)
 * @param {{texte: string, url: string}[]} [o.boutons]  le premier est le bouton principal
 * @param {string} [o.note]        remarque en petit sous les boutons
 * @param {string} [o.repondre]    nom de la personne à qui « Répondre » écrit
 */
export function courriel(o) {
  const ton = TONS[o.ton] || TONS.info;
  const details = o.details?.filter(([, v]) => v) || [];
  return { sujet: o.sujet, texte: versionTexte(o, details), html: versionHtml(o, ton, details) };
}

function versionTexte(o, details) {
  const blocs = [o.titre];
  if (o.intro) blocs.push(o.intro);
  if (details.length) blocs.push(details.map(([l, v]) => `${l} : ${v}`).join("\n"));
  if (o.citation) blocs.push(`« ${o.citation} »`);
  if (o.encadre) blocs.push(`${o.encadre.titre}\n${o.encadre.lignes.map(([l, v]) => `${l} : ${v}`).join("\n")}`);
  if (o.boutons?.length) blocs.push(o.boutons.map((b) => `${b.texte} : ${b.url}`).join("\n"));
  if (o.note) blocs.push(o.note);
  blocs.push(`— ${o.marque}`);
  return blocs.join("\n\n");
}

const lien = (url) => echapper(url);
const multiligne = (t) => echapper(t).replace(/\n/g, "<br>");

function versionHtml(o, ton, details) {
  const c = COULEURS;
  const marque = echapper(o.marque);

  const lignes = details
    .map(
      ([l, v], i) => `<tr>
        <td style="padding:10px 0;${i ? `border-top:1px solid ${c.trait};` : ""}color:${c.doux};font-size:14px;width:38%;vertical-align:top">${echapper(l)}</td>
        <td style="padding:10px 0;${i ? `border-top:1px solid ${c.trait};` : ""}color:${c.texte};font-size:14px;font-weight:600;vertical-align:top">${
          /^https?:\/\//.test(v) ? `<a href="${lien(v)}" style="color:${c.principale};text-decoration:none">${echapper(v.replace(/^https?:\/\//, ""))}</a>` : multiligne(v)
        }</td></tr>`,
    )
    .join("");

  const encadre = o.encadre
    ? `<tr><td style="padding:8px 32px 8px">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#faf5ff;background-image:linear-gradient(135deg,#eef2ff,#fdf2f8);border:1px solid #e0e7ff;border-radius:14px">
          <tr><td style="padding:18px 20px">
            <div style="font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${c.principale};margin-bottom:10px">${echapper(o.encadre.titre)}</div>
            ${o.encadre.lignes
              .map(
                ([l, v]) => `<div style="font-size:12px;color:${c.doux};margin:10px 0 4px">${echapper(l)}</div>
                  <div style="font-family:'SFMono-Regular',Consolas,monospace;font-size:14px;color:${c.texte};background:#ffffff;border:1px solid ${c.trait};border-radius:8px;padding:8px 10px;word-break:break-all">${echapper(v)}</div>`,
              )
              .join("")}
          </td></tr>
        </table>
      </td></tr>`
    : "";

  const boutons = (o.boutons || [])
    .map((b, i) =>
      i === 0
        ? `<a href="${lien(b.url)}" style="display:inline-block;background:${c.principale};background-image:linear-gradient(135deg,${c.principale},${c.rose});color:#ffffff;font-weight:700;font-size:15px;text-decoration:none;padding:14px 26px;border-radius:12px;margin:6px 8px 6px 0;mso-padding-alt:0">${echapper(b.texte)} &rarr;</a>`
        : `<a href="${lien(b.url)}" style="display:inline-block;background:#ffffff;color:${c.principale};font-weight:700;font-size:15px;text-decoration:none;padding:13px 22px;border-radius:12px;border:1px solid #c7d2fe;margin:6px 8px 6px 0">${echapper(b.texte)}</a>`,
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><title>${echapper(o.sujet)}</title></head>
<body style="margin:0;padding:0;background:${c.fond};-webkit-font-smoothing:antialiased">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${echapper(o.intro || o.titre).slice(0, 140)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${c.fond};font-family:${POLICE}">
  <tr><td align="center" style="padding:28px 12px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px">

      <!-- En-tête : logo sur dégradé -->
      <tr><td style="background:${c.fonce};background-image:linear-gradient(135deg,${c.fonce} 0%,${c.principale} 55%,${c.rose} 100%);border-radius:20px 20px 0 0;padding:24px 32px">
        <table role="presentation" cellpadding="0" cellspacing="0"><tr>
          <td style="width:40px;height:40px;background:#ffffff;border-radius:11px;text-align:center;vertical-align:middle;font-size:22px;font-weight:800;color:${c.principale};line-height:40px">&#10003;</td>
          <td style="padding-left:12px;font-size:20px;font-weight:800;color:#ffffff;letter-spacing:-.01em">${marque}</td>
        </tr></table>
      </td></tr>

      <!-- Carte -->
      <tr><td style="background:#ffffff;border-radius:0 0 20px 20px;box-shadow:0 10px 30px rgba(15,23,42,.08)">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
          <tr><td style="padding:0 32px"><div style="padding:30px 0 0">
            ${o.etiquette ? `<span style="display:inline-block;background:${ton.fond};color:${ton.texte};font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;padding:6px 12px;border-radius:999px"><span style="color:${ton.pastille}">&#9679;</span>&nbsp; ${echapper(o.etiquette)}</span>` : ""}
            <h1 style="margin:16px 0 8px;font-size:26px;line-height:1.25;color:${c.texte};font-weight:800;letter-spacing:-.02em">${echapper(o.titre)}</h1>
            ${o.intro ? `<p style="margin:0 0 8px;font-size:16px;line-height:1.6;color:${c.doux}">${multiligne(o.intro)}</p>` : ""}
          </div></td></tr>
          ${lignes ? `<tr><td style="padding:12px 32px 4px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${lignes}</table></td></tr>` : ""}
          ${o.citation ? `<tr><td style="padding:12px 32px"><div style="border-left:4px solid ${c.accent};background:#fffbeb;border-radius:0 12px 12px 0;padding:16px 18px;font-size:15px;line-height:1.6;color:${c.texte};font-style:italic">${multiligne(o.citation)}</div></td></tr>` : ""}
          ${encadre}
          ${boutons ? `<tr><td style="padding:18px 32px 4px">${boutons}</td></tr>` : ""}
          ${o.note ? `<tr><td style="padding:10px 32px 0;font-size:13px;line-height:1.55;color:#64748b">${multiligne(o.note)}</td></tr>` : ""}
          <tr><td style="padding:28px 32px 0"><div style="height:1px;background:${c.trait}"></div></td></tr>
          <tr><td style="padding:16px 32px 26px;font-size:12px;line-height:1.6;color:#94a3b8">
            <strong style="color:${c.doux}">${marque}</strong> · Votre site pro, fait et géré pour vous.<br>
            ${o.repondre ? "Répondez directement à cet e-mail pour écrire à " + echapper(o.repondre) + "." : "E-mail envoyé automatiquement."}
          </td></tr>
        </table>
      </td></tr>

    </table>
  </td></tr>
</table>
</body></html>`;
}
