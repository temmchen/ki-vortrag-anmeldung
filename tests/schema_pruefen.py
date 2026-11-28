"""Prüft Einsendungen gegen schema/einsendung.schema.json (JSON Schema 2020-12).

Aufruf: python -I tests/schema_pruefen.py <schema.json>
Eingabe auf stdin: [{"name": "...", "daten": {...}}, ...]
Ausgabe auf stdout: [{"name": "...", "gueltig": true|false, "fehler": ["..."]}, ...]
"""
import json
import sys

from jsonschema import Draft202012Validator


def main() -> int:
    with open(sys.argv[1], encoding="utf-8") as datei:
        schema = json.load(datei)
    Draft202012Validator.check_schema(schema)
    pruefer = Draft202012Validator(schema)
    faelle = json.loads(sys.stdin.read())
    ergebnis = []
    for fall in faelle:
        fehler = [
            "/".join(str(x) for x in f.absolute_path) + ": " + f.message
            for f in pruefer.iter_errors(fall["daten"])
        ]
        ergebnis.append({"name": fall["name"], "gueltig": not fehler, "fehler": fehler})
    json.dump(ergebnis, sys.stdout, ensure_ascii=False)
    return 0


if __name__ == "__main__":
    sys.exit(main())
