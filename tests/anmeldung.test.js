// Tests der Formularlogik (assets/app.js) – Aufruf: node --test tests/
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const WURZEL = path.join(__dirname, '..');
const logik = require(path.join(WURZEL, 'assets', 'app.js'));
const PYTHON = '/Users/tbr/Developer/ki-vortrag-werkzeug/venv/bin/python';
const SCHEMA = path.join(WURZEL, 'schema', 'einsendung.schema.json');

const config = logik.pruefeKonfiguration(JSON.parse(fs.readFileSync(path.join(WURZEL, 'config', 'event.json'), 'utf8')));
const optionen = logik.normalisiereOptionen(JSON.parse(fs.readFileSync(path.join(WURZEL, 'data', 'options.json'), 'utf8')));

function schemaPruefen(faelle) {
  assert.ok(fs.existsSync(PYTHON), 'Python mit jsonschema fehlt: ' + PYTHON);
  const ausgabe = execFileSync(PYTHON, ['-I', path.join(__dirname, 'schema_pruefen.py'), SCHEMA], {
    input: JSON.stringify(faelle),
    encoding: 'utf8'
  });
  return JSON.parse(ausgabe);
}

function zustand(teil) {
  return Object.assign({
    vorname: 'Erika', nachname: 'Mustermann', vortrag: null, frage: '', kaeseabend: null,
    auswahl: {}, sonstiges: {}, website: ''
  }, teil);
}

// 600 Codepunkte mit Umlauten und Emoji (Emoji = 1 Codepunkt, 2 UTF-16-Einheiten)
const baustein = 'Schüler 😀 lernen ';
let frage600 = '';
while (logik.zeichen(frage600) < 600) frage600 += baustein;
frage600 = Array.from(frage600).slice(0, 599).join('') + 'ß';
if (frage600.endsWith(' ß')) frage600 = frage600.slice(0, -2) + 'äß';

const faelle = {
  a_nur_vortrag_mit_frage: zustand({
    vortrag: true, frage: 'Wie korrigiere ich schneller?', kaeseabend: false,
    auswahl: { kaese: ['Comté'] }, sonstiges: { wein: 'Crémant' }
  }),
  b_nur_kaeseabend: zustand({
    vorname: 'Max', vortrag: false, frage: 'soll verschwinden', kaeseabend: true,
    auswahl: { kaese: ['Roquefort', 'Comté', 'Comté', 'Unbekannt'], wein: [], brot: ['Baguette'] },
    sonstiges: { wein: '  Crémant   de Luxembourg ', beilagen: 'Quittenpaste', brot: '' }
  }),
  c_beides_nein: zustand({ vortrag: false, kaeseabend: false }),
  d_vortrag_ohne_frage: zustand({ vortrag: true, frage: '   ', kaeseabend: false }),
  e_leerraum_umlaute_emoji_600: zustand({
    vorname: '  Erika    ', nachname: 'Muste\u0007rmann  ',
    vortrag: true, frage: '  ' + frage600 + ' \r\n ', kaeseabend: true,
    auswahl: { beilagen: ['Nüsse'] }, sonstiges: { kaese: 'Sbrinz 🧀  ' }
  })
};

const einsendungen = {};
for (const [name, z] of Object.entries(faelle)) einsendungen[name] = logik.baueEinsendung(z, optionen);

test('Einsendungen der Fälle a–e entsprechen dem Schema (jsonschema)', () => {
  const ergebnis = schemaPruefen(Object.entries(einsendungen).map(([name, daten]) => ({ name, daten })));
  for (const r of ergebnis) assert.ok(r.gueltig, r.name + ': ' + r.fehler.join('; '));
  for (const [name, e] of Object.entries(einsendungen)) {
    assert.deepEqual(logik.pruefeEinsendung(e), [], name);
    assert.deepEqual(logik.pruefeZustand(faelle[name], optionen), [], name);
  }
});

test('Schemaprüfer erkennt ungültige Einsendungen', () => {
  const schlecht = [
    { name: 'frage_bei_nein', daten: Object.assign({}, einsendungen.c_beides_nein, { frage: 'x' }) },
    { name: 'mitbringsel_bei_nein', daten: Object.assign({}, einsendungen.c_beides_nein, { mitbringsel: [{ kategorie: 'Käse', auswahl: ['Comté'], sonstiges: '' }] }) },
    { name: 'frage_601', daten: Object.assign({}, einsendungen.a_nur_vortrag_mit_frage, { frage: frage600 + 'x' }) },
    { name: 'name_leer', daten: Object.assign({}, einsendungen.c_beides_nein, { vorname: ' ' }) },
    { name: 'zusatzfeld', daten: Object.assign({}, einsendungen.c_beides_nein, { extra: 1 }) }
  ];
  for (const r of schemaPruefen(schlecht)) assert.equal(r.gueltig, false, r.name);
  for (const f of schlecht) assert.notDeepEqual(logik.pruefeEinsendung(f.daten), [], f.name);
});

