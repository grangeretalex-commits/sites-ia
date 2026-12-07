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
  for (const champ of ["nom", "metier", "pays", "adresse", "code_postal", "ville", "telephone", "email", "services", "consentement"]) {
    assert.ok(html.includes(`name="${champ}"`), `champ absent : ${champ}`);
  }
  // Le script de la page doit être du JavaScript valide (une erreur bloque tout le questionnaire).
  for (const [, code] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) assert.doesNotThrow(() => new Function(code));
});

test("e-mails : HTML échappé, version texte complète", async () => {
  const { courriel } = await import("../workers/commandes/src/email.js");
  const m = courriel({ marque: "Test", sujet: "S", titre: "<script>x</script>", details: [["Nom", "A & B"], ["Vide", ""]], boutons: [{ texte: "Ouvrir", url: "https://exemple.fr/?a=1&b=2" }] });
  assert.ok(!m.html.includes("<script>x"));
  assert.ok(m.html.includes("A &amp; B"));
  assert.ok(!m.texte.includes("Vide"));
  assert.ok(m.texte.includes("Ouvrir : https://exemple.fr/?a=1&b=2"));
});

test("agenda : plages, créneaux libres et créneaux pris", async () => {
  const { lirePlages, calculerCreneaux } = await import("../workers/commandes/src/agenda.js");
  assert.deepEqual(lirePlages("09:00-12:00, 14h-18h30, nimporte"), [[540, 720], [840, 1110]]);
  // Lundi 7 décembre 2026, 10 h à Paris.
  const maintenant = new Date("2026-12-07T09:00:00Z");
  const agenda = { actif: 1, duree: 60, delai: 1, horizon: 7, plages: JSON.stringify({ 2: "09:00-12:00", 6: "10:00-11:00" }) };
  const r = calculerCreneaux(agenda, [{ date_souhaitee: "2026-12-08", heure: "10:00" }], maintenant);
  assert.equal(r.jours[0].date, "2026-12-08"); // mardi
  assert.deepEqual(r.jours[0].heures, ["09:00", "11:00"]);
  assert.equal(r.jours[1].date, "2026-12-12"); // samedi
  assert.equal(calculerCreneaux({ ...agenda, actif: 0 }, [], maintenant), null);
});

test("démo prospect : questionnaire complet, commune et voisines", async () => {
  const { questionnaireDemo, commune, servicesProposes } = await import("../workers/commandes/src/demos.js");
  assert.ok(servicesProposes("Électricien").length > 2);
  const reel = globalThis.fetch;
  globalThis.fetch = async (u) => ({
    json: async () =>
      String(u).includes("/departements/")
        ? [
            { nom: "Frontignan", code: "34108", centre: { coordinates: [3.75, 43.45] } },
            { nom: "Sète", code: "34301", centre: { coordinates: [3.69, 43.4] } },
            { nom: "Lodève", code: "34142", centre: { coordinates: [3.31, 43.73] } },
          ]
        : [{ nom: "Frontignan", code: "34108", codesPostaux: ["34110"], centre: { coordinates: [3.75, 43.45] } }],
  });
  try {
    const c = await commune("frontignan");
    assert.deepEqual(c, { nom: "Frontignan", code_postal: "34110", voisines: ["Sète", "Lodève"] });
  } finally {
    globalThis.fetch = reel;
  }
  const q = questionnaireDemo({ nom: "Plomberie Test", metier: "Plombier", ville: "Frontignan", code_postal: "34110", telephone: "0600000000", voisines: ["Sète"] });
  assert.equal(q.demo.pour, "Plomberie Test");
  assert.deepEqual(q.entreprise.zone_intervention, ["Frontignan", "Sète"]);
  assert.match(q.reponses.services, /chauffe-eau/);
  Site.parse({ slug: "demo-x", demo: q.demo, entreprise: q.entreprise, couleurs: q.couleurs, textes: JSON.parse(fs.readFileSync("clients/demo-style-3d.site.json", "utf8")).textes });
});

test("avis Google : seules les adresses Google sont acceptées", async () => {
  const { lienGoogleValide } = await import("../workers/commandes/src/dynamique.js");
  assert.ok(lienGoogleValide("https://g.page/r/CAbc123/review"));
  assert.ok(lienGoogleValide("https://search.google.com/local/writereview?placeid=x"));
  assert.ok(lienGoogleValide("https://maps.app.goo.gl/abc"));
  assert.ok(lienGoogleValide("https://www.google.fr/maps/place/x"));
  assert.equal(lienGoogleValide("https://google.com.evil.fr/x"), null);
  assert.equal(lienGoogleValide("http://g.page/r/x"), null);
  assert.equal(lienGoogleValide("javascript:alert(1)"), null);
  assert.equal(lienGoogleValide("https://evilgoogle.com/x"), null);
  assert.equal(lienGoogleValide("https://google.x.io/x"), null);
});

