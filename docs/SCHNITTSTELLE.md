# Schnittstelle Anmeldung KI-Vortrag

Diese Datei ist der Vertrag zwischen Formular (öffentliches Repo), Worker und Auswertung (privates Repo).
Sie liegt gleichlautend in beiden Repos unter `docs/SCHNITTSTELLE.md`.

## 1. Überblick

```
Browser (GitHub Pages)  --POST /submit-->  Cloudflare Worker  --Contents-API-->  privates Repo
https://temmchen.github.io/ki-vortrag-anmeldung/                data/responses/<id>.json
                                                                 └─ Push löst Action aus → teilnehmer.pdf
```

- Öffentliches Repo `temmchen/ki-vortrag-anmeldung`: nur Formular, Konfiguration, Auswahllisten. Kein Token, keine Namen.
- Privates Repo `temmchen/ki-vortrag-anmeldung-daten`: Antworten, Worker, Auswertung, Einladung.
- Das Zugriffstoken kennt nur der Worker (Wrangler-Secret).

## 2. Konfiguration des Formulars (öffentliches Repo)

### `config/event.json`

| Feld | Typ | Bedeutung |
|---|---|---|
| `titel` | Text | Überschrift der Seite |
| `untertitel` | Text, darf leer sein | zweite Zeile |
| `datum` | `JJJJ-MM-TT` | Tag der Veranstaltung |
| `beginn` | `HH:MM` | Beginn, Anzeige „ab 16:00 Uhr“ |
| `saal` | Text, darf leer sein | leer → `saal_hinweis` anzeigen |
| `saal_hinweis` | Text | Ersatztext, solange `saal` leer ist |
| `anmeldeschluss` | `JJJJ-MM-TT`, darf leer sein | letzter Tag der Anmeldung (reines Datum, andere Programme lesen es so). Ohne `anmeldeschluss_uhrzeit` bis Tagesende (geschlossen ab 00:00 des Folgetags, Ortszeit Luxemburg). Danach zeigt die Seite „Anmeldung geschlossen“ statt des Formulars. |
| `anmeldeschluss_uhrzeit` | `HH:MM`, optional | Uhrzeit des Anmeldeschlusses am Tag `anmeldeschluss`, Ortszeit Luxemburg (Sommer-/Winterzeit wird berücksichtigt, die Gerätezeitzone nicht). Ab genau dieser Uhrzeit geschlossen (`22:00` → 21:59:59 offen, 22:00:00 geschlossen). Anzeige „Anmeldung bis 8. Dezember 2026, 22:00 Uhr“. Fehlt oder ungültig → Tagesende. |
| `kontakt` | Text, darf leer sein | Ansprechperson für Rückfragen, nur anzeigen, wenn gefüllt |
| `submit_url` | URL, darf leer sein | vollständige Adresse des Workers einschließlich `/submit`. Leer → Formular anzeigen, Absenden gesperrt mit Hinweis „Die Anmeldung ist noch nicht freigeschaltet.“ |

Nur für lokale Tests: Läuft die Seite auf `localhost` oder `127.0.0.1`, darf `?api=<URL>` die `submit_url` ersetzen.
Auf jedem anderen Host wird der Parameter ignoriert.

### `data/options.json`

```json
{
  "hinweis": "Text über den Listen",
  "kategorien": [
    { "id": "kaese", "titel": "Käse", "optionen": ["Comté", "…"], "sonstiges": true }
  ]
}
```

Das Formular baut die Listen vollständig aus dieser Datei (Reihenfolge wie in der Datei). `sonstiges: true` zeigt
je Kategorie ein Freitextfeld „Sonstiges“. Neue Kategorien oder Einträge brauchen keine Code-Änderung.

## 3. Einsendung: `POST /submit`

Kopfzeilen: `Content-Type: application/json`. Rumpf höchstens 16 KB, UTF-8.
Maßgeblich ist `schema/einsendung.schema.json`.