test('(a) nur Vortrag mit Frage', () => {
  const e = einsendungen.a_nur_vortrag_mit_frage;
  assert.equal(e.schema_version, 1);
  assert.equal(e.vortrag, true);
  assert.equal(e.frage, 'Wie korrigiere ich schneller?');
  assert.equal(e.kaeseabend, false);
  assert.deepEqual(e.mitbringsel, [], 'bei Nein abhängige Felder leer');
  assert.equal(e.website, '');
});

test('(b) nur Käseabend mit mehreren Kategorien und Sonstiges', () => {
  const e = einsendungen.b_nur_kaeseabend;
  assert.equal(e.vortrag, false);
  assert.equal(e.frage, '', 'Frage bei Nein geleert');
  assert.deepEqual(e.mitbringsel, [
    { kategorie: 'Wein', auswahl: [], sonstiges: 'Crémant de Luxembourg' },
    { kategorie: 'Brot', auswahl: ['Baguette'], sonstiges: '' },
    { kategorie: 'Käse', auswahl: ['Comté', 'Roquefort'], sonstiges: '' },
    { kategorie: 'Beilagen', auswahl: [], sonstiges: 'Quittenpaste' }
  ], 'Reihenfolge wie options.json, keine Doppelten, keine fremden Einträge');
});

test('(c) beides Nein', () => {
  const e = einsendungen.c_beides_nein;
  assert.deepEqual(
    { vortrag: e.vortrag, frage: e.frage, kaeseabend: e.kaeseabend, mitbringsel: e.mitbringsel },
    { vortrag: false, frage: '', kaeseabend: false, mitbringsel: [] }
  );
});

test('(d) Vortrag Ja ohne Frage', () => {
  const e = einsendungen.d_vortrag_ohne_frage;
  assert.equal(e.vortrag, true);
  assert.equal(e.frage, '');
});

test('(e) Leerraum, Umlaute, Emoji und genau 600 Zeichen', () => {
  const e = einsendungen.e_leerraum_umlaute_emoji_600;
  assert.equal(e.vorname, 'Erika');
  assert.equal(e.nachname, 'Mustermann', 'Steuerzeichen entfernt');
  assert.equal(logik.zeichen(e.frage), 600);
  assert.ok(e.frage.length > 600, 'UTF-16-Länge ist größer, gezählt wird in Codepunkten');
  assert.deepEqual(e.mitbringsel, [
    { kategorie: 'Käse', auswahl: [], sonstiges: 'Sbrinz 🧀' },
    { kategorie: 'Beilagen', auswahl: ['Nüsse'], sonstiges: '' }
  ]);
  const zuLang = zustand({ vortrag: true, frage: frage600 + '!', kaeseabend: false });
  assert.deepEqual(logik.pruefeZustand(zuLang, optionen).map((f) => f.feld), ['frage']);
});

test('Bereinigung: NFC, Steuerzeichen, Zeilenumbruch nur in der Frage', () => {
  assert.equal(logik.bereinigen('Schüler'), 'Schüler');
  assert.equal(logik.bereinigen('  a   b \t c  '), 'a b c');
  // Vertrag: Tabulator und Zeilenumbruch werden zu EINEM Leerzeichen, nicht entfernt
  assert.equal(logik.bereinigen('Zeile 1\nZeile 2'), 'Zeile 1 Zeile 2');
  assert.equal(logik.bereinigen('Jean\tPierre'), 'Jean Pierre');
  assert.equal(logik.bereinigen('Jean \t\r\n Pierre'), 'Jean Pierre');
  // nur in der Frage bleibt \n; \r\n und \r werden zu \n; übrige Steuerzeichen entfernt
  assert.equal(logik.bereinigen('  Zeile  1 \r\n  Zeile\u00002  ', true), 'Zeile 1 \n Zeile2');
  assert.equal(logik.bereinigen('a\rb\r\nc\td', true), 'a\nb\nc d');
  // unsichtbare Zeichen (Nullbreite, Bidi-Steuerzeichen, BOM) werden entfernt – wie im Worker
  assert.equal(logik.bereinigen('Er​ika‮abc‬⁦x⁩﻿‏'), 'Erikaabcx');
  assert.equal(logik.bereinigen('​‍ ⁠'), '');
  assert.equal(logik.bereinigen('e​́'), 'é');
  assert.equal(logik.zeichen('😀ä'), 2);
});

