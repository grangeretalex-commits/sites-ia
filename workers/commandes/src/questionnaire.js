// Questionnaire de commande : un assistant en 5 étapes, avec propositions automatiques
// (adresse, communes voisines, métiers, services, horaires, style et couleurs).
// Sans JavaScript, toutes les étapes s'affichent l'une sous l'autre et le formulaire fonctionne quand même.

import { echapper, LIMITE } from "./outils.js";

export const STYLES = {
  auto: { nom: "Laissez-nous choisir", texte: "Style et couleurs adaptés à votre métier" },
  moderne: { nom: "Moderne", texte: "Contrasté, couleurs franches" },
  chaleureux: { nom: "Chaleureux", texte: "Tons crème, titres élégants" },
  epure: { nom: "Épuré", texte: "Blanc, sobre, grande typographie" },
  nature: { nom: "Nature", texte: "Tons verts, formes douces" },
  prestige: { nom: "Prestige", texte: "Noir et or, raffiné" },
  energique: { nom: "Énergique", texte: "Couleurs vives, contours marqués" },
};

const PALETTES = [
  ["Bleu artisan", "#1f4e79", "#f2a900"],
  ["Vert forêt", "#2f5d3a", "#d9a441"],
  ["Terre cuite", "#8a3b2e", "#e9b872"],
  ["Noir et or", "#1c1c1c", "#c8a45c"],
  ["Bleu électrique", "#1d3fd6", "#ffcf24"],
  ["Pétrole", "#16425b", "#2bb3a3"],
  ["Bordeaux", "#6d1a36", "#f0c27b"],
  ["Ardoise", "#334155", "#f97316"],
];

// Propositions de services par métier (mots-clés sans accents).
export const SUGGESTIONS = {
  plomb: ["Dépannage fuite et débouchage", "Installation et remplacement de chauffe-eau", "Rénovation de salle de bain", "Entretien de chaudière", "Pose de sanitaires et robinetterie"],
  chauffag: ["Entretien annuel de chaudière", "Installation de pompe à chaleur", "Remplacement de radiateurs", "Dépannage chauffage"],
  electric: ["Dépannage électrique", "Mise aux normes du tableau", "Rénovation électrique complète", "Installation de borne de recharge", "Éclairage intérieur et extérieur"],
  menuis: ["Fenêtres et portes", "Cuisines sur mesure", "Escaliers", "Dressings et placards", "Parquet et terrasses bois"],
  macon: ["Construction et extension", "Ouverture de mur porteur", "Dalles et fondations", "Murets et clôtures", "Rénovation de façade"],
  peint: ["Peinture intérieure", "Ravalement de façade", "Pose de papier peint", "Enduits décoratifs", "Traitement des murs humides"],
  couvr: ["Réfection de toiture", "Recherche et réparation de fuite", "Nettoyage et démoussage", "Zinguerie et gouttières", "Pose de fenêtres de toit"],
  carrel: ["Pose de carrelage sol et mur", "Faïence de salle de bain", "Terrasses carrelées", "Douche à l'italienne"],
  paysag: ["Création de jardin", "Entretien d'espaces verts", "Taille de haies et élagage", "Pose de gazon", "Arrosage automatique"],
  serrur: ["Ouverture de porte", "Changement de serrure", "Blindage de porte", "Dépannage 7j/7"],
  coiff: ["Coupe femme", "Coupe homme et barbe", "Coloration et mèches", "Coiffure de mariage", "Soins du cheveu"],
  esthet: ["Soins du visage", "Épilation", "Manucure et pose de vernis", "Massages bien-être", "Maquillage"],
  boulang: ["Pains de tradition", "Viennoiseries", "Pâtisseries", "Commandes pour événements"],
  restaur: ["Menu du jour", "Carte de saison", "Plats à emporter", "Privatisation pour groupes", "Traiteur"],
  photograph: ["Mariages", "Portraits", "Photos d'entreprise", "Shooting famille", "Retouche photo"],
  nettoy: ["Ménage chez les particuliers", "Nettoyage de bureaux", "Nettoyage après travaux", "Vitres"],
  garag: ["Entretien et vidange", "Freins et pneus", "Diagnostic électronique", "Climatisation", "Contrôle avant contrôle technique"],
  demenag: ["Déménagement de particuliers", "Déménagement d'entreprise", "Garde-meubles", "Monte-meubles"],
  coach: ["Séances individuelles", "Cours collectifs", "Programmes personnalisés", "Coaching en entreprise"],
  informat: ["Dépannage informatique à domicile", "Installation de matériel", "Sauvegarde et sécurité", "Création de site web"],
  vetement: ["Femme", "Homme", "Enfant", "Accessoires", "Nouveautés", "Petits prix"],
  pret: ["Femme", "Homme", "Accessoires", "Nouveautés", "Petits prix"],
  boutique: ["Nouveautés", "Femme", "Homme", "Accessoires", "Petits prix"],
  friperie: ["Seconde main femme", "Seconde main homme", "Vintage", "Accessoires", "Dépôt-vente"],
  plong: ["Plonge en restauration", "Renfort pour événements", "Nettoyage de cuisine professionnelle"],
};

