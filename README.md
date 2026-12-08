# Kommunal-Dashboard – Startgerüst

Statisches Dashboard (HTML/JS) + Supabase (Postgres, Login, Row-Level Security).
Es werden nur öffentlich zugängliche Daten verarbeitet: Jede angemeldete Person sieht alle Kommunen
(`supabase/06_alle_sehen_alles.sql`). Ohne Anmeldung sieht man nichts.

```
supabase/   SQL: Tabellen, RLS-Policies, Views, Demo-Daten
docs/       Das Dashboard: index.html, app.js, style.css, config.js
AGENTS.md   Kontext für KI-Assistenten beim Vibe-Coding
```

## 1. Sofort ausprobieren (Demo-Modus, ohne Datenbank)

```bash
cd docs
python3 -m http.server 8000     # oder: npx serve
```
→ http://localhost:8000 öffnen. Ohne Einträge in `config.js` läuft alles mit Beispieldaten.
(Direkt per Doppelklick als `file://` geht nicht, weil Browser dort keine JS-Module laden.)

## 2. Mit Supabase verbinden

1. Projekt anlegen: supabase.com (Region Frankfurt) oder selbst gehostet per Docker.
2. Im **SQL Editor** nacheinander ausführen: `01_schema.sql`, `02_rls.sql`, `03_views.sql`, `04_seed.sql`.
3. Unter **Authentication → Users** einen Nutzer anlegen.
4. Nutzer einer Kommune zuordnen (Beispiel am Ende von `04_seed.sql`).
5. Unter **Project Settings → API** URL und `anon`-Key kopieren und in `docs/config.js` eintragen.
6. Neu laden und anmelden.

## 3. Veröffentlichen

GitHub Pages: Settings → Pages → „Deploy from a branch“, Branch `main`, Ordner `/docs`.
Alternativ den Ordner `docs/` auf einen beliebigen Webserver legen.
Kein Build, kein Server-Code.

## Finanz-Benchmarking-Dashboard (docs/index.html)

Das Dashboard der Projektgruppe (`Dashboard_Benchmarking_DB.html`) läuft hier mit Daten aus Supabase:
`docs/index.html` enthält nur den Code, nach der Anmeldung lädt `docs/lade.js` den aktuellen
Datenstand aus der Tabelle `dashboard_stand` und startet das Dashboard unverändert.
Das frühere Beispiel-Dashboard liegt unter `docs/beispiel.html`.

**Einmalig:** `supabase/07_dashboard_stand.sql` im SQL Editor ausführen, `.env` mit Secret-Key anlegen.

**Nach jedem neuen Stand** (`Dashboard_bauen.bat` hat die HTML-Datei neu erzeugt):
```bash
python3 scripts/dashboard_hochladen.py "PFAD/Dashboard_Benchmarking_DB.html"              # Probelauf
python3 scripts/dashboard_hochladen.py "PFAD/Dashboard_Benchmarking_DB.html" --ausfuehren
```
Die Daten sind danach sofort live. Meldet das Skript „index.html geändert“ (neuer Dashboard-Code),
zusätzlich committen und pushen. In Supabase bleiben die letzten 5 Stände erhalten
(Übersicht: `select * from dashboard_staende;`).

## Fragen an die Daten (kostenlose Modelle über Supabase Edge Function)

Die KI-Anfragen des Dashboards gehen nicht mehr an Anthropic, sondern über die Supabase Edge Function
`ki` (`supabase/functions/ki/index.ts`) an OpenRouter. Der OpenRouter-Schlüssel liegt nur dort als
Secret, nie im Browser. Die Function prüft den Login, lässt nur kostenlose Modelle (`…:free`) durch und
begrenzt die Anfragen pro Person und Tag (Zähler: Tabelle `ki_nutzung`, `supabase/08_ki_nutzung.sql`).

`docs/openrouter.js` lädt beim Start die aktuellen kostenlosen Modelle (mit Werkzeug-Unterstützung,
EU-Hersteller zuerst, Herkunft = Sitz des Herstellers), blendet das Schlüsselfeld aus und übersetzt
zwischen dem Anthropic-Format des Dashboards und dem OpenRouter-Format. Übersteht jeden Neubau.

Einrichtung: SQL `08_ki_nutzung.sql` ausführen · Secret `OPENROUTER_API_KEY` setzen (optional
`KI_LIMIT_PRO_TAG`, Standard 50) · Function `ki` anlegen und „Verify JWT“ ausschalten (die Function
prüft den Login selbst über `ki_zaehlen()`). Nutzung ansehen: Abfrage am Ende von `08_ki_nutzung.sql`.

## Nutzer verwalten

**Voraussetzung:** eigener SMTP-Server in Supabase (Project Settings → Authentication → SMTP).
Ohne ihn verschickt Supabase nur wenige Test-Mails und nur an Mitglieder der Organization.
Außerdem unter Authentication → URL Configuration die Site URL auf die Dashboard-Adresse setzen.

**Einzelne Person:** Authentication → Users → Add user → Send invitation, danach zuordnen:
`select public.nutzer_zuordnen('name@example.de', 'Nottuln');` (im SQL Editor)

**Viele Personen (z. B. Studis):**
1. `.env.beispiel` nach `.env` kopieren und den Secret-Key eintragen.
2. `scripts/nutzer.beispiel.csv` nach `scripts/nutzer.csv` kopieren und füllen
   (Spalten `email,kommune,rolle`; beide Dateien sind per .gitignore vom Repo ausgeschlossen).
3. Probelauf: `python3 scripts/einladen.py scripts/nutzer.csv`
4. Ausführen: `python3 scripts/einladen.py scripts/nutzer.csv --ausfuehren`

**Selbst-Registrierung per Domain:** `supabase/05_registrierung.sql` ausführen. Wer eine Adresse
mit freigeschalteter Domain hat (z. B. `@nottuln.de`), kann sich im Dashboard registrieren und wird
nach Bestätigung der E-Mail automatisch der Kommune zugeordnet. Weitere Domains in der Tabelle
`kommune_domains` eintragen. „Confirm email“ in Supabase unbedingt eingeschaltet lassen.
Konten mit anderen Domains sehen keine Daten (keine Zuordnung). Wer solche Registrierungen ganz
verhindern will, kann zusätzlich einen „Before User Created“-Hook in Supabase einrichten.

## Sicherheit – bitte lesen

- Die **einzige** Zugriffskontrolle sind die RLS-Policies in `02_rls.sql`. Jede neue Tabelle braucht
  `enable row level security` und passende Policies, sonst ist sie offen.
- Neue Views immer mit `with (security_invoker = true)` anlegen, sonst umgehen sie RLS.
- Der `service_role`-Key gehört **nie** ins Frontend, nur in Import-Skripte auf dem Server.
- Getestet: Nutzer sieht nur zugeordnete Kommunen, nicht angemeldete Besucher sehen nichts.

## Echte Daten importieren

Mit dem `service_role`-Key (umgeht RLS) z. B. per Python:

```python
from supabase import create_client
sb = create_client(URL, SERVICE_ROLE_KEY)
sb.table("kennzahl_werte").upsert(rows, on_conflict="kommune_id,kennzahl_id,stichtag").execute()
```

## Nächste Schritte

- Weitere Kennzahlen in `kennzahlen` eintragen, sie erscheinen automatisch als KPI-Karte.
- Vergleich mehrerer Kommunen (für Nutzer mit mehreren Zuordnungen, z. B. Landkreis).
- Login per Magic Link oder an den Landes-IdP anbinden (Keycloak).
