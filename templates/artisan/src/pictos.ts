// Pictogrammes (trait, 24×24) : choisis d'après le titre de chaque service,
// sinon d'après le métier, pour qu'un salon de coiffure n'affiche pas une clé à molette.
import { site } from "./site";
import { voc } from "./vocabulaire";

const P = {
  cle: '<path d="M14.7 6.3a4 4 0 0 0 5 5L22 13.6 13.6 22l-2.3-2.3a4 4 0 0 0-5-5L2 10.4 10.4 2z"/>',
  bouclier: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
  maison: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
  horloge: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>',
  eclair: '<path d="M13 2 3 14h9l-1 8 10-12h-9z"/>',
  coche: '<path d="M20 6 9 17l-5-5"/>',
  goutte: '<path d="M12 2.7s6 6.4 6 11a6 6 0 0 1-12 0c0-4.6 6-11 6-11z"/><path d="M9.5 14a2.5 2.5 0 0 0 2.5 2.5"/>',
  flamme: '<path d="M12 22a7 7 0 0 0 7-7c0-4-3-6-4-9-1 2-2 3-3.5 3.5C11 7 11 4 9 2 8 6 5 9 5 15a7 7 0 0 0 7 7z"/>',
  bain: '<path d="M3 12h18v3a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5z"/><path d="M6 12V5a2 2 0 0 1 4 0"/><path d="m7 20-1 2M17 20l1 2"/>',
  ampoule: '<path d="M9 18h6M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/>',
  prise: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M9 9v3M15 9v3"/><path d="M9.5 16a3 3 0 0 1 5 0"/>',
  tableau: '<rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M8 7h8M8 11h2M14 11h2M8 15h2M14 15h2"/>',
  borne: '<path d="M5 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h14"/><path d="M15 9h2a2 2 0 0 1 2 2v5a1.5 1.5 0 0 0 3 0V8l-3-3"/><path d="m10 7-2 4h3l-2 4"/>',
  flocon: '<path d="M12 2v20M2 12h20M5 5l14 14M19 5 5 19"/>',
  fenetre: '<rect x="4" y="3" width="16" height="18" rx="1"/><path d="M12 3v18M4 12h16"/>',
  porte: '<path d="M6 21V3h12v18"/><path d="M3 21h18"/><path d="M15 12v.01"/>',
  escalier: '<path d="M3 20h5v-5h5v-5h5V5h3"/>',
  placard: '<rect x="4" y="3" width="16" height="18" rx="1"/><path d="M12 3v18M10 11v2M14 11v2"/>',
  cuisine: '<rect x="3" y="10" width="18" height="11" rx="1"/><path d="M3 15h18M12 10v11"/><path d="M6 3h4v4H6zM14 6h4"/>',
  rouleau: '<rect x="3" y="3" width="15" height="6" rx="1"/><path d="M18 6h3v6h-9v3"/><rect x="10" y="15" width="4" height="7" rx="1"/>',
  briques: '<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M3 9.3h18M3 14.6h18M9 4v5.3M15 9.3v5.3M9 14.6V20"/>',
  carrelage: '<rect x="3" y="3" width="18" height="18" rx="1"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/>',
  toit: '<path d="M2 13 12 4l10 9"/><path d="M5 11v10h14V11"/><path d="M16 6V3h3v6"/>',
  couches: '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 12 10 5 10-5M2 17l10 5 10-5"/>',
  cle2: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M14 9l2 2"/>',
  feuille: '<path d="M11 20A7 7 0 0 1 4 13c0-6 6-10 16-10 0 10-4 16-10 16z"/><path d="M4 21c3-6 7-9 11-11"/>',
  camion: '<path d="M2 6h11v11H2zM13 10h5l3 3v4h-8"/><circle cx="6.5" cy="17.5" r="2"/><circle cx="17" cy="17.5" r="2"/>',
  document: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
  ciseaux: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12"/>',
  pinceau: '<path d="M9.1 14.9 3 21"/><path d="m14 4 6 6-7.5 7.5a3 3 0 0 1-4.2 0l-1.8-1.8a3 3 0 0 1 0-4.2z"/>',
  etincelles: '<path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 3v4M17 5h4M5 17v4M3 19h4"/>',
  coeur: '<path d="M12 21s-8-5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 6-8 11-8 11z"/>',
  couverts: '<path d="M4 2v7a3 3 0 0 0 6 0V2M7 2v20"/><path d="M18 22V2c-2.5 1-4 4-4 8h4"/>',
  poisson: '<path d="M6.5 12c3-5 9-6.5 13-3.5 1 .8 2 2 2.5 3.5-.5 1.5-1.5 2.7-2.5 3.5-4 3-10 1.5-13-3.5z"/><path d="M6.5 12 2 8v8z"/><path d="M17 11v.01"/>',
  verre: '<path d="M8 2h8l-1 7a3 3 0 0 1-6 0z"/><path d="M12 12v9M8 21h8"/>',
  menu: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>',
  groupe: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14a5 5 0 0 1 6 5"/>',
  sac: '<path d="M5 8h14l-1 13H6z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
  tshirt: '<path d="M8 3 3 6l2 5 3-1v11h8V10l3 1 2-5-5-3a4 4 0 0 1-8 0z"/>',
  cintre: '<path d="M12 7a2 2 0 1 1 2-2"/><path d="M12 7v2L3 16a1 1 0 0 0 .6 1.8h16.8A1 1 0 0 0 21 16l-9-7"/>',
  robe: '<path d="M9 3h6l-1 5 5 13H5l5-13z"/>',
  gateau: '<path d="M4 21h16v-8H4z"/><path d="M4 16c2 1 4 1 6 0s4-1 6 0 3 1 4 0"/><path d="M12 13V9M12 6v.01"/>',
  tasse: '<path d="M4 8h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M17 10h1.5a2.5 2.5 0 0 1 0 5H17"/><path d="M8 2v3M12 2v3"/>',
  voiture: '<path d="M5 17H3v-5l2-5h14l2 5v5h-2"/><path d="M3 12h18"/><circle cx="7.5" cy="17" r="2"/><circle cx="16.5" cy="17" r="2"/><path d="M9.5 17h5"/>',
  pneu: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5"/><path d="M12 3v5.5M12 15.5V21M3 12h5.5M15.5 12H21"/>',
  compteur: '<path d="M3.5 17a9 9 0 1 1 17 0"/><path d="m12 13 4-5"/><circle cx="12" cy="14" r="1.5"/>',
  controle: '<rect x="5" y="4" width="14" height="18" rx="2"/><path d="M9 2h6v4H9z"/><path d="m9 14 2 2 4-4"/>',
  velo: '<circle cx="5.5" cy="17" r="3.5"/><circle cx="18.5" cy="17" r="3.5"/><path d="M5.5 17 9 9h6l3.5 8M9 9l3 8 3-8M8 5h3"/>',
  haltere: '<path d="M6.5 6.5v11M17.5 6.5v11M3 9.5v5M21 9.5v5M6.5 12h11"/>',
  soleil: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  cible: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  immeuble: '<path d="M4 21V5l8-3v19M12 9h8v12"/><path d="M8 8v.01M8 12v.01M8 16v.01M16 13v.01M16 17v.01"/><path d="M2 21h20"/>',
  note: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  livre: '<path d="M2 4h7a3 3 0 0 1 3 3v14a2 2 0 0 0-2-2H2zM22 4h-7a3 3 0 0 0-3 3v14a2 2 0 0 1 2-2h8z"/>',
  ecran: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
  pomme: '<path d="M12 7c-2-2-7-1.5-7 4 0 5 3 10 5 10 1 0 1.5-.5 2-.5s1 .5 2 .5c2 0 5-5 5-10 0-5.5-5-6-7-4z"/><path d="M12 7c0-2 1-4 3-5"/>',
};
type Nom = keyof typeof P;

