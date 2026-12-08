// Kostenlose KI-Modelle für „Fragen an die Daten“.
// Das Dashboard spricht die Schnittstelle von Anthropic. Für kostenlose Modelle übersetzt diese Datei
// die Anfragen ins OpenRouter-Format und schickt sie an die Supabase Edge Function "ki", die sie mit
// dem dort hinterlegten Schlüssel an OpenRouter weiterleitet. Anthropic/Claude wird nicht mehr verwendet.

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const OR_MODELLE_URL = "https://openrouter.ai/api/v1/models";
const MAX_MODELLE = 8;
const MAX_AUSGABE = 8000; // Gratismodelle vertragen oft keine 16.000 Ausgabe-Tokens

let freieIds = [];

// Sitz des Modellherstellers, abgeleitet aus dem Präfix der OpenRouter-ID (z. B. "mistralai/…").
// Achtung: Das ist die HERKUNFT DES MODELLS, nicht der Ort der Verarbeitung. Kostenlose Modelle
// laufen bei wechselnden Anbietern, meist in den USA.
const HERKUNFT = {
  mistralai: "EU: Frankreich", tngtech: "EU: Deutschland", "aleph-alpha": "EU: Deutschland",
  google: "USA", "meta-llama": "USA", meta: "USA", nvidia: "USA", openai: "USA", microsoft: "USA",
  "x-ai": "USA", amazon: "USA", "arcee-ai": "USA", nousresearch: "USA", cognitivecomputations: "USA",
  allenai: "USA", "ibm-granite": "USA", liquid: "USA", inception: "USA", openrouter: "USA",
  deepseek: "China", qwen: "China", "z-ai": "China", thudm: "China", moonshotai: "China", minimax: "China",
  baidu: "China", tencent: "China", stepfun: "China", "stepfun-ai": "China", meituan: "China",
  bytedance: "China", kwaipilot: "China", inclusionai: "China",
  cohere: "Kanada", ai21: "Israel",
};
const herkunftVon = (id) => HERKUNFT[id.split("/")[0]] || "Herkunft unbekannt";
const istEU = (id) => herkunftVon(id).startsWith("EU");

// Kostenlose Modelle mit Werkzeug-Unterstützung live von OpenRouter holen.
// Rückgabe im Format der Modellliste des Dashboards: [[id, Bezeichnung], …]
export async function ladeFreieModelle() {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    const r = await fetch(OR_MODELLE_URL, { signal: ctrl.signal });
    clearTimeout(timer);
    const { data } = await r.json();
    const geeignet = data
      .filter((m) => m.id.endsWith(":free"))
      .filter((m) => (m.supported_parameters || []).includes("tools"))
      .filter((m) => (m.context_length || 0) >= 32000)
      .sort((a, b) => (b.context_length || 0) - (a.context_length || 0));
    // EU-Modelle zuerst und immer dabei, danach die übrigen bis MAX_MODELLE
    const eu = geeignet.filter((m) => istEU(m.id));
    const rest = geeignet.filter((m) => !istEU(m.id)).slice(0, Math.max(0, MAX_MODELLE - eu.length));
    const liste = [...eu, ...rest].map((m) => [
      m.id,
      `${m.name.replace(/\s*\(free\)\s*/i, "")} – kostenlos · ${herkunftVon(m.id)} (OpenRouter)`,
    ]);
    freieIds = liste.map((m) => m[0]);
    return liste;
  } catch (e) {
    console.warn("OpenRouter-Modellliste nicht ladbar:", e);
    return [];
  }
}

// Dashboard-Code anpassen, bevor er startet: nur noch kostenlose Modelle, kein Schlüsselfeld.
// Fehlt eine Stelle (neue Dashboard-Version), wird sie übersprungen – die Umleitung greift trotzdem.
export const KEIN_MODELL = "keine/verfuegbar";
export function passeCodeAn(code) {
  const ersetze = (alt, neu) => {
    if (code.includes(alt)) code = code.replace(alt, neu);
    else console.warn("KI-Anpassung: Stelle nicht gefunden:", alt.slice(0, 50));
  };
  // Modellliste = nur die kostenlosen Modelle (Claude-Einträge werden nicht mehr verwendet)
  ersetze("const MODELLE = [",
    "const MODELLE = (window.__FREIE_MODELLE || []).length ? window.__FREIE_MODELLE : " +
    `[["${KEIN_MODELL}", "Keine kostenlosen Modelle erreichbar – Seite neu laden"]]; const __ALTE_MODELLE = [`);
  // kein Schlüssel nötig
  ersetze("if (!this.schluessel) { this.anzeige.push(", "if (false) { this.anzeige.push(");
  ersetze('<b>Einrichtung</b> (einmalig, ${this.schluessel ? "Schlüssel ist eingetragen" : "noch kein Schlüssel"})',
    "<b>Modell</b> (kostenlos, kein Schlüssel nötig)");
  ersetze(
    "Für die Antworten hier braucht es einen API-Schlüssel von Anthropic (console.anthropic.com → API Keys). Abgerechnet wird je Frage",
    "Die Antworten kommen von kostenlosen KI-Modellen über OpenRouter, ohne eigenen Schlüssel. Pro Person und Tag gibt es " +
      "eine feste Zahl Anfragen (eine Frage braucht meist 3–6). Kostenlose Modelle sind weniger zuverlässig – Zahlen über die Belege prüfen. " +
      "Die Angabe hinter dem Modell (z. B. „EU: Frankreich“) ist der Sitz des Herstellers, nicht der Ort der Verarbeitung. Es entstehen keine Kosten"
  );
  ersetze("nach Verbrauch (meist wenige Cent), keine Lizenz, keine Installation.", "für Sie, keine Lizenz, keine Installation.");
  ersetze("<label>API-Schlüssel <input", "<label style=\"display:none\">API-Schlüssel <input");
  ersetze('<label><input type="checkbox" id="ki-merken"', '<label style="display:none"><input type="checkbox" id="ki-merken"');
  ersetze("Die KI (Claude von Anthropic)", "Die KI (kostenlose Modelle über OpenRouter)");
  return code;
}

