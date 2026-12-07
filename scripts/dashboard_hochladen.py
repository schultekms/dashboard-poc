#!/usr/bin/env python3
"""
Verbindet das Finanz-Benchmarking-Dashboard mit Supabase.

Nimmt die von Dashboard_bauen.bat erzeugte HTML-Datei und
  1. lädt den eingebetteten Datenblock (JSON) als neuen Datenstand nach Supabase hoch,
  2. schreibt docs/index.html: dieselbe Seite OHNE Daten, mit Anmeldung davor.
Danach `git push`, falls sich docs/index.html geändert hat (neuer Dashboard-Code).
Reine Datenänderungen sind sofort live, ohne Push.

Aufruf:
  python3 scripts/dashboard_hochladen.py PFAD/Dashboard_Benchmarking_DB.html               # Probelauf
  python3 scripts/dashboard_hochladen.py PFAD/Dashboard_Benchmarking_DB.html --ausfuehren  # hochladen + index.html schreiben
  python3 scripts/dashboard_hochladen.py PFAD/Dashboard_Benchmarking_DB.html --nur-html    # nur index.html schreiben

Braucht .env mit SUPABASE_URL und SUPABASE_SECRET_KEY (siehe .env.beispiel).
Nur Python-Standardbibliothek.
"""
import json
import os
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

PROJEKT = Path(__file__).resolve().parent.parent
ZIEL_HTML = PROJEKT / "docs" / "index.html"
BEHALTEN = 5  # so viele Datenstände bleiben in Supabase erhalten

DATEN_RE = re.compile(r'(<script id="daten" type="application/json">)(.*?)(</script>)', re.S)
CODE_TAG = "<script>"

ANMELDUNG = """
<!-- ===== Anmeldung + Laden aus Supabase (eingefügt von scripts/dashboard_hochladen.py) ===== -->
<style>
  #anmeldung { position: fixed; inset: 0; z-index: 10000; display: grid; place-items: center;
    background: #f3f5f8; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #1c2330; }
  #anmeldung[hidden] { display: none; }
  #anmeldung .anm-karte { width: min(380px, calc(100% - 2rem)); background: #fff; border: 1px solid #dde2ea;
    border-radius: 10px; padding: 1.5rem; display: grid; gap: 1rem; }
  #anmeldung h1 { font-size: 1.2rem; margin: 0; }
  #anmeldung p { margin: 0; font-size: .875rem; color: #5b6575; }
  #anmeldung form { display: grid; gap: .9rem; }
  #anmeldung form[hidden] { display: none; }
  #anmeldung label { display: grid; gap: .3rem; font-size: .875rem; color: #5b6575; }
  #anmeldung input { font: inherit; padding: .5rem .6rem; border: 1px solid #c9d0db; border-radius: 6px; }
  #anmeldung button { font: inherit; cursor: pointer; border: 0; border-radius: 6px; padding: .6rem 1rem;
    background: #1f5aa6; color: #fff; }
  #anmeldung :focus-visible { outline: 3px solid #1f5aa6; outline-offset: 2px; }
  .anm-fehler { color: #b3261e !important; }
  .anm-info { color: #1c2330 !important; }
  #anm-abmelden { position: fixed; right: .75rem; bottom: .75rem; z-index: 9999; font: 12px system-ui, sans-serif;
    background: rgba(255,255,255,.9); border: 1px solid #c9d0db; border-radius: 6px; padding: .3rem .6rem; cursor: pointer; }
  #anm-abmelden[hidden] { display: none; }
  @media print { #anm-abmelden { display: none; } }
</style>
<div id="anmeldung" role="dialog" aria-labelledby="anm-titel">
  <div class="anm-karte">
    <h1 id="anm-titel">Finanz-Benchmarking Kreis Coesfeld</h1>
    <p>Prototyp · alle Werte vorläufig, unbereinigt</p>
    <form id="anm-form" hidden>
      <label>E-Mail <input type="email" id="anm-email" autocomplete="username" required></label>
      <label>Passwort <input type="password" id="anm-passwort" autocomplete="current-password" required></label>
      <button type="submit">Anmelden</button>
    </form>
    <p id="anm-status" class="anm-info" role="status">Wird gestartet …</p>
  </div>
</div>
<button type="button" id="anm-abmelden" hidden>Abmelden</button>
<script type="module" src="lade.js"></script>
"""


def lade_env():
    datei = PROJEKT / ".env"
    if datei.exists():
        for zeile in datei.read_text(encoding="utf-8").splitlines():
            zeile = zeile.strip()
            if zeile and not zeile.startswith("#") and "=" in zeile:
                k, v = zeile.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def anfrage(methode, pfad, daten=None, extra_header=None):
    url = os.environ["SUPABASE_URL"].rstrip("/") + pfad
    key = os.environ["SUPABASE_SECRET_KEY"]
    header = {"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json"}
    header.update(extra_header or {})
    body = daten.encode("utf-8") if isinstance(daten, str) else (json.dumps(daten).encode() if daten is not None else None)
    req = urllib.request.Request(url, method=methode, data=body, headers=header)
    try:
        with urllib.request.urlopen(req, timeout=180) as r:
            text = r.read().decode()
            return r.status, json.loads(text) if text else None
    except urllib.error.HTTPError as e:
        text = e.read().decode()
        try:
            return e.code, json.loads(text)
        except ValueError:
            return e.code, {"message": text[:500]}


