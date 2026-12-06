import { defineConfig } from "astro/config";

// Site commercial de l'entreprise (offres, exemples, commande).
export default defineConfig({
  outDir: "./dist",
  build: { format: "directory" },
});
