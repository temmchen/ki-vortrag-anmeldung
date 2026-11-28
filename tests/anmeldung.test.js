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
  assert.equal(logik.bereinigen('Jean\tClaude'), 'Jean Claude');
  assert.equal(logik.bereinigen('Jean \t\r\n Claude'), 'Jean Claude');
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

test('Anmeldeschluss: 8.12. 23:59 Luxemburg offen, 9.12. 00:00 geschlossen', () => {
  assert.equal(config.anmeldeschluss, '2026-12-08');
  const offen = new Date('2026-12-08T22:59:00Z');      // 23:59 Uhr in Luxemburg (MEZ)
  const geschlossen = new Date('2026-12-08T23:00:00Z'); // 00:00 Uhr am 9.12. in Luxemburg
  assert.equal(logik.anmeldungGeschlossen(config.anmeldeschluss, offen), false);
  assert.equal(logik.anmeldungGeschlossen(config.anmeldeschluss, new Date('2026-12-08T22:59:59Z')), false);
  assert.equal(logik.anmeldungGeschlossen(config.anmeldeschluss, geschlossen), true);
  assert.equal(logik.anmeldungGeschlossen('', geschlossen), false, 'leer = offen');
});

test('Anmeldeschluss hängt nicht von der Gerätezeitzone ab', () => {
  const vorher = process.env.TZ;
  try {
    for (const tz of ['Pacific/Auckland', 'America/Los_Angeles', 'UTC']) {
      process.env.TZ = tz;
      assert.equal(logik.anmeldungGeschlossen('2026-12-08', new Date('2026-12-08T22:59:00Z')), false, tz);
      assert.equal(logik.anmeldungGeschlossen('2026-12-08', new Date('2026-12-08T23:00:00Z')), true, tz);
    }
  } finally {
    if (vorher === undefined) delete process.env.TZ;
    else process.env.TZ = vorher;
  }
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
  assert.equal(logik.fristText(config), 'Anmeldung bis 8. Dezember 2026');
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

test('Kalenderdatei ohne Namen, Ortszeit Luxemburg', () => {
  const ics = logik.erzeugeIcs(config, { jetzt: new Date('2026-11-28T10:15:00Z'), uid: 'test' });
  assert.match(ics, /DTSTART;TZID=Europe\/Luxembourg:20261210T160000\r\n/);
  assert.match(ics, /SUMMARY:KI-Vortrag mit Käseabend\r\n/);
  assert.match(ics, /DTSTAMP:20261128T101500Z\r\n/);
  assert.doesNotMatch(ics, /Mustermann|Erika/);
  assert.equal(logik.dateiname(config.titel), 'ki-vortrag-mit-kaeseabend.ics');
});

test('Öffentliche Dateien: kein HTML aus Texten, kein Browserspeicher, keine Personennamen', () => {
  const dateien = ['assets/app.js', 'index.html'].map((d) => fs.readFileSync(path.join(WURZEL, d), 'utf8'));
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
  const svg = fs.readFileSync(path.join(WURZEL, 'assets', 'kaesetafel.svg'), 'utf8');
  assert.doesNotMatch(svg, /<script|<image|<text|<foreignObject|https?:\/\/(?!www\.w3\.org\/)|generator/i);
  assert.ok(Buffer.byteLength(svg) < 60 * 1024, 'kaesetafel.svg zu groß');
});
