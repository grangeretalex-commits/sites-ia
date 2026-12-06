// Références juridiques selon le pays de l'entreprise (France, Belgique, Luxembourg).
// Modèles à faire valider par un juriste.
export type Pays = "FR" | "BE" | "LU";
interface Droit {
  identifiant: string; // numéro d'immatriculation de l'entreprise
  autorite: string; // autorité de protection des données
  retractation: string;
  conformite: string;
  occasion: string; // garantie des articles d'occasion
  vices: string;
  mediateur: string | null; // médiateur de la consommation (null : à compléter)
  loi: string;
}
export const DROITS: Record<Pays, Droit> = {
  FR: {
    identifiant: "SIRET",
    autorite: "la CNIL (cnil.fr)",
    retractation: "articles L221-18 et suivants du Code de la consommation",
    conformite: "articles L217-3 et suivants du Code de la consommation",
    occasion: "pour les articles d'occasion, les défauts qui apparaissent dans les 12 mois suivant la délivrance sont présumés exister au moment de la délivrance",
    vices: "articles 1641 et suivants du Code civil",
    mediateur: null,
    loi: "Le droit français s'applique.",
  },
  BE: {
    identifiant: "Numéro d'entreprise (BCE)",
    autorite: "l'Autorité de protection des données (autoriteprotectiondonnees.be)",
    retractation: "articles VI.47 et suivants du Code de droit économique",
    conformite: "articles 1649bis et suivants de l'ancien Code civil",
    occasion: "pour les articles d'occasion, la durée de la garantie est fixée à un an à compter de la délivrance, ce que vous acceptez en commandant",
    vices: "articles 1641 et suivants de l'ancien Code civil",
    mediateur: "le Service de médiation pour le consommateur (mediationconsommateur.be)",
    loi: "Le droit belge s'applique.",
  },
  LU: {
    identifiant: "Numéro RCS",
    autorite: "la CNPD (cnpd.public.lu)",
    retractation: "articles L.222-9 et suivants du Code de la consommation",
    conformite: "articles L.212-1 et suivants du Code de la consommation",
    occasion: "",
    vices: "articles 1641 et suivants du Code civil",
    mediateur: "le Service national du Médiateur de la consommation (guichet.public.lu)",
    loi: "Le droit luxembourgeois s'applique.",
  },
};
export const droitDu = (pays?: string): Droit => DROITS[(pays as Pays) in DROITS ? (pays as Pays) : "FR"];