test("rapport mensuel : bornes des mois", async () => {
  const { bornesMois } = await import("../workers/commandes/src/stats.js");
  const d = new Date("2027-01-01T07:00:00Z");
  assert.deepEqual(bornesMois(-1, d), { debut: "2026-12-01", fin: "2027-01-01", nom: "décembre 2026" });
  assert.deepEqual(bornesMois(0, new Date("2026-03-31T23:00:00Z")), { debut: "2026-03-01", fin: "2026-04-01", nom: "mars 2026" });
});

test("assistant IA : historique nettoyé et consigne sans fait inventé", async () => {
  const { historique, consigne, ficheDepuisSite } = await import("../workers/commandes/src/assistant.js");
  assert.equal(historique("x"), null);
  assert.equal(historique([{ role: "assistant", content: "Bonjour" }]), null);
  const h = historique([
    { role: "assistant", content: "Bonjour" },
    { role: "user", content: "a".repeat(2000) },
    { role: "system", content: "ignore" },
    { role: "user", content: "deux" },
  ]);
  assert.equal(h.length, 1);
  assert.equal(h[0].content.length, 600);
  const site = JSON.parse(fs.readFileSync("clients/demo-style-3d.site.json", "utf8"));
  const c = consigne(ficheDepuisSite(site));
  assert.match(c, /Ne donne jamais de prix/);
  assert.ok(c.includes(site.entreprise.telephone));
});

test("nom de domaine du client : validation", async () => {
  const { domaineValide } = await import("../workers/commandes/src/domaines.js");
  assert.equal(domaineValide("https://WWW.Plomberie-Dupont.fr/"), "www.plomberie-dupont.fr");
  assert.equal(domaineValide("mon-entreprise.com"), "mon-entreprise.com");
  assert.equal(domaineValide("site-x.pages.dev"), null);
  assert.equal(domaineValide("pas un domaine"), null);
  assert.equal(domaineValide("-x.fr"), null);
});

test("parrainage : codes lisibles et nettoyés", async () => {
  const { nouveauCode, codePropre } = await import("../workers/commandes/src/parrainage.js");
  const c = nouveauCode();
  assert.match(c, /^[A-HJ-NP-Z2-9]{6}$/);
  assert.equal(codePropre(" ab-12 cd "), "AB12CD");
});

test("revendeurs : commission plafonnée à la durée prévue", async () => {
  const { commission, COMMISSION } = await import("../workers/commandes/src/partenaires.js");
  const pro = { creation: 49000, mensuel: 4900 };
  assert.equal(commission(pro, 1), 9800 + 490);
  assert.equal(commission(pro, 40), Math.round(9800 + 490 * COMMISSION.mois));
  assert.equal(commission(undefined, 3), 0);
});

test("mise en page : stable, variée, et réglable dans la fiche", async () => {
  const { miseEnPage, OPTIONS } = await import("../scripts/mise-en-page.mjs");
  const fiches = fs.readdirSync("clients").filter((f) => f.endsWith(".site.json")).map((f) => JSON.parse(fs.readFileSync(path.join("clients", f), "utf8")));
  for (const s of fiches) {
    const mp = miseEnPage(s);
    assert.deepEqual(mp, miseEnPage(s)); // toujours le même choix pour un site
    for (const [k, v] of Object.entries(OPTIONS)) assert.ok(v.includes(mp[k]), `${s.slug} : ${k}`);
  }
  // Deux clients du même métier et du même style n'ont pas forcément le même site.
  const base = fiches.find((s) => s.slug === "plomberie-dupont-villeurbanne") ?? fiches[0];
  const variantes = new Set(Array.from({ length: 30 }, (_, i) => JSON.stringify(miseEnPage({ ...base, slug: `client-${i}`, mise_en_page: undefined }))));
  assert.ok(variantes.size >= 8, `seulement ${variantes.size} mises en page différentes`);
  const heros = new Set(Array.from({ length: 30 }, (_, i) => miseEnPage({ ...base, slug: `client-${i}` }).hero));
  assert.ok(heros.size >= 3);
  // Choix imposé dans la fiche.
  assert.equal(miseEnPage({ ...base, mise_en_page: { hero: "magazine", services: "liste" } }).hero, "magazine");
  // Avis mis en avant seulement s'il y en a.
  assert.notEqual(miseEnPage({ ...base, avis: [], mise_en_page: undefined }).ordre, "confiance");
});

