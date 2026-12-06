// Signale au service de commandes le coût d'un appel à l'API Claude (page /admin/ia).
// Sans mot de passe d'administration (usage local), ne fait rien. Une erreur n'arrête jamais la tâche.
export async function noterDepense({ source, site, modele, usage }) {
  if (!process.env.ADMIN_MOT_DE_PASSE || !usage) return;
  const base = (process.env.COMMANDES_URL || "https://commandes.pingouin2311.workers.dev").replace(/\/$/, "");
  await fetch(`${base}/admin/api/depense-ia`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`generateur:${process.env.ADMIN_MOT_DE_PASSE}`).toString("base64")}`,
      "X-Generateur": "1",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ source, site, modele, usage }),
  }).catch((e) => console.error("Dépense IA non enregistrée :", e.message));
}
