// Vérifications rapides lancées avant chaque mise en ligne (node --test).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Site } from "../scripts/schema.mjs";
import { nettoyerQuestionnaire, casse, ambiance } from "../scripts/nettoyage.mjs";

test("chaque fichier client est un site valide", () => {
  const fichiers = fs.readdirSync("clients").filter((f) => f.endsWith(".site.json"));
  assert.ok(fichiers.length > 0);
  const slugs = new Set();
  for (const f of fichiers) {
    const site = Site.parse(JSON.parse(fs.readFileSync(path.join("clients", f), "utf8")));
    assert.ok(!slugs.has(site.slug), `slug en double : ${site.slug}`);
    slugs.add(site.slug);
  }
});

test("la saisie du client est remise au propre", () => {
  const e = nettoyerQuestionnaire({
    entreprise: { nom: "jojo", ville: "FRONTIGNAN", dirigeant: "MOI", adresse: "frontignan", metier: "PLONGEUR", telephone: "0628066139" },
  }).entreprise;
  assert.equal(e.nom, "Jojo");
  assert.equal(e.ville, "Frontignan");
  assert.equal(e.metier, "plongeur");
  assert.equal(e.telephone, "06 28 06 61 39");
  assert.equal(e.dirigeant, undefined);
  assert.equal(casse("SAINT-JEAN-DE-LUZ"), "Saint-Jean-de-Luz");
  assert.equal(casse("Plomberie McDonald"), "Plomberie McDonald"); // casse mixte : inchangée
});

test("le style automatique suit le métier", () => {
  assert.equal(ambiance("Paysagiste").style, "nature");
  assert.equal(ambiance("Architecte d'intérieur").style, "prestige");
  assert.equal(ambiance("Coach sportif").style, "energique");
  assert.equal(ambiance("Coiffeuse").style, "chaleureux");
  assert.equal(ambiance("Plombier").style, "moderne");
});

test("le questionnaire de commande s'affiche avec toutes ses étapes", async () => {
  const { pageQuestionnaire, STYLES } = await import("../workers/commandes/src/questionnaire.js");
  const html = pageQuestionnaire("Test", { essentiel: "Essentiel (1 € + 1 €/mois)", pro: "Pro (2 € + 2 €/mois)", premium: "Premium (3 € + 3 €/mois)" });
  assert.equal((html.match(/class="etape"/g) || []).length, 5);
  for (const s of Object.keys(STYLES)) assert.ok(html.includes(`value="${s}"`), `style absent : ${s}`);
  for (const champ of ["nom", "metier", "adresse", "code_postal", "ville", "telephone", "email", "services", "consentement"]) {
    assert.ok(html.includes(`name="${champ}"`), `champ absent : ${champ}`);
  }
});
