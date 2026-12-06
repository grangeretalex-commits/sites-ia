// Nettoyage du questionnaire et choix automatique du style, utilisés par generer.mjs (et testés).

// Corrige la saisie : majuscules (« jojo », « FRONTIGNAN »), réponses vides ou de remplissage (« moi », « - »).
export function casse(s) {
  if (!s || /[a-zà-ÿ]/.test(s) && /[A-ZÀ-Þ]/.test(s)) return s; // déjà en casse mixte : on garde
  const petits = new Set(["de", "du", "des", "la", "le", "les", "et", "à", "au", "aux", "sur", "en", "sous"]);
  return s
    .toLowerCase()
    .split(/(\s+|-|')/)
    .map((m, i) => (i > 0 && petits.has(m) ? m : m.charAt(0).toUpperCase() + m.slice(1)))
    .join("");
}
export function nettoyerQuestionnaire(q) {
  const e = { ...q.entreprise };
  const vide = (v) => !v || /^(moi|moi-m[eê]me|-+|\.+|x+|n\/?a|aucun|rien|\?+)$/i.test(String(v).trim());
  for (const k of ["nom", "ville", "dirigeant", "adresse"]) if (typeof e[k] === "string") e[k] = casse(e[k].trim());
  if (typeof e.metier === "string" && e.metier === e.metier.toUpperCase()) e.metier = e.metier.toLowerCase();
  for (const k of ["dirigeant", "forme_juridique", "siret"]) if (vide(e[k])) delete e[k];
  if (e.adresse && e.ville && e.adresse.toLowerCase() === e.ville.toLowerCase()) e.adresse = e.ville;
  if ((e.pays ?? "FR") === "FR" && typeof e.telephone === "string" && /^0\d{9}$/.test(e.telephone.replace(/\s/g, ""))) {
    e.telephone = e.telephone.replace(/\s/g, "").replace(/(\d{2})(?=\d)/g, "$1 ");
  }
  return { ...q, entreprise: e };
}

// « Laisser choisir » : style et couleurs adaptés au métier.
const AMBIANCES = [
  { mots: /vetement|pret-a-porter|pret a porter|friperie|boutique|lingerie|habillement|\bmode\b/, style: "epure", couleurs: { principale: "#2b2b2b", accent: "#c0896b" } },
  { mots: /paysag|jardin|elag|bois|menuis|charpent|ebenist|apicult|ferme|bio|fleur|nature|potier|ceram/, style: "nature", couleurs: { principale: "#2f5d3a", accent: "#d9a441" } },
  { mots: /archit|decorat|interieur|joaill|bijout|avocat|notaire|patrimoine|immobil|luxe|vin|caviste|tailleur|couture|galerie/, style: "prestige", couleurs: { principale: "#1c1c1c", accent: "#c8a45c" } },
  { mots: /food|pizz|burger|snack|coach|sport|fitness|demenag|auto|garage|moto|velo|depann|nettoy|tatou|barber|evenement|dj/, style: "energique", couleurs: { principale: "#1d3fd6", accent: "#ffcf24" } },
  { mots: /coiff|esthet|beaute|bien-etre|massag|spa|boulang|patiss|restaur|traiteur|cafe|epicer|chambre|gite|fleuriste|photograph/, style: "chaleureux", couleurs: { principale: "#8a3b2e", accent: "#e9b872" } },
  { mots: /medec|kine|infirm|dentist|osteo|psych|comptab|conseil|informat|assur|formation|cabinet/, style: "epure", couleurs: { principale: "#16425b", accent: "#2bb3a3" } },
];
export function ambiance(metier) {
  const m = (metier || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return AMBIANCES.find((a) => a.mots.test(m)) ?? { style: "moderne", couleurs: { principale: "#1f4e79", accent: "#f2a900" } };
}
