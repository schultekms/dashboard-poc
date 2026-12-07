import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

const DEMO = !SUPABASE_URL || !SUPABASE_ANON_KEY;
const $ = (sel) => document.querySelector(sel);
const state = { kommune: null, kennzahl: null, aktuell: [] };
let passwortGesetzt = false;

// Kommt jemand über einen Einladungs- oder Passwort-Link? Vor createClient auslesen,
// weil Supabase den Teil hinter # danach entfernt.
const LINK = new URLSearchParams(location.hash.slice(1));
const LINK_TYP = LINK.get("type");                 // "invite" oder "recovery"
const LINK_FEHLER = LINK.get("error_description"); // z. B. abgelaufener Link

/* ------------------------------------------------------------------ *
 * Datenzugriff – Supabase und Demo haben dieselbe Schnittstelle,
 * damit der UI-Code nichts davon wissen muss.
 * ------------------------------------------------------------------ */
let db;
if (DEMO) {
  db = demoDb();
} else {
  const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm");
  db = supabaseDb(createClient(SUPABASE_URL, SUPABASE_ANON_KEY));
}

function supabaseDb(sb) {
  const ok = ({ data, error }) => { if (error) throw error; return data; };
  return {
    async session() { return (await sb.auth.getSession()).data.session; },
    async login(email, password) { ok(await sb.auth.signInWithPassword({ email, password })); },
    async logout() { await sb.auth.signOut(); },
    async passwortVergessen(email) {
      ok(await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname }));
    },
    async passwortSetzen(passwort) { ok(await sb.auth.updateUser({ password: passwort })); },
    async domainErlaubt(email) { return ok(await sb.rpc("domain_erlaubt", { email })); },
    async registrieren(email, password) {
      ok(await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } }));
    },
    async kommunen() {
      return ok(await sb.from("kommunen").select("id, name, ags").order("name"));
    },
    async aktuell(kommuneId) {
      return ok(await sb.from("v_kennzahl_aktuell").select("*").eq("kommune_id", kommuneId).order("thema"));
    },
    async verlauf(kommuneId, code) {
      return ok(await sb.from("v_kennzahl_werte").select("stichtag, wert")
        .eq("kommune_id", kommuneId).eq("code", code).order("stichtag"));
    },
  };
}

function demoDb() {
  const kommunen = [
    { id: "k1", name: "Beispielhausen", ags: "99999002", basis: 21000 },
    { id: "k2", name: "Musterstadt", ags: "99999001", basis: 48000 },
  ];
  const kennzahlen = [
    { code: "alo_quote", name: "Arbeitslosenquote", einheit: "%", thema: "Arbeit", hoeher_ist_besser: false },
    { code: "einwohner", name: "Einwohner", einheit: "Personen", thema: "Bevölkerung", hoeher_ist_besser: true },
    { code: "kita_quote", name: "Kita-Betreuungsquote U3", einheit: "%", thema: "Soziales", hoeher_ist_besser: true },
    { code: "gewerbe_anm", name: "Gewerbeanmeldungen", einheit: "Anzahl", thema: "Wirtschaft", hoeher_ist_besser: true },
  ];
  let seed = 42;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const werte = [];
  for (const ko of kommunen) for (const kz of kennzahlen) for (let i = 1; i <= 47; i++) {
    const stichtag = new Date(Date.UTC(2023, i - 1, 1)).toISOString().slice(0, 10);
    const roh = {
      einwohner: ko.basis * (1 + 0.0005 * i) + (rnd() - 0.5) * 80,
      alo_quote: 5.5 + Math.sin(i / 2) * 0.6 - i * 0.01 + (rnd() - 0.5) * 0.3,
      kita_quote: 32 + i * 0.15 + (rnd() - 0.5) * 0.5,
      gewerbe_anm: ko.basis / 1000 + rnd() * 20,
    }[kz.code];
    const stellen = kz.einheit === "%" ? 1 : 0;
    werte.push({ kommune_id: ko.id, code: kz.code, stichtag, wert: +roh.toFixed(stellen) });
  }
  const reihe = (id, code) => werte.filter((w) => w.kommune_id === id && w.code === code);
  return {
    async session() { return { user: { email: "demo@example.org" } }; },
    async login() {},
    async logout() { alertlos("Im Demo-Modus gibt es keine Abmeldung."); },
    async passwortVergessen() {},
    async passwortSetzen() {},
    async domainErlaubt(email) { return email.toLowerCase().endsWith("@nottuln.de"); },
    async registrieren() {},
    async kommunen() { return kommunen; },
    async aktuell(id) {
      return kennzahlen.map((kz) => {
        const r = reihe(id, kz.code), letzt = r.at(-1);
        return { ...kz, stichtag: letzt.stichtag, wert: letzt.wert, vorjahr_wert: r.at(-13)?.wert ?? null };
      });
    },
    async verlauf(id, code) { return reihe(id, code).map(({ stichtag, wert }) => ({ stichtag, wert })); },
  };
}