test('Prüfung meldet fehlende Pflichtangaben und zu lange Texte', () => {
  const felder = logik.pruefeZustand(zustand({ vorname: '  ', nachname: 'x'.repeat(61) }), optionen).map((f) => f.feld);
  assert.deepEqual(felder, ['vorname', 'nachname', 'vortrag', 'kaeseabend']);
  const lang = zustand({ vortrag: false, kaeseabend: true, sonstiges: { brot: 'y'.repeat(81) } });
  assert.deepEqual(logik.pruefeZustand(lang, optionen).map((f) => f.feld), ['sonstiges:1']);
});

test('Anmeldeschluss aus event.json: 8.12. 21:59:59 Luxemburg offen, ab 22:00:00 geschlossen', () => {
  assert.equal(config.anmeldeschluss, '2026-12-08');
  assert.equal(config.anmeldeschluss_uhrzeit, '22:00');
  const zu = (iso) => logik.anmeldungGeschlossen(config.anmeldeschluss, new Date(iso), config.anmeldeschluss_uhrzeit);
  assert.equal(zu('2026-12-08T20:59:00Z'), false, '21:59 MEZ');
  assert.equal(zu('2026-12-08T20:59:59Z'), false, '21:59:59 MEZ');
  assert.equal(zu('2026-12-08T20:59:59.999Z'), false, '21:59:59,999 MEZ');
  assert.equal(zu('2026-12-08T21:00:00Z'), true, '22:00:00 MEZ');
  assert.equal(zu('2026-12-08T21:00:01Z'), true, '22:00:01 MEZ');
  assert.equal(zu('2026-12-09T08:00:00Z'), true, 'Folgetag');
  assert.equal(zu('2026-12-07T21:30:00Z'), false, 'Vortag nach 22 Uhr');
  assert.equal(logik.anmeldungGeschlossen('', new Date('2026-12-09T08:00:00Z'), '22:00'), false, 'leer = offen');
});

test('Anmeldeschluss ohne oder mit ungültiger Uhrzeit: Tagesende wie bisher', () => {
  const offen = new Date('2026-12-08T22:59:59Z');      // 23:59:59 Uhr in Luxemburg (MEZ)
  const geschlossen = new Date('2026-12-08T23:00:00Z'); // 00:00 Uhr am 9.12. in Luxemburg
  for (const uhrzeit of [undefined, '', '24:00', '22', '22:00:00', '7:30', 2200, null]) {
    assert.equal(logik.anmeldungGeschlossen('2026-12-08', offen, uhrzeit), false, String(uhrzeit));
    assert.equal(logik.anmeldungGeschlossen('2026-12-08', geschlossen, uhrzeit), true, String(uhrzeit));
  }
  const ohne = Object.assign({}, JSON.parse(fs.readFileSync(path.join(WURZEL, 'config', 'event.json'), 'utf8')));
  delete ohne.anmeldeschluss_uhrzeit;
  const c = logik.pruefeKonfiguration(ohne);
  assert.equal(c.anmeldeschluss_uhrzeit, '');
  assert.equal(logik.fristText(c), 'Anmeldung bis 8. Dezember 2026');
  assert.equal(logik.pruefeKonfiguration(Object.assign({}, ohne, { anmeldeschluss_uhrzeit: '25:00' })).anmeldeschluss_uhrzeit, '');
  assert.equal(logik.pruefeKonfiguration(Object.assign({}, ohne, { anmeldeschluss: '', anmeldeschluss_uhrzeit: '22:00' })).anmeldeschluss_uhrzeit, '');
});