def zerlege(html):
    treffer = list(DATEN_RE.finditer(html))
    if len(treffer) != 1:
        sys.exit(f"Erwartet genau einen Datenblock <script id=\"daten\">, gefunden: {len(treffer)}")
    m = treffer[0]
    daten_text = m.group(2).strip()
    try:
        daten = json.loads(daten_text)
    except ValueError as e:
        sys.exit(f"Datenblock ist kein gültiges JSON: {e}")

    ohne_daten = html[: m.start()] + m.group(1) + m.group(3) + html[m.end():]
    if ohne_daten.count(CODE_TAG) != 1:
        sys.exit(f"Erwartet genau einen Code-Block {CODE_TAG}, gefunden: {ohne_daten.count(CODE_TAG)}. "
                 "Hat sich der Aufbau der HTML-Datei geändert?")
    seite = ohne_daten.replace(CODE_TAG, '<script type="text/plain" id="dashboard-code">', 1)
    if seite.count("</body>") != 1:
        sys.exit("Erwartet genau ein </body> in der HTML-Datei.")
    seite = seite.replace("</body>", ANMELDUNG + "</body>", 1)
    return daten_text, daten.get("meta", {}), seite


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    ausfuehren = "--ausfuehren" in sys.argv
    nur_html = "--nur-html" in sys.argv
    if len(args) != 1:
        print(__doc__)
        sys.exit(1)

    quelle = Path(args[0]).expanduser()
    html = quelle.read_text(encoding="utf-8")
    daten_text, meta, seite = zerlege(html)

    print(f"Quelle:      {quelle.name} ({len(html) / 1e6:.1f} MB)")
    print(f"Datenstand:  {meta.get('vermerk', '?')}")
    print(f"Erzeugt:     {meta.get('erzeugt', '?')} · Schema {meta.get('schema', '?')} · {meta.get('werte_gesamt', '?')} Werte")
    print(f"DB-Datei:    {meta.get('db_datei', '?')}")
    print(f"Daten:       {len(daten_text) / 1e6:.1f} MB → Supabase")
    alt = ZIEL_HTML.read_text(encoding="utf-8") if ZIEL_HTML.exists() else ""
    code_neu = alt != seite
    print(f"index.html:  {len(seite) / 1e3:.0f} KB → docs/index.html ({'geändert' if code_neu else 'unverändert'})")

    if not (ausfuehren or nur_html):
        print("\nProbelauf. --ausfuehren lädt hoch und schreibt index.html, --nur-html schreibt nur index.html.")
        return

    if code_neu:
        ZIEL_HTML.write_text(seite, encoding="utf-8")
        print("✓ docs/index.html geschrieben – bitte committen und pushen.")
    if nur_html:
        return

    lade_env()
    fehlend = [k for k in ("SUPABASE_URL", "SUPABASE_SECRET_KEY") if not os.environ.get(k)]
    if fehlend:
        sys.exit(f"Fehlt in .env: {', '.join(fehlend)}")

    zeile = {
        "erzeugt": meta.get("erzeugt"),
        "vermerk": meta.get("vermerk"),
        "db_datei": meta.get("db_datei"),
        "db_sha256": meta.get("db_sha256"),
        "werte_gesamt": meta.get("werte_gesamt"),
        "daten_text": daten_text,
    }
    print("… lade Daten hoch (kann bei 5 MB einen Moment dauern)")
    status, antwort = anfrage("POST", "/rest/v1/dashboard_stand", zeile, {"Prefer": "return=representation"})
    if status not in (200, 201):
        msg = antwort.get("message") if isinstance(antwort, dict) else antwort
        sys.exit(f"✗ Hochladen fehlgeschlagen ({status}): {msg}")
    neu_id = antwort[0]["id"]
    print(f"✓ Datenstand {neu_id} hochgeladen – sofort live.")

    # Ältere Stände aufräumen, die letzten BEHALTEN bleiben.
    status, ids = anfrage("GET", "/rest/v1/dashboard_stand?select=id&order=id.desc")
    if status == 200 and len(ids) > BEHALTEN:
        grenze = ids[BEHALTEN - 1]["id"]
        status, _ = anfrage("DELETE", f"/rest/v1/dashboard_stand?id=lt.{grenze}")
        print(f"✓ {len(ids) - BEHALTEN} ältere Stände gelöscht" if status in (200, 204)
              else f"Hinweis: Aufräumen fehlgeschlagen ({status})")


if __name__ == "__main__":
    main()