/* ------------------------------------------------------------------ *
 * Formatierung
 * ------------------------------------------------------------------ */
const zahl = (v, einheit) => {
  const stellen = einheit === "%" ? 1 : 0;
  const s = new Intl.NumberFormat("de-DE", { minimumFractionDigits: stellen, maximumFractionDigits: stellen }).format(v);
  return einheit === "%" ? `${s} %` : s;
};
const monat = (d) => new Date(d).toLocaleDateString("de-DE", { month: "short", year: "numeric", timeZone: "UTC" });

function zeigeFehler(el, err) {
  el.textContent = `Fehler: ${err?.message ?? err}`;
  el.hidden = false;
  console.error(err);
}
function alertlos(text) { const f = $("#fehler"); f.textContent = text; f.hidden = false; }

/* ------------------------------------------------------------------ *
 * Ablauf
 * ------------------------------------------------------------------ */
async function start() {
  $("#demo-hinweis").hidden = !DEMO;
  const session = await db.session();
  if (session && (LINK_TYP === "invite" || LINK_TYP === "recovery") && !passwortGesetzt) return zeigePasswortForm();
  if (session) return zeigeDashboard(session.user);
  zeigeLogin();
  if (LINK_FEHLER) zeigeFehler($("#login-fehler"), `${LINK_FEHLER} Bitte „Passwort vergessen?“ nutzen, um einen neuen Link zu bekommen.`);
}

function zeigeLogin() {
  $("#app").hidden = true;
  $("#login").hidden = false;
  $("#login-form").hidden = false;
  $("#passwort-form").hidden = true;
  $("#registrieren-form").hidden = true;
}

function zeigePasswortForm() {
  $("#app").hidden = true;
  $("#login").hidden = false;
  $("#login-form").hidden = true;
  $("#registrieren-form").hidden = true;
  $("#passwort-form").hidden = false;
}

$("#zur-registrierung").addEventListener("click", () => {
  $("#login-form").hidden = true;
  $("#registrieren-form").hidden = false;
});
$("#zur-anmeldung").addEventListener("click", zeigeLogin);

$("#registrieren-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  const email = f.get("email").trim();
  $("#registrieren-fehler").hidden = true;
  $("#registrieren-info").hidden = true;
  if (f.get("passwort") !== f.get("wiederholung")) {
    return zeigeFehler($("#registrieren-fehler"), "Die Passwörter stimmen nicht überein.");
  }
  try {
    if (!(await db.domainErlaubt(email))) {
      return zeigeFehler($("#registrieren-fehler"),
        "Für diese E-Mail-Domain ist keine Registrierung freigeschaltet. Bitte wende dich an die Projektleitung.");
    }
    await db.registrieren(email, f.get("passwort"));
    e.target.reset();
    $("#registrieren-info").textContent = "Fast geschafft: Bitte bestätige dein Konto über den Link in der E-Mail.";
    $("#registrieren-info").hidden = false;
  } catch (err) { zeigeFehler($("#registrieren-fehler"), err); }
});

$("#passwort-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  $("#passwort-fehler").hidden = true;
  if (f.get("passwort") !== f.get("wiederholung")) {
    return zeigeFehler($("#passwort-fehler"), "Die Passwörter stimmen nicht überein.");
  }
  try {
    await db.passwortSetzen(f.get("passwort"));
    passwortGesetzt = true;
    history.replaceState(null, "", location.pathname);
    await start();
  } catch (err) { zeigeFehler($("#passwort-fehler"), err); }
});

$("#vergessen").addEventListener("click", async () => {
  const email = $("#login-form").email.value.trim();
  $("#login-fehler").hidden = true;
  $("#login-info").hidden = true;
  if (!email) return zeigeFehler($("#login-fehler"), "Bitte zuerst oben die E-Mail-Adresse eingeben.");
  try {
    await db.passwortVergessen(email);
    $("#login-info").textContent = "Falls ein Konto existiert, ist eine E-Mail mit einem Link unterwegs.";
    $("#login-info").hidden = false;
  } catch (err) { zeigeFehler($("#login-fehler"), err); }
});

$("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  $("#login-fehler").hidden = true;
  try {
    await db.login(f.get("email"), f.get("passwort"));
    await start();
  } catch (err) { zeigeFehler($("#login-fehler"), err); }
});

$("#abmelden").addEventListener("click", async () => { await db.logout(); if (!DEMO) zeigeLogin(); });