// Mots du titre (ou de la description) d'un service -> pictogramme, du plus précis au plus général.
const REGLES: [RegExp, Nom][] = [
  [/robe|jupe/, "robe"],
  [/t-shirt|tee-shirt|chemise|pull|sweat|haut|pantalon|jean|veste|manteau|vetement|pret-a-porter|homme|femme|enfant/, "tshirt"],
  [/accessoire|sac|maroquin|ceinture|chaussure|basket|bijou/, "sac"],
  [/nouveaute|collection|tendance|friperie|seconde main|depot-vente/, "cintre"],
  [/fuite|debouch|canalis|plomberie|evier|robinet|eau pluv/, "goutte"],
  [/chauffe.?eau|ballon|chaudiere|chauffag|poele|cheminee|pompe a chaleur|radiateur/, "flamme"],
  [/salle de bain|douche|baignoire|sanitaire|wc/, "bain"],
  [/borne|recharge|vehicule electrique|voiture electrique/, "borne"],
  [/tableau electrique|tableau/, "tableau"],
  [/prise|interrupteur/, "prise"],
  [/eclairage|lumiere|luminaire|ampoule/, "ampoule"],
  [/mise aux normes|securite|alarme|protection|garantie/, "bouclier"],
  [/clim|froid|frigo/, "flocon"],
  [/fenetre|vitr|volet/, "fenetre"],
  [/porte|portail/, "porte"],
  [/escalier/, "escalier"],
  [/dressing|placard|rangement|meuble|agencement/, "placard"],
  [/cuisine.*(sur mesure|amenag|equip|pose)|sur mesure/, "cuisine"],
  [/peinture|peindre|enduit|papier peint|ravalement/, "rouleau"],
  [/macon|mur|beton|terrass|brique|parpaing/, "briques"],
  [/carrel|faience|sol/, "carrelage"],
  [/toit|couverture|tuile|zinguer|gouttiere|charpente/, "toit"],
  [/isolation|isoler|combles|placo|plaqu/, "couches"],
  [/serrur|cle |cles |ouverture de porte|blindage/, "cle2"],
  [/jardin|paysag|haie|pelouse|tonte|elagage|espaces? verts|plante|bien-etre|yoga|relaxation/, "feuille"],
  [/demenag|livraison|transport/, "camion"],
  [/devis|etude|conseil|diagnostic immobilier|administratif/, "document"],
  [/renovation|renover|maison|travaux|extension/, "maison"],
  [/coupe|barbe|coiff|brushing|chignon/, "ciseaux"],
  [/couleur|meche|balayage|coloration|maquillage/, "pinceau"],
  [/soin|esthetique|beaute|massage|epilation|manucure|ongle|visage/, "etincelles"],
  [/mariage|soiree|evenement|ceremonie|fete/, "coeur"],
  [/poisson|coquillage|fruits de mer|huitre|crustace|sushi/, "poisson"],
  [/vin|bar|cocktail|apero|boisson|biere/, "verre"],
  [/carte|menu/, "menu"],
  [/privatis|groupe|collectif|equipe|famille|seminaire/, "groupe"],
  [/emporter|click|commande en ligne/, "sac"],
  [/pain|patiss|gateau|dessert|viennois|boulang/, "gateau"],
  [/cafe|the |petit.?dejeuner|brunch/, "tasse"],
  [/plonge|cuisine|repas|plat|dejeuner|diner|traiteur|restaur/, "couverts"],
  [/pneu|frein|roue|parallelisme|geometrie/, "pneu"],
  [/diagnostic|electronique|valise|voyant/, "compteur"],
  [/controle technique|controle/, "controle"],
  [/velo|cycle|trottinette/, "velo"],
  [/carross|vidange|entretien auto|revision|voiture|vehicule|automobile|moto/, "voiture"],
  [/individuel|musculation|remise en forme|fitness|sport|seance/, "haltere"],
  [/exterieur|plein air|parc/, "soleil"],
  [/personnalis|objectif|programme|sur.?mesure/, "cible"],
  [/entreprise|bureau|professionnel|commerce/, "immeuble"],
  [/nutrition|alimentation|dietet/, "pomme"],
  [/musique|chant|piano|guitare/, "note"],
  [/cours|formation|soutien|lecon/, "livre"],
  [/informatique|ordinateur|site|numerique/, "ecran"],
  [/urgence|depannage|24h|rapide/, "eclair"],
  [/entretien|reparation|maintenance|installation|pose/, "cle"],
];

