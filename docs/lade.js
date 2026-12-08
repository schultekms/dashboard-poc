// Ladeprogramm für das Finanz-Benchmarking-Dashboard (index.html).
// 1. Anmeldung über Supabase  2. aktuellen Datenstand laden  3. Dashboard-Code starten.
// index.html wird von scripts/dashboard_hochladen.py erzeugt – diese Datei bleibt gleich.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { ladeFreieModelle, passeCodeAn, installiereUmleitung } from "./openrouter.js";

// Kommt jemand über einen Einladungs- oder Passwort-Link? Vor createClient auslesen,
// weil Supabase den Teil hinter # danach entfernt.
const LINK = new URLSearchParams(location.hash.slice(1));
const LINK_TYP = LINK.get("type");                 // "invite" oder "recovery"
const LINK_FEHLER = LINK.get("error_description"); // z. B. abgelaufener Link
let passwortGesetzt = false;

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
  if (session && (LINK_TYP === "invite" || LINK_TYP === "recovery") && !passwortGesetzt) {
    return zeigePasswortFormular();
  }
  if (!session) {
    zeigeFormular();
    if (LINK_FEHLER) status(`${LINK_FEHLER} – bitte eine neue Einladung anfordern.`, true);
    return;
  }
  $("anm-form").hidden = true;
  status("Daten werden geladen …");

  const modelleLaden = ladeFreieModelle(); // parallel zum Datenstand
  const { data, error } = await sb
    .from("dashboard_stand")
    .select("daten_text, vermerk, db_datei, hochgeladen_am")
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) return status(`Daten konnten nicht geladen werden: ${error.message}`, true);
  if (!data) return status("Es wurde noch kein Datenstand hochgeladen.", true);

  // Daten an die Stelle legen, an der das Dashboard sie erwartet, dann den Code starten.
  $("daten").textContent = data.daten_text;
  window.__FREIE_MODELLE = await modelleLaden;
  installiereUmleitung({ sb, supabaseUrl: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY });
  // Früher im Browser gespeicherte API-Schlüssel entfernen – sie werden nicht mehr gebraucht.
  try { localStorage.removeItem("fb-nottuln-ki-schluessel"); } catch (e) { /* ohne Speicher */ }
  const code = document.createElement("script");
  code.textContent = passeCodeAn($("dashboard-code").textContent);
  document.body.appendChild(code);

  box.hidden = true;
  $("anm-abmelden").hidden = false;
  zeigeVerbindung(data);
}

// Kennzeichnung im Header: Daten kommen live aus Supabase.
function zeigeVerbindung(d) {
  const stil = document.createElement("style");
  stil.textContent = `
    .live-badge { display: inline-flex; align-items: center; gap: .45em; font-size: 12px; line-height: 1;
      padding: .35em .7em; border: 1px solid currentColor; border-radius: 999px; white-space: nowrap; opacity: .85; cursor: help; }
    .live-badge::before { content: ""; width: .6em; height: .6em; border-radius: 50%;
      background: #1e9e5a; box-shadow: 0 0 0 2px rgba(30,158,90,.25); }`;
  document.head.appendChild(stil);

  const zeit = d.hochgeladen_am
    ? new Date(d.hochgeladen_am).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" })
    : "unbekannt";
  const badge = document.createElement("span");
  badge.className = "live-badge";
  badge.textContent = `Supabase live · Stand ${zeit}`;
  badge.title = ["Daten live aus der Supabase-Datenbank geladen", d.vermerk, d.db_datei && `DB: ${d.db_datei}`,
    `hochgeladen: ${zeit}`].filter(Boolean).join("\n");
  (document.querySelector(".kopf-schalter") || document.querySelector(".kopf") || document.body).prepend(badge);
}

// Nach Einladung oder „Passwort vergessen“: eigenes Passwort festlegen
function zeigePasswortFormular() {
  status("");
  $("anm-form").hidden = true;
  const form = document.createElement("form");
  form.id = "anm-passwort-form";
  form.innerHTML = `
    <p>Willkommen! Bitte lege ein Passwort für dein Konto fest (mindestens 8 Zeichen).</p>
    <label>Neues Passwort <input type="password" id="anm-neu" autocomplete="new-password" minlength="8" required></label>
    <label>Passwort wiederholen <input type="password" id="anm-neu2" autocomplete="new-password" minlength="8" required></label>
    <button type="submit">Passwort speichern</button>`;
  $("anm-status").before(form);
  $("anm-neu").focus();
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if ($("anm-neu").value !== $("anm-neu2").value) return status("Die Passwörter stimmen nicht überein.", true);
    status("Speichere …");
    const { error } = await sb.auth.updateUser({ password: $("anm-neu").value });
    if (error) return status(`Passwort konnte nicht gespeichert werden: ${error.message}`, true);
    passwortGesetzt = true;
    history.replaceState(null, "", location.pathname);
    form.remove();
    starten();
  });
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