async function zeigeDashboard(user) {
  $("#login").hidden = true;
  $("#app").hidden = false;
  $("#nutzer").textContent = user.email;
  try {
    const kommunen = await db.kommunen();
    if (!kommunen.length) return alertlos("Ihrem Konto ist noch keine Kommune zugeordnet.");
    $("#kommune").innerHTML = kommunen.map((k) => `<option value="${k.id}">${k.name}</option>`).join("");
    $("#kommune").onchange = (e) => ladeKommune(e.target.value);
    await ladeKommune(kommunen[0].id);
  } catch (err) { zeigeFehler($("#fehler"), err); }
}

async function ladeKommune(id) {
  state.kommune = id;
  try {
    state.aktuell = await db.aktuell(id);
    if (!state.kennzahl || !state.aktuell.some((k) => k.code === state.kennzahl)) {
      state.kennzahl = state.aktuell[0]?.code;
    }
    $("#kennzahl").innerHTML = state.aktuell.map((k) => `<option value="${k.code}">${k.name}</option>`).join("");
    $("#kennzahl").value = state.kennzahl;
    $("#kennzahl").onchange = (e) => waehleKennzahl(e.target.value);
    renderKpis();
    await ladeVerlauf();
  } catch (err) { zeigeFehler($("#fehler"), err); }
}

function waehleKennzahl(code) {
  state.kennzahl = code;
  $("#kennzahl").value = code;
  renderKpis();
  ladeVerlauf();
}

function renderKpis() {
  const stand = state.aktuell[0]?.stichtag;
  $("#stand").textContent = stand ? `· Stand ${monat(stand)}` : "";
  $("#kpis").innerHTML = state.aktuell.map((k) => {
    let delta = "Kein Vorjahreswert";
    let klasse = "";
    if (k.vorjahr_wert != null) {
      const diff = Math.round((k.wert - k.vorjahr_wert) * 1000) / 1000;
      const besser = k.hoeher_ist_besser ? diff > 0 : diff < 0;
      klasse = diff === 0 ? "" : besser ? "gut" : "schlecht";
      const pfeil = diff > 0 ? "▲" : diff < 0 ? "▼" : "■";
      const vz = diff > 0 ? "+" : diff < 0 ? "−" : "±";
      delta = k.einheit === "%"
        ? `${pfeil} ${vz}${zahl(Math.abs(diff), "%").replace(" %", "")} Prozentpunkte zum Vorjahr`
        : `${pfeil} ${vz}${zahl(Math.abs(diff / k.vorjahr_wert * 100), "%")} zum Vorjahr`;
    }
    return `
      <button class="kpi" type="button" data-code="${k.code}" aria-pressed="${k.code === state.kennzahl}">
        <span class="thema">${k.thema}</span>
        <span class="name">${k.name}</span>
        <span class="wert">${zahl(k.wert, k.einheit)}</span>
        <span class="delta ${klasse}">${delta}</span>
      </button>`;
  }).join("");
  $("#kpis").querySelectorAll(".kpi").forEach((b) => (b.onclick = () => waehleKennzahl(b.dataset.code)));
}

// Chart erst anlegen, wenn das Dashboard sichtbar ist (sonst Größe 0)
let chartInstanz;
const holeChart = () => (chartInstanz ??= echarts.init($("#chart")));
window.addEventListener("resize", () => chartInstanz?.resize());

async function ladeVerlauf() {
  const kz = state.aktuell.find((k) => k.code === state.kennzahl);
  if (!kz) return;
  try {
    const rows = await db.verlauf(state.kommune, kz.code);
    const primaer = getComputedStyle(document.documentElement).getPropertyValue("--primaer").trim();
    $("#chart").setAttribute("aria-label", `Liniendiagramm: ${kz.name} von ${monat(rows[0]?.stichtag)} bis ${monat(rows.at(-1)?.stichtag)}`);
    holeChart().setOption({
      grid: { left: 64, right: 24, top: 24, bottom: 40 },
      tooltip: { trigger: "axis", valueFormatter: (v) => zahl(v, kz.einheit) },
      xAxis: { type: "category", data: rows.map((r) => monat(r.stichtag)), boundaryGap: false },
      yAxis: { type: "value", scale: true, axisLabel: { formatter: (v) => zahl(v, kz.einheit) } },
      series: [{
        name: kz.name, type: "line", data: rows.map((r) => r.wert), showSymbol: false,
        lineStyle: { width: 2, color: primaer }, itemStyle: { color: primaer },
        areaStyle: { color: getComputedStyle(document.documentElement).getPropertyValue("--primaer-hell").trim() },
      }],
    }, true);
    $("#tabelle tbody").innerHTML = rows.slice(-12).reverse()
      .map((r) => `<tr><td>${monat(r.stichtag)}</td><td class="zahl">${zahl(r.wert, kz.einheit)}</td></tr>`).join("");
  } catch (err) { zeigeFehler($("#fehler"), err); }
}

start();
