// robots.txt : tout est indexable, avec le plan du site.
import type { APIRoute } from "astro";
import { site as contenu } from "../site";

// Démo de prospection : rien n'est indexé.
export const GET: APIRoute = ({ site }) =>
  new Response(contenu.demo ? "User-agent: *\nDisallow: /\n" : `User-agent: *\nAllow: /\n${site ? `\nSitemap: ${new URL("/sitemap.xml", site)}\n` : ""}`, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