```json
{
  "schema_version": 1,
  "vorname": "Erika",
  "nachname": "Mustermann",
  "vortrag": true,
  "frage": "Wie korrigiere ich schneller?",
  "kaeseabend": true,
  "mitbringsel": [
    { "kategorie": "Käse", "auswahl": ["Comté", "Roquefort"], "sonstiges": "" },
    { "kategorie": "Wein", "auswahl": [], "sonstiges": "Crémant de Luxembourg" }
  ],
  "website": ""
}
```

Regeln (Formular hält sie ein, Worker prüft sie erneut):

| Feld | Regel |
|---|---|
| `schema_version` | immer `1` |
| `vorname`, `nachname` | Pflicht, 1–60 Zeichen, nicht nur Leerraum |
| `vortrag`, `kaeseabend` | Pflicht, `true`/`false` |
| `frage` | 0–600 Zeichen; bei `vortrag: false` immer `""` |
| `mitbringsel` | Liste, höchstens 10 Einträge; bei `kaeseabend: false` immer `[]`. Kategorien ohne Auswahl und ohne Sonstiges weglassen. |
| `mitbringsel[].kategorie` | Titel der Kategorie aus `options.json` (z. B. „Käse“), 1–40 Zeichen, je Kategorie höchstens ein Eintrag |
| `mitbringsel[].auswahl` | Titel der gewählten Einträge, je 1–60 Zeichen, höchstens 20, keine Doppelten |
| `mitbringsel[].sonstiges` | 0–80 Zeichen |
| `website` | Köderfeld, im Formular unsichtbar; Menschen senden `""` oder lassen es weg |

Längen zählen in Unicode-Zeichen (Codepunkte, in JavaScript `[...text].length`), nicht in UTF-16-Einheiten.
Texte werden vor dem Zählen bereinigt: Unicode-Normalform NFC; Tabulator und Zeilenumbruch werden zu einem Leerzeichen
(nur in `frage` bleibt der Zeilenumbruch erhalten, `\r\n` und `\r` werden dort zu `\n`); übrige Steuerzeichen entfernt;
Leerraum an Anfang und Ende entfernt; mehrfache Leerzeichen zu einem zusammengefasst.

## 4. Antworten des Workers

Alle Antworten sind JSON (`Content-Type: application/json; charset=utf-8`).

| Status | `fehler` | Wann |
|---|---|---|
| 201 | – | gespeichert: `{ "ok": true, "id": "<id>" }`; optional zusätzlich `"test": true` (Testanmeldung, es wurde nichts gespeichert) |
| 200 | – | Köderfeld gefüllt: `{ "ok": true, "id": "" }`, es wird nichts gespeichert |
| 400 | `ungueltiges_json` | Rumpf ist kein JSON-Objekt |
| 403 | `herkunft_nicht_erlaubt` | `Origin` fehlt oder passt nicht zu `ALLOWED_ORIGIN` |
| 404 | `nicht_gefunden` | anderer Pfad |
| 405 | `methode_nicht_erlaubt` | andere Methode als POST/OPTIONS auf `/submit` |
| 410 | `anmeldung_geschlossen` | Anmeldeschluss erreicht (ab genau `ANMELDESCHLUSS`) |
| 413 | `zu_gross` | Rumpf über 16 KB |
| 415 | `falscher_inhaltstyp` | kein `application/json` |
| 422 | `validierung` | Feldfehler, zusätzlich `"felder": ["vorname", "mitbringsel[0].sonstiges"]` |
| 429 | `zu_viele_anfragen` | Rate-Limit, Kopfzeile `Retry-After` in Sekunden |
| 502 | `speichern_fehlgeschlagen` | GitHub hat die Datei nicht angenommen |
| 500 | `konfiguration` | Secret oder Variable fehlt |

