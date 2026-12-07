#!/usr/bin/env python3
"""
Lädt Nutzer aus einer CSV-Datei ins Dashboard ein und ordnet sie Kommunen zu.

CSV-Spalten:  email,kommune[,rolle]      (rolle: leser oder admin, Standard: leser)
Mehrere Kommunen für eine Person = mehrere Zeilen.

Aufruf:
  python3 scripts/einladen.py scripts/nutzer.csv               # Probelauf, ändert nichts
  python3 scripts/einladen.py scripts/nutzer.csv --ausfuehren  # einladen und zuordnen

Braucht eine Datei .env im Projektordner (siehe .env.beispiel).
Nur Python-Standardbibliothek, keine Installation nötig.
"""
import csv
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

PAUSE_SEKUNDEN = 2  # Abstand zwischen Einladungen, schont das Mail-Kontingent


def lade_env():
    datei = Path(__file__).resolve().parent.parent / ".env"
    if datei.exists():
        for zeile in datei.read_text(encoding="utf-8").splitlines():
            zeile = zeile.strip()
            if zeile and not zeile.startswith("#") and "=" in zeile:
                k, v = zeile.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def anfrage(methode, pfad, daten=None):
    url = os.environ["SUPABASE_URL"].rstrip("/") + pfad
    key = os.environ["SUPABASE_SECRET_KEY"]
    req = urllib.request.Request(
        url,
        method=methode,
        data=json.dumps(daten).encode() if daten is not None else None,
        headers={"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            text = r.read().decode()
            return r.status, json.loads(text) if text else None
    except urllib.error.HTTPError as e:
        text = e.read().decode()
        try:
            return e.code, json.loads(text)
        except ValueError:
            return e.code, {"msg": text}


def fehlertext(antwort):
    if isinstance(antwort, dict):
        return antwort.get("msg") or antwort.get("message") or antwort.get("error_description") or str(antwort)
    return str(antwort)


def lies_csv(pfad):
    zeilen, probleme = [], []
    with open(pfad, newline="", encoding="utf-8-sig") as f:
        for nr, z in enumerate(csv.DictReader(f), start=2):
            email = (z.get("email") or "").strip().lower()
            kommune = (z.get("kommune") or "").strip()
            rolle = (z.get("rolle") or "leser").strip() or "leser"
            if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
                probleme.append(f"Zeile {nr}: ungültige E-Mail '{email}'")
            elif not kommune:
                probleme.append(f"Zeile {nr}: keine Kommune angegeben")
            elif rolle not in ("leser", "admin"):
                probleme.append(f"Zeile {nr}: Rolle '{rolle}' (erlaubt: leser, admin)")
            else:
                zeilen.append((email, kommune, rolle))
    return zeilen, probleme


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    ausfuehren = "--ausfuehren" in sys.argv
    if len(args) != 1:
        print(__doc__)
        sys.exit(1)

    lade_env()
    fehlend = [k for k in ("SUPABASE_URL", "SUPABASE_SECRET_KEY", "SITE_URL") if not os.environ.get(k)]
    if fehlend:
        sys.exit(f"Fehlt in .env: {', '.join(fehlend)}")

    zeilen, probleme = lies_csv(args[0])
    if probleme:
        print("Probleme in der CSV:\n  " + "\n  ".join(probleme))
        sys.exit(1)

    status, kommunen = anfrage("GET", "/rest/v1/kommunen?select=name")
    if status != 200:
        sys.exit(f"Verbindung zu Supabase fehlgeschlagen ({status}): {fehlertext(kommunen)}")
    bekannt = {k["name"] for k in kommunen}
    unbekannt = sorted({k for _, k, _ in zeilen} - bekannt)
    if unbekannt:
        sys.exit(f"Diese Kommunen gibt es nicht: {', '.join(unbekannt)}\nVorhanden: {', '.join(sorted(bekannt))}")

    personen = sorted({e for e, _, _ in zeilen})
    print(f"{len(personen)} Personen, {len(zeilen)} Zuordnungen.")
    for e, k, r in zeilen:
        print(f"  {e:40} → {k} ({r})")
    if not ausfuehren:
        print("\nProbelauf. Zum Ausführen --ausfuehren anhängen.")
        return

    redirect = urllib.parse.quote(os.environ["SITE_URL"], safe="")
    eingeladen, vorhanden, fehler = 0, 0, 0
    for i, email in enumerate(personen):
        status, antwort = anfrage("POST", f"/auth/v1/invite?redirect_to={redirect}", {"email": email})
        if status in (200, 201):
            eingeladen += 1
            print(f"✉  eingeladen: {email}")
        elif status == 422:
            vorhanden += 1
            print(f"•  gibt es schon: {email}")
        else:
            fehler += 1
            print(f"✗  Einladung fehlgeschlagen: {email} ({status}: {fehlertext(antwort)})")
            continue
        for e, kommune, rolle in zeilen:
            if e != email:
                continue
            status, antwort = anfrage("POST", "/rest/v1/rpc/nutzer_zuordnen",
                                      {"p_email": email, "p_kommune": kommune, "p_rolle": rolle})
            if status != 200:
                fehler += 1
                print(f"   ✗ Zuordnung {kommune} fehlgeschlagen ({status}: {fehlertext(antwort)})")
            else:
                print(f"   → {kommune} ({rolle})")
        if i < len(personen) - 1:
            time.sleep(PAUSE_SEKUNDEN)

    print(f"\nFertig: {eingeladen} eingeladen, {vorhanden} bereits vorhanden, {fehler} Fehler.")
    if fehler:
        sys.exit(1)


if __name__ == "__main__":
    main()
