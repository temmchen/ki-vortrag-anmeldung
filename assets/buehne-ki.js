/*
 * KI-Bühne: leuchtendes neuronales Netz in der Tiefe als Hintergrund der Schritte
 * „Name“, „Vortrag“ und „Übersicht“ (Klasse buehne-ki am <body>, gesetzt von app.js).
 *
 * Drei Ebenen treibender Knoten mit Parallaxe, ein sanft pulsierender Kern, aus dem Signale
 * über die Verbindungen ins Netz laufen. Gezeichnet auf <canvas> ohne Bibliothek.
 * Die Zeichenfläche liegt bei jeder Breite in der festen, bildschirmfüllenden Ebene .ki-hintergrund;
 * am Handy steht der Kern oben in der freien Zone über der Glaskarte.
 *
 * Teil 1: reine Rechenfunktionen (auch für die Tests unter Node).
 * Teil 2: Zeichnen im Browser. Fehlt etwas oder tritt ein Fehler auf, bleibt der CSS-Verlauf stehen.
 */
(function () {
  'use strict';

  /* ------------------------------------------------------------------ */
  /* Teil 1: Rechenfunktionen                                            */
  /* ------------------------------------------------------------------ */

  const BREITE_GROSS = 900;

  /* Drei Tiefenebenen: hinten klein, kühl und blass, vorn größer, heller */
  const EBENEN = [
    { tiefe: 0.38, anteil: 0.42, k: 2, farbe: [112, 128, 255], kante: 0.11, linie: 0.6, punkt: 0.9 },
    { tiefe: 0.68, anteil: 0.36, k: 3, farbe: [86, 206, 255], kante: 0.17, linie: 0.8, punkt: 1.3 },
    { tiefe: 1.0, anteil: 0.22, k: 3, farbe: [150, 236, 255], kante: 0.24, linie: 1.0, punkt: 1.8 }
  ];

  function begrenze(x, min, max) {
    return Math.min(max, Math.max(min, x));
  }

  /* Pixelverhältnis für scharfe Darstellung, gedeckelt auf 2 */
  function pixelVerhaeltnis(dpr) {
    const d = Number(dpr);
    if (!isFinite(d) || d < 1) return 1;
    return Math.min(d, 2);
  }

  function istSchmal(breite) {
    return breite < BREITE_GROSS;
  }

  /* Dauer des Einblendens in Millisekunden: hängt an der Uhr, nicht an der Zahl der Bilder */
  const EINBLENDZEIT = 800;

  /* Ziel-Bildrate: am Handy höchstens 30 Bilder/s */
  function bildrate(breite) {
    return istSchmal(breite) ? 30 : 60;
  }

  /* Knotenzahl nach Fläche; am Handy (ganzer Bildschirm, aber kleiner Prozessor) fest gedeckelt */
  function knotenZahl(breite, hoehe) {
    const b = Math.max(0, Number(breite) || 0);
    const h = Math.max(0, Number(hoehe) || 0);
    if (!b || !h) return 0;
    if (istSchmal(b)) return Math.round(begrenze((b * h) / 7000, 18, 46));
    return Math.round(begrenze((b * h) / 10000, 48, 110));
  }

  /* Höchstzahl gleichzeitig laufender Signale */
  function impulsGrenze(breite) {
    return istSchmal(breite) ? 10 : 26;
  }

  /*
   * Lage des Kerns. Ab 900 px im rechten Seitenrand neben der zentrierten Karte (max. 42rem),
   * damit er nicht verdeckt wird; am Handy rechts oben in der freien Zone über der Karte
   * (style.css: padding-top der .seite, mindestens 72 px).
   */
  function kernLage(breite, hoehe) {
    if (istSchmal(breite)) return { x: breite * 0.7, y: begrenze(hoehe * 0.085, 40, 76) };
    const kartenRand = breite / 2 + 336;
    return { x: Math.min(breite * 0.93, (kartenRand + breite) / 2), y: hoehe * 0.36 };
  }

  /* Kleiner, reproduzierbarer Zufallsgenerator (mulberry32) */
  function zufallsquelle(saat) {
    let a = (saat >>> 0) || 1;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /*
   * Baut das Netz für eine Fläche: Knoten je Ebene gleichmäßig gestreut (Best-Candidate),
   * Verbindungen zu den nächsten Nachbarn derselben Ebene, einige Brücken in die vordere Ebene
   * und der Kern mit Leitungen zu den nächsten Knoten. Gleiche Saat ergibt dasselbe Netz.
   */
  function baueNetz(breite, hoehe, saat) {
    const zufall = zufallsquelle(saat === undefined ? 20261128 : saat);
    const anzahl = knotenZahl(breite, hoehe);
    const schmal = istSchmal(breite);
    const knoten = [];
    const randX = breite * 0.06;
    const randY = hoehe * 0.08;

    EBENEN.forEach((ebene, nr) => {
      const n = Math.max(nr === 2 ? 3 : 4, Math.round(anzahl * ebene.anteil));
      const start = knoten.length;
      for (let i = 0; i < n; i++) {
        let best = null;
        let bestAbstand = -1;
        for (let v = 0; v < 8; v++) {
          const x = -randX + zufall() * (breite + 2 * randX);
          const y = -randY + zufall() * (hoehe + 2 * randY);
          let naechster = Infinity;
          for (let j = start; j < knoten.length; j++) {
            const dx = knoten[j].bx - x;
            const dy = knoten[j].by - y;
            naechster = Math.min(naechster, dx * dx + dy * dy);
          }
          if (naechster > bestAbstand) { bestAbstand = naechster; best = { x, y }; }
        }
        knoten.push({
          bx: best.x, by: best.y, x: best.x, y: best.y,
          ebene: nr, tiefe: ebene.tiefe,
          f1: 0.6 + zufall() * 0.9, f2: 0.5 + zufall() * 0.9,
          p1: zufall() * Math.PI * 2, p2: zufall() * Math.PI * 2,
          amp: (5 + 11 * ebene.tiefe) * (schmal ? 0.55 : 1),
          akzent: zufall() < (nr === 2 ? 0.16 : 0.08),
          funkeln: zufall() * Math.PI * 2,
          energie: 0
        });
      }
    });

    const kanten = [];
    const schluessel = new Set();
    function verbinde(a, b) {
      if (a === b) return;
      const k = a < b ? a + ':' + b : b + ':' + a;
      if (schluessel.has(k)) return;
      schluessel.add(k);
      kanten.push([Math.min(a, b), Math.max(a, b)]);
    }
    function abstand2(a, b) {
      const dx = knoten[a].bx - knoten[b].bx;
      const dy = knoten[a].by - knoten[b].by;
      return dx * dx + dy * dy;
    }
    function naechste(i, kandidaten, k) {
      return kandidaten
        .filter((j) => j !== i)
        .sort((p, q) => abstand2(i, p) - abstand2(i, q))
        .slice(0, k);
    }

    const jeEbene = EBENEN.map((_, nr) => knoten.map((kn, i) => (kn.ebene === nr ? i : -1)).filter((i) => i >= 0));
    jeEbene.forEach((liste, nr) => {
      liste.forEach((i) => naechste(i, liste, EBENEN[nr].k).forEach((j) => verbinde(i, j)));
    });
    /* Brücken von der mittleren in die vordere Ebene geben dem Netz Tiefe */
    jeEbene[1].forEach((i) => {
      if (zufall() < 0.3) naechste(i, jeEbene[2], 1).forEach((j) => verbinde(i, j));
    });

    const lage = kernLage(breite, hoehe);
    const kern = knoten.length;
    knoten.push({
      bx: lage.x, by: lage.y, x: lage.x, y: lage.y, ebene: 1, tiefe: 0.8,
      f1: 0.4, f2: 0.35, p1: 0, p2: 1.3, amp: schmal ? 3 : 6, akzent: false, funkeln: 0, energie: 0, kern: true
    });
    naechste(kern, jeEbene[1].concat(jeEbene[2]), schmal ? 5 : 7).forEach((j) => verbinde(kern, j));

    const nachbarn = knoten.map(() => []);
    kanten.forEach(([a, b]) => { nachbarn[a].push(b); nachbarn[b].push(a); });

    return { knoten, kanten, nachbarn, kern };
  }

  /* Deckkraft des Netzes beim Einblenden nach vergangener Zeit in ms (0 … 1, weich auslaufend) */
  function einblendung(ms) {
    const t = begrenze((Number(ms) || 0) / EINBLENDZEIT, 0, 1);
    return 1 - (1 - t) * (1 - t);
  }

  /*
   * Muss das Netz für eine neue Größe neu gebaut werden? Nur bei anderer Breite oder anderem
   * Pixelverhältnis, wenn die Fläche höher wird oder deutlich (unter 60 %) schrumpft.
   * Kleinere Höhenänderungen (Tastatur, Adressleiste) beschneiden nur die Zeichenfläche.
   */
  function neubauNoetig(alt, neu) {
    if (!neu || !neu.breite || !neu.hoehe) return false;
    if (!alt || !alt.breite || !alt.hoehe) return true;
    if (neu.breite !== alt.breite || neu.dpr !== alt.dpr) return true;
    return neu.hoehe > alt.hoehe || neu.hoehe < alt.hoehe * 0.6;
  }

  const rechnen = {
    EBENEN, BREITE_GROSS, EINBLENDZEIT,
    pixelVerhaeltnis, istSchmal, bildrate, knotenZahl, impulsGrenze, kernLage, zufallsquelle, baueNetz,
    einblendung, neubauNoetig
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = rechnen;
  }

  /* ------------------------------------------------------------------ */
  /* Teil 2: Zeichnen im Browser                                         */
  /* ------------------------------------------------------------------ */

  if (typeof document === 'undefined' || typeof window === 'undefined') return;

  const CYAN = [86, 216, 255];
  const MAGENTA = [255, 76, 206];
  const VIOLETT = [150, 120, 255];

  function rgba(f, a) {
    return 'rgba(' + f[0] + ',' + f[1] + ',' + f[2] + ',' + a.toFixed(3) + ')';
  }

  /* Vorgerenderter Lichtpunkt: deutlich billiger als shadowBlur */
  function leuchtpunkt(farbe) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const v = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    v.addColorStop(0, 'rgba(255,255,255,1)');
    v.addColorStop(0.12, rgba(farbe, 0.9));
    v.addColorStop(0.38, rgba(farbe, 0.28));
    v.addColorStop(1, rgba(farbe, 0));
    g.fillStyle = v;
    g.fillRect(0, 0, 64, 64);
    return c;
  }

  function starte() {
    const hintergrund = document.querySelector('.ki-hintergrund');
    if (!hintergrund) return;

    const leinwand = document.createElement('canvas');
    leinwand.className = 'ki-leinwand';
    leinwand.setAttribute('aria-hidden', 'true');
    const ctx = leinwand.getContext('2d', { alpha: false });
    if (!ctx || typeof window.requestAnimationFrame !== 'function') return;

    const gross = window.matchMedia('(min-width: ' + BREITE_GROSS + 'px)');
    const ruhigAbfrage = window.matchMedia('(prefers-reduced-motion: reduce)');
    const feinerZeiger = window.matchMedia('(hover: hover) and (pointer: fine)');

    const sprite = { cyan: leuchtpunkt(CYAN), magenta: leuchtpunkt(MAGENTA), violett: leuchtpunkt(VIOLETT), weiss: leuchtpunkt([235, 248, 255]) };

    let breite = 0;
    let hoehe = 0;
    let dpr = 1;
    let netz = null;
    let gebaut = null;
    let einblendStart = 0;
    let untergrund = null;
    let schleier = null;
    let raf = 0;
    let letzte = 0;
    let zeit = 0;
    let sichtbar = true;
    let ruhig = ruhigAbfrage.matches;
    let impulse = [];
    let wellen = [];
    let kernPuls = 0;
    let bisKern = 0.6;
    let bisFunke = 1.5;
    const zeiger = { x: 0, y: 0, gx: 0, gy: 0 };

    /* Statischer Untergrund: Verlauf, Lichtwolken, feiner Sternenstaub */
    function baueUntergrund() {
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(breite * dpr));
      c.height = Math.max(1, Math.round(hoehe * dpr));
      const g = c.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const lin = g.createLinearGradient(0, 0, breite * 0.35, hoehe);
      lin.addColorStop(0, '#05071a');
      lin.addColorStop(0.5, '#0a0d2e');
      lin.addColorStop(1, '#170a36');
      g.fillStyle = lin;
      g.fillRect(0, 0, breite, hoehe);
      const m = Math.max(breite, hoehe);
      const kern = kernLage(breite, hoehe);
      const hoch = istSchmal(breite);
      [
        [kern.x / breite, kern.y / hoehe, hoch ? 0.42 : 0.6, VIOLETT, hoch ? 0.3 : 0.26],
        [0.1, 0.9, 0.55, [0, 180, 255], 0.16],
        [0.95, 0.98, 0.4, MAGENTA, 0.13],
        [0.3, 0.12, 0.45, [60, 90, 255], 0.1]
      ].forEach(([x, y, r, f, a]) => {
        const rad = g.createRadialGradient(x * breite, y * hoehe, 0, x * breite, y * hoehe, r * m);
        rad.addColorStop(0, rgba(f, a));
        rad.addColorStop(1, rgba(f, 0));
        g.fillStyle = rad;
        g.fillRect(0, 0, breite, hoehe);
      });
      const z = zufallsquelle(7);
      const sterne = Math.round((breite * hoehe) / (istSchmal(breite) ? 900 : 2600));
      for (let i = 0; i < sterne; i++) {
        g.fillStyle = 'rgba(190,210,255,' + (0.08 + z() * 0.32).toFixed(3) + ')';
        const s = z() < 0.9 ? 0.8 : 1.4;
        g.fillRect(z() * breite, z() * hoehe, s, s);
      }
      return c;
    }

    /* Vignette obenauf: Ränder dunkel, damit das Bild ruhig wirkt */
    function baueSchleier() {
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(breite * dpr));
      c.height = Math.max(1, Math.round(hoehe * dpr));
      const g = c.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const r = g.createRadialGradient(breite / 2, hoehe / 2, Math.min(breite, hoehe) * 0.25, breite / 2, hoehe / 2, Math.hypot(breite, hoehe) * 0.62);
      r.addColorStop(0, 'rgba(3,4,14,0)');
      r.addColorStop(1, 'rgba(3,4,14,0.6)');
      g.fillStyle = r;
      g.fillRect(0, 0, breite, hoehe);
      return c;
    }

    function groesseSetzen(b, h) {
      const neu = { breite: Math.round(b), hoehe: Math.round(h), dpr: pixelVerhaeltnis(window.devicePixelRatio) };
      if (!neubauNoetig(gebaut, neu)) return;
      gebaut = neu;
      breite = neu.breite;
      hoehe = neu.hoehe;
      dpr = neu.dpr;
      einblendStart = 0;
      leinwand.style.height = hoehe + 'px';
      leinwand.width = Math.round(breite * dpr);
      leinwand.height = Math.round(hoehe * dpr);
      netz = baueNetz(breite, hoehe);
      untergrund = baueUntergrund();
      schleier = baueSchleier();
      impulse = [];
      wellen = [];
      if (ruhig) stillbild();
      else zeichne();
    }

    /* Signale */

    function sende(von, nach, sprung, farbe) {
      if (impulse.length >= impulsGrenze(breite)) return;
      const a = netz.knoten[von];
      const b = netz.knoten[nach];
      const laenge = Math.hypot(a.bx - b.bx, a.by - b.by);
      const tempo = (istSchmal(breite) ? 70 : 110) + 90 * Math.min(a.tiefe, b.tiefe);
      impulse.push({ von, nach, t: 0, dauer: Math.max(0.35, laenge / tempo), sprung, farbe });
    }

    function kernSendet() {
      const ziele = netz.nachbarn[netz.kern];
      if (!ziele.length) return;
      const zahl = Math.random() < 0.35 ? 2 : 1;
      for (let i = 0; i < zahl; i++) {
        const ziel = ziele[Math.floor(Math.random() * ziele.length)];
        sende(netz.kern, ziel, 0, Math.random() < 0.22 ? 'magenta' : 'cyan');
      }
      kernPuls = 1;
      wellen.push({ r: 8, a: 0.5 });
    }

    function weiterleiten(imp) {
      const ziel = netz.knoten[imp.nach];
      ziel.energie = 1;
      if (imp.sprung >= 5 || Math.random() > 0.78) return;
      const wege = netz.nachbarn[imp.nach].filter((j) => j !== imp.von && j !== netz.kern);
      if (!wege.length) return;
      const zahl = wege.length > 1 && Math.random() < 0.22 ? 2 : 1;
      for (let i = 0; i < zahl; i++) {
        const j = wege.splice(Math.floor(Math.random() * wege.length), 1)[0];
        sende(imp.nach, j, imp.sprung + 1, imp.farbe);
      }
    }

    /* Bewegung */

    function bewege(dt) {
      const schmal = istSchmal(breite);
      zeiger.gx += (zeiger.x - zeiger.gx) * Math.min(1, dt * 2.5);
      zeiger.gy += (zeiger.y - zeiger.gy) * Math.min(1, dt * 2.5);
      const s = schmal ? 0.5 : 1;
      const kamX = (Math.sin(zeit * 0.07) * 16 + zeiger.gx * 26) * s;
      const kamY = (Math.cos(zeit * 0.053) * 9 + zeiger.gy * 16) * s;
      const w = zeit * 0.11;
      netz.knoten.forEach((k) => {
        k.x = k.bx + Math.sin(w * k.f1 + k.p1) * k.amp + kamX * k.tiefe;
        k.y = k.by + Math.cos(w * k.f2 + k.p2) * k.amp * 0.8 + kamY * k.tiefe;
      });
    }

    function schreite(dt) {
      bewege(dt);
      bisKern -= dt;
      if (bisKern <= 0) {
        kernSendet();
        bisKern = 0.9 + Math.random() * 1.1;
      }
      bisFunke -= dt;
      if (bisFunke <= 0) {
        /* gelegentlich ein Signal irgendwo im Netz, damit auch die Tiefe lebt */
        const i = Math.floor(Math.random() * (netz.knoten.length - 1));
        const wege = netz.nachbarn[i];
        if (wege.length) sende(i, wege[Math.floor(Math.random() * wege.length)], 3, Math.random() < 0.3 ? 'magenta' : 'cyan');
        bisFunke = 0.7 + Math.random() * 1.4;
      }
      const fertig = [];
      impulse.forEach((imp) => {
        imp.t += dt / imp.dauer;
        if (imp.t >= 1) fertig.push(imp);
      });
      if (fertig.length) {
        impulse = impulse.filter((imp) => imp.t < 1);
        fertig.forEach(weiterleiten);
      }
      const abkling = Math.exp(-dt * 2.2);
      netz.knoten.forEach((k) => { k.energie *= abkling; });
      kernPuls *= Math.exp(-dt * 3);
      wellen.forEach((wl) => { wl.r += dt * (istSchmal(breite) ? 38 : 70); wl.a *= Math.exp(-dt * 1.1); });
      wellen = wellen.filter((wl) => wl.a > 0.02);
    }

    /* Zeichnen */

    function zeichneKern() {
      const k = netz.knoten[netz.kern];
      const schmal = istSchmal(breite);
      const skala = schmal ? 0.62 : 1;
      const atem = 0.5 + 0.5 * Math.sin(zeit * 1.25);
      ctx.globalCompositeOperation = 'lighter';
      let r = (130 + 30 * atem + 40 * kernPuls) * skala;
      ctx.globalAlpha = 0.28 + 0.1 * atem;
      ctx.drawImage(sprite.violett, k.x - r, k.y - r, 2 * r, 2 * r);
      r = (54 + 10 * atem + 26 * kernPuls) * skala;
      ctx.globalAlpha = 0.55 + 0.25 * kernPuls;
      ctx.drawImage(sprite.cyan, k.x - r, k.y - r, 2 * r, 2 * r);
      r = (16 + 4 * atem) * skala;
      ctx.globalAlpha = 0.9;
      ctx.drawImage(sprite.weiss, k.x - r, k.y - r, 2 * r, 2 * r);
      ctx.globalCompositeOperation = 'source-over';

      /* feine Ringe, langsam gegenläufig */
      ctx.lineWidth = 1;
      [[30, 0.22, 1.6, 0.11], [48, 0.16, 2.4, -0.07], [70, 0.1, 3.6, 0.045]].forEach(([rad, a, bogen, dreh], i) => {
        const rr = rad * skala;
        const start = zeit * dreh * 2 * Math.PI + i;
        ctx.strokeStyle = rgba(CYAN, a);
        ctx.beginPath();
        ctx.arc(k.x, k.y, rr, start, start + bogen);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(k.x, k.y, rr, start + Math.PI, start + Math.PI + bogen * 0.35);
        ctx.stroke();
      });
      ctx.setLineDash([2, 7]);
      ctx.strokeStyle = rgba(CYAN, 0.14);
      ctx.beginPath();
      ctx.arc(k.x, k.y, 92 * skala, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      /* Signalwellen beim Senden */
      wellen.forEach((wl) => {
        ctx.strokeStyle = rgba(CYAN, wl.a * 0.6);
        ctx.beginPath();
        ctx.arc(k.x, k.y, wl.r * skala + 12, 0, Math.PI * 2);
        ctx.stroke();
      });
    }

    function zeichneKanten() {
      const kn = netz.knoten;
      EBENEN.forEach((ebene, nr) => {
        ctx.strokeStyle = rgba(ebene.farbe, ebene.kante);
        ctx.lineWidth = ebene.linie;
        ctx.beginPath();
        netz.kanten.forEach(([a, b]) => {
          if (Math.min(kn[a].ebene, kn[b].ebene) !== nr) return;
          ctx.moveTo(kn[a].x, kn[a].y);
          ctx.lineTo(kn[b].x, kn[b].y);
        });
        ctx.stroke();
      });
      /* Leitungen des Kerns: hell am Kern, nach außen auslaufend */
      const k = kn[netz.kern];
      ctx.lineWidth = 1.1;
      netz.nachbarn[netz.kern].forEach((j) => {
        const v = ctx.createLinearGradient(k.x, k.y, kn[j].x, kn[j].y);
        v.addColorStop(0, rgba(CYAN, 0.5));
        v.addColorStop(1, rgba(CYAN, 0.08));
        ctx.strokeStyle = v;
        ctx.beginPath();
        ctx.moveTo(k.x, k.y);
        ctx.lineTo(kn[j].x, kn[j].y);
        ctx.stroke();
      });
    }

    function zeichneImpulse() {
      const kn = netz.knoten;
      ctx.lineCap = 'round';
      impulse.forEach((imp) => {
        const a = kn[imp.von];
        const b = kn[imp.nach];
        const t = Math.min(1, imp.t);
        const hx = a.x + (b.x - a.x) * t;
        const hy = a.y + (b.y - a.y) * t;
        const laenge = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const spur = Math.min(t, 64 / laenge);
        const sx = a.x + (b.x - a.x) * (t - spur);
        const sy = a.y + (b.y - a.y) * (t - spur);
        const f = imp.farbe === 'magenta' ? MAGENTA : CYAN;
        const tiefe = Math.min(a.tiefe, b.tiefe);
        /* die Leitung selbst glimmt, solange das Signal unterwegs ist */
        ctx.strokeStyle = rgba(f, (0.08 + 0.16 * tiefe) * Math.sin(Math.PI * t));
        ctx.lineWidth = 0.6 + 0.8 * tiefe;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        const verlauf = ctx.createLinearGradient(sx, sy, hx, hy);
        verlauf.addColorStop(0, rgba(f, 0));
        verlauf.addColorStop(1, rgba(f, 0.55 + 0.4 * tiefe));
        ctx.strokeStyle = verlauf;
        ctx.lineWidth = 0.8 + 1.4 * tiefe;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(hx, hy);
        ctx.stroke();
        const r = 7 + 9 * tiefe;
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.55 + 0.45 * tiefe;
        ctx.drawImage(imp.farbe === 'magenta' ? sprite.magenta : sprite.cyan, hx - r, hy - r, 2 * r, 2 * r);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      });
    }

    function zeichneKnoten() {
      ctx.globalCompositeOperation = 'lighter';
      netz.knoten.forEach((k) => {
        if (k.kern) return;
        const funkeln = 0.75 + 0.25 * Math.sin(zeit * 0.9 + k.funkeln);
        const r = (4 + 11 * k.tiefe * k.tiefe) * (1 + 1.4 * k.energie);
        ctx.globalAlpha = Math.min(1, (0.12 + 0.62 * k.tiefe) * funkeln + 0.7 * k.energie);
        ctx.drawImage(k.akzent ? sprite.magenta : (k.ebene === 0 ? sprite.violett : sprite.cyan), k.x - r, k.y - r, 2 * r, 2 * r);
      });
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      netz.knoten.forEach((k) => {
        if (k.kern) return;
        const ebene = EBENEN[k.ebene];
        ctx.fillStyle = rgba([225, 245, 255], Math.min(1, 0.35 + 0.55 * k.tiefe + 0.4 * k.energie));
        ctx.beginPath();
        ctx.arc(k.x, k.y, ebene.punkt * (1 + 0.5 * k.energie), 0, Math.PI * 2);
        ctx.fill();
      });
    }

    function zeichne() {
      if (!netz) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.drawImage(untergrund, 0, 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      zeichneKanten();
      zeichneKern();
      zeichneImpulse();
      zeichneKnoten();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      /* Einblenden nach der Uhr: der Untergrund deckt das Netz anfangs noch teilweise ab */
      const jetzt = window.performance && performance.now ? performance.now() : Date.now();
      if (!einblendStart) einblendStart = jetzt;
      const deckkraft = ruhig ? 1 : einblendung(jetzt - einblendStart);
      if (deckkraft < 1) {
        ctx.globalAlpha = 1 - deckkraft;
        ctx.drawImage(untergrund, 0, 0);
        ctx.globalAlpha = 1;
      }
      ctx.drawImage(schleier, 0, 0);
      if (!leinwand.classList.contains('bereit')) leinwand.classList.add('bereit');
    }

    /* Stehendes Bild bei reduzierter Bewegung: dasselbe Motiv mit eingefrorenen Signalen */
    function stillbild() {
      if (!netz) return;
      const z = zufallsquelle(42);
      zeit = 9;
      zeiger.x = zeiger.y = zeiger.gx = zeiger.gy = 0;
      bewege(0);
      impulse = [];
      netz.knoten.forEach((k) => { k.energie = z() < 0.12 ? 0.5 + z() * 0.5 : 0; });
      netz.nachbarn[netz.kern].forEach((j, i) => {
        if (i % 2 === 0) impulse.push({ von: netz.kern, nach: j, t: 0.35 + z() * 0.5, dauer: 1, sprung: 0, farbe: i % 4 === 2 ? 'magenta' : 'cyan' });
      });
      netz.kanten.forEach(([a, b]) => {
        if (impulse.length < impulsGrenze(breite) && z() < 0.06) impulse.push({ von: a, nach: b, t: 0.3 + z() * 0.6, dauer: 1, sprung: 3, farbe: z() < 0.3 ? 'magenta' : 'cyan' });
      });
      kernPuls = 0.5;
      wellen = [{ r: 34, a: 0.3 }];
      zeichne();
    }

    /* Ablauf: läuft nur, wenn die KI-Bühne aktiv, der Tab sichtbar und die Fläche im Bild ist */

    function soll() {
      return document.body.classList.contains('buehne-ki') && !document.hidden && sichtbar && breite > 0 && hoehe > 0;
    }

    function bild(jetzt) {
      raf = 0;
      if (!soll() || ruhig) return;
      raf = window.requestAnimationFrame(bild);
      const intervall = 1000 / bildrate(breite);
      if (letzte && jetzt - letzte < intervall - 2) return;
      /* Schritt nach der Uhr; nur lange Lücken (Tab im Hintergrund) werden gekappt */
      const dt = letzte ? Math.min((jetzt - letzte) / 1000, 0.2) : 0;
      letzte = jetzt;
      zeit += dt;
      schreite(dt);
      zeichne();
    }

    function pruefe() {
      if (ruhig) {
        if (raf) { window.cancelAnimationFrame(raf); raf = 0; }
        return;
      }
      if (soll()) {
        if (!raf) { letzte = 0; raf = window.requestAnimationFrame(bild); }
      } else if (raf) {
        window.cancelAnimationFrame(raf);
        raf = 0;
      }
    }

    function sicher(fn) {
      return function () {
        try {
          fn.apply(null, arguments);
        } catch (e) {
          /* Bei einem Fehler aufräumen: der CSS-Verlauf bleibt als ruhiger Hintergrund */
          if (raf) window.cancelAnimationFrame(raf);
          raf = 0;
          ruhig = true;
          if (leinwand.parentNode) leinwand.parentNode.removeChild(leinwand);
        }
      };
    }

    const beiGroesse = sicher((eintraege) => {
      const r = eintraege[eintraege.length - 1].contentRect;
      groesseSetzen(r.width, r.height);
      pruefe();
    });

    /* Die feste Ebene ist der Wirt; gemessen wird sie, nicht die Zeichenfläche */
    hintergrund.appendChild(leinwand);
    if (typeof window.ResizeObserver === 'function') {
      new window.ResizeObserver(beiGroesse).observe(hintergrund);
    } else {
      const r = hintergrund.getBoundingClientRect();
      sicher(groesseSetzen)(r.width, r.height);
    }
    if (typeof window.IntersectionObserver === 'function') {
      new window.IntersectionObserver(sicher((eintraege) => {
        sichtbar = eintraege[eintraege.length - 1].isIntersecting;
        pruefe();
      })).observe(leinwand);
    }
    new MutationObserver(sicher(pruefe)).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    document.addEventListener('visibilitychange', sicher(pruefe));

    const wechsel = (abfrage, fn) => {
      if (typeof abfrage.addEventListener === 'function') abfrage.addEventListener('change', sicher(fn));
      else if (typeof abfrage.addListener === 'function') abfrage.addListener(sicher(fn));
    };
    wechsel(ruhigAbfrage, () => {
      ruhig = ruhigAbfrage.matches;
      if (ruhig) stillbild();
      pruefe();
    });

    /* Leichte Parallaxe mit der Maus, nur am großen Bildschirm */
    window.addEventListener('pointermove', (ev) => {
      if (ruhig || !gross.matches || !feinerZeiger.matches) return;
      zeiger.x = (ev.clientX / window.innerWidth - 0.5) * 2;
      zeiger.y = (ev.clientY / window.innerHeight - 0.5) * 2;
    }, { passive: true });
  }

  function starteSicher() {
    try {
      starte();
    } catch (e) {
      /* ohne Animation weiter: der CSS-Verlauf bleibt */
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', starteSicher);
  else starteSicher();
})();