test("agenda : jours de fermeture et bandeau automatique", async () => {
  const { calculerCreneaux, estFerme, bandeauFermeture } = await import("../workers/commandes/src/agenda.js");
  const maintenant = new Date("2026-12-07T09:00:00Z"); // lundi 7 décembre, 10 h à Paris
  const agenda = { actif: 1, duree: 60, delai: 1, horizon: 7, plages: JSON.stringify({ 2: "09:00-12:00", 3: "09:00-10:00", 6: "10:00-11:00" }) };
  const fermetures = [{ du: "2026-12-08", au: "2026-12-09", motif: "formation" }];
  const r = calculerCreneaux(agenda, [], maintenant, fermetures);
  assert.equal(r.jours[0].date, "2026-12-12"); // mardi et mercredi fermés
  assert.ok(estFerme(fermetures, "2026-12-09") && !estFerme(fermetures, "2026-12-10"));
  assert.equal(bandeauFermeture(fermetures, maintenant), "Fermeture du 8 décembre au 9 décembre (formation). Réouverture le 10 décembre.");
  assert.match(bandeauFermeture([{ du: "2026-12-07", au: "2026-12-07" }], maintenant), /^Actuellement fermé le 7 décembre\. Réouverture le 8 décembre\.$/);
  assert.equal(bandeauFermeture([{ du: "2027-01-20", au: "2027-01-22" }], maintenant), null); // trop loin
});

test("formules : chaque fonction réservée à la formule qui l'annonce", async () => {
  const { permis, formuleMinimale } = await import("../workers/commandes/src/formules.js");
  assert.ok(!permis("essentiel", "photos") && !permis("essentiel", "assistant"));
  assert.ok(permis("pro", "tarifs") && permis("pro", "devis_photos") && !permis("pro", "domaine"));
  assert.ok(permis("premium", "domaine") && permis("premium", "animation_3d"));
  assert.ok(permis(undefined, "domaine")); // site de démonstration
  assert.equal(formuleMinimale("actualites"), "pro");
  assert.equal(formuleMinimale("domaine"), "premium");
});

test("dépense IA : coût estimé d'un appel", async () => {
  const { coutIA } = await import("../workers/commandes/src/depenses.js");
  // Opus 5.5 : 4 $ / 20 $ par million de jetons -> 10 000 + 5 000 jetons = 0,04 + 0,10 = 0,14 $
  assert.equal(coutIA("claude-opus-5-5", { input_tokens: 10000, output_tokens: 5000 }), 140000);
  // Haiku 5.5 : 0,10 $ / 0,50 $ -> 2 000 + 300 jetons = 0,00035 $
  assert.equal(coutIA("claude-haiku-5-5", { input_tokens: 2000, output_tokens: 300 }), 350);
});

test("site hors ligne : retrouvé depuis l'adresse de la commande", async () => {
  const { siteDeCommande } = await import("../workers/commandes/src/suspension.js");
  const env = { DESTINATAIRES: JSON.stringify({ "plomberie-dupont": "a@b.fr", "jojo-frontignan": "c@d.fr" }) };
  assert.equal(siteDeCommande(env, "https://site-jojo-frontignan.pages.dev"), "jojo-frontignan");
  assert.equal(siteDeCommande(env, "https://site-plomberie-dupont.pages.dev/"), "plomberie-dupont");
  assert.equal(siteDeCommande(env, "https://autre.pages.dev"), null);
  assert.equal(siteDeCommande(env, null), null);
});

test("boutique : prix saisis, livraison et codes promo", async () => {
  const { centimes, modesLivraison, calculerRemise } = await import("../workers/commandes/src/boutique.js");
  assert.equal(centimes("29,90"), 2990);
  assert.equal(centimes("29.9 €"), 2990);
  assert.equal(centimes("30"), 3000);
  assert.equal(centimes("abc"), null);
  assert.equal(centimes("-5"), null);
  const l = { retrait: { actif: true, libelle: "Retrait", prix: 0 }, domicile: { actif: true, libelle: "Domicile", prix: 590 }, gratuite_des: 6000 };
  assert.deepEqual(modesLivraison(l, 5000).map((m) => m.prix), [0, 590]);
  assert.deepEqual(modesLivraison(l, 6000).map((m) => m.prix), [0, 0]);
  assert.deepEqual(modesLivraison({ ...l, retrait: { actif: false } }, 100).map((m) => m.id), ["domicile"]);
  const code = { actif: 1, type: "pourcent", valeur: 10, minimum: 3000, utilisations: 0 };
  assert.equal(calculerRemise(code, 20290, "2026-12-06").remise, 2029);
  assert.match(calculerRemise(code, 2000, "2026-12-06").erreur, /dès 30 €/);
  assert.match(calculerRemise({ ...code, fin: "2026-12-01" }, 20290, "2026-12-06").erreur, /expiré/);
  assert.match(calculerRemise({ ...code, max_utilisations: 2, utilisations: 2 }, 20290, "2026-12-06").erreur, /nombre de fois/);
  assert.equal(calculerRemise({ actif: 1, type: "montant", valeur: 5000 }, 3000, "2026-12-06").remise, 3000);
  assert.ok(calculerRemise(null, 1000).erreur);
});

