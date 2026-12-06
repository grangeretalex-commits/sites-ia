// Reçoit les formulaires de contact de tous les sites et les transmet par e-mail au client.
const MAX = { nom: 100, telephone: 30, email: 200, message: 5000 };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method !== "POST" || url.pathname !== "/contact") {
      return new Response("Introuvable", { status: 404 });
    }

    const form = await request.formData();
    const champ = (n) => String(form.get(n) ?? "").trim().slice(0, MAX[n] ?? 200);
    const retour = request.headers.get("Referer") ?? "/";

    // Champ piège rempli = robot : on fait semblant d'accepter.
    if (champ("site_web")) return Response.redirect(ajouter(retour, "envoye", "1"), 303);

    const destinataires = JSON.parse(env.DESTINATAIRES ?? "{}");
    const site = champ("site");
    const destinataire = destinataires[site];
    if (!destinataire) return new Response("Site inconnu", { status: 400 });

    const nom = champ("nom"), telephone = champ("telephone"), email = champ("email"), message = champ("message");
    if (!nom || !telephone || !message) return Response.redirect(ajouter(retour, "erreur", "champs"), 303);

    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: env.EXPEDITEUR,
        to: [destinataire],
        ...(email && { reply_to: email }),
        subject: `Nouvelle demande de ${nom} via votre site`,
        text: `Nom : ${nom}\nTéléphone : ${telephone}\nE-mail : ${email || "non renseigné"}\n\n${message}`,
      }),
    });
    if (!r.ok) {
      console.error("Envoi impossible", r.status, await r.text());
      return Response.redirect(ajouter(retour, "erreur", "envoi"), 303);
    }
    return Response.redirect(ajouter(retour, "envoye", "1"), 303);
  },
};

function ajouter(adresse, cle, valeur) {
  try {
    const u = new URL(adresse);
    u.searchParams.set(cle, valeur);
    u.hash = "contact";
    return u.toString();
  } catch {
    return "/";
  }
}
