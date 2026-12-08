// Supabase Edge Function "ki"
// Leitet die KI-Anfragen des Dashboards an OpenRouter weiter. Der OpenRouter-Schlüssel liegt nur hier
// (als Secret OPENROUTER_API_KEY) und erscheint nie im Browser.
// Prüft: angemeldet? Tageslimit pro Person? Nur kostenlose Modelle (…:free)?
//
// Secrets (Supabase → Edge Functions → Secrets):
//   OPENROUTER_API_KEY   Pflicht
//   KI_LIMIT_PRO_TAG     optional, Standard 50 Anfragen pro Person und Tag
//   ERLAUBTE_HERKUNFT    optional, Standard https://schultekms.github.io (mehrere mit Komma)

const HERKUNFT = (Deno.env.get("ERLAUBTE_HERKUNFT") ?? "https://schultekms.github.io")
  .split(",").map((s) => s.trim()).filter(Boolean);
const LIMIT = Number(Deno.env.get("KI_LIMIT_PRO_TAG") ?? "50");
const MAX_AUSGABE = 8000;
const OR_URL = Deno.env.get("OPENROUTER_URL") ?? "https://openrouter.ai/api/v1/chat/completions"; // nur für Tests änderbar

function corsHeader(origin: string | null): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": origin && HERKUNFT.includes(origin) ? origin : HERKUNFT[0],
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Expose-Headers": "x-ki-anfragen-heute, x-ki-limit",
    "Vary": "Origin",
  };
}

function fehler(status: number, message: string, h: Record<string, string>) {
  return new Response(JSON.stringify({ error: { message } }), {
    status,
    headers: { ...h, "content-type": "application/json" },
  });
}

Deno.serve(async (req) => {
  const h = corsHeader(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  if (req.method !== "POST") return fehler(405, "Nur POST erlaubt.", h);

  const schluessel = Deno.env.get("OPENROUTER_API_KEY");
  if (!schluessel) return fehler(500, "OPENROUTER_API_KEY ist in Supabase nicht hinterlegt.", h);

  const auth = req.headers.get("authorization") ?? "";
  const apikey = req.headers.get("apikey") ?? "";
  if (!auth.startsWith("Bearer ")) return fehler(401, "Bitte anmelden.", h);

  // 1. Anfrage prüfen: nur kostenlose Modelle, begrenzte Ausgabe.
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return fehler(400, "Ungültige Anfrage.", h);
  }
  if (typeof body.model !== "string" || !body.model.endsWith(":free")) {
    return fehler(400, "Über das Dashboard sind nur kostenlose Modelle (…:free) freigegeben.", h);
  }
  body.max_tokens = Math.min(Number(body.max_tokens) || MAX_AUSGABE, MAX_AUSGABE);
  delete body.stream;

  // 2. Login prüfen und zählen – in einem Schritt über die Datenbankfunktion ki_zaehlen().
  const zaehler = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/rpc/ki_zaehlen`, {
    method: "POST",
    headers: { authorization: auth, apikey, "content-type": "application/json" },
    body: "{}",
  });
  if (!zaehler.ok) return fehler(401, "Anmeldung abgelaufen – bitte Seite neu laden und neu anmelden.", h);
  const anzahl = Number(await zaehler.json());
  if (anzahl > LIMIT) {
    return fehler(429, `Tageslimit von ${LIMIT} KI-Anfragen erreicht (eine Frage braucht meist 3–6). Der Zähler startet nachts neu (Mitternacht UTC).`, h);
  }

  // 3. Weiterleiten an OpenRouter.
  const r = await fetch(OR_URL, {
    method: "POST",
    headers: {
      authorization: `Bearer ${schluessel}`,
      "content-type": "application/json",
      "HTTP-Referer": `${HERKUNFT[0]}/dashboard-poc/`,
      "X-Title": "Finanz-Benchmarking Kreis Coesfeld",
    },
    body: JSON.stringify(body),
  });
  return new Response(await r.text(), {
    status: r.status,
    headers: { ...h, "content-type": "application/json", "x-ki-anfragen-heute": String(anzahl), "x-ki-limit": String(LIMIT) },
  });
});