Fehlerform: `{ "ok": false, "fehler": "<code>", "meldung": "<kurzer deutscher Satz für die Anzeige>" }`.
Das Formular zeigt `meldung`; fehlt sie oder ist die Antwort kein JSON, einen allgemeinen Satz
(„Das hat leider nicht geklappt. Bitte später noch einmal versuchen.“). Antworten nennen nie Token, Repo-Namen oder
Rohtexte der GitHub-API.

Fehlt `ALLOWED_ORIGIN`, `GITHUB_TOKEN` oder `GITHUB_REPO`, nimmt der Worker nichts an (500 `konfiguration`); ohne
`Origin`-Kopfzeile gilt immer 403. Einträge in `mitbringsel` ohne Auswahl und ohne Sonstiges verwirft der Worker
stillschweigend.

Weitere Wege: `OPTIONS /submit` → 204 mit CORS-Kopfzeilen; `GET /health` → 200 `{ "ok": true }` (ohne CORS-Freigabe).

Optionales Antwortfeld `test`: Steht in einer Erfolgsantwort `"test": true`, war es eine Testanmeldung; der Worker hat
alle Prüfungen durchlaufen, aber nichts gespeichert. Das Formular verhält sich wie bei jeder Anmeldung und zeigt auf der
Dankesseite zusätzlich den Hinweis „Testanmeldung – es wurde nichts gespeichert.“ Fehlt das Feld oder ist es nicht
genau `true`, gilt die Antwort als normale Anmeldung. Wann eine Anmeldung als Test gilt, entscheidet allein der Worker.

### CORS

- `Access-Control-Allow-Origin: <ALLOWED_ORIGIN>` nur, wenn die `Origin` der Anfrage genau `ALLOWED_ORIGIN` ist; nie `*`.
- `Vary: Origin`, `Access-Control-Allow-Methods: POST, OPTIONS`, `Access-Control-Allow-Headers: Content-Type`,
  `Access-Control-Max-Age: 86400`.
- `ALLOWED_ORIGIN` ist ein Ursprung ohne Pfad: `https://temmchen.github.io`.

### Schutz

- Köderfeld `website`, Größen- und Längengrenzen, Prüfung von `Origin` und `Content-Type`.
- Rate-Limit je IP-Adresse (`CF-Connecting-IP`): seit 29.11.2026 abgeschaltet, weil sich im Schulnetz alle einen
  Anschluss teilen. Einschaltbar über `rateMax` (Einsendungen in 10 Minuten, im Speicher des Workers); 429 tritt dann wieder auf.
- Anmeldeschluss: Variable `ANMELDESCHLUSS` (ISO-Zeit mit Zone, z. B. `2026-12-08T22:00:00+01:00`); ab genau diesem
  Zeitpunkt 410 (Vergleich `>=`), eine Sekunde davor wird noch angenommen; leer = offen. Muss zu `anmeldeschluss` +
  `anmeldeschluss_uhrzeit` in `config/event.json` passen.

## 5. Speicherung im privaten Repo

Der Worker bereinigt die Einsendung, entfernt `website`, ergänzt `id` und `eingegangen` und schreibt
`data/responses/<id>.json` (UTF-8, 2 Leerzeichen eingerückt, Zeilenende am Schluss). Maßgeblich ist
`schema/response.schema.json`.

```json
{
  "schema_version": 1,
  "id": "20261201T101500Z-mustermann-erika-a3f9",
  "eingegangen": "2026-12-01T10:15:00Z",
  "vorname": "Erika",
  "nachname": "Mustermann",
  "vortrag": true,
  "frage": "Wie korrigiere ich schneller?",
  "kaeseabend": true,
  "mitbringsel": [
    { "kategorie": "Käse", "auswahl": ["Comté", "Roquefort"], "sonstiges": "" }
  ]
}
```

- `id` = `<JJJJMMTT>T<HHMMSS>Z-<slug>-<4 Hex-Zeichen Zufall>`; `slug` = `nachname-vorname` in Kleinbuchstaben,
  Umlaute umgeschrieben (ä→ae, ö→oe, ü→ue, ß→ss), Sonderbuchstaben umgeschrieben (ł→l, ø→o, đ→d, æ→ae, œ→oe, þ→th),
  übrige Akzente entfernt, alles außer `a–z0–9` zu `-`, mehrere `-` zu einem, höchstens 40 Zeichen, `-` an Anfang
  und Ende entfernt (auch nach dem Kürzen), bei leerem Ergebnis `anmeldung`.
