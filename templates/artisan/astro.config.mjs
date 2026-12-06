import { defineConfig } from "astro/config";

export default defineConfig({
  outDir: process.env.OUT_DIR ?? "./dist",
  // Domaine du client, utilisé pour les URL canoniques.
  site: process.env.SITE_URL,
  build: { format: "directory" },
});
