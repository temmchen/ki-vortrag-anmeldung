/*
 * Anmeldung KI-Vortrag mit Käseabend
 * Teil 1: reine Logik ohne DOM-Zugriff (auch für die Tests unter tests/ in Node ladbar).
 * Teil 2: Oberfläche im Browser.
 * Vertrag: docs/SCHNITTSTELLE.md, schema/einsendung.schema.json
 */
(function () {
  'use strict';

  /* ------------------------------------------------------------------ */
  /* Teil 1: reine Logik                                                 */
  /* ------------------------------------------------------------------ */

  const ZEITZONE = 'Europe/Luxembourg';
  const GRENZEN = {
    name: 60, frage: 600, kategorie: 40, eintrag: 60,
    eintraege: 20, mitbringsel: 10, sonstiges: 80, website: 200
  };
  const ALLGEMEINER_FEHLER = 'Das hat leider nicht geklappt. Bitte später noch einmal versuchen.';
  const NICHT_FREIGESCHALTET = 'Die Anmeldung ist noch nicht freigeschaltet.';
  const KALENDER_DAUER_STUNDEN = 3;

  /** Länge in Unicode-Zeichen (Codepunkten). */
  function zeichen(text) {
    return Array.from(typeof text === 'string' ? text : '').length;
  }

  // Unsichtbare Format- und Steuerzeichen, die entfernt werden: weiches Trennzeichen, Nullbreite
  // (U+200B–U+200D), Richtungsmarken und Bidi-Steuerzeichen (U+200E/F, U+202A–U+202E, U+2066–U+2069),
  // Wortverbinder und unsichtbare Operatoren (U+2060–U+2064), U+061C, U+180E, U+206A–U+206F, BOM.
  // Gleiche Liste wie im Worker.
  const UNSICHTBAR = /[­؜᠎​-‏‪-‮⁠-⁤⁦-⁯﻿]/g;

  /**
   * Bereinigung laut Vertrag: NFC; unsichtbare Zeichen weg; Tabulator und Zeilenumbruch werden zu
   * einem Leerzeichen (nur bei mehrzeilig bleibt \n, \r\n und \r werden zu \n); übrige Steuerzeichen
   * entfernt; Leerraum an Anfang und Ende weg; mehrfache Leerzeichen zu einem.
   */
  function bereinigen(wert, mehrzeilig) {
    if (typeof wert !== 'string') return '';
    let t = wert.normalize('NFC');
    if (mehrzeilig) t = t.replace(/\r\n?/g, '\n');
    t = t.replace(UNSICHTBAR, '');
    t = t.replace(/\p{Cc}/gu, (z) => {
      if (z === '\n' && mehrzeilig) return z;
      return /[\t\n\v\f\r\u0085]/.test(z) ? ' ' : '';
    });
    t = t.replace(/[^\S\n]+/g, ' ');
    return t.normalize('NFC').trim();
  }

  function istText(t, min, max) {
    return typeof t === 'string' && /\S/.test(t) && zeichen(t) >= min && zeichen(t) <= max;
  }

  function istHttpUrl(wert) {
    if (typeof wert !== 'string' || !wert.trim()) return false;
    try {
      const u = new URL(wert.trim());
      return u.protocol === 'https:' || u.protocol === 'http:';
    } catch (e) {
      return false;
    }
  }

  function istDatum(wert) {
    if (typeof wert !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(wert)) return false;
    const [j, m, t] = wert.split('-').map(Number);
    const d = new Date(Date.UTC(j, m - 1, t));
    return d.getUTCFullYear() === j && d.getUTCMonth() === m - 1 && d.getUTCDate() === t;
  }

  /** true für eine Uhrzeit HH:MM (00:00 bis 23:59). */
  function istUhrzeit(wert) {
    return typeof wert === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(wert);
  }

  function textOderLeer(wert) {
    return typeof wert === 'string' ? wert.trim() : '';
  }

  /** Prüft und vereinheitlicht config/event.json. Wirft bei unbrauchbarer Datei. */
  function pruefeKonfiguration(c) {
    if (!c || typeof c !== 'object' || Array.isArray(c)) throw new Error('Konfiguration fehlt');
    const titel = textOderLeer(c.titel);
    if (!titel) throw new Error('Titel fehlt');
    if (!istDatum(c.datum)) throw new Error('Datum ungültig');
    if (!istUhrzeit(c.beginn)) throw new Error('Beginn ungültig');
    return {
      titel: titel,
      untertitel: textOderLeer(c.untertitel),
      datum: c.datum,
      beginn: c.beginn,
      saal: textOderLeer(c.saal),
      saal_hinweis: textOderLeer(c.saal_hinweis),
      anmeldeschluss: istDatum(c.anmeldeschluss) ? c.anmeldeschluss : '',
      anmeldeschluss_uhrzeit: istDatum(c.anmeldeschluss) && istUhrzeit(c.anmeldeschluss_uhrzeit) ? c.anmeldeschluss_uhrzeit : '',
      kontakt: textOderLeer(c.kontakt),
      submit_url: textOderLeer(c.submit_url)
    };
  }

  /** Prüft und vereinheitlicht data/options.json (Reihenfolge bleibt wie in der Datei). */
  function normalisiereOptionen(o) {
    if (!o || typeof o !== 'object' || !Array.isArray(o.kategorien)) throw new Error('Auswahllisten fehlen');
    const ids = new Set();
    const titel = new Set();
    const kategorien = [];
    o.kategorien.forEach((k, i) => {
      if (!k || typeof k !== 'object') return;
      const t = bereinigen(k.titel);
      if (!istText(t, 1, GRENZEN.kategorie) || titel.has(t)) return;
      let id = typeof k.id === 'string' && k.id.trim() ? k.id.trim() : 'kategorie-' + i;
      while (ids.has(id)) id += '-' + i;
      ids.add(id);
      titel.add(t);
      const gesehen = new Set();
      const optionen = (Array.isArray(k.optionen) ? k.optionen : [])
        .map((x) => bereinigen(x))
        .filter((x) => {
          if (!istText(x, 1, GRENZEN.eintrag) || gesehen.has(x)) return false;
          gesehen.add(x);
          return true;
        })
        .slice(0, GRENZEN.eintraege);
      kategorien.push({ id: id, titel: t, optionen: optionen, sonstiges: k.sonstiges === true });
    });
    return {
      hinweis: textOderLeer(o.hinweis),
      kategorien: kategorien.slice(0, GRENZEN.mitbringsel)
    };
  }

  /**
   * Baut die Einsendung aus dem Formularzustand.
   * zustand = { vorname, nachname, vortrag: true|false|null, frage, kaeseabend: true|false|null,
   *             auswahl: { <kategorie-id>: [Einträge] }, sonstiges: { <kategorie-id>: Text }, website }
   */
  function baueEinsendung(zustand, optionen) {
    const z = zustand || {};
    const vortrag = z.vortrag === true;
    const kaeseabend = z.kaeseabend === true;
    const mitbringsel = [];
    if (kaeseabend && optionen && Array.isArray(optionen.kategorien)) {
      optionen.kategorien.forEach((kat) => {
        const gewaehlt = new Set(((z.auswahl || {})[kat.id] || []).map((x) => bereinigen(x)));
        const auswahl = kat.optionen.filter((x) => gewaehlt.has(x));
        const sonstiges = kat.sonstiges ? bereinigen((z.sonstiges || {})[kat.id]) : '';
        if (auswahl.length || sonstiges) {
          mitbringsel.push({ kategorie: kat.titel, auswahl: auswahl, sonstiges: sonstiges });
        }
      });
    }
    const website = Array.from(typeof z.website === 'string' ? z.website : '').slice(0, GRENZEN.website).join('');
    return {
      schema_version: 1,
      vorname: bereinigen(z.vorname),
      nachname: bereinigen(z.nachname),
      vortrag: vortrag,
      frage: vortrag ? bereinigen(z.frage, true) : '',
      kaeseabend: kaeseabend,
      mitbringsel: mitbringsel.slice(0, GRENZEN.mitbringsel),
      website: website
    };
  }

  function namensFehler(wert, bezeichnung) {
    const t = bereinigen(wert);
    if (!t) return 'Bitte geben Sie Ihren ' + bezeichnung + ' an.';
    if (zeichen(t) > GRENZEN.name) {
      return 'Der ' + bezeichnung + ' darf höchstens ' + GRENZEN.name + ' Zeichen lang sein (zurzeit ' + zeichen(t) + ').';
    }
    return '';
  }

  /**
   * Prüft den Formularzustand und liefert Fehler je Feld:
   * [{ feld: 'vorname' | 'nachname' | 'vortrag' | 'frage' | 'kaeseabend' | 'sonstiges:<index>', schritt, meldung }]
   */
  function pruefeZustand(zustand, optionen) {
    const z = zustand || {};
    const fehler = [];
    const m1 = namensFehler(z.vorname, 'Vornamen');
    if (m1) fehler.push({ feld: 'vorname', schritt: 1, meldung: m1.replace('Der Vornamen', 'Der Vorname') });
    const m2 = namensFehler(z.nachname, 'Nachnamen');
    if (m2) fehler.push({ feld: 'nachname', schritt: 1, meldung: m2.replace('Der Nachnamen', 'Der Nachname') });
    if (z.vortrag !== true && z.vortrag !== false) {
      fehler.push({ feld: 'vortrag', schritt: 2, meldung: 'Bitte wählen Sie Ja oder Nein.' });
    } else if (z.vortrag === true) {
      const n = zeichen(bereinigen(z.frage, true));
      if (n > GRENZEN.frage) {
        fehler.push({ feld: 'frage', schritt: 2, meldung: 'Ihre Frage darf höchstens ' + GRENZEN.frage + ' Zeichen lang sein (zurzeit ' + n + ').' });
      }
    }
    if (z.kaeseabend !== true && z.kaeseabend !== false) {
      fehler.push({ feld: 'kaeseabend', schritt: 3, meldung: 'Bitte wählen Sie Ja oder Nein.' });
    } else if (z.kaeseabend === true && optionen) {
      optionen.kategorien.forEach((kat, i) => {
        if (!kat.sonstiges) return;
        const n = zeichen(bereinigen((z.sonstiges || {})[kat.id]));
        if (n > GRENZEN.sonstiges) {
          fehler.push({ feld: 'sonstiges:' + i, schritt: 3, meldung: 'Bitte höchstens ' + GRENZEN.sonstiges + ' Zeichen (zurzeit ' + n + ').' });
        }
      });
    }
    return fehler;
  }

  /** Prüft eine fertige Einsendung wie Schema und Vertrag; liefert die Feldpfade mit Fehlern. */
  function pruefeEinsendung(e) {
    const f = [];
    if (!e || typeof e !== 'object' || Array.isArray(e)) return ['einsendung'];
    const erlaubt = ['schema_version', 'vorname', 'nachname', 'vortrag', 'frage', 'kaeseabend', 'mitbringsel', 'website'];
    Object.keys(e).forEach((k) => { if (erlaubt.indexOf(k) < 0) f.push(k); });
    if (e.schema_version !== 1) f.push('schema_version');
    if (!istText(e.vorname, 1, GRENZEN.name)) f.push('vorname');
    if (!istText(e.nachname, 1, GRENZEN.name)) f.push('nachname');
    if (typeof e.vortrag !== 'boolean') f.push('vortrag');
    if (typeof e.frage !== 'string' || zeichen(e.frage) > GRENZEN.frage || (e.vortrag === false && e.frage !== '')) f.push('frage');
    if (typeof e.kaeseabend !== 'boolean') f.push('kaeseabend');
    if (!Array.isArray(e.mitbringsel) || e.mitbringsel.length > GRENZEN.mitbringsel ||
        (e.kaeseabend === false && e.mitbringsel.length > 0)) {
      f.push('mitbringsel');
    } else {
      const titel = new Set();
      e.mitbringsel.forEach((m, i) => {
        const p = 'mitbringsel[' + i + ']';
        if (!m || typeof m !== 'object' || Array.isArray(m)) { f.push(p); return; }
        Object.keys(m).forEach((k) => { if (['kategorie', 'auswahl', 'sonstiges'].indexOf(k) < 0) f.push(p + '.' + k); });
        if (!istText(m.kategorie, 1, GRENZEN.kategorie) || titel.has(m.kategorie)) f.push(p + '.kategorie');
        titel.add(m.kategorie);
        if (!Array.isArray(m.auswahl) || m.auswahl.length > GRENZEN.eintraege || new Set(m.auswahl).size !== m.auswahl.length) {
          f.push(p + '.auswahl');
        } else {
          m.auswahl.forEach((a, j) => { if (!istText(a, 1, GRENZEN.eintrag)) f.push(p + '.auswahl[' + j + ']'); });
        }
        if (typeof m.sonstiges !== 'string' || zeichen(m.sonstiges) > GRENZEN.sonstiges) f.push(p + '.sonstiges');
        if (Array.isArray(m.auswahl) && m.auswahl.length === 0 && m.sonstiges === '') f.push(p);
      });
    }
    if (e.website !== undefined && (typeof e.website !== 'string' || zeichen(e.website) > GRENZEN.website)) f.push('website');
    return f;
  }

  /** Kalendertag (JJJJ-MM-TT) eines Zeitpunkts in einer Zeitzone, unabhängig von der Gerätezeitzone. */
  function ortsdatum(jetzt, zeitzone) {
    const teile = new Intl.DateTimeFormat('en-CA', {
      timeZone: zeitzone || ZEITZONE, year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(jetzt);
    const wert = (typ) => (teile.find((x) => x.type === typ) || {}).value;
    return wert('year') + '-' + wert('month') + '-' + wert('day');
  }

  /** Ortszeit „JJJJ-MM-TT HH:MM:SS“ eines Zeitpunkts in einer Zeitzone (24-Stunden-Zählung, 00 bis 23). */
  function ortszeit(jetzt, zeitzone) {
    const teile = new Intl.DateTimeFormat('en-CA', {
      timeZone: zeitzone || ZEITZONE, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
    }).formatToParts(jetzt);
    const wert = (typ) => (teile.find((x) => x.type === typ) || {}).value;
    return wert('year') + '-' + wert('month') + '-' + wert('day') + ' ' +
      wert('hour') + ':' + wert('minute') + ':' + wert('second');
  }

  /**
   * true, wenn der Anmeldeschluss in Luxemburger Zeit erreicht ist. Mit gültiger uhrzeit (HH:MM) ist ab genau
   * dieser Uhrzeit geschlossen (21:59:59 offen, 22:00:00 geschlossen); ohne bzw. ungültig gilt das Tagesende
   * (geschlossen ab 00:00 des Folgetags). Leer = offen. Gerätezeitzone und Sommer-/Winterzeit spielen keine Rolle,
   * weil die Wanduhrzeit in Luxemburg verglichen wird.
   */
  function anmeldungGeschlossen(anmeldeschluss, jetzt, uhrzeit) {
    if (!istDatum(anmeldeschluss)) return false;
    const zeitpunkt = jetzt || new Date();
    if (!istUhrzeit(uhrzeit)) return ortsdatum(zeitpunkt, ZEITZONE) > anmeldeschluss;
    return ortszeit(zeitpunkt, ZEITZONE) >= anmeldeschluss + ' ' + uhrzeit + ':00';
  }

  /** submit_url aus der Konfiguration; ?api= nur auf localhost bzw. 127.0.0.1. */
  function ermittleSubmitUrl(config, ort) {
    const basis = config && typeof config.submit_url === 'string' ? config.submit_url.trim() : '';
    const host = ort && typeof ort.hostname === 'string' ? ort.hostname : '';
    if (host === 'localhost' || host === '127.0.0.1') {
      let api = null;
      try {
        api = new URLSearchParams(ort.search || '').get('api');
      } catch (e) {
        api = null;
      }
      if (api && istHttpUrl(api)) return api.trim();
    }
    return istHttpUrl(basis) ? basis : '';
  }

  function datumAusText(datum) {
    const [j, m, t] = datum.split('-').map(Number);
    return new Date(Date.UTC(j, m - 1, t, 12));
  }

  /** „Donnerstag, 10. Dezember 2026“ bzw. ohne Wochentag „8. Dezember 2026“. */
  function formatiereDatum(datum, mitWochentag) {
    const opt = { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' };
    if (mitWochentag) opt.weekday = 'long';
    return new Intl.DateTimeFormat('de-DE', opt).format(datumAusText(datum));
  }

  function formatiereUhrzeit(beginn) {
    const [h, m] = beginn.split(':').map(Number);
    return new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' })
      .format(new Date(Date.UTC(2000, 0, 1, h, m)));
  }

  function terminText(config) {
    return formatiereDatum(config.datum, true) + ', ab ' + formatiereUhrzeit(config.beginn) + ' Uhr';
  }

  function ortText(config) {
    return config.saal || config.saal_hinweis || '';
  }

  function fristText(config) {
    if (!config.anmeldeschluss) return '';
    const text = 'Anmeldung bis ' + formatiereDatum(config.anmeldeschluss, false);
    return istUhrzeit(config.anmeldeschluss_uhrzeit)
      ? text + ', ' + formatiereUhrzeit(config.anmeldeschluss_uhrzeit) + ' Uhr' : text;
  }

  /** Bewertet die Antwort des Workers. Erfolg mit "test": true ist eine Testanmeldung (nichts gespeichert). */
  function werteAntwortAus(status, daten) {
    const d = daten && typeof daten === 'object' ? daten : null;
    const meldung = d && typeof d.meldung === 'string' && d.meldung.trim()
      ? Array.from(d.meldung.trim()).slice(0, 300).join('') : '';
    if ((status === 200 || status === 201) && d && d.ok === true) return { art: 'erfolg', test: d.test === true };
    if (status === 410) return { art: 'geschlossen', meldung: meldung };
    if (status === 422) {
      const felder = d && Array.isArray(d.felder) ? d.felder.filter((x) => typeof x === 'string') : [];
      return { art: 'validierung', meldung: meldung || 'Bitte prüfen Sie Ihre Angaben.', felder: felder };
    }
    return { art: 'fehler', meldung: meldung || ALLGEMEINER_FEHLER };
  }

  /** Ordnet einen Feldpfad des Workers (z. B. „mitbringsel[0].sonstiges“) einem Schritt und Formularfeld zu. */
  function feldZiel(feld, einsendung, optionen) {
    if (typeof feld !== 'string') return null;
    const m = /^mitbringsel\[(\d+)\](?:\.(\w+))?/.exec(feld);
    if (m) {
      const eintrag = einsendung && Array.isArray(einsendung.mitbringsel) ? einsendung.mitbringsel[Number(m[1])] : null;
      const kats = optionen && Array.isArray(optionen.kategorien) ? optionen.kategorien : [];
      const i = eintrag ? kats.findIndex((k) => k.titel === eintrag.kategorie) : -1;
      if (i < 0) return { schritt: 3, feld: 'kaeseabend' };
      const art = m[2] === 'sonstiges' && kats[i].sonstiges ? 'sonstiges:' : 'auswahl:';
      return { schritt: 3, feld: art + i };
    }
    const basis = feld.split(/[.[]/)[0];
    const tabelle = { vorname: 1, nachname: 1, vortrag: 2, frage: 2, kaeseabend: 3, mitbringsel: 3 };
    if (!tabelle[basis]) return null;
    return { schritt: tabelle[basis], feld: basis === 'mitbringsel' ? 'kaeseabend' : basis };
  }

  /* Kalenderdatei (.ics), ohne Namen */

  function icsText(t) {
    return String(t).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  }

  function icsFalten(zeile) {
    const kodierer = new TextEncoder();
    const teile = [];
    let aktuell = '';
    let bytes = 0;
    for (const z of Array.from(zeile)) {
      const n = kodierer.encode(z).length;
      const grenze = teile.length ? 74 : 75;
      if (bytes + n > grenze) {
        teile.push(aktuell);
        aktuell = '';
        bytes = 0;
      }
      aktuell += z;
      bytes += n;
    }
    teile.push(aktuell);
    return teile.join('\r\n ');
  }

  function erzeugeIcs(config, opt) {
    const o = opt || {};
    const jetzt = o.jetzt || new Date();
    const uid = o.uid || String(jetzt.getTime());
    const [j, m, t] = config.datum.split('-').map(Number);
    const [h, mi] = config.beginn.split(':').map(Number);
    const start = new Date(Date.UTC(j, m - 1, t, h, mi));
    const ende = new Date(start.getTime() + KALENDER_DAUER_STUNDEN * 3600 * 1000);
    const wand = (d) => d.toISOString().slice(0, 19).replace(/[-:]/g, '');
    const stempel = jetzt.toISOString().replace(/\.\d{3}Z$/, 'Z').replace(/[-:]/g, '');
    const zeilen = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//ki-vortrag-anmeldung//Anmeldung//DE',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'BEGIN:VTIMEZONE',
      'TZID:' + ZEITZONE,
      'BEGIN:DAYLIGHT',
      'TZOFFSETFROM:+0100',
      'TZOFFSETTO:+0200',
      'TZNAME:CEST',
      'DTSTART:19700329T020000',
      'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU',
      'END:DAYLIGHT',
      'BEGIN:STANDARD',
      'TZOFFSETFROM:+0200',
      'TZOFFSETTO:+0100',
      'TZNAME:CET',
      'DTSTART:19701025T030000',
      'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
      'END:STANDARD',
      'END:VTIMEZONE',
      'BEGIN:VEVENT',
      'UID:' + uid + '@ki-vortrag-anmeldung',
      'DTSTAMP:' + stempel,
      'DTSTART;TZID=' + ZEITZONE + ':' + wand(start),
      'DTEND;TZID=' + ZEITZONE + ':' + wand(ende),
      'SUMMARY:' + icsText(config.titel)
    ];
    if (config.saal) zeilen.push('LOCATION:' + icsText(config.saal));
    const beschreibung = [config.untertitel, config.saal ? '' : config.saal_hinweis].filter(Boolean).join('\n');
    if (beschreibung) zeilen.push('DESCRIPTION:' + icsText(beschreibung));
    zeilen.push('END:VEVENT', 'END:VCALENDAR');
    return zeilen.map(icsFalten).join('\r\n') + '\r\n';
  }

  /**
   * Käsebühne (Foto Käsetafel): sichtbar in Schritt 3 des Formulars und auf der Dankesseite,
   * wenn die Person zum Käseabend bleibt. ansicht = 'formular' | 'erfolg' | sonstiger Zustand.
   */
  function kaesebuehne(ansicht, schritt, kaeseabend) {
    if (ansicht === 'formular') return schritt === 3;
    if (ansicht === 'erfolg') return kaeseabend === true;
    return false;
  }

  /**
   * Hintergrundbühne je Ansicht: 'kaese' (Foto, Schritt 3 und Dankesseite mit Käseabend)
   * oder 'ki' (Animation neuronales Netz, alle übrigen Schritte und Zustände, auch die
   * Dankesseite ohne Käseabend). Es steht also nie ein leerer Hintergrund.
   */
  function buehne(ansicht, schritt, kaeseabend) {
    return kaesebuehne(ansicht, schritt, kaeseabend) ? 'kaese' : 'ki';
  }

  function dateiname(titel) {
    const s = bereinigen(titel).toLowerCase()
      .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
      .normalize('NFD').replace(/\p{M}/gu, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return (s || 'termin').slice(0, 40) + '.ics';
  }

  /** Adresse der Kurzstatistik: aus …/submit wird …/mitbringen; sonst ''. */
  function tischUrl(submitUrl) {
    if (typeof submitUrl !== 'string' || !/\/submit\/?$/.test(submitUrl.trim())) return '';
    return submitUrl.trim().replace(/\/submit\/?$/, '/mitbringen');
  }

  function zahl(w) {
    return typeof w === 'number' && isFinite(w) && w >= 0 ? Math.floor(w) : 0;
  }

  /**
   * Bereitet die Kurzstatistik des Workers für die Anzeige auf – nur Kategorien und Auswahlen,
   * die das Formular kennt. Ergebnis { gaeste, kategorien: [{ titel, personen, gesucht,
   * auswahl: { <Option>: Anzahl }, sonstiges }] } oder null bei unbrauchbaren Daten.
   */
  function tischAnsicht(optionen, daten) {
    if (!daten || typeof daten !== 'object' || daten.ok !== true || !optionen || !Array.isArray(optionen.kategorien)) return null;
    const gaeste = zahl(daten.gaeste);
    const roh = daten.kategorien && typeof daten.kategorien === 'object' ? daten.kategorien : {};
    const kategorien = optionen.kategorien.map((kat) => {
      const k = Object.prototype.hasOwnProperty.call(roh, kat.titel) && roh[kat.titel] && typeof roh[kat.titel] === 'object' ? roh[kat.titel] : {};
      const personen = Math.min(zahl(k.personen), gaeste);
      const auswahl = {};
      kat.optionen.forEach((o) => {
        const a = k.auswahl && typeof k.auswahl === 'object' && Object.prototype.hasOwnProperty.call(k.auswahl, o) ? zahl(k.auswahl[o]) : 0;
        auswahl[o] = a;
      });
      return {
        titel: kat.titel,
        personen: personen,
        gesucht: gaeste > 0 && personen * 4 < gaeste,
        auswahl: auswahl,
        sonstiges: zahl(k.sonstiges)
      };
    });
    return { gaeste: gaeste, kategorien: kategorien };
  }

  const logik = {
    tischUrl, tischAnsicht,
    ZEITZONE, GRENZEN, ALLGEMEINER_FEHLER, NICHT_FREIGESCHALTET,
    zeichen, bereinigen, pruefeKonfiguration, normalisiereOptionen,
    baueEinsendung, pruefeZustand, pruefeEinsendung,
    ortsdatum, ortszeit, anmeldungGeschlossen, ermittleSubmitUrl,
    formatiereDatum, formatiereUhrzeit, terminText, ortText, fristText,
    werteAntwortAus, feldZiel, erzeugeIcs, dateiname, kaesebuehne, buehne
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = logik;
  }

  /* ------------------------------------------------------------------ */
  /* Teil 2: Oberfläche im Browser                                       */
  /* ------------------------------------------------------------------ */

  if (typeof document === 'undefined' || typeof window === 'undefined') return;

  const SCHRITTE = 4;

  function starte() {
    const $ = (id) => document.getElementById(id);
    const ui = {
      laden: $('zustand-laden'),
      ladefehler: $('zustand-ladefehler'),
      geschlossen: $('zustand-geschlossen'),
      formular: $('formular'),
      erfolg: $('zustand-erfolg')
    };
    const formular = ui.formular;
    const knopfWeiter = $('knopf-weiter');
    const knopfZurueck = $('knopf-zurueck');

    let config = null;
    let optionen = null;
    let submitUrl = '';
    let schritt = 1;
    let sendet = false;
    let aufgebaut = false;
    let letzteAnsage = '';

    function el(tag, eigenschaften, kinder) {
      const e = document.createElement(tag);
      Object.keys(eigenschaften || {}).forEach((k) => {
        const v = eigenschaften[k];
        if (v === undefined || v === null || v === false) return;
        if (k === 'text') e.textContent = v;
        else if (k === 'klasse') e.className = v;
        else e.setAttribute(k, v === true ? '' : String(v));
      });
      (kinder || []).forEach((k) => { if (k) e.appendChild(typeof k === 'string' ? document.createTextNode(k) : k); });
      return e;
    }

    function zeigeZustand(name) {
      Object.keys(ui).forEach((k) => { ui[k].hidden = k !== name; });
      /* Formular und Dankesseite setzen ihre Bühne selbst (Schritt bzw. Käseabend) */
      if (name !== 'formular' && name !== 'erfolg') setzeBuehne(buehne(name));
    }

    /* Klassen am <body> schalten die Bühnen (style.css: .buehne-kaese, .buehne-ki; buehne-ki.js) */
    function setzeBuehne(art) {
      document.body.classList.toggle('buehne-kaese', art === 'kaese');
      document.body.classList.toggle('buehne-ki', art === 'ki');
    }

    function fokussiere(element) {
      if (!element) return;
      element.focus();
      if (typeof element.scrollIntoView === 'function') {
        const ruhig = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        element.scrollIntoView({ block: 'center', behavior: ruhig ? 'auto' : 'smooth' });
      }
    }

    async function holeJson(pfad) {
      const antwort = await fetch(pfad, { cache: 'no-cache' });
      if (!antwort.ok) throw new Error('HTTP ' + antwort.status);
      return antwort.json();
    }

    /* Kopf */

    function fuelleKopf() {
      document.title = 'Anmeldung – ' + config.titel;
      $('titel').textContent = config.titel;
      $('untertitel').textContent = config.untertitel;
      $('untertitel').hidden = !config.untertitel;
      $('kopf-termin').textContent = terminText(config);
      $('kopf-ort').textContent = ortText(config);
      $('kopf-frist').textContent = fristText(config);
      $('kopf-frist-zeile').hidden = !config.anmeldeschluss;
      $('kopf-kontakt').textContent = config.kontakt;
      $('kopf-kontakt-zeile').hidden = !config.kontakt;
      $('geschlossen-kontakt').textContent = config.kontakt ? 'Bei Rückfragen: ' + config.kontakt : '';
      $('geschlossen-kontakt').hidden = !config.kontakt;
      $('eckdaten').hidden = false;
    }

    /* Mitbringsel aus options.json */

    function baueMitbringsel() {
      const hinweis = $('optionen-hinweis');
      hinweis.textContent = optionen.hinweis;
      hinweis.hidden = !optionen.hinweis;
      const ziel = $('kategorien');
      ziel.replaceChildren();
      optionen.kategorien.forEach((kat, i) => {
        const fs = el('fieldset', { klasse: 'kategorie', id: 'kat-' + i }, [el('legend', { text: kat.titel })]);
        const chips = el('div', { klasse: 'chips' });
        kat.optionen.forEach((opt, j) => {
          chips.appendChild(el('label', { klasse: 'chip' }, [
            el('input', { type: 'checkbox', id: 'kat-' + i + '-opt-' + j, name: 'kat-' + i, value: opt, 'data-feld': 'auswahl:' + i }),
            el('span', {}, [opt, el('b', { klasse: 'zaehler', id: 'kat-' + i + '-opt-' + j + '-zahl', hidden: true })])
          ]));
        });
        fs.appendChild(chips);
        fs.appendChild(el('p', { klasse: 'feldfehler', id: 'fehler-auswahl-' + i, hidden: true }));
        if (kat.sonstiges) {
          const id = 'kat-' + i + '-sonstiges';
          fs.appendChild(el('div', { klasse: 'sonstiges' }, [
            el('label', { for: id }, ['Sonstiges', el('span', { klasse: 'unsichtbar', text: ' (' + kat.titel + ')' })]),
            el('input', { type: 'text', id: id, name: id, 'data-feld': 'sonstiges:' + i, autocomplete: 'off', enterkeyhint: 'next' }),
            el('p', { klasse: 'feldfehler', id: 'fehler-sonstiges-' + i, hidden: true })
          ]));
        }
        ziel.appendChild(fs);
      });
    }

    /* Kurzstatistik: was die anderen Gäste schon mitbringen (nur Zahlen, ohne Namen) */

    let tischGeladen = 0;

    async function ladeTisch() {
      const url = tischUrl(submitUrl);
      if (!url || Date.now() - tischGeladen < 30000) return;
      tischGeladen = Date.now();
      let ansicht = null;
      try {
        const antwort = await fetch(url, { cache: 'no-store' });
        if (antwort.ok) ansicht = tischAnsicht(optionen, await antwort.json());
      } catch (e) {
        ansicht = null;
      }
      if (!ansicht) { $('tisch').hidden = true; tischGeladen = 0; return; }
      zeigeTisch(ansicht);
    }

    function zeigeTisch(ansicht) {
      const g = ansicht.gaeste;
      $('tisch-stand').textContent = g === 0
        ? 'Noch hat sich niemand für den Käseabend angemeldet – Sie haben freie Wahl.'
        : (g === 1 ? '1 Anmeldung' : g + ' Anmeldungen') + ' zum Käseabend. So oft wird schon etwas aus der Kategorie mitgebracht:';
      const liste = $('tisch-balken');
      liste.replaceChildren();
      liste.hidden = g === 0;
      const meiste = Math.max(1, ...ansicht.kategorien.map((k) => k.personen));
      ansicht.kategorien.forEach((k, i) => {
        const top = Object.keys(k.auswahl).filter((o) => k.auswahl[o] > 0)
          .sort((a, b) => k.auswahl[b] - k.auswahl[a]).slice(0, 3)
          .map((o) => o + ' ' + k.auswahl[o] + '×');
        if (k.sonstiges > 0) top.push('Sonstiges ' + k.sonstiges + '×');
        const balken = el('span', { klasse: 'balken' }, [el('i', {})]);
        balken.firstChild.style.width = Math.round(k.personen * 100 / meiste) + '%';
        liste.appendChild(el('li', { klasse: k.gesucht ? 'gesucht' : '' }, [
          el('span', { klasse: 'name', text: k.titel }),
          balken,
          el('span', { klasse: 'prozent', text: k.personen + '×', 'aria-label': k.personen + '-mal mitgebracht' }),
          el('span', { klasse: 'details', text: top.length ? top.join(' · ') : 'noch nichts – gern gesehen!' })
        ]));
        Object.keys(k.auswahl).forEach((o) => {
          const j = optionen.kategorien[i].optionen.indexOf(o);
          const z = $('kat-' + i + '-opt-' + j + '-zahl');
          if (!z) return;
          z.textContent = k.auswahl[o] + '×';
          z.hidden = k.auswahl[o] === 0;
          z.setAttribute('aria-label', 'schon ' + k.auswahl[o] + '-mal gewählt');
        });
      });
      $('tisch').hidden = false;
    }

    /* Formularzustand */

    function radioWert(name) {
      const r = formular.querySelector('input[name="' + name + '"]:checked');
      return r ? r.value === 'ja' : null;
    }

    function leseZustand() {
      const z = {
        vorname: $('vorname').value,
        nachname: $('nachname').value,
        vortrag: radioWert('vortrag'),
        frage: $('frage').value,
        kaeseabend: radioWert('kaeseabend'),
        auswahl: {},
        sonstiges: {},
        website: $('website').value
      };
      optionen.kategorien.forEach((kat, i) => {
        z.auswahl[kat.id] = kat.optionen.filter((o, j) => $('kat-' + i + '-opt-' + j).checked);
        const s = $('kat-' + i + '-sonstiges');
        z.sonstiges[kat.id] = s ? s.value : '';
      });
      return z;
    }

    /* Fehler am Feld */

    function feldElemente(feld) {
      const [art, nr] = feld.split(':');
      switch (art) {
        case 'vorname':
        case 'nachname':
        case 'frage':
          return { feld: $(art), fehler: $('fehler-' + art), fokus: $(art) };
        case 'vortrag':
        case 'kaeseabend':
          return { feld: $('gruppe-' + art), fehler: $('fehler-' + art), fokus: $(art + '-ja') };
        case 'sonstiges':
          return { feld: $('kat-' + nr + '-sonstiges'), fehler: $('fehler-sonstiges-' + nr), fokus: $('kat-' + nr + '-sonstiges') };
        case 'auswahl':
          return { feld: $('kat-' + nr), fehler: $('fehler-auswahl-' + nr), fokus: $('kat-' + nr + '-opt-0') || $('kat-' + nr) };
        default:
          return null;
      }
    }

    function beschreibung(element, id, an) {
      const ids = (element.getAttribute('aria-describedby') || '').split(/\s+/).filter((x) => x && x !== id);
      if (an) ids.push(id);
      if (ids.length) element.setAttribute('aria-describedby', ids.join(' '));
      else element.removeAttribute('aria-describedby');
    }

    function setzeFehler(feld, text) {
      const t = feldElemente(feld);
      if (!t || !t.feld || !t.fehler) return null;
      t.fehler.textContent = text || '';
      t.fehler.hidden = !text;
      const ziele = t.feld.tagName === 'FIELDSET' ? Array.from(t.feld.querySelectorAll('input[type="radio"], input[type="checkbox"]')) : [t.feld];
      ziele.forEach((z) => {
        if (text) z.setAttribute('aria-invalid', 'true');
        else z.removeAttribute('aria-invalid');
      });
      beschreibung(t.feld, t.fehler.id, !!text);
      return t.fokus;
    }

    function felderVonSchritt(n) {
      if (n === 1) return ['vorname', 'nachname'];
      if (n === 2) return ['vortrag', 'frage'];
      if (n === 3) {
        const liste = ['kaeseabend'];
        optionen.kategorien.forEach((kat, i) => {
          liste.push('auswahl:' + i);
          if (kat.sonstiges) liste.push('sonstiges:' + i);
        });
        return liste;
      }
      return [];
    }

    function zeigeFehler(n, fehler) {
      felderVonSchritt(n).forEach((f) => setzeFehler(f, ''));
      let erstes = null;
      fehler.filter((x) => x.schritt === n).forEach((x) => {
        const fokus = setzeFehler(x.feld, x.meldung);
        if (!erstes) erstes = fokus;
      });
      return erstes;
    }

    /* Abhängige Bereiche und Zähler */

    function aktualisiereAbhaengige() {
      $('block-frage').hidden = radioWert('vortrag') !== true;
      $('block-mitbringsel').hidden = radioWert('kaeseabend') !== true;
      if (radioWert('kaeseabend') === true) ladeTisch();
    }

    function aktualisiereZaehler() {
      const n = zeichen(bereinigen($('frage').value, true));
      const z = $('frage-zaehler');
      z.textContent = n + ' von ' + GRENZEN.frage + ' Zeichen';
      z.classList.toggle('zu-lang', n > GRENZEN.frage);
      let ansage = '';
      if (n > GRENZEN.frage) ansage = 'Die Höchstlänge von ' + GRENZEN.frage + ' Zeichen ist überschritten.';
      else if (n >= GRENZEN.frage - 50) ansage = 'Noch höchstens 50 Zeichen frei.';
      if (ansage !== letzteAnsage) {
        $('frage-ansage').textContent = ansage;
        letzteAnsage = ansage;
      }
    }

    function aktualisiereFreischaltung() {
      const gesperrt = schritt === SCHRITTE && !submitUrl;
      $('hinweis-freischaltung').hidden = !gesperrt;
      $('hinweis-freischaltung').textContent = NICHT_FREIGESCHALTET;
      knopfWeiter.disabled = gesperrt || sendet;
    }

    /* Schritte */

    function zeigeSchritt(n, mitFokus) {
      schritt = n;
      formular.querySelectorAll('.schritt').forEach((s) => { s.hidden = Number(s.getAttribute('data-schritt')) !== n; });
      $('fortschritt-text').textContent = 'Schritt ' + n + ' von ' + SCHRITTE;
      formular.querySelectorAll('.fortschritt-leiste li').forEach((li) => {
        const nr = Number(li.getAttribute('data-schritt'));
        li.classList.toggle('erledigt', nr < n);
        li.classList.toggle('aktiv', nr === n);
        if (nr === n) li.setAttribute('aria-current', 'step');
        else li.removeAttribute('aria-current');
      });
      knopfZurueck.hidden = n === 1;
      setzeBuehne(buehne('formular', n));
      knopfWeiter.textContent = n < SCHRITTE ? 'Weiter' : 'Anmeldung absenden';
      if (n === SCHRITTE) baueZusammenfassung();
      if (n !== SCHRITTE) zeigeMeldung('');
      aktualisiereFreischaltung();
      if (mitFokus !== false) fokussiere(formular.querySelector('.schritt[data-schritt="' + n + '"] h2'));
    }

    function weiter() {
      const fehler = pruefeZustand(leseZustand(), optionen).filter((f) => f.schritt === schritt);
      const erstes = zeigeFehler(schritt, fehler);
      if (fehler.length) {
        fokussiere(erstes);
        return;
      }
      zeigeSchritt(schritt + 1);
    }

    function zurueck() {
      if (schritt > 1) zeigeSchritt(schritt - 1);
    }

    /* Zusammenfassung */

    function baueZusammenfassung() {
      const e = baueEinsendung(leseZustand(), optionen);
      const dl = $('zusammenfassung');
      dl.replaceChildren();
      const zeile = (titel, inhalt, ziel, knopfText) => {
        const knopf = el('button', { type: 'button', klasse: 'knopf knopf-klein aendern', 'aria-label': knopfText }, ['Ändern']);
        knopf.addEventListener('click', () => zeigeSchritt(ziel));
        const dd = el('dd', {}, [inhalt]);
        dl.appendChild(el('div', { klasse: 'zeile' }, [el('dt', { text: titel }), dd, knopf]));
      };
      zeile('Name', document.createTextNode(e.vorname + ' ' + e.nachname), 1, 'Name ändern');
      zeile('KI-Vortrag', document.createTextNode(e.vortrag ? 'Ja' : 'Nein'), 2, 'Teilnahme am KI-Vortrag ändern');
      if (e.vortrag) {
        zeile('Ihre Frage', e.frage ? el('span', { klasse: 'vorformatiert', text: e.frage }) : document.createTextNode('keine Angabe'), 2, 'Frage ändern');
      }
      zeile('Käseabend', document.createTextNode(e.kaeseabend ? 'Ja' : 'Nein'), 3, 'Teilnahme am Käseabend ändern');
      if (e.kaeseabend) {
        zeile('Mitbringsel', mitbringselListe(e.mitbringsel, 'keine Angabe'), 3, 'Mitbringsel ändern');
      }
    }

    function mitbringselText(m) {
      const teile = m.auswahl.slice();
      if (m.sonstiges) teile.push(m.sonstiges);
      return m.kategorie + ': ' + teile.join(', ');
    }

    function mitbringselListe(liste, leer) {
      if (!liste.length) return document.createTextNode(leer);
      return el('ul', { klasse: 'liste' }, liste.map((m) => el('li', { text: mitbringselText(m) })));
    }

    /* Senden */

    function zeigeMeldung(text) {
      const m = $('meldung-senden');
      m.textContent = text || '';
      m.hidden = !text;
    }

    function setzeSendet(an) {
      sendet = an;
      knopfWeiter.textContent = an ? 'Wird gesendet …' : (schritt < SCHRITTE ? 'Weiter' : 'Anmeldung absenden');
      knopfZurueck.disabled = an;
      formular.setAttribute('aria-busy', an ? 'true' : 'false');
      aktualisiereFreischaltung();
    }

    function zeigeGeschlossen() {
      zeigeZustand('geschlossen');
      fokussiere($('geschlossen-titel'));
    }

    async function absenden() {
      if (sendet) return;
      if (!submitUrl) {
        aktualisiereFreischaltung();
        return;
      }
      if (anmeldungGeschlossen(config.anmeldeschluss, new Date(), config.anmeldeschluss_uhrzeit)) {
        zeigeGeschlossen();
        return;
      }
      const zustand = leseZustand();
      const fehler = pruefeZustand(zustand, optionen);
      if (fehler.length) {
        const n = fehler[0].schritt;
        zeigeSchritt(n, false);
        fokussiere(zeigeFehler(n, fehler));
        return;
      }
      const einsendung = baueEinsendung(zustand, optionen);
      if (pruefeEinsendung(einsendung).length) {
        zeigeMeldung(ALLGEMEINER_FEHLER);
        return;
      }
      zeigeMeldung('');
      setzeSendet(true);
      let ergebnis;
      try {
        const abbruch = new AbortController();
        const uhr = setTimeout(() => abbruch.abort(), 20000);
        let antwort;
        try {
          antwort = await fetch(submitUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(einsendung),
            credentials: 'omit',
            cache: 'no-store',
            signal: abbruch.signal
          });
        } finally {
          clearTimeout(uhr);
        }
        let daten = null;
        try {
          daten = await antwort.json();
        } catch (e) {
          daten = null;
        }
        ergebnis = werteAntwortAus(antwort.status, daten);
      } catch (e) {
        ergebnis = { art: 'fehler', meldung: ALLGEMEINER_FEHLER };
      }
      setzeSendet(false);

      if (ergebnis.art === 'erfolg') {
        zeigeErfolg(einsendung, ergebnis.test);
      } else if (ergebnis.art === 'geschlossen') {
        zeigeGeschlossen();
      } else if (ergebnis.art === 'validierung') {
        const ziel = ergebnis.felder.map((f) => feldZiel(f, einsendung, optionen)).find(Boolean);
        if (ziel) {
          zeigeSchritt(ziel.schritt, false);
          fokussiere(setzeFehler(ziel.feld, ergebnis.meldung) || formular.querySelector('.schritt[data-schritt="' + ziel.schritt + '"] h2'));
        } else {
          zeigeMeldung(ergebnis.meldung);
          fokussiere($('meldung-senden'));
        }
      } else {
        zeigeMeldung(ergebnis.meldung);
      }
    }

    /* Erfolg */

    function zeigeErfolg(e, testanmeldung) {
      $('erfolg-titel').textContent = 'Vielen Dank, ' + e.vorname + '!';
      $('erfolg-test').hidden = testanmeldung !== true;
      let text;
      if (e.vortrag && e.kaeseabend) text = 'Ihre Anmeldung für den KI-Vortrag und den Käseabend ist eingegangen. Wir freuen uns auf Sie.';
      else if (e.vortrag) text = 'Ihre Anmeldung für den KI-Vortrag ist eingegangen. Wir freuen uns auf Sie.';
      else if (e.kaeseabend) text = 'Ihre Anmeldung für den Käseabend ist eingegangen. Wir freuen uns auf Sie.';
      else text = 'Ihre Rückmeldung ist eingegangen. Schade, dass Sie diesmal nicht dabei sind.';
      $('erfolg-text').textContent = text;
      $('erfolg-termin').textContent = terminText(config);
      $('erfolg-ort').textContent = ortText(config);
      const liste = $('erfolg-liste');
      liste.replaceChildren();
      e.mitbringsel.forEach((m) => liste.appendChild(el('li', { text: mitbringselText(m) })));
      $('erfolg-mitbringsel').hidden = !e.kaeseabend || !e.mitbringsel.length;
      $('erfolg-kalender-zeile').hidden = !(e.vortrag || e.kaeseabend);
      zeigeZustand('erfolg');
      setzeBuehne(buehne('erfolg', 0, e.kaeseabend));
      fokussiere($('erfolg-titel'));
    }

    function kalenderLaden() {
      const zahlen = new Uint32Array(2);
      (window.crypto || {}).getRandomValues ? window.crypto.getRandomValues(zahlen) : zahlen.fill(Date.now() % 4294967296);
      const uid = Date.now().toString(36) + '-' + zahlen[0].toString(36) + zahlen[1].toString(36);
      const blob = new Blob([erzeugeIcs(config, { jetzt: new Date(), uid: uid })], { type: 'text/calendar;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = el('a', { href: url, download: dateiname(config.titel) });
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }

    /* Laden */

    async function laden() {
      zeigeZustand('laden');
      try {
        const [c, o] = await Promise.all([holeJson('config/event.json'), holeJson('data/options.json')]);
        config = pruefeKonfiguration(c);
        optionen = normalisiereOptionen(o);
      } catch (e) {
        zeigeZustand('ladefehler');
        fokussiere(ui.ladefehler.querySelector('h2'));
        return;
      }
      submitUrl = ermittleSubmitUrl(config, window.location);
      fuelleKopf();
      if (anmeldungGeschlossen(config.anmeldeschluss, new Date(), config.anmeldeschluss_uhrzeit)) {
        zeigeZustand('geschlossen');
        return;
      }
      if (!aufgebaut) {
        baueMitbringsel();
        aufgebaut = true;
      }
      aktualisiereAbhaengige();
      aktualisiereZaehler();
      zeigeZustand('formular');
      zeigeSchritt(schritt, false);
    }

    /* Ereignisse */

    formular.addEventListener('submit', (ev) => {
      ev.preventDefault();
      if (sendet) return;
      if (schritt < SCHRITTE) weiter();
      else absenden();
    });
    knopfZurueck.addEventListener('click', zurueck);
    formular.addEventListener('input', (ev) => {
      const feld = ev.target && ev.target.getAttribute && ev.target.getAttribute('data-feld');
      if (feld === 'frage') aktualisiereZaehler();
      if (feld && feld.indexOf('auswahl') !== 0) setzeFehler(feld, '');
    });
    formular.addEventListener('change', (ev) => {
      const feld = ev.target && ev.target.getAttribute && ev.target.getAttribute('data-feld');
      if (feld === 'vortrag' || feld === 'kaeseabend') {
        setzeFehler(feld, '');
        aktualisiereAbhaengige();
      }
      if (feld && feld.indexOf('auswahl') === 0) setzeFehler(feld, '');
    });
    $('knopf-erneut').addEventListener('click', laden);
    $('knopf-kalender').addEventListener('click', kalenderLaden);

    laden();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', starte);
  else starte();
})();