test('Anmeldeschluss hängt nicht von der Gerätezeitzone ab', () => {
  const vorher = process.env.TZ;
  try {
    for (const tz of ['Pacific/Auckland', 'America/Los_Angeles', 'Asia/Kolkata', 'Europe/London', 'UTC', 'Europe/Luxembourg']) {
      process.env.TZ = tz;
      assert.equal(logik.anmeldungGeschlossen('2026-12-08', new Date('2026-12-08T20:59:59Z'), '22:00'), false, tz);
      assert.equal(logik.anmeldungGeschlossen('2026-12-08', new Date('2026-12-08T21:00:00Z'), '22:00'), true, tz);
      assert.equal(logik.anmeldungGeschlossen('2026-12-08', new Date('2026-12-08T22:59:00Z')), false, tz);
      assert.equal(logik.anmeldungGeschlossen('2026-12-08', new Date('2026-12-08T23:00:00Z')), true, tz);
    }
  } finally {
    if (vorher === undefined) delete process.env.TZ;
    else process.env.TZ = vorher;
  }
});

test('Anmeldeschluss mit Uhrzeit auch in der Sommerzeit richtig (MESZ, UTC+2)', () => {
  // 22:00 MESZ = 20:00 UTC; Wechseltage 29.3. und 25.10.2026
  assert.equal(logik.anmeldungGeschlossen('2026-07-15', new Date('2026-07-15T19:59:59Z'), '22:00'), false);
  assert.equal(logik.anmeldungGeschlossen('2026-07-15', new Date('2026-07-15T20:00:00Z'), '22:00'), true);
  assert.equal(logik.anmeldungGeschlossen('2026-03-29', new Date('2026-03-29T19:59:59Z'), '22:00'), false);
  assert.equal(logik.anmeldungGeschlossen('2026-03-29', new Date('2026-03-29T20:00:00Z'), '22:00'), true);
  assert.equal(logik.anmeldungGeschlossen('2026-10-25', new Date('2026-10-25T20:59:59Z'), '22:00'), false);
  assert.equal(logik.anmeldungGeschlossen('2026-10-25', new Date('2026-10-25T21:00:00Z'), '22:00'), true);
  assert.equal(logik.ortszeit(new Date('2026-12-08T23:00:00Z')), '2026-12-09 00:00:00', 'nie 24:00');
});

test('?api= gilt nur auf localhost und 127.0.0.1', () => {
  const c = { submit_url: 'https://worker.example.org/submit' };
  const api = '?api=http://localhost:8787/submit';
  assert.equal(logik.ermittleSubmitUrl(c, { hostname: 'temmchen.github.io', search: '?api=https://fremd.example.net/submit' }), c.submit_url);
  assert.equal(logik.ermittleSubmitUrl({ submit_url: '' }, { hostname: 'temmchen.github.io', search: api }), '');
  assert.equal(logik.ermittleSubmitUrl(c, { hostname: 'localhost.example.net', search: api }), c.submit_url);
  assert.equal(logik.ermittleSubmitUrl(c, { hostname: 'localhost', search: api }), 'http://localhost:8787/submit');
  assert.equal(logik.ermittleSubmitUrl({ submit_url: '' }, { hostname: '127.0.0.1', search: api }), 'http://localhost:8787/submit');
  assert.equal(logik.ermittleSubmitUrl(c, { hostname: 'localhost', search: '?api=javascript:alert(1)' }), c.submit_url);
  assert.equal(logik.ermittleSubmitUrl({ submit_url: '' }, { hostname: 'localhost', search: '' }), '');
});

test('Termin- und Fristtexte aus event.json', () => {
  assert.equal(logik.terminText(config), 'Donnerstag, 10. Dezember 2026, ab 16:00 Uhr');
  assert.equal(logik.fristText(config), 'Anmeldung bis 8. Dezember 2026, 22:00 Uhr');
  assert.equal(logik.ortText(config), 'Der Saal wird noch bekanntgegeben.');
  assert.equal(logik.ortText(Object.assign({}, config, { saal: 'Aula' })), 'Aula');
});

