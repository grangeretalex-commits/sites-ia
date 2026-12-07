// Articles de la boutique lus au moment de la construction, pour créer une vraie page par article
// (/boutique/<id>-<nom>/) que Google peut lire et proposer dans ses résultats.
// Le service des commandes relance la construction du site quand les articles changent (cron horaire).
// Si le service ne répond pas, le site est construit sans ces pages (la boutique marche comme avant).
import { apiSite, boutique } from "./site";

export type Declinaison = { id: number; taille: string; couleur: string; stock: number };
export type Article = {
  id: number; nom: string; description: string; categorie: string; prix: number; prix_barre: number | null;
  etat?: string | null; marque?: string | null; declinaisons: Declinaison[]; photos: number[];
};
export type Catalogue = { mode: "unique" | "stock"; articles: Article[]; livraison: { retours_jours?: number } };

async function charger(): Promise<Catalogue | null> {
  if (!boutique) return null;
  try {
    const r = await fetch(`${apiSite}/boutique`, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`réponse ${r.status}`);
    return (await r.json()) as Catalogue;
  } catch (e) {
    console.warn(`Catalogue indisponible pendant la construction (${(e as Error).message}) : pages articles non créées.`);
    return null;
  }
}

export const catalogue = await charger();
export const articlesPublies: Article[] = catalogue?.articles ?? [];
export const modeUnique = catalogue?.mode === "unique";

const sansAccents = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
export const cheminArticle = (a: Pick<Article, "id" | "nom">) =>
  `/boutique/${a.id}-${sansAccents(a.nom).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "article"}/`;
export const photoArticle = (id: number) => `${apiSite}/boutique/photo/${id}`;
export const prixTexte = (c: number) => `${(c / 100).toFixed(2).replace(".", ",").replace(",00", "")} €`;