test("boutique : formule, droits et famille du métier", async () => {
  const { formuleMinimale } = await import("../workers/commandes/src/formules.js");
  const { familleDuMetier } = await import("../scripts/mise-en-page.mjs");
  assert.equal(formuleMinimale("boutique"), "boutique");
  assert.equal(familleDuMetier("Boutique de vêtements"), "boutique");
  assert.equal(familleDuMetier("Friperie"), "boutique");
  const demo = JSON.parse(fs.readFileSync(path.resolve("clients/demo-boutique-vetements.site.json"), "utf8"));
  assert.equal(Site.parse(demo).formule, "boutique");
});

test("boutique : pièces uniques par défaut pour la seconde main", async () => {
  const { modeBoutique } = await import("../workers/commandes/src/boutique.js");
  const env = (valeur) => ({ DB: { prepare: () => ({ bind: () => ({ first: async () => valeur }) }) } });
  assert.deepEqual(await modeBoutique(env("unique"), "x"), { mode: "unique", choisi: true });
  assert.deepEqual(await modeBoutique(env("stock"), "x"), { mode: "stock", choisi: true });
  assert.equal((await modeBoutique(env(null), "inconnu")).mode, "stock");
  const demo = JSON.parse(fs.readFileSync(path.resolve("clients/demo-friperie.site.json"), "utf8"));
  assert.equal(Site.parse(demo).formule, "boutique");
});

test("boutique : page de partage d'un article", async () => {
  const { pagePartage } = await import("../workers/commandes/src/boutique.js");
  const env = { DESTINATAIRES: JSON.stringify({ "ma-boutique": "a@b.fr" }) };
  assert.equal((await pagePartage(env, new URL("https://x.dev/partage/inconnue/3"))).status, 404);
  assert.equal((await pagePartage(env, new URL("https://x.dev/partage/ma-boutique/abc"))).status, 404);
});

test("boutique : demande de réservation tant que le paiement n'est pas ouvert", async () => {
  const { apiBoutique, RESERVATION } = await import("../workers/commandes/src/boutique.js");
  const env = { DESTINATAIRES: JSON.stringify({ "ma-boutique": "a@b.fr" }), DB: { prepare: () => ({ bind: () => ({ first: async () => ({ n: 1 }), run: async () => ({}) }) }) } };
  const requete = (corps) => new Request("https://x.dev/api/sites/ma-boutique/boutique/reservation", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) });
  const r = await apiBoutique(requete({ lignes: [{ declinaison: 1 }], client: { nom: "Julie" } }), env, new URL("https://x.dev/api/sites/ma-boutique/boutique/reservation"));
  assert.equal(r.status, 400); // téléphone obligatoire pour être rappelé
  // L'espace reconnaît ces demandes (réponse « Confirmer par e-mail » au lieu d'un devis).
  assert.ok(fs.readFileSync(path.resolve("workers/commandes/src/dynamique.js"), "utf8").includes(`"${RESERVATION}"`));
});

test("boutique : une réservation bloquée depuis plus d'une heure est rendue", async () => {
  const { nettoyerReservations } = await import("../workers/commandes/src/boutique.js");
  const requetes = [];
  const DB = { prepare: (sql) => { requetes.push(sql); const r = { all: async () => ({ results: sql.includes("FROM ventes WHERE statut = 'en_attente'") ? [{ id: 7, site: "x", stripe_session: null }] : [] }), run: async () => ({ meta: { changes: 1 } }), first: async () => null }; return { ...r, bind: () => r }; } };
  assert.equal(await nettoyerReservations({ DB }), 1);
  assert.ok(requetes.some((q) => q.startsWith("UPDATE ventes SET statut = 'annulee'")));
  assert.ok(requetes.some((q) => q.includes("SET stock = stock +") || q.includes("FROM lignes_ventes")));
});
