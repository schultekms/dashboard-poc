# Kontext für KI-Assistenten (Claude, Cursor, Copilot …)

Diese Datei beim Vibe-Coding immer mitgeben. Sie beschreibt Architektur und Regeln.

## Architektur
- Statisches Frontend in `docs/` (plain HTML + ES-Module, kein Build-Tool, kein Framework).
- Charts: frei wählbar (ECharts, D3, Chart.js, Plotly, Observable Plot, reines SVG, aus Claude exportiertes HTML …).
  Das Startgerüst nutzt Apache ECharts 5 nur als Beispiel. Bedingungen: läuft als statische Seite im Browser,
  Bibliotheken per CDN-Link oder inline, KEIN Build-Schritt nötig.
- Daten immer live aus Supabase laden, NICHT als Kopie ins HTML schreiben (sonst veralten sie).
- Daten: Supabase (Postgres) über `@supabase/supabase-js` v2 direkt aus dem Browser.
- Nur öffentlich zugängliche Daten: Jede angemeldete Person sieht alles (RLS-Policy `to authenticated using (true)`).
  Nicht angemeldete Besucher sehen nichts. Schreiben nur über SQL Editor / Secret-Key.
- `app.js` hat eine Datenschicht `db` mit identischer Schnittstelle für Supabase und Demo-Modus.
  Neue Abfragen IMMER in beiden (`supabaseDb` und `demoDb`) ergänzen.

## Datenmodell
- `kommunen(id uuid, name, ags)`
- `kennzahlen(id, code, name, einheit, thema, aggregation, hoeher_ist_besser)`
- `kennzahl_werte(kommune_id, kennzahl_id, stichtag date, wert numeric, quelle)` – Monatswerte
- `nutzer_kommune(user_id, kommune_id, rolle)`
- View `v_kennzahl_werte`: Werte + Kennzahl-Infos (Verlauf)
- View `v_kennzahl_aktuell`: letzter Wert + Vorjahreswert je Kennzahl (KPI-Karten)

## Regeln
1. Neue Tabellen: RLS aktivieren und Select-Policy `for select to authenticated using (true)` anlegen.
   Keine insert/update/delete-Policies fürs Frontend.
2. Neue Views: `with (security_invoker = true)`.
3. Aggregationen in SQL (Views/Funktionen), nicht große Rohdaten in den Browser laden.
4. Keine Secrets im Frontend. Nur der anon-Key in `config.js`.
5. Sprache der Oberfläche: Deutsch. Zahlen mit `Intl.NumberFormat("de-DE")` (Helfer `zahl()`).
6. Farben nur über CSS-Variablen in `style.css`.
7. Barrierefreiheit (BITV 2.0): Charts brauchen `aria-label` und eine Tabellen-Alternative,
   Bedienung per Tastatur, ausreichende Kontraste.
8. Kleine, überschaubare Dateien. Für eine neue Ansicht lieber eine neue Funktion `renderXyz()`
   als bestehenden Code umbauen.
