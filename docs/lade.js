// Ladeprogramm für das Finanz-Benchmarking-Dashboard (index.html).
// 1. Anmeldung über Supabase  2. aktuellen Datenstand laden  3. Dashboard-Code starten.
// index.html wird von scripts/dashboard_hochladen.py erzeugt – diese Datei bleibt gleich.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const $ = (id) => document.getElementById(id);
const box = $("anmeldung");

function status(text, istFehler = false) {
  const s = $("anm-status");
  s.textContent = text;
  s.className = istFehler ? "anm-fehler" : "anm-info";
  s.hidden = !text;
}

function zeigeFormular() {
  status("");
  $("anm-form").hidden = false;
  $("anm-email").focus();
}

async function starten() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return zeigeFormular();
  $("anm-form").hidden = true;
  status("Daten werden geladen …");

  const { data, error } = await sb
    .from("dashboard_stand")
    .select("daten_text, vermerk")
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) return status(`Daten konnten nicht geladen werden: ${error.message}`, true);
  if (!data) return status("Es wurde noch kein Datenstand hochgeladen.", true);

  // Daten an die Stelle legen, an der das Dashboard sie erwartet, dann den Code starten.
  $("daten").textContent = data.daten_text;
  const code = document.createElement("script");
  code.textContent = $("dashboard-code").textContent;
  document.body.appendChild(code);

  box.hidden = true;
  $("anm-abmelden").hidden = false;
}

$("anm-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  status("Anmeldung …");
  const { error } = await sb.auth.signInWithPassword({
    email: $("anm-email").value.trim(),
    password: $("anm-passwort").value,
  });
  if (error) return status(`Anmeldung fehlgeschlagen: ${error.message}`, true);
  status("");
  starten();
});

$("anm-abmelden").addEventListener("click", async () => {
  await sb.auth.signOut();
  location.reload();
});

starten().catch((err) => status(`Fehler: ${err.message ?? err}`, true));
