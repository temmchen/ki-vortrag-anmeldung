# KI-Vortrag: Anmeldung

Diese Seite ist das Anmeldeformular zum KI-Vortrag.
Formular: https://temmchen.github.io/ki-vortrag-anmeldung/

## Inhalte ändern

- Saal, Termin, Beginn, Anmeldeschluss und Kontakt: `config/event.json`
- Adresse für Einsendungen: Feld `submit_url` in `config/event.json`
- Auswahllisten und Hinweistext: `data/options.json`

Nach dem Push ist die Seite in etwa einer Minute aktuell.

## Lokal ansehen

```
python3 -m http.server 8000
```

Danach im Browser http://localhost:8000/ öffnen.

## Tests

```
node --test tests/
```

Die Schema-Prüfung braucht Python mit dem Paket `jsonschema`.

## Aufbau

- `index.html`: Formular
- `assets/`: Stylesheet, Skripte (`app.js` Formular, `buehne-ki.js` Hintergrund-Animation) und Bilder
- `config/event.json`: Veranstaltungsdaten
- `data/options.json`: Auswahllisten
- `schema/`: Datenformate
- `docs/SCHNITTSTELLE.md`: Beschreibung der Einsendung
- `tests/`: Tests

## Hinweis

Dieses Repo enthält keine Zugangsdaten und keine Anmeldungen. Die Antworten werden von einem getrennten Dienst
entgegengenommen und nicht veröffentlicht.

## Bildnachweis

Foto der Käsetafel (`assets/kaese-foto.jpg`, `assets/kaese-foto-klein.jpg`): olimpia campean auf Unsplash,
Unsplash-Lizenz – https://unsplash.com/photos/a-table-topped-with-different-types-of-cheese-To4qNTlmjWw