function fehlerAntwort(status, message) {
  return new Response(JSON.stringify({ error: { message } }), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function textAus(inhalt) {
  if (typeof inhalt === "string") return inhalt;
  if (Array.isArray(inhalt)) return inhalt.map((b) => (b.type === "text" ? b.text : JSON.stringify(b))).join("\n");
  return JSON.stringify(inhalt ?? "");
}

// Anthropic-Anfrage → OpenAI/OpenRouter-Anfrage
function zuOpenRouter(body, modell) {
  const messages = [];
  const system = Array.isArray(body.system) ? body.system.map((b) => b.text).join("\n\n") : body.system;
  if (system) messages.push({ role: "system", content: system });

  for (const m of body.messages) {
    if (typeof m.content === "string") {
      messages.push({ role: m.role, content: m.content });
      continue;
    }
    if (m.role === "assistant") {
      const text = m.content.filter((b) => b.type === "text").map((b) => b.text).join("\n");
      const aufrufe = m.content.filter((b) => b.type === "tool_use").map((b) => ({
        id: b.id, type: "function", function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) },
      }));
      messages.push({ role: "assistant", content: text || null, ...(aufrufe.length ? { tool_calls: aufrufe } : {}) });
    } else {
      for (const b of m.content) {
        if (b.type === "tool_result") {
          messages.push({ role: "tool", tool_call_id: b.tool_use_id, content: (b.is_error ? "Fehler: " : "") + textAus(b.content) });
        } else if (b.type === "text") {
          messages.push({ role: "user", content: b.text });
        }
      }
    }
  }

  return {
    model: modell,
    max_tokens: Math.min(body.max_tokens || MAX_AUSGABE, MAX_AUSGABE),
    messages,
    ...(body.tools?.length
      ? { tools: body.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.input_schema } })) }
      : {}),
  };
}

// OpenAI/OpenRouter-Antwort → Anthropic-Antwort
function zuAnthropic(j) {
  const wahl = j.choices?.[0] || {};
  const msg = wahl.message || {};
  const content = [];
  if (msg.content) content.push({ type: "text", text: msg.content });
  (msg.tool_calls || []).forEach((tc, i) => {
    let input = {};
    try { input = JSON.parse(tc.function?.arguments || "{}"); } catch (e) { /* kaputte Argumente: Werkzeug meldet Fehler */ }
    content.push({ type: "tool_use", id: tc.id || `aufruf_${Date.now()}_${i}`, name: tc.function?.name, input });
  });
  const stop = (msg.tool_calls || []).length ? "tool_use" : wahl.finish_reason === "length" ? "max_tokens" : "end_turn";
  return { content, stop_reason: stop };
}

// fetch umleiten, bevor der Dashboard-Code startet: Jede KI-Anfrage des Dashboards geht an die
// Supabase Edge Function "ki" (OpenRouter-Schlüssel liegt dort). Direkt zu Anthropic geht nichts mehr.
export function installiereUmleitung({ sb, supabaseUrl, anonKey }) {
  const original = window.fetch.bind(window);
  const KI_URL = `${supabaseUrl.replace(/\/$/, "")}/functions/v1/ki`;
  window.fetch = async (url, opts = {}) => {
    if (typeof url !== "string" || !url.startsWith(ANTHROPIC_URL)) return original(url, opts);
    const body = JSON.parse(opts.body || "{}");
    if (!String(body.model || "").endsWith(":free")) {
      return fehlerAntwort(400, "Die Liste der kostenlosen Modelle konnte nicht geladen werden – bitte Seite neu laden.");
    }

    const { data: { session } } = await sb.auth.getSession();
    if (!session) return fehlerAntwort(401, "Anmeldung abgelaufen – bitte Seite neu laden.");
    let r;
    try {
      r = await original(KI_URL, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${session.access_token}`, apikey: anonKey },
        body: JSON.stringify(zuOpenRouter(body, body.model)),
      });
    } catch (e) {
      return fehlerAntwort(503, "KI-Dienst nicht erreichbar (Netzwerk oder Firewall).");
    }
    const j = await r.json().catch(() => null);
    if (!r.ok || !j || j.error) {
      const meldung = j?.error?.message || j?.message || `HTTP ${r.status}`;
      const hinweis = r.status === 429 && !/Tageslimit von/.test(meldung)
        ? " Das Modell ist gerade überlastet – bitte ein anderes kostenloses Modell wählen." : "";
      return fehlerAntwort(r.ok ? 502 : r.status, `${meldung}${hinweis}`);
    }
    return new Response(JSON.stringify(zuAnthropic(j)), { status: 200, headers: { "content-type": "application/json" } });
  };
}