test('Antworten des Workers werden richtig eingeordnet', () => {
  assert.equal(logik.werteAntwortAus(201, { ok: true, id: 'x' }).art, 'erfolg');
  assert.equal(logik.werteAntwortAus(200, { ok: true, id: '' }).art, 'erfolg');
  assert.equal(logik.werteAntwortAus(410, { ok: false, fehler: 'anmeldung_geschlossen' }).art, 'geschlossen');
  const v = logik.werteAntwortAus(422, { ok: false, fehler: 'validierung', meldung: 'Bitte prüfen.', felder: ['mitbringsel[0].sonstiges'] });
  assert.deepEqual(v.felder, ['mitbringsel[0].sonstiges']);
  assert.deepEqual(logik.feldZiel(v.felder[0], einsendungen.b_nur_kaeseabend, optionen), { schritt: 3, feld: 'sonstiges:0' });
  assert.deepEqual(logik.feldZiel('mitbringsel[2].auswahl[1]', einsendungen.b_nur_kaeseabend, optionen), { schritt: 3, feld: 'auswahl:2' });
  assert.deepEqual(logik.feldZiel('vorname', null, optionen), { schritt: 1, feld: 'vorname' });
  assert.equal(logik.werteAntwortAus(429, { ok: false, meldung: 'Zu viele Anfragen.' }).meldung, 'Zu viele Anfragen.');
  assert.equal(logik.werteAntwortAus(502, null).meldung, logik.ALLGEMEINER_FEHLER);
  assert.equal(logik.werteAntwortAus(201, { ok: false }).art, 'fehler');
});

test('Testanmeldung: Erfolg mit test: true wird erkannt, sonst nicht', () => {
  // neutrales Beispiel: welche Person als Test gilt, entscheidet allein der Worker
  const antwort = { ok: true, id: '20261201T101500Z-mustermann-erika-a3f9', test: true };
  assert.deepEqual(logik.werteAntwortAus(201, antwort), { art: 'erfolg', test: true });
  assert.deepEqual(logik.werteAntwortAus(201, { ok: true, id: antwort.id }), { art: 'erfolg', test: false });
  assert.deepEqual(logik.werteAntwortAus(200, { ok: true, id: '' }), { art: 'erfolg', test: false });
  for (const wert of ['true', 1, 'ja', null, false]) {
    assert.equal(logik.werteAntwortAus(201, { ok: true, id: antwort.id, test: wert }).test, false, String(wert));
  }
  assert.equal(logik.werteAntwortAus(502, { ok: false, fehler: 'speichern_fehlgeschlagen', test: true }).art, 'fehler');
});

