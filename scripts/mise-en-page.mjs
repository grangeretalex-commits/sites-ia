// Mise en page de chaque site : deux clients du même métier, avec le même style, n'ont pas le même site.
// Le choix est fixe pour un site (il dépend de son adresse), suit son style et son métier,
// et peut être imposé dans la fiche du site (champ « mise_en_page »).

export const OPTIONS = {
  // Haut de page : carte d'infos à côté du titre, titre centré, mise en page de magazine, grande image plein écran.
  hero: ["carte", "centre", "magazine", "plein"],
  // Services : cartes en grille, liste numérotée, titre fixe à gauche et services en colonne.
  services: ["grille", "liste", "colonne"],
  // Barre du haut : classique, logo centré sur deux lignes, barre flottante arrondie.
  entete: ["classique", "centre", "flottant"],
  // Transition sous le haut de page : droite, vague, biseau, bande défilante des services.
  decor: ["droit", "vague", "biseau", "defilant"],
  // Ordre des sections : services d'abord, présentation d'abord, ou avis clients tout de suite après les services.
  ordre: ["classique", "presentation", "confiance"],
};

const sansAccents = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Famille de métier (même découpage que le vocabulaire du site).
export const FAMILLES = [
  ["boutique", /vetement|pret-a-porter|pret a porter|friperie|boutique|lingerie|chaussur|maroquin|concept store|depot-vente|textile|\bmode\b|habillement/],
  ["restaurant", /restaur|pizz|brasser|bistro|creper|traiteur|cafe|bar a|burger|snack|food|cantine|sushi|kebab|boulang|patiss|glacier/],
  ["salon", /coiff|barb|esthet|beaute|ongl|manucur|massag|spa|institut|maquill|tatou/],
  ["atelier", /garag|carross|mecani|auto|moto|velo|pneu|controle tech|cordonn/],
  ["coach", /coach|sport|fitness|yoga|pilates|danse|cours|professeur|prof |musique|formation|natation|boxe/],
];
export function familleDuMetier(metier) {
  const m = sansAccents(metier ?? "");
  return FAMILLES.find(([, r]) => r.test(m))?.[0] ?? "chantier";
}

// Ce qui va bien à chaque style (les premiers reviennent plus souvent).
const PAR_STYLE = {
  moderne: { hero: ["carte", "plein", "magazine", "centre"], services: ["grille", "colonne", "liste"], entete: ["classique", "flottant"], decor: ["droit", "biseau", "defilant", "vague"] },
  chaleureux: { hero: ["carte", "centre", "plein", "magazine"], services: ["grille", "colonne", "liste"], entete: ["classique", "centre", "flottant"], decor: ["vague", "droit", "defilant"] },
  epure: { hero: ["magazine", "centre", "carte"], services: ["liste", "grille", "colonne"], entete: ["classique", "centre"], decor: ["droit", "defilant"] },
  nature: { hero: ["centre", "plein", "carte", "magazine"], services: ["grille", "colonne", "liste"], entete: ["flottant", "classique", "centre"], decor: ["vague", "droit"] },
  prestige: { hero: ["magazine", "plein", "centre"], services: ["liste", "colonne"], entete: ["centre", "classique"], decor: ["droit", "biseau"] },
  energique: { hero: ["plein", "centre", "carte"], services: ["grille", "liste", "colonne"], entete: ["classique", "flottant"], decor: ["biseau", "defilant", "droit"] },
};

// Ce qui va bien à chaque métier (ajouté aux préférences du style).
const PAR_FAMILLE = {
  chantier: { hero: ["carte"], services: ["grille"] },
  restaurant: { hero: ["plein", "magazine"], services: ["liste"], ordre: ["confiance"] },
  salon: { hero: ["centre", "magazine"], services: ["liste", "colonne"] },
  atelier: { hero: ["carte", "plein"], services: ["colonne"] },
  coach: { hero: ["centre", "plein"], services: ["colonne"], ordre: ["presentation"] },
  boutique: { hero: ["magazine", "plein"], services: ["grille"], ordre: ["presentation"] },
};

// Empreinte stable d'un texte (FNV-1a 32 bits).
function empreinte(texte) {
  let h = 0x811c9dc5;
  for (const c of texte) {
    h ^= c.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

// Tirage pondéré : les premiers choix comptent plus (poids décroissants), les doublons s'additionnent.
function tirer(cle, candidats) {
  const poids = new Map();
  candidats.forEach((c, i) => poids.set(c, (poids.get(c) ?? 0) + Math.max(1, 4 - i)));
  const total = [...poids.values()].reduce((a, b) => a + b, 0);
  let r = empreinte(cle) % total;
  for (const [c, p] of poids) {
    if (r < p) return c;
    r -= p;
  }
  return candidats[0];
}

/** Mise en page complète d'un site : choix imposés dans la fiche, sinon choix automatique. */
export function miseEnPage(site) {
  const impose = site.mise_en_page ?? {};
  const style = PAR_STYLE[site.style] ?? PAR_STYLE.moderne;
  const famille = PAR_FAMILLE[familleDuMetier(site.entreprise?.metier)];
  const avecPhoto = !!site.photos?.accueil;
  const avecAvis = (site.avis?.length ?? 0) >= 2;
  const choix = {};
  for (const [dimension, possibles] of Object.entries(OPTIONS)) {
    if (possibles.includes(impose[dimension])) { choix[dimension] = impose[dimension]; continue; }
    let candidats = [...(style[dimension] ?? (dimension === "ordre" ? ["classique", "presentation"] : possibles)), ...(famille[dimension] ?? [])];
    if (dimension === "hero" && avecPhoto) candidats.unshift("plein");
    if (dimension === "ordre" && avecAvis) candidats.push("confiance");
    // Avis mis en avant seulement quand il y en a vraiment.
    if (dimension === "ordre" && !avecAvis) candidats = candidats.filter((c) => c !== "confiance");
    choix[dimension] = tirer(`${site.slug}:${dimension}`, candidats);
  }
  return choix;
}
