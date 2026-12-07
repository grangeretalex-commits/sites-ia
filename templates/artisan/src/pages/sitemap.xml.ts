// Plan du site pour Google : accueil, pages de services (formule Premium), mentions légales, boutique et ses articles.
import type { APIRoute } from "astro";
import { site as contenu, boutique } from "../site";
import { articlesPublies, cheminArticle } from "../catalogue";

export const GET: APIRoute = ({ site }) => {
  const base = site ?? new URL("http://localhost/");
  const chemins = ["/", ...(contenu.textes.pages_services ?? []).map((p) => `/services/${p.slug}/`), "/mentions-legales/", ...(boutique ? ["/boutique/", ...articlesPublies.map(cheminArticle), "/conditions-generales-de-vente/", "/retours/"] : [])];
  const jour = new Date().toISOString().slice(0, 10);
  const urls = chemins
    .map((c) => `  <url><loc>${new URL(c, base)}</loc><lastmod>${jour}</lastmod><priority>${c === "/" ? "1.0" : "0.6"}</priority></url>`)
    .join("\n");
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`, {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
};