test('Testanmeldung: Hinweis auf der Dankesseite, sonst verborgen', () => {
  const html = fs.readFileSync(path.join(WURZEL, 'index.html'), 'utf8');
  const erfolg = /<section id="zustand-erfolg"[\s\S]*?<\/section>/.exec(html)[0];
  assert.match(erfolg, /<p id="erfolg-test" class="hinweis-test" hidden>Testanmeldung – es wurde nichts gespeichert\.<\/p>/);
  const js = fs.readFileSync(path.join(WURZEL, 'assets', 'app.js'), 'utf8');
  assert.match(js, /\$\('erfolg-test'\)\.hidden = testanmeldung !== true;/);
  assert.match(js, /zeigeErfolg\(einsendung, ergebnis\.test\)/);
  const css = fs.readFileSync(path.join(WURZEL, 'assets', 'style.css'), 'utf8');
  assert.match(css, /\.hinweis-test \{/);
});

test('Kalenderdatei ohne Namen, Ortszeit Luxemburg', () => {
  const ics = logik.erzeugeIcs(config, { jetzt: new Date('2026-11-28T10:15:00Z'), uid: 'test' });
  assert.match(ics, /DTSTART;TZID=Europe\/Luxembourg:20261210T160000\r\n/);
  assert.match(ics, /SUMMARY:KI-Vortrag mit Käseabend\r\n/);
  assert.match(ics, /DTSTAMP:20261128T101500Z\r\n/);
  assert.doesNotMatch(ics, /Mustermann|Erika/);
  assert.equal(logik.dateiname(config.titel), 'ki-vortrag-mit-kaeseabend.ics');
});

test('Öffentliche Dateien: kein HTML aus Texten, kein Browserspeicher, keine Personennamen', () => {
  const dateien = ['assets/app.js', 'assets/buehne-ki.js', 'index.html'].map((d) => fs.readFileSync(path.join(WURZEL, d), 'utf8'));
  for (const text of dateien) {
    assert.doesNotMatch(text, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|localStorage|sessionStorage|\beval\(/);
  }
  const ics = logik.erzeugeIcs(config, { jetzt: new Date('2026-11-28T10:00:00Z'), uid: 'x' });
  assert.match(ics, /^PRODID:-\/\/ki-vortrag-anmeldung\/\/Anmeldung\/\/DE\r$/m);
});

test('Käsebühne nur in Schritt 3 und auf der Dankesseite mit Käseabend', () => {
  assert.equal(logik.kaesebuehne('formular', 3), true);
  for (const n of [1, 2, 4]) assert.equal(logik.kaesebuehne('formular', n), false);
  assert.equal(logik.kaesebuehne('erfolg', 0, true), true);
  assert.equal(logik.kaesebuehne('erfolg', 0, false), false);
  for (const z of ['laden', 'ladefehler', 'geschlossen']) assert.equal(logik.kaesebuehne(z, 3, true), false);
});

test('Bühne je Ansicht: Käse in Schritt 3 und auf der Dankesseite mit Käseabend, sonst KI (nie leer)', () => {
  assert.equal(logik.buehne('formular', 1), 'ki');
  assert.equal(logik.buehne('formular', 2), 'ki');
  assert.equal(logik.buehne('formular', 3), 'kaese');
  assert.equal(logik.buehne('formular', 4), 'ki');
  assert.equal(logik.buehne('erfolg', 0, true), 'kaese');
  assert.equal(logik.buehne('erfolg', 0, false), 'ki');
  assert.equal(logik.buehne('erfolg', 0), 'ki');
  for (const z of ['laden', 'ladefehler', 'geschlossen']) assert.equal(logik.buehne(z), 'ki');
});

test('Käsebühne: Foto als Seitenhintergrund (Handy weichgezeichnet, groß ab 900 px) und als Band in der Karte', () => {
  const css = fs.readFileSync(path.join(WURZEL, 'assets', 'style.css'), 'utf8');
  assert.doesNotMatch(css, /kaesetafel\.svg/);
  const grenze = css.indexOf('@media (min-width: 900px)', css.indexOf('/* Bühnen'));
  const handy = css.slice(css.indexOf('/* Bühnen'), grenze);
  const gross = css.slice(grenze);
  assert.match(handy, /body::before \{[^}]*image-set\(url\("kaese-foto-klein\.jpg"\) 1x, url\("kaese-foto\.jpg"\) 2x\)/);
  assert.match(handy, /\.bildband \{[^}]*display: block[^}]*height: 200px[^}]*url\("kaese-foto-klein\.jpg"\)/, 'Band in der Karte auch am Handy');
  assert.match(handy, /\.buehne-kaese \.bildband-dank \{ display: block/);
  assert.match(handy, /body::before \{\s*filter: blur\(/, 'Hintergrund am Handy weichgezeichnet');
  assert.match(gross, /url\("kaese-foto\.jpg"\)/);
  for (const [datei, grenze] of [['kaese-foto-klein.jpg', 120], ['kaese-foto.jpg', 300]]) {
    const groesse = fs.statSync(path.join(WURZEL, 'assets', datei)).size;
    assert.ok(groesse > 0 && groesse < grenze * 1024, datei + ' fehlt oder ist zu groß');
  }
  assert.ok(fs.existsSync(path.join(WURZEL, 'assets', 'kaesetafel.svg')), 'kaesetafel.svg bleibt im Repo');
  const readme = fs.readFileSync(path.join(WURZEL, 'README.md'), 'utf8');
  assert.match(readme, /## Bildnachweis[\s\S]*unsplash\.com\/photos\/a-table-topped-with-different-types-of-cheese-To4qNTlmjWw/);
});

test('KI-Bühne: Einbindung über eigene Datei, strenge CSP unverändert, Wirte vorhanden', () => {
  const html = fs.readFileSync(path.join(WURZEL, 'index.html'), 'utf8');
  const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /img-src 'self' data:/);
  assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval|script-src|style-src/);
  assert.match(html, /<script src="assets\/buehne-ki\.js" defer><\/script>/);
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/, 'kein Inline-Skript');
  assert.match(html, /<body class="buehne-ki">/);
  assert.match(html, /class="ki-hintergrund" aria-hidden="true"/);
  assert.doesNotMatch(html, /bildband-ki/, 'KI-Band entfällt, die Animation liegt in der festen Ebene');
  const js = fs.readFileSync(path.join(WURZEL, 'assets', 'buehne-ki.js'), 'utf8');
  assert.doesNotMatch(js, /https?:\/\/|innerHTML|import\s*\(|\beval\(|localStorage|sessionStorage|fetch\(/);
  assert.match(js, /prefers-reduced-motion: reduce/);
  assert.match(js, /visibilitychange/);
  const css = fs.readFileSync(path.join(WURZEL, 'assets', 'style.css'), 'utf8');
  assert.match(css, /\.ki-leinwand \{[^}]*pointer-events: none/);
  assert.match(css, /--ki-verlauf:/);
});

test('Handy: feste, bildschirmfüllende Ebenen und Glaskarte mit Ersatz ohne Unschärfe-Filter', () => {
  const css = fs.readFileSync(path.join(WURZEL, 'assets', 'style.css'), 'utf8');
  const ebene = css.match(/\.ki-hintergrund,\s*body::before \{([^}]*)\}/);
  assert.ok(ebene, 'gemeinsame Regel der Ebenen fehlt');
  assert.match(ebene[1], /position: fixed/);
  assert.match(ebene[1], /height: 100lvh/);
  const handy = css.slice(css.indexOf('@media (max-width: 899.98px)'), css.indexOf('@media (min-width: 900px)', css.indexOf('/* Bühnen')));
  assert.match(handy, /-webkit-backdrop-filter: blur/);
  assert.match(handy, /[^-]backdrop-filter: blur/);
  assert.match(handy, /@supports not/);
  assert.match(handy, /padding-top: clamp\(72px/);
  assert.equal((css.match(/[^-(]backdrop-filter:/g) || []).length, 1, 'Unschärfe nur auf der Karte');
  const html = fs.readFileSync(path.join(WURZEL, 'index.html'), 'utf8');
  assert.match(html, /viewport-fit=cover/);
  assert.match(css, /font-size: max\(16px/, 'Eingaben mindestens 16 px: kein Zoom-Sprung');
  assert.match(handy, /\.navigation \.knopf \{[^}]*min-height: 52px/);
  assert.match(css, /env\(safe-area-inset-bottom\)/);
  assert.match(css, /env\(safe-area-inset-left\)/);
});

test('KI-Bühne: Rechenfunktionen (Pixelverhältnis, Bildrate, Knotenzahl, Kern)', () => {
  const ki = require(path.join(WURZEL, 'assets', 'buehne-ki.js'));
  assert.equal(ki.pixelVerhaeltnis(3), 2);
  assert.equal(ki.pixelVerhaeltnis(1.5), 1.5);
  assert.equal(ki.pixelVerhaeltnis(undefined), 1);
  assert.equal(ki.pixelVerhaeltnis(0.5), 1);
  assert.equal(ki.bildrate(390), 30);
  assert.equal(ki.bildrate(899), 30);
  assert.equal(ki.bildrate(900), 60);
  assert.equal(ki.knotenZahl(0, 200), 0);
  assert.ok(ki.knotenZahl(390, 844) <= 46, 'am Handy trotz ganzer Fläche gedeckelt');
  assert.ok(ki.knotenZahl(899, 1400) <= 46);
  assert.ok(ki.knotenZahl(320, 200) >= 16);
  assert.ok(ki.knotenZahl(1280, 800) > ki.knotenZahl(390, 200));
  assert.ok(ki.knotenZahl(5120, 2880) <= 110, 'Obergrenze am großen Bildschirm');
  assert.ok(ki.impulsGrenze(390) < ki.impulsGrenze(1280));
  /* Kern ab 900 px rechts neben der zentrierten Karte (42rem = 672 px) */
  for (const b of [900, 1280, 1920]) {
    const k = ki.kernLage(b, 800);
    assert.ok(k.x > b / 2 + 336 && k.x < b, 'Kern bei ' + b + ' px nicht neben der Karte');
  }
  /* am Handy oben in der freien Zone (mindestens 72 px über der Karte) */
  for (const [b, h] of [[375, 667], [390, 844], [430, 932], [820, 1180]]) {
    const k = ki.kernLage(b, h);
    assert.ok(k.y >= 40 && k.y <= 76, 'Kern bei ' + b + 'x' + h + ' nicht in der freien Zone');
    assert.ok(k.x > b * 0.5 && k.x < b * 0.85);
  }
});

test('KI-Bühne: Einblenden nach der Uhr (spätestens 1 s) und Neubau nur bei echter Größenänderung', () => {
  const ki = require(path.join(WURZEL, 'assets', 'buehne-ki.js'));
  assert.ok(ki.EINBLENDZEIT <= 1000);
  assert.equal(ki.einblendung(0), 0);
  assert.equal(ki.einblendung(-50), 0);
  assert.equal(ki.einblendung(1000), 1);
  assert.equal(ki.einblendung(undefined), 0);
  assert.ok(ki.einblendung(200) > 0 && ki.einblendung(200) < ki.einblendung(400));
  const alt = { breite: 390, hoehe: 844, dpr: 2 };
  assert.equal(ki.neubauNoetig(null, alt), true);
  assert.equal(ki.neubauNoetig(alt, { breite: 390, hoehe: 0, dpr: 2 }), false);
  assert.equal(ki.neubauNoetig(alt, { ...alt }), false);
  assert.equal(ki.neubauNoetig(alt, { breite: 390, hoehe: 520, dpr: 2 }), false, 'Tastatur: nur beschneiden');
  assert.equal(ki.neubauNoetig(alt, { breite: 390, hoehe: 790, dpr: 2 }), false, 'Adressleiste: nur beschneiden');
  assert.equal(ki.neubauNoetig(alt, { breite: 390, hoehe: 900, dpr: 2 }), true, 'höhere Fläche braucht Netz');
  assert.equal(ki.neubauNoetig(alt, { breite: 844, hoehe: 390, dpr: 2 }), true, 'Drehen');
  assert.equal(ki.neubauNoetig(alt, { breite: 390, hoehe: 844, dpr: 3 }), true);
});

test('KI-Bühne: Netz ist reproduzierbar, gültig und zusammenhängend genug', () => {
  const ki = require(path.join(WURZEL, 'assets', 'buehne-ki.js'));
  for (const [b, h] of [[390, 200], [700, 240], [1280, 800], [1920, 1080]]) {
    const netz = ki.baueNetz(b, h, 5);
    const n = netz.knoten.length;
    assert.ok(Math.abs(n - 1 - ki.knotenZahl(b, h)) <= 2, b + ': Knotenzahl weicht ab');
    assert.equal(netz.knoten[netz.kern].kern, true);
    assert.ok(netz.nachbarn[netz.kern].length >= 4, 'Kern braucht Leitungen');
    const schluessel = new Set();
    for (const [a, c] of netz.kanten) {
      assert.ok(a >= 0 && c < n && a < c, 'ungültige Kante');
      assert.ok(!schluessel.has(a + ':' + c), 'doppelte Kante');
      schluessel.add(a + ':' + c);
    }
    netz.nachbarn.forEach((liste, i) => assert.ok(liste.length >= 1, 'Knoten ' + i + ' ohne Verbindung'));
    for (const k of netz.knoten) {
      assert.ok(k.bx > -b * 0.1 && k.bx < b * 1.1 && k.by > -h * 0.1 && k.by < h * 1.1, 'Knoten außerhalb');
    }
    assert.deepEqual(ki.baueNetz(b, h, 5).kanten, netz.kanten, 'gleiche Saat, gleiches Netz');
  }
});

test('Kurzstatistik: Adresse und Aufbereitung (nur bekannte Kategorien und Auswahlen)', () => {
  assert.equal(logik.tischUrl('https://w.example/submit'), 'https://w.example/mitbringen');
  assert.equal(logik.tischUrl('https://w.example/submit/'), 'https://w.example/mitbringen');
  assert.equal(logik.tischUrl('https://w.example/anders'), '');
  assert.equal(logik.tischUrl(''), '');
  assert.equal(logik.tischAnsicht(optionen, null), null);
  assert.equal(logik.tischAnsicht(optionen, { ok: false }), null);

  const a = logik.tischAnsicht(optionen, {
    ok: true, gaeste: 4,
    kategorien: {
      Wein: { personen: 2, auswahl: { Rotwein: 2, Erfunden: 9 }, sonstiges: 1 },
      Fremd: { personen: 3, auswahl: { X: 1 }, sonstiges: 0 },
      Brot: { personen: 99, auswahl: {}, sonstiges: 0 }
    }
  });
  assert.equal(a.gaeste, 4);
  assert.deepEqual(a.kategorien.map((k) => k.titel), optionen.kategorien.map((k) => k.titel));
  const wein = a.kategorien.find((k) => k.titel === 'Wein');
  assert.equal(wein.personen, 2);
  assert.equal(wein.gesucht, false);
  assert.equal(wein.auswahl.Rotwein, 2);
  assert.ok(!('Erfunden' in wein.auswahl));
  assert.equal(wein.sonstiges, 1);
  assert.equal(a.kategorien.find((k) => k.titel === 'Brot').personen, 4, 'nie mehr als Anmeldungen');
  assert.equal(a.kategorien.find((k) => k.titel === 'Käse').gesucht, true);

  const leer = logik.tischAnsicht(optionen, { ok: true, gaeste: 0, kategorien: {} });
  assert.ok(leer.kategorien.every((k) => k.personen === 0 && k.gesucht === false));
});