// Pictogrammes de secours, par métier, quand aucun mot ne correspond.
const PAR_FAMILLE: Record<string, Nom[]> = {
  chantier: ["cle", "bouclier", "maison", "horloge", "eclair", "coche"],
  salon: ["ciseaux", "etincelles", "pinceau", "coeur", "horloge", "coche"],
  restaurant: ["couverts", "menu", "verre", "groupe", "sac", "tasse"],
  atelier: ["voiture", "cle", "pneu", "compteur", "controle", "horloge"],
  coach: ["haltere", "cible", "groupe", "soleil", "coeur", "horloge"],
  boutique: ["cintre", "tshirt", "sac", "etincelles", "coeur", "camion"],
};

const sansAccents = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Pictogramme de chaque service, sans doublon tant que c'est possible. */
export function pictosServices(services: { titre: string; description: string }[], famille: string): Nom[] {
  const pris = new Set<Nom>();
  const secours = PAR_FAMILLE[famille] ?? PAR_FAMILLE.chantier;
  return services.map((s) => {
    const titre = ` ${sansAccents(s.titre)} `;
    const texte = ` ${sansAccents(s.description)} `;
    const candidats = [
      ...REGLES.filter(([r]) => r.test(titre)).map(([, n]) => n),
      ...REGLES.filter(([r]) => r.test(texte)).map(([, n]) => n),
      ...secours,
    ];
    const choix = candidats.find((n) => !pris.has(n)) ?? candidats[0];
    pris.add(choix);
    return choix;
  });
}

const svg = (contenu: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${contenu}</svg>`;

const choisis = pictosServices(site.textes.services, voc.famille);
/** Pictogramme du service n° i du site. */
export const icone = (i: number) => svg(P[choisis[i] ?? PAR_FAMILLE.chantier[i % 6]]);
export const coche = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
