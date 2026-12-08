#!/usr/bin/env python3
"""
Legt Dashboard-Konten in einem Rutsch an – ohne Mailversand, mit zufälligen Passwörtern.

Eingabe: eine Excel-Datei (.xlsx) oder Textdatei mit E-Mail-Adressen, in beliebiger Form
(eine pro Zeile, CSV, aus Teams kopiert). Das Skript sucht alle Adressen darin heraus.

Aufruf:
  python3 scripts/nutzer_anlegen.py scripts/studis.txt                 # Probelauf, ändert nichts
  python3 scripts/nutzer_anlegen.py scripts/studis.txt --ausfuehren    # Konten anlegen
  python3 scripts/nutzer_anlegen.py scripts/studis.txt --ausfuehren --auch-bestehende
      # zusätzlich: Wer schon ein Konto hat (z. B. nach einer Einladung), bekommt ein neues Passwort

Ergebnis: scripts/zugangsdaten_<Datum>.csv mit E-Mail und Passwort (Semikolon, für Excel).
Die Datei NICHT ins Repo geben (steht in .gitignore) und nach dem Verteilen löschen.
Braucht .env mit SUPABASE_URL und SUPABASE_SECRET_KEY. Nur Python-Standardbibliothek.
"""
import json
import os
import re
import secrets
import sys
import urllib.error
import urllib.request
import zipfile
from datetime import datetime
from pathlib import Path

PROJEKT = Path(__file__).resolve().parent.parent
ZEICHEN = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # ohne l/I/1/O/0


def lade_env():
    datei = PROJEKT / ".env"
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
        url, method=methode,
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
            return e.code, {"msg": text[:300]}


def meldung(antwort):
    if isinstance(antwort, dict):
        return antwort.get("msg") or antwort.get("message") or antwort.get("error_description") or str(antwort)
    return str(antwort)


def passwort():
    teile = ["".join(secrets.choice(ZEICHEN) for _ in range(4)) for _ in range(3)]
    return "-".join(teile)  # z. B. Kx7m-q4Rt-9bWz


def bestehende_ids():
    ids, seite = {}, 1
    while True:
        status, antwort = anfrage("GET", f"/auth/v1/admin/users?page={seite}&per_page=1000")
        if status != 200:
            sys.exit(f"Nutzerliste nicht abrufbar ({status}): {meldung(antwort)}")
        nutzer = antwort.get("users", []) if isinstance(antwort, dict) else antwort
        for n in nutzer:
            ids[(n.get("email") or "").lower()] = n["id"]
        if len(nutzer) < 1000:
            return ids
        seite += 1


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    ausfuehren = "--ausfuehren" in sys.argv
    auch_bestehende = "--auch-bestehende" in sys.argv
    if len(args) != 1:
        print(__doc__)
        sys.exit(1)

    quelle = Path(args[0]).expanduser()
    if quelle.suffix.lower() == ".xlsx":
        # Excel: alle Zellen-Texte aus der Datei lesen (Zip mit XML), ohne Zusatzpaket
        with zipfile.ZipFile(quelle) as z:
            text = "\n".join(z.read(n).decode("utf-8", "ignore") for n in z.namelist()
                             if n.startswith("xl/") and n.endswith(".xml"))
    else:
        text = quelle.read_text(encoding="utf-8-sig")
    emails = sorted({e.lower().strip(".,;") for e in re.findall(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+", text)})
    if not emails:
        sys.exit("Keine E-Mail-Adressen in der Datei gefunden.")

    lade_env()
    fehlend = [k for k in ("SUPABASE_URL", "SUPABASE_SECRET_KEY") if not os.environ.get(k)]
    if fehlend:
        sys.exit(f"Fehlt in .env: {', '.join(fehlend)}")

    vorhanden = bestehende_ids()
    neu = [e for e in emails if e not in vorhanden]
    alt = [e for e in emails if e in vorhanden]
    print(f"{len(emails)} Adressen gefunden: {len(neu)} neu, {len(alt)} haben schon ein Konto.")
    for e in neu:
        print(f"  + {e}")
    for e in alt:
        print(f"  • {e}  ({'bekommt neues Passwort' if auch_bestehende else 'wird übersprungen'})")
    if not ausfuehren:
        print("\nProbelauf. Zum Anlegen --ausfuehren anhängen.")
        return

    ergebnis, fehler = [], 0
    for e in neu:
        pw = passwort()
        status, antwort = anfrage("POST", "/auth/v1/admin/users", {"email": e, "password": pw, "email_confirm": True})
        if status in (200, 201):
            ergebnis.append((e, pw, "neu"))
            print(f"✓ angelegt: {e}")
        else:
            fehler += 1
            print(f"✗ {e}: {status} {meldung(antwort)}")
    if auch_bestehende:
        for e in alt:
            pw = passwort()
            status, antwort = anfrage("PUT", f"/auth/v1/admin/users/{vorhanden[e]}", {"password": pw, "email_confirm": True})
            if status == 200:
                ergebnis.append((e, pw, "neues Passwort"))
                print(f"✓ neues Passwort: {e}")
            else:
                fehler += 1
                print(f"✗ {e}: {status} {meldung(antwort)}")

    if ergebnis:
        ziel = PROJEKT / "scripts" / f"zugangsdaten_{datetime.now():%Y%m%d-%H%M}.csv"
        zeilen = ["email;passwort;status"] + [f"{e};{pw};{s}" for e, pw, s in ergebnis]
        ziel.write_text("\n".join(zeilen) + "\n", encoding="utf-8-sig")
        print(f"\nZugangsdaten: {ziel.relative_to(PROJEKT)}  ({len(ergebnis)} Konten)")
        print("Anmeldung: https://schultekms.github.io/dashboard-poc/ – Datei nach dem Verteilen löschen.")
    if fehler:
        sys.exit(f"{fehler} Fehler.")


if __name__ == "__main__":
    main()
