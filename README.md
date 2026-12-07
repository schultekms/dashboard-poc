# Kommunal-Dashboard – Startgerüst

Statisches Dashboard (HTML/JS) + Supabase (Postgres, Login, Row-Level Security).
Jede Kommune sieht nur ihre eigenen Daten.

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