- Aufruf: `PUT {GITHUB_API}/repos/{GITHUB_REPO}/contents/data/responses/<id>.json` mit
  `{ "message": "Anmeldung <id>", "content": "<Base64 von UTF-8>", "branch": "<GITHUB_BRANCH>" }`,
  Kopfzeilen `Authorization: Bearer <GITHUB_TOKEN>`, `Accept: application/vnd.github+json`,
  `X-GitHub-Api-Version: 2022-11-28`, `User-Agent: ki-vortrag-anmeldung`.
- Erfolg ist nur Status 201. Alles andere → 502 `speichern_fehlgeschlagen`.

### Einstellungen des Workers

| Name | Art | Inhalt |
|---|---|---|
| `GITHUB_TOKEN` | Secret | Fine-grained PAT, nur Repo `ki-vortrag-anmeldung-daten`, nur `Contents: Read and write` |
| `ALLOWED_ORIGIN` | Secret | `https://temmchen.github.io` |
| `GITHUB_REPO` | Variable in `wrangler.toml` | `temmchen/ki-vortrag-anmeldung-daten` |
| `GITHUB_BRANCH` | Variable | `main` |
| `ANMELDESCHLUSS` | Variable | `2026-12-08T22:00:00+01:00` |
| `GITHUB_API` | Variable, optional | Standard `https://api.github.com`; nur für lokale Tests auf einen Attrappen-Server umstellen |

## 6. Auswertung

`build/make_report.py` liest alle `data/responses/*.json` und schreibt `report/teilnehmer.tex`.

- Mehrere Antworten derselben Person (Vor- und Nachname ohne Groß-/Kleinschreibung und Leerraum verglichen):
  die jüngste (`eingegangen`) zählt, ältere werden nur gezählt („n ersetzt“).
- Dateien, die nicht dem Schema entsprechen, werden übersprungen und am Ende des Berichts sowie auf der
  Standardfehlerausgabe mit Dateinamen genannt; der Bericht entsteht trotzdem.
- Abschnitte: 1 Gesamtübersicht (Name, Vortrag, Käseabend) mit Summen · 2 Nur Vortrag · 3 Käseabend: Mitbringsel
  nach Kategorie und Eintrag (wer bringt was, mit Anzahl) · 4 Eingereichte Fragen (mit Namen).
- Alle Eingaben werden für LaTeX maskiert. Ohne Antworten entsteht ein gültiger Bericht mit „Noch keine Anmeldungen“.

## 7. Kurzstatistik: `GET /mitbringen`

Öffentlich, mit CORS für dieselbe Herkunft wie `/submit`. Das Formular zeigt damit im Schritt Käseabend,
was die anderen Gäste schon mitbringen, damit man sich spontan für etwas anderes entscheiden kann.
Die Antwort enthält **nur Zahlen** – keine Namen, Fragen oder freien Texte:

```json
{ "ok": true, "schema_version": 1, "stand": "2026-12-01T10:00:00Z", "gaeste": 7,
  "kategorien": { "Wein": { "personen": 5, "auswahl": { "Rotwein": 3 }, "sonstiges": 0 } } }
```

`gaeste` = Anmeldungen mit Käseabend; `personen` = davon mit etwas aus der Kategorie (im Formular als Anzahl, z. B. „Brot 1×“; „gesucht“ unter einem Viertel der Anmeldungen);
`sonstiges` = Anzahl freier Angaben (ohne Text). Der Worker hält das Ergebnis 60 s vor und bremst je IP
(120 Abrufe in 10 Minuten). Fällt der Abruf aus, blendet das Formular die Übersicht einfach aus.