export const METIERS = [
  "Plombier", "Plombier chauffagiste", "Chauffagiste", "Électricien", "Menuisier", "Ébéniste", "Maçon", "Peintre en bâtiment",
  "Couvreur", "Carreleur", "Plaquiste", "Paysagiste", "Élagueur", "Serrurier", "Vitrier", "Charpentier", "Cuisiniste",
  "Boutique de vêtements", "Prêt-à-porter", "Friperie", "Dépôt-vente de vêtements", "Boutique de chaussures",
  "Coiffeur", "Barbier", "Esthéticienne", "Masseur bien-être", "Boulanger", "Pâtissier", "Restaurant", "Traiteur",
  "Photographe", "Entreprise de nettoyage", "Garage automobile", "Déménageur", "Coach sportif", "Dépanneur informatique",
  "Architecte d'intérieur", "Décorateur", "Fleuriste", "Chambre d'hôtes", "Moniteur d'auto-école",
];

export function pageQuestionnaire(marque, formules, formuleChoisie) {
  const choisie = formules[formuleChoisie] ? formuleChoisie : "pro";
  const atouts = {
    essentiel: ["Site d'une page", "Formulaire de contact", "Rendez-vous et avis en ligne"],
    pro: ["Tout l'Essentiel", "Espace pour gérer votre site", "Photos et actualités", "Le plus choisi"],
    premium: ["Tout le Pro", "Une page par service", "Référencement local renforcé"],
    boutique: ["Vente en ligne : panier et paiement", "Articles, tailles et stock gérés par vous", "Livraison, retours et codes promo"],
  };
  const cartesFormules = Object.entries(formules)
    .map(([v, l]) => {
      const [nom, prix] = l.split(" (");
      return `<label class="carte-choix${v === "pro" ? " vedette" : ""}">
        <input type="radio" name="formule" value="${v}" required ${v === choisie ? "checked" : ""}>
        <span class="carte-corps"><strong>${echapper(nom)}</strong><span class="prix">${echapper(prix.replace(")", ""))}</span>
        <ul>${atouts[v].map((a) => `<li>${a}</li>`).join("")}</ul></span></label>`;
    })
    .join("");
  const cartesStyles = Object.entries(STYLES)
    .map(
      ([v, s]) => `<label class="carte-style" data-style="${v}">
        <input type="radio" name="style" value="${v}" ${v === "auto" ? "checked" : ""}>
        <span class="apercu" aria-hidden="true"><i></i><b></b><em></em></span>
        <strong>${s.nom}</strong><small>${s.texte}</small></label>`,
    )
    .join("");
  const pastilles = PALETTES.map(
    ([nom, p, a]) => `<button type="button" class="pastille" data-p="${p}" data-a="${a}" title="${nom}" aria-label="${nom}"><span style="background:${p}"></span><span style="background:${a}"></span></button>`,
  ).join("");
  const t = (nom, libelle, attrs = "", aide = "") =>
    `<label>${libelle}${aide ? `<small>${aide}</small>` : ""}<input name="${nom}" ${attrs}></label>`;
  const z = (nom, libelle, aide = "", attrs = "") =>
    `<label>${libelle}${aide ? `<small>${aide}</small>` : ""}<textarea name="${nom}" rows="3" maxlength="${LIMITE}" ${attrs}></textarea></label>`;

  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Commander votre site · ${echapper(marque)}</title>
<style>${CSS}</style></head>
<body><script>document.documentElement.classList.add("js")</script>
<header class="haut"><span class="marque">${echapper(marque)}</span><span class="etape-texte" id="etape-texte"></span></header>
<div class="progression" aria-hidden="true"><span id="barre"></span></div>
<main>
<form method="post" action="/commande" id="commande" novalidate>
  <div class="bandeau-parrain" id="bandeau-parrain" hidden>🎁 Vous êtes parrainé : <strong>votre premier mois d'abonnement est offert.</strong></div>
  <section class="etape" data-titre="Formule">
    <h1>Votre site professionnel, en ligne en quelques minutes</h1>
    <p class="intro">Répondez à quelques questions, nous rédigeons et mettons en ligne votre site dans la foulée. Vous le voyez avant de payer quoi que ce soit.</p>
    <h2>Choisissez votre formule</h2>
    <div class="grille-formules">${cartesFormules}</div>
    <fieldset class="choix-magasin" id="choix-magasin" hidden><legend>Avez-vous un magasin où les clients peuvent venir ?</legend>
      <label class="radio"><input type="radio" name="magasin" value="non" checked> Non, je vends uniquement en ligne <small>Votre adresse n'apparaîtra que dans les mentions légales, obligatoires.</small></label>
      <label class="radio"><input type="radio" name="magasin" value="oui"> Oui, j'ai aussi un magasin <small>Retrait en boutique proposé, adresse et horaires affichés.</small></label>
    </fieldset>
  </section>

  <section class="etape" data-titre="Entreprise">
    <h2>Votre entreprise</h2>
    ${t("nom", "Nom de l'entreprise *", 'required maxlength=120 autocomplete="organization" placeholder="Ex. : Plomberie Dupont"')}
    ${t("metier", "Métier *", 'required maxlength=120 list="liste-metiers" placeholder="Commencez à taper : plombier, coiffeur…"')}
    <datalist id="liste-metiers">${METIERS.map((m) => `<option value="${m}">`).join("")}</datalist>
    <label>Pays *<select name="pays" required><option value="FR">France</option><option value="BE">Belgique</option><option value="LU">Luxembourg</option></select></label>
    <div class="auto">
      ${t("adresse", "Adresse *", 'required maxlength=200 autocomplete="off" placeholder="Tapez votre adresse, puis choisissez-la dans la liste"')}
      <ul class="propositions" id="propositions-adresse" role="listbox" hidden></ul>
    </div>
    <div class="duo">${t("code_postal", "Code postal *", 'required inputmode="numeric" pattern="[0-9]{5}" maxlength=7 autocomplete="postal-code" placeholder="Ex. : 34110"')}${t("ville", "Ville *", 'required maxlength=120 autocomplete="address-level2"')}</div>
    <div class="duo">${t("telephone", "Téléphone *", 'required type="tel" maxlength=30 autocomplete="tel" placeholder="06 12 34 56 78"')}${t("email", "E-mail *", 'required type="email" maxlength=200 autocomplete="email"')}</div>
    <details class="plus"><summary>Informations légales (facultatif)</summary>
      <div class="duo">${t("siret", "SIRET", 'maxlength=20 inputmode="numeric"')}${t("forme_juridique", "Forme juridique", 'maxlength=80 list="liste-formes" placeholder="Micro-entreprise, SARL…"')}</div>
      <datalist id="liste-formes"><option value="Micro-entreprise"><option value="EI"><option value="EURL"><option value="SARL"><option value="SAS"><option value="SASU"></datalist>
      ${t("dirigeant", "Nom du dirigeant", 'maxlength=120 autocomplete="name"')}
    </details>
  </section>

  <section class="etape" data-titre="Secteur et horaires">
    <h2>Où et quand travaillez-vous ?</h2>
    <label>Communes où vous intervenez<small>Nous vous proposons les communes autour de votre adresse : cliquez pour les ajouter ou les retirer.</small></label>
    <div class="puces" id="puces-communes"><span class="aide">Renseignez d'abord votre adresse (étape précédente).</span></div>
    <div class="ajout"><input id="autre-commune" placeholder="Ajouter une autre commune" maxlength="80"><button type="button" class="secondaire" id="ajouter-commune">Ajouter</button></div>
    <textarea name="zone_intervention" id="zone" class="cache-js" rows="2" maxlength="${LIMITE}" placeholder="Communes séparées par des virgules"></textarea>
    <label>Horaires<small>Choisissez un modèle puis modifiez-le si besoin.</small></label>
    <div class="puces">
      <button type="button" class="puce" data-horaires="Lundi au vendredi : 8h - 18h">Lun–Ven 8h-18h</button>
      <button type="button" class="puce" data-horaires="Lundi au vendredi : 8h - 12h, 14h - 18h&#10;Samedi : 8h - 12h">Lun–Sam avec pause</button>
      <button type="button" class="puce" data-horaires="Mardi au samedi : 9h - 19h">Commerce mar–sam</button>
      <button type="button" class="puce" data-horaires="Lundi au dimanche : urgences 24h/24">Urgences 7j/7</button>
      <button type="button" class="puce" data-horaires="Sur rendez-vous">Sur rendez-vous</button>
    </div>
    <textarea name="horaires" id="horaires" rows="3" maxlength="${LIMITE}" placeholder="Une ligne par créneau, ex. « Lundi au vendredi : 8h - 18h »"></textarea>
  </section>

  <section class="etape" data-titre="Activité">
    <h2>Votre activité</h2>
    <label for="services">Quels services proposez-vous ? *<small>Une ligne par service. Cliquez sur une proposition pour l'ajouter.</small></label>
    <div class="puces" id="puces-services"></div>
    <textarea name="services" id="services" rows="5" maxlength="${LIMITE}" required></textarea>
    ${z("ce_qui_vous_distingue", "Qu'est-ce qui vous distingue ?", "Délais, garanties, savoir-faire, années d'expérience… Uniquement des faits vrais.")}
    <details class="plus"><summary>Aller plus loin (facultatif, mais le site sera meilleur)</summary>
      ${z("clientele", "Qui sont vos clients ?", "Particuliers, entreprises, syndics…")}
      ${z("questions_frequentes", "Quelles questions vos clients vous posent-ils souvent ?")}
      ${z("marques", "Marques ou matériaux utilisés")}
      ${t("ton_souhaite", "Ton souhaité", 'maxlength=120 placeholder="Simple, rassurant, professionnel"')}
    </details>
  </section>

  <section class="etape" data-titre="Style">
    <h2>Le style de votre site</h2>
    <div class="grille-styles">${cartesStyles}</div>
    <div id="bloc-couleurs">
      <label>Couleurs<small>Choisissez une palette ou vos propres couleurs.</small></label>
      <div class="pastilles">${pastilles}</div>
      <div class="duo couleurs"><label>Couleur principale<input type="color" name="couleur_principale" value="#1f4e79"></label>
      <label>Couleur d'accent<input type="color" name="couleur_accent" value="#f2a900"></label></div>
    </div>
    <label class="option-3d"><input type="checkbox" name="animation" value="3d">
      <span class="vague" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span>
      <span><strong>Animation 3D en en-tête</strong><small>Formule Premium. Une vague de points en relief, à vos couleurs, qui réagit à la souris. Effet « waouh » garanti, sans ralentir le site.</small></span></label>
    ${z("commentaire", "Autre chose à nous dire ?")}
    <label>Code de parrainage <small>Facultatif : si un client vous a recommandé, son code vous offre le premier mois.</small><input name="parrain" maxlength="12" autocomplete="off" style="text-transform:uppercase"></label>
    <input class="cache" name="site_web" tabindex="-1" autocomplete="off" aria-hidden="true">
    <input type="hidden" name="partenaire">
    <div class="recap" id="recap"></div>
    <label class="consentement"><input type="checkbox" name="consentement" value="oui" required>
      J'accepte que ces informations servent à créer mon site et à me recontacter. *</label>
    <button type="submit" class="envoyer">Recevoir mon site</button>
    <p class="aide centre">Aucun paiement à cette étape. Vous validez votre site avant de payer.</p>
  </section>

  <nav class="navigation" id="navigation">
    <button type="button" class="secondaire" id="precedent">Retour</button>
    <span class="erreur" id="erreur" role="alert"></span>
    <button type="button" id="suivant">Continuer</button>
  </nav>
</form>
</main>
<script>
const SUGGESTIONS = ${JSON.stringify(SUGGESTIONS)};
${SCRIPT}
</script>
</body></html>`;
}

const CSS = `
:root{--p:#1f4e79;--a:#f2a900;--t:#14202e;--d:#5b6677;--l:#e2e7ee;--f:#f5f7fa}
*{box-sizing:border-box}
body{margin:0;font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--t);background:var(--f);line-height:1.5}
.haut{display:flex;justify-content:space-between;align-items:center;padding:16px clamp(16px,4vw,40px);background:#fff;border-bottom:1px solid var(--l)}
.marque{font-weight:800;font-size:1.15rem;color:var(--p);letter-spacing:-.01em}
.etape-texte{color:var(--d);font-size:.9rem}
.progression{height:4px;background:var(--l)}.progression span{display:block;height:100%;width:0;background:linear-gradient(90deg,var(--p),var(--a));transition:width .35s ease}
main{max-width:760px;margin:0 auto;padding:clamp(20px,4vw,48px) clamp(16px,4vw,24px) 120px}
h1{font-size:clamp(1.7rem,4.5vw,2.5rem);letter-spacing:-.02em;line-height:1.15;margin:0 0 12px}
h2{font-size:1.4rem;margin:0 0 18px;letter-spacing:-.01em}
.intro{color:var(--d);font-size:1.08rem;margin:0 0 28px}
.etape{background:#fff;border:1px solid var(--l);border-radius:18px;padding:clamp(20px,4vw,36px);margin-bottom:20px;box-shadow:0 10px 30px rgba(20,32,46,.05)}
.js .etape{display:none}.js .etape.active{display:block;animation:entree .3s ease}
@keyframes entree{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
label{display:block;font-weight:600;margin:0 0 16px;font-size:.95rem}
label small{display:block;font-weight:400;color:var(--d);font-size:.85rem;margin-top:2px}
input,textarea,select{display:block;width:100%;margin-top:6px;padding:12px 14px;border:1.5px solid var(--l);border-radius:10px;font:inherit;background:#fff;color:var(--t);transition:border-color .15s,box-shadow .15s}
input:focus,textarea:focus{outline:none;border-color:var(--p);box-shadow:0 0 0 4px color-mix(in srgb,var(--p) 14%,transparent)}
input.invalide,textarea.invalide{border-color:#dc2626}
.duo{display:grid;grid-template-columns:1fr 1fr;gap:0 14px}
button{font:inherit;font-weight:700;cursor:pointer;border:0;border-radius:999px;padding:13px 24px;background:var(--p);color:#fff;transition:transform .12s,background .15s}
button:hover{transform:translateY(-1px)}
button.secondaire{background:#fff;color:var(--t);box-shadow:inset 0 0 0 1.5px var(--l)}
.cache{position:absolute;left:-9999px}
.aide{color:var(--d);font-size:.88rem}.centre{text-align:center}
.choix-magasin{border:1px solid #e5e7eb;border-radius:12px;padding:12px 16px;margin-top:16px}.choix-magasin .radio{display:block;margin:10px 0;font-weight:600}.choix-magasin input{width:auto;margin:0 8px 0 0;display:inline;vertical-align:middle}.choix-magasin small{display:block;font-weight:400;color:#64748b;margin-left:24px}.grille-formules{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:14px}
.carte-choix{margin:0;cursor:pointer;position:relative}
.carte-choix input,.carte-style input{position:absolute;opacity:0;pointer-events:none}
.carte-corps{display:block;height:100%;border:2px solid var(--l);border-radius:14px;padding:18px;transition:border-color .15s,box-shadow .15s}
.carte-choix input:checked+.carte-corps{border-color:var(--p);box-shadow:0 0 0 4px color-mix(in srgb,var(--p) 12%,transparent)}
.carte-choix input:focus-visible+.carte-corps{outline:2px solid var(--p);outline-offset:2px}
.carte-corps strong{display:block;font-size:1.15rem}
.prix{display:block;color:var(--p);font-weight:800;margin:4px 0 10px}
.carte-corps ul{margin:0;padding-left:18px;color:var(--d);font-weight:400;font-size:.88rem}
.vedette .carte-corps::before{content:"Recommandé";position:absolute;top:-11px;right:14px;background:var(--a);color:#14202e;font-size:.72rem;font-weight:800;padding:3px 10px;border-radius:999px}
.auto{position:relative}
.propositions{position:absolute;z-index:10;left:0;right:0;top:calc(100% - 12px);margin:0;padding:6px;list-style:none;background:#fff;border:1px solid var(--l);border-radius:12px;box-shadow:0 16px 40px rgba(20,32,46,.14)}
.propositions li{padding:10px 12px;border-radius:8px;cursor:pointer}
.propositions li:hover,.propositions li[aria-selected=true]{background:var(--f)}
.propositions small{color:var(--d)}
.puces{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 14px}
.puce{background:#fff;color:var(--t);box-shadow:inset 0 0 0 1.5px var(--l);padding:8px 14px;font-weight:600;font-size:.88rem}
.puce.actif{background:color-mix(in srgb,var(--p) 10%,#fff);box-shadow:inset 0 0 0 1.5px var(--p);color:var(--p)}
.puce.actif::before{content:"✓ "}
.ajout{display:flex;gap:8px;margin-bottom:22px}.ajout input{margin:0}.ajout button{white-space:nowrap}
.js .cache-js{display:none}
details.plus{margin:6px 0 16px;border-top:1px dashed var(--l);padding-top:12px}
details.plus summary{cursor:pointer;color:var(--p);font-weight:600;margin-bottom:14px}
.grille-styles{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px;margin-bottom:22px}
.carte-style{margin:0;cursor:pointer;border:2px solid var(--l);border-radius:14px;padding:10px;transition:border-color .15s,box-shadow .15s}
.carte-style:has(input:checked){border-color:var(--p);box-shadow:0 0 0 4px color-mix(in srgb,var(--p) 12%,transparent)}
.carte-style strong{display:block;margin-top:8px}.carte-style small{display:block;color:var(--d);font-weight:400;font-size:.8rem}
.apercu{display:block;height:84px;border-radius:9px;overflow:hidden;position:relative;background:#fff;border:1px solid var(--l)}
.apercu i{position:absolute;inset:0 0 45% 0}.apercu b{position:absolute;left:10px;top:12px;width:55%;height:9px;border-radius:4px;background:#fff}
.apercu em{position:absolute;left:10px;bottom:12px;width:40%;height:12px;border-radius:999px}
[data-style=auto] .apercu{background:conic-gradient(from 90deg,#1f4e79,#2f5d3a,#8a3b2e,#1c1c1c,#1d3fd6,#1f4e79)}
[data-style=auto] .apercu b{background:rgba(255,255,255,.9)}[data-style=auto] .apercu em{background:#fff}
[data-style=moderne] .apercu i{background:linear-gradient(135deg,var(--sp,#1f4e79),color-mix(in srgb,var(--sp,#1f4e79) 70%,var(--sa,#f2a900)))}[data-style=moderne] .apercu em{background:var(--sa,#f2a900)}
[data-style=chaleureux] .apercu{background:#fbf7f1}[data-style=chaleureux] .apercu i{background:#f3ece1}[data-style=chaleureux] .apercu b{background:#2a2118;height:8px;border-radius:2px}[data-style=chaleureux] .apercu em{background:var(--sa,#f2a900)}
[data-style=epure] .apercu b{background:#111}[data-style=epure] .apercu em{background:var(--sp,#1f4e79);border-radius:3px}
[data-style=nature] .apercu{background:#f7f8f3}[data-style=nature] .apercu i{background:radial-gradient(circle at 90% 10%,color-mix(in srgb,var(--sp,#2f5d3a) 35%,transparent),transparent 70%)}[data-style=nature] .apercu b{background:#1d2a1f}[data-style=nature] .apercu em{background:var(--sa,#d9a441);border-radius:8px}
[data-style=prestige] .apercu i{background:linear-gradient(160deg,#141414,#26231e)}[data-style=prestige] .apercu b{background:#f6f1e7;height:6px}[data-style=prestige] .apercu em{background:var(--sa,#c8a45c);border-radius:1px}
[data-style=energique] .apercu i{background:var(--sp,#1d3fd6)}[data-style=energique] .apercu em{background:var(--sa,#ffcf24);border:2px solid #111;box-shadow:3px 3px 0 #111}
.pastilles{display:flex;flex-wrap:wrap;gap:10px;margin:0 0 14px}
.pastille{padding:4px;background:#fff;box-shadow:inset 0 0 0 1.5px var(--l);display:flex;border-radius:999px}
.pastille span{width:22px;height:22px;border-radius:50%}.pastille span+span{margin-left:-6px;box-shadow:0 0 0 2px #fff}
.pastille.actif{box-shadow:inset 0 0 0 2px var(--p)}
.couleurs input[type=color]{height:46px;padding:4px;cursor:pointer}
.recap{background:var(--f);border-radius:12px;padding:16px 18px;margin:10px 0 18px;font-size:.92rem}
.recap:empty{display:none}.recap dl{display:grid;grid-template-columns:auto 1fr;gap:6px 14px;margin:0}.recap dt{color:var(--d)}.recap dd{margin:0;font-weight:600}
.option-3d{display:flex;gap:14px;align-items:center;border:1px solid var(--l);border-radius:14px;padding:14px 16px;margin:18px 0 6px;cursor:pointer;font-weight:400;transition:border-color .2s,box-shadow .2s}
.option-3d:has(input:checked){border-color:#4f46e5;box-shadow:0 0 0 3px rgba(79,70,229,.15)}
.option-3d input{width:auto;margin:0;flex:none}.option-3d strong{display:block}.option-3d small{display:block;color:var(--d);font-size:.86rem;margin-top:2px}
.vague{flex:none;display:flex;align-items:center;gap:3px;width:64px;height:40px;border-radius:10px;background:linear-gradient(135deg,#1e1b4b,#4f46e5);padding:0 8px}
.vague i{flex:1;height:4px;border-radius:2px;background:#c7d2fe;animation:vague 1.6s ease-in-out infinite}
.vague i:nth-child(2){animation-delay:.1s}.vague i:nth-child(3){animation-delay:.2s}.vague i:nth-child(4){animation-delay:.3s}.vague i:nth-child(5){animation-delay:.4s}.vague i:nth-child(6){animation-delay:.5s}.vague i:nth-child(7){animation-delay:.6s}.vague i:nth-child(8){animation-delay:.7s}.vague i:nth-child(9){animation-delay:.8s}
@keyframes vague{50%{transform:translateY(-9px);background:#f9a8d4}}
@media (prefers-reduced-motion:reduce){.vague i{animation:none}}
.bandeau-parrain{background:#ecfdf5;border:1px solid #a7f3d0;color:#065f46;border-radius:12px;padding:12px 14px;margin:0 0 14px}
.consentement{display:flex;gap:10px;align-items:flex-start;font-weight:400}.consentement input{width:auto;margin:3px 0 0}
.envoyer{width:100%;padding:17px;font-size:1.08rem;background:var(--a);color:#14202e;box-shadow:0 10px 24px color-mix(in srgb,var(--a) 40%,transparent)}
.navigation{display:none}
.js .navigation{display:flex;align-items:center;justify-content:space-between;gap:12px;position:fixed;left:0;right:0;bottom:0;padding:12px clamp(16px,4vw,40px);background:rgba(255,255,255,.94);backdrop-filter:blur(10px);border-top:1px solid var(--l)}
.erreur{color:#dc2626;font-size:.88rem;font-weight:600;text-align:center;flex:1}
@media (max-width:640px){.grille-formules{grid-template-columns:1fr}.duo{grid-template-columns:1fr}}
`;

// Script du navigateur (texte inséré tel quel dans la page).
const SCRIPT = String.raw`
const form = document.getElementById("commande");
const etapes = [...form.querySelectorAll(".etape")];
let courante = 0;
const $ = (s) => form.querySelector(s);
const sansAccents = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// ---------- Navigation entre les étapes ----------
function afficher(i) {
  courante = Math.max(0, Math.min(i, etapes.length - 1));
  etapes.forEach((e, k) => e.classList.toggle("active", k === courante));
  document.getElementById("barre").style.width = ((courante + 1) / etapes.length) * 100 + "%";
  document.getElementById("etape-texte").textContent = "Étape " + (courante + 1) + " sur " + etapes.length + " · " + etapes[courante].dataset.titre;
  document.getElementById("precedent").style.visibility = courante ? "visible" : "hidden";
  document.getElementById("suivant").style.display = courante === etapes.length - 1 ? "none" : "";
  document.getElementById("erreur").textContent = "";
  if (courante === etapes.length - 1) recapituler();
  window.scrollTo({ top: 0, behavior: "smooth" });
}
function valide(etape) {
  let ok = true;
  etape.querySelectorAll("[required]").forEach((c) => {
    const bon = c.type === "radio" ? !!form.querySelector('[name="' + c.name + '"]:checked') : c.type === "checkbox" ? c.checked : c.checkValidity() && c.value.trim();
    c.classList.toggle("invalide", !bon);
    if (!bon) ok = false;
  });
  if (!ok) document.getElementById("erreur").textContent = "Complétez les champs en rouge pour continuer.";
  return ok;
}
document.getElementById("suivant").onclick = () => { if (valide(etapes[courante])) afficher(courante + 1); };
document.getElementById("precedent").onclick = () => afficher(courante - 1);
form.addEventListener("submit", (ev) => {
  for (let k = 0; k < etapes.length; k++) if (!valide(etapes[k])) { ev.preventDefault(); afficher(k); valide(etapes[k]); return; }
  localStorage.removeItem("brouillon-commande");
});
form.addEventListener("input", (ev) => { ev.target.classList.remove("invalide"); sauver(); });

// ---------- Brouillon gardé dans le navigateur ----------
function sauver() {
  const d = {};
  for (const [k, v] of new FormData(form)) if (k !== "site_web" && k !== "consentement") d[k] = v;
  localStorage.setItem("brouillon-commande", JSON.stringify(d));
}
try {
  const d = JSON.parse(localStorage.getItem("brouillon-commande") || "{}");
  for (const [k, v] of Object.entries(d)) {
    const champs = form.querySelectorAll('[name="' + k + '"]');
    champs.forEach((c) => { if (c.type === "radio" || c.type === "checkbox") c.checked = c.value === v; else c.value = v; });
  }
} catch {}

// Formule Boutique : question « magasin ou vente en ligne seulement ».
const choixMagasin = document.getElementById("choix-magasin");
function majMagasin() { choixMagasin.hidden = form.querySelector("[name=formule]:checked")?.value !== "boutique"; }
form.querySelectorAll("[name=formule]").forEach((r) => r.addEventListener("change", majMagasin));
majMagasin();

// Pré-remplissage depuis un lien (ex. bouton « Je le veux » d'une démo).
try {
  const p = new URLSearchParams(location.search);
  ["nom", "metier", "ville", "pays", "code_postal", "telephone", "parrain", "partenaire"].forEach((k) => {
    const c = form.querySelector('[name="' + k + '"]');
    if (c && p.get(k)) c.value = p.get(k).slice(0, 100);
  });
} catch {}

if (form.querySelector("[name=parrain]").value) document.getElementById("bandeau-parrain").hidden = false;

// ---------- Pays : la France a des propositions d'adresses, la Belgique et le Luxembourg se saisissent à la main ----------
const pays = $("[name=pays]"), champCP = $("[name=code_postal]");
const enFrance = () => pays.value === "FR";
function reglerPays() {
  const fr = enFrance();
  champCP.pattern = fr ? "[0-9]{5}" : "[0-9]{4}";
  champCP.placeholder = { FR: "Ex. : 34110", BE: "Ex. : 1000", LU: "Ex. : 1009" }[pays.value];
  adresse.placeholder = fr ? "Tapez votre adresse, puis choisissez-la dans la liste" : "Rue et numéro";
  if (!fr) liste.hidden = true;
  const aide = document.querySelector("#puces-communes .aide");
  if (aide) aide.textContent = fr ? "Renseignez d'abord votre adresse (étape précédente)." : "Ajoutez ci-dessous les communes où vous intervenez.";
}
pays.addEventListener("change", () => { champCP.classList.remove("invalide"); reglerPays(); sauver(); });
// « B-1000 », « L-1009 » ou « 1000 Bruxelles » collé dans le champ : on garde les chiffres.
champCP.addEventListener("change", () => { const m = champCP.value.match(/\d{4,5}/); if (m) champCP.value = m[0]; });

// ---------- Adresse : propositions de la Base Adresse Nationale (France) ----------
const adresse = $("[name=adresse]"), liste = document.getElementById("propositions-adresse");
let minuterie, coords = null;
reglerPays();
adresse.addEventListener("input", () => {
  clearTimeout(minuterie);
  const q = adresse.value.trim();
  if (!enFrance() || q.length < 4) { liste.hidden = true; return; }
  minuterie = setTimeout(async () => {
    try {
      const r = await fetch("https://data.geopf.fr/geocodage/search?index=address&limit=5&autocomplete=1&q=" + encodeURIComponent(q));
      const { features } = await r.json();
      liste.innerHTML = "";
      features.forEach((f) => {
        const li = document.createElement("li");
        li.setAttribute("role", "option");
        li.textContent = f.properties.name + " ";
        const s = document.createElement("small"); s.textContent = f.properties.postcode + " " + f.properties.city; li.append(s);
        li.onmousedown = (e) => { e.preventDefault(); choisirAdresse(f); };
        liste.append(li);
      });
      liste.hidden = !features.length;
    } catch { liste.hidden = true; }
  }, 220);
});
adresse.addEventListener("blur", () => setTimeout(() => (liste.hidden = true), 150));
function choisirAdresse(f) {
  const p = f.properties;
  adresse.value = p.name; $("[name=code_postal]").value = p.postcode; $("[name=ville]").value = p.city;
  ["adresse", "code_postal", "ville"].forEach((n) => $("[name=" + n + "]").classList.remove("invalide"));
  liste.hidden = true;
  coords = f.geometry.coordinates;
  proposerCommunes(p.citycode, p.city);
  sauver();
}
$("[name=code_postal]").addEventListener("change", async (e) => {
  if (!enFrance() || !/^\d{5}$/.test(e.target.value)) return;
  try {
    const r = await fetch("https://geo.api.gouv.fr/communes?fields=nom,code,centre&codePostal=" + e.target.value);
    const c = await r.json();
    if (c[0]) { if (!$("[name=ville]").value) $("[name=ville]").value = c[0].nom; coords = c[0].centre.coordinates; proposerCommunes(c[0].code, c[0].nom); }
  } catch {}
});

// ---------- Communes voisines (même département, les plus proches) ----------
const puces = document.getElementById("puces-communes"), zone = document.getElementById("zone");
const choisies = () => zone.value.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
function ecrireZone(l) { zone.value = [...new Set(l)].join(", "); sauver(); }
function puceCommune(nom, actif) {
  const b = document.createElement("button");
  b.type = "button"; b.className = "puce" + (actif ? " actif" : ""); b.textContent = nom;
  b.onclick = () => { b.classList.toggle("actif"); const l = choisies().filter((x) => x !== nom); if (b.classList.contains("actif")) l.push(nom); ecrireZone(l); };
  return b;
}
async function proposerCommunes(code, ville) {
  if (!coords) return;
  const dep = code.startsWith("97") ? code.slice(0, 3) : code.slice(0, 2);
  try {
    const r = await fetch("https://geo.api.gouv.fr/departements/" + dep + "/communes?fields=nom,centre,population");
    const toutes = await r.json();
    const [x, y] = coords, d = (c) => Math.hypot((c.centre.coordinates[0] - x) * Math.cos(y * Math.PI / 180), c.centre.coordinates[1] - y);
    const proches = toutes.filter((c) => c.centre).sort((a, b) => d(a) - d(b)).slice(0, 16);
    puces.innerHTML = "";
    const deja = choisies();
    const actives = deja.length ? deja : proches.slice(0, 8).map((c) => c.nom);
    proches.forEach((c) => puces.append(puceCommune(c.nom, actives.includes(c.nom))));
    deja.filter((n) => !proches.some((c) => c.nom === n)).forEach((n) => puces.append(puceCommune(n, true)));
    ecrireZone(actives);
  } catch { puces.innerHTML = ""; zone.classList.remove("cache-js"); }
}
document.getElementById("ajouter-commune").onclick = () => {
  const champ = document.getElementById("autre-commune"), nom = champ.value.trim();
  if (!nom) return;
  if (puces.querySelector(".aide")) puces.innerHTML = "";
  puces.append(puceCommune(nom, true)); ecrireZone([...choisies(), nom]); champ.value = "";
};
document.getElementById("autre-commune").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); document.getElementById("ajouter-commune").click(); } });
if (choisies().length) { puces.innerHTML = ""; choisies().forEach((n) => puces.append(puceCommune(n, true))); }

// ---------- Horaires ----------
form.querySelectorAll("[data-horaires]").forEach((b) => (b.onclick = () => {
  form.querySelectorAll("[data-horaires]").forEach((x) => x.classList.remove("actif"));
  b.classList.add("actif"); document.getElementById("horaires").value = b.dataset.horaires; sauver();
}));

// ---------- Services proposés selon le métier ----------
const services = document.getElementById("services"), pucesServices = document.getElementById("puces-services");
function proposerServices() {
  const m = sansAccents($("[name=metier]").value);
  const cle = Object.keys(SUGGESTIONS).find((k) => m.includes(k));
  pucesServices.innerHTML = "";
  (cle ? SUGGESTIONS[cle] : []).forEach((s) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "puce"; b.textContent = s;
    const lignes = () => services.value.split("\n").map((x) => x.trim()).filter(Boolean);
    if (lignes().includes(s)) b.classList.add("actif");
    b.onclick = () => {
      const l = lignes().filter((x) => x !== s);
      if (!b.classList.contains("actif")) l.push(s);
      b.classList.toggle("actif"); services.value = l.join("\n"); services.classList.remove("invalide"); sauver();
    };
    pucesServices.append(b);
  });
}
$("[name=metier]").addEventListener("change", proposerServices);
proposerServices();

// ---------- Style et couleurs ----------
const blocCouleurs = document.getElementById("bloc-couleurs");
const cp = $("[name=couleur_principale]"), ca = $("[name=couleur_accent]");
function majApercus() {
  document.querySelectorAll(".carte-style").forEach((c) => { c.style.setProperty("--sp", cp.value); c.style.setProperty("--sa", ca.value); });
  blocCouleurs.style.display = $("[name=style]:checked")?.value === "auto" ? "none" : "";
}
form.querySelectorAll("[name=style]").forEach((r) => r.addEventListener("change", majApercus));
[cp, ca].forEach((c) => c.addEventListener("input", () => { form.querySelectorAll(".pastille").forEach((x) => x.classList.remove("actif")); majApercus(); }));
form.querySelectorAll(".pastille").forEach((b) => (b.onclick = () => {
  cp.value = b.dataset.p; ca.value = b.dataset.a;
  form.querySelectorAll(".pastille").forEach((x) => x.classList.toggle("actif", x === b));
  majApercus(); sauver();
}));
majApercus();

// ---------- Récapitulatif ----------
function recapituler() {
  const v = (n) => (form.querySelector("[name=" + n + "]:checked") || form.querySelector("[name=" + n + "]"))?.value || "";
  const lignes = [
    ["Formule", form.querySelector("[name=formule]:checked")?.closest("label").querySelector("strong").textContent],
    ["Entreprise", v("nom") + " · " + v("metier")],
    ["Adresse", v("adresse") + ", " + v("code_postal") + " " + v("ville") + (enFrance() ? "" : ", " + pays.options[pays.selectedIndex].text)],
    ["Contact", v("telephone") + " · " + v("email")],
    ["Secteur", choisies().length + " commune(s)"],
    ["Services", services.value.split("\n").filter(Boolean).length + " service(s)"],
    ["Animation 3D", form.querySelector("[name=animation]").checked ? "Oui" : "Non"],
  ];
  const dl = document.createElement("dl");
  lignes.forEach(([k, x]) => { const dt = document.createElement("dt"), dd = document.createElement("dd"); dt.textContent = k; dd.textContent = x || "—"; dl.append(dt, dd); });
  const r = document.getElementById("recap"); r.innerHTML = ""; r.append(dl);
}

afficher(0);
`;
