/*
 * Rechnen: Bestände nach Kaufposten (FIFO), Bewertung mit Kursen, absolute Rendite für Zeiträume.
 *  Ein „Posten“ ist ein einzelner Kauf bzw. eine Einlieferung. Verkäufe nehmen immer die ältesten Posten zuerst (FIFO, wie das Finanzamt).
 *  Dividenden werden auf die Posten verteilt, die am Zahltag im Bestand waren (nach Stückzahl).
 */
(function (global) {
  'use strict';
  const TAG = 86400000;
  const epoch = datum => Math.round(Date.parse(datum + 'T00:00:00Z') / TAG);
  const datumAus = e => new Date(e * TAG).toISOString().slice(0, 10);
  const plusTage = (datum, n) => datumAus(epoch(datum) + n);
  const EPS = 1e-9;

  /** Kurs am Datum (letzter bekannter Kurs bis einschließlich Datum); null wenn keiner */
  function kursAm(daten, wp, datum) {
    const k = daten.kurse[wp];
    if (!k || !k.d.length) return null;
    const e = epoch(datum);
    let lo = 0, hi = k.d.length - 1;
    if (k.d[0] > e) return null;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (k.d[m] <= e) lo = m; else hi = m - 1; }
    return { kurs: k.c[lo], datum: datumAus(k.d[lo]) };
  }
  const letzterKursTag = (daten, wp) => { const k = daten.kurse[wp]; return k && k.d.length ? datumAus(k.d[k.d.length - 1]) : null; };

  /**
   * Bestand bis einschließlich „bis“ durchrechnen.
   * Ergebnis: { lose: offene Posten, verkauft: abgeschlossene Teile, ertraege: [{datum, wp, depot, posten, betrag}] }
   */
  function durchrechnen(daten, bis) {
    const offen = new Map();                         // depot|wp → Posten (älteste zuerst)
    const verkauft = [], ertraege = [];
    const liste = (d, w) => { const k = d + '|' + w; if (!offen.has(k)) offen.set(k, []); return offen.get(k); };
    const alleVon = w => { const r = []; for (const [k, l] of offen) if (k.endsWith('|' + w)) r.push(...l); return r; };
    const stueckIn = (d, w) => liste(d, w).reduce((s, p) => s + p.stueck, 0);

    function abgeben(d, w, stueck) {                  // FIFO; liefert die entnommenen Teile
      const l = liste(d, w), teile = [];
      let rest = stueck;
      while (rest > EPS && l.length) {
        const p = l[0], n = Math.min(p.stueck, rest), anteil = n / p.stueck;
        const teil = { ...p, stueck: n, kosten: p.kosten * anteil, dividenden: p.dividenden * anteil, abgaben: p.abgaben * anteil, gebuehren: (p.gebuehren || 0) * anteil };
        p.kosten -= teil.kosten; p.dividenden -= teil.dividenden; p.abgaben -= teil.abgaben; p.gebuehren = (p.gebuehren || 0) - teil.gebuehren; p.stueck -= n; rest -= n;
        if (p.stueck <= EPS) l.shift();
        teile.push(teil);
      }
      return { teile, fehlt: rest > 1e-6 ? rest : 0 };
    }

    for (const b of daten.buchungen) {
      if (b.datum > bis) break;
      switch (b.art) {
        case 'kauf': case 'einlieferung':
          if (!b.wp || !b.depot || !b.stueck) break;
          liste(b.depot, b.wp).push({ id: b.id, wp: b.wp, depot: b.depot, datum: b.datum, stueckKauf: b.stueck, stueck: b.stueck,
            kostenKauf: b.betrag, kosten: b.betrag, gebuehren: b.gebuehren, art: b.art, quelle: b.quelle || '', dividenden: 0, abgaben: 0 });
          break;
        case 'verkauf': case 'auslieferung': {
          if (!b.wp || !b.depot || !b.stueck) break;
          const { teile } = abgeben(b.depot, b.wp, b.stueck);
          const summe = teile.reduce((s, t) => s + t.stueck, 0) || 1;
          for (const t of teile) verkauft.push({ ...t, verkaufDatum: b.datum, erloes: b.betrag * t.stueck / summe, verkaufArt: b.art, verkaufId: b.id });
          break;
        }
        case 'umbuchung': {
          if (!b.wp || !b.stueck) break;
          let von = b.depot, nach = b.gegendepot;
          if (stueckIn(von, b.wp) + 1e-6 < b.stueck && stueckIn(nach, b.wp) + 1e-6 >= b.stueck) [von, nach] = [nach, von];
          const { teile } = abgeben(von, b.wp, b.stueck);
          const ziel = liste(nach, b.wp);
          for (const t of teile) ziel.push({ ...t, depot: nach, umgebucht: b.datum });
          ziel.sort((x, y) => x.datum.localeCompare(y.datum));
          break;
        }
        case 'dividende': case 'steuer': case 'steuererstattung': case 'gebuehr': case 'gebuehrenerstattung': {
          if (!b.wp) break;
          const vz = b.art === 'dividende' || b.art.endsWith('erstattung') ? 1 : -1;
          // Ertrag nur auf die Käufe im genannten Depot verteilen (PDF-Import), sonst auf alle
          const alle = alleVon(b.wp), imDepot = b.depot ? alle.filter(p => p.depot === b.depot) : [];
          const lose = imDepot.length ? imDepot : alle, gesamt = lose.reduce((s, p) => s + p.stueck, 0);
          if (gesamt <= EPS) { ertraege.push({ datum: b.datum, wp: b.wp, depot: null, betrag: vz * b.betrag, art: b.art }); break; }
          for (const p of lose) {
            const anteil = vz * b.betrag * p.stueck / gesamt;
            // Dividenden getrennt von Steuern/Gebühren je Wertpapier (z. B. Steuer auf die Vorabpauschale)
            if (b.art === 'dividende') p.dividenden += anteil; else p.abgaben += anteil;
            ertraege.push({ datum: b.datum, wp: b.wp, depot: p.depot, posten: p.id, betrag: anteil, art: b.art });
          }
          break;
        }
      }
    }
    const lose = [];
    for (const l of offen.values()) lose.push(...l.filter(p => p.stueck > EPS));
    lose.sort((a, b) => a.datum.localeCompare(b.datum));
    return { lose, verkauft, ertraege };
  }

  /** Posten mit Kurs bewerten */
  function bewerten(daten, lose, datum) {
    return lose.map(p => {
      const k = kursAm(daten, p.wp, datum);
      const kurs = k ? k.kurs : (p.kostenKauf / p.stueckKauf);
      const wert = p.stueck * kurs;
      const jahre = Math.max((epoch(datum) - epoch(p.datum)) / 365.25, 0);
      const abgaben = p.abgaben || 0, gewinn = wert - p.kosten, gesamt = gewinn + p.dividenden + abgaben;
      return { ...p, abgaben, kurs, kursDatum: k ? k.datum : null, ohneKurs: !k, wert, gewinn, gesamt,
        prozent: p.kosten ? gewinn / p.kosten : 0, gesamtProzent: p.kosten ? gesamt / p.kosten : 0,
        proJahr: p.kosten > 0 && jahre >= 1 && wert + p.dividenden + abgaben > 0 ? Math.pow((wert + p.dividenden + abgaben) / p.kosten, 1 / jahre) - 1 : null,
        jahre, altbestand: p.datum < '2009-01-01', einstand: p.kosten / p.stueck, gebuehren: p.gebuehren || 0, kaufkurs: (p.kosten - (p.gebuehren || 0)) / p.stueck };
    });
  }

  /** Posten je Wertpapier zusammenfassen */
  function bestaende(bewertet) {
    const m = new Map();
    for (const p of bewertet) {
      const k = p.wp;
      if (!m.has(k)) m.set(k, { wp: p.wp, depots: new Set(), stueck: 0, kosten: 0, wert: 0, dividenden: 0, abgaben: 0, gebuehren: 0, posten: 0, kurs: p.kurs, kursDatum: p.kursDatum, ohneKurs: p.ohneKurs, altbestand: 0 });
      const z = m.get(k);
      z.depots.add(p.depot); z.stueck += p.stueck; z.kosten += p.kosten; z.wert += p.wert; z.dividenden += p.dividenden; z.abgaben += p.abgaben || 0; z.gebuehren += p.gebuehren || 0; z.posten++;
      if (p.altbestand) z.altbestand += p.stueck;
    }
    return [...m.values()].map(z => ({ ...z, gewinn: z.wert - z.kosten, prozent: z.kosten ? (z.wert - z.kosten) / z.kosten : 0, einstand: z.kosten / z.stueck, kaufkurs: (z.kosten - z.gebuehren) / z.stueck }))
      .sort((a, b) => b.wert - a.wert);
  }

  /**
   * Absolute Rendite im Zeitraum (von, bis], wahlweise nur für bestimmte Depots.
   *  Gewinn = Wert am Ende − Wert am Anfang − Käufe/Einlieferungen + Verkäufe/Auslieferungen + Dividenden − Steuern/Gebühren je Wertpapier
   *  Prozent = Gewinn ÷ (Wert am Anfang + Käufe im Zeitraum)
   */
  function zeitraum(daten, von, bis, depots) {
    const passt = d => !depots || depots.includes(d);
    const vorher = plusTage(von, -1);
    const a = bewerten(daten, durchrechnen(daten, vorher).lose.filter(p => passt(p.depot)), vorher);
    const eR = durchrechnen(daten, bis);
    const e = bewerten(daten, eR.lose.filter(p => passt(p.depot)), bis);
    const wertVon = a.reduce((s, p) => s + p.wert, 0), wertBis = e.reduce((s, p) => s + p.wert, 0);
    let zufluss = 0, abfluss = 0;
    for (const b of daten.buchungen) {
      if (b.datum < von || b.datum > bis || !b.wp) continue;
      if ((b.art === 'kauf' || b.art === 'einlieferung') && passt(b.depot)) zufluss += b.betrag;
      if ((b.art === 'verkauf' || b.art === 'auslieferung') && passt(b.depot)) abfluss += b.betrag;
      if (b.art === 'umbuchung' && depots) {
        const k = kursAm(daten, b.wp, b.datum), w = b.stueck * (k ? k.kurs : b.betrag / b.stueck);
        if (passt(b.gegendepot) && !passt(b.depot)) zufluss += w;
        if (passt(b.depot) && !passt(b.gegendepot)) abfluss += w;
      }
    }
    let dividenden = 0, steuern = 0;
    for (const x of eR.ertraege) {
      if (x.datum < von || x.datum > bis || (x.depot && !passt(x.depot)) || (!x.depot && depots)) continue;
      if (x.art === 'dividende') dividenden += x.betrag; else steuern += x.betrag;
    }
    const kursGewinn = wertBis - wertVon - zufluss + abfluss;
    const gewinn = kursGewinn + dividenden + steuern;
    const basis = wertVon + zufluss;
    return { von, bis, wertVon, wertBis, zufluss, abfluss, dividenden, steuern, kursGewinn, gewinn, prozent: basis > 0 ? gewinn / basis : null, posten: e };
  }

  /** Depotwert über die Zeit (für das Diagramm): Wert und eingesetztes Kapital je Stichtag */
  function verlauf(daten, von, bis, depots, punkte = 120) {
    const passt = d => !depots || depots.includes(d);
    const e0 = epoch(von), e1 = epoch(bis), schritt = Math.max(1, Math.floor((e1 - e0) / punkte));
    const tage = []; for (let e = e0; e < e1; e += schritt) tage.push(datumAus(e)); tage.push(bis);
    return tage.map(t => {
      const l = bewerten(daten, durchrechnen(daten, t).lose.filter(p => passt(p.depot)), t);
      return { datum: t, wert: l.reduce((s, p) => s + p.wert, 0), kosten: l.reduce((s, p) => s + p.kosten, 0) };
    });
  }

  /** Interner Zinsfuß (XIRR) – flüsse: [{t: Tag (epoch), a: Betrag; Einzahlung ins Depot negativ, Rückfluss positiv}] → Rendite p. a. oder null */
  function xirr(fl) {
    if (!fl.some(f => f.a > EPS) || !fl.some(f => f.a < -EPS)) return null;
    const t0 = fl[0].t, f = r => fl.reduce((s, x) => s + x.a / Math.pow(1 + r, (x.t - t0) / 365), 0);
    let lo = -0.999, hi = 1, flo = f(lo), fhi = f(hi);
    while (flo * fhi > 0 && hi < 1e6) { hi *= 4; fhi = f(hi); }
    if (!(flo * fhi <= 0)) return null;
    for (let i = 0; i < 200; i++) {
      const m = (lo + hi) / 2, fm = f(m);
      if (Math.abs(fm) < 1e-8 || hi - lo < 1e-10) return m;
      if (flo * fm < 0) { hi = m; fhi = fm; } else { lo = m; flo = fm; }
    }
    return (lo + hi) / 2;
  }

  /**
   * Rendite-Kennzahlen im Zeitraum [von, bis] (wie Portfolio Performance), für ein Wertpapier (id), mehrere (Set) oder alle (null):
   *  IZF   = interner Zinsfuß p. a. (geldgewichtet: berücksichtigt, wann wie viel Geld investiert war)
   *  TTWROR = zeitgewichtete Rendite (Käufe/Verkäufe verfälschen sie nicht), dazu p. a.
   *  Flüsse: Käufe/Einlieferungen = Geld hinein, Verkäufe/Auslieferungen/Dividenden = Geld heraus; Anfangs-/Endwert zu Tageskursen.
   */
  function kennzahlen(daten, von, bis, depots, nurWp, opt = {}) {
    // vorSteuern (Standard, wie Portfolio Performance): Steuern zählen nicht als Verlust – Käufe ohne, Verkäufe/Dividenden mit der einbehaltenen Steuer,
    // reine Steuerbuchungen (z. B. Vorabpauschale) bleiben weg. Gebühren zählen immer mit.
    const vor = opt.vorSteuern !== false, st = b => vor ? (b.steuern || 0) : 0;
    const passt = d => !depots || (d && depots.includes(d));
    const relevant = w => w && (!nurWp || (typeof nurWp === 'string' ? w === nurWp : nurWp.has(w)));
    const bestand = new Map(), preis = new Map();
    const kurs = (w, t) => { const k = kursAm(daten, w, t); return k ? k.kurs : (preis.get(w) || 0); };
    const wert = t => { let s = 0; for (const [w, n] of bestand) if (Math.abs(n) > EPS) s += n * kurs(w, t); return s; };
    const plus = (w, n) => bestand.set(w, (bestand.get(w) || 0) + n);
    // wendet eine Buchung an; liefert { zu, ab } (Geld ins Depot hinein / heraus)
    function anwenden(b) {
      const r = { zu: 0, ab: 0 };
      switch (b.art) {
        case 'kauf': case 'einlieferung':
          if (!passt(b.depot) || !b.stueck) break;
          plus(b.wp, b.stueck); if (b.betrag > 0) preis.set(b.wp, b.betrag / b.stueck); r.zu = b.betrag - st(b); break;
        case 'verkauf': case 'auslieferung':
          if (!passt(b.depot) || !b.stueck) break;
          plus(b.wp, -b.stueck); r.ab = b.betrag + st(b); break;
        case 'umbuchung': {
          if (!depots || !b.stueck) break;
          const rein = passt(b.gegendepot), raus = passt(b.depot);
          if (rein === raus) break;
          const v = b.stueck * kurs(b.wp, b.datum);
          if (rein) { plus(b.wp, b.stueck); r.zu = v; } else { plus(b.wp, -b.stueck); r.ab = v; }
          break;
        }
        case 'dividende': case 'steuer': case 'steuererstattung': case 'gebuehr': case 'gebuehrenerstattung': {
          if (b.depot ? !passt(b.depot) : (depots && !((bestand.get(b.wp) || 0) > EPS))) break;
          if (vor && (b.art === 'steuer' || b.art === 'steuererstattung')) break;
          r.ab = (b.art === 'dividende' || b.art.endsWith('erstattung') ? 1 : -1) * b.betrag + (b.art === 'dividende' ? st(b) : 0); break;
        }
      }
      return r;
    }
    const liste = daten.buchungen.filter(b => relevant(b.wp));
    let i = 0;
    for (; i < liste.length && liste[i].datum < von; i++) anwenden(liste[i]);
    const vorher = plusTage(von, -1), wertVon = wert(vorher);
    const fl = [{ t: epoch(vorher), a: -wertVon }];
    let faktor = 1, vorWert = wertVon, zuS = 0, abS = 0;
    // opt.punkte: aufsteigende Tage → Verlauf der zeitgewichteten Rendite (für das Performance-Diagramm)
    const pkt = opt.punkte || [], reihe = []; let j = 0;
    const bisVor = grenze => { while (j < pkt.length && pkt[j] < grenze) { const d = pkt[j++]; if (d < von) continue; const w = wert(d); reihe.push({ datum: d, wert: vorWert > EPS ? faktor * w / vorWert - 1 : faktor - 1, depot: w, zu: zuS, ab: abS }); } };
    while (i < liste.length && liste[i].datum <= bis) {
      const tag = liste[i].datum;
      bisVor(tag);
      // Wertänderung bis zum Vortag (Bestand unverändert), dann der Tag selbst mit seinen Flüssen – wie die tägliche Rechnung in PP
      const vortag = wert(plusTage(tag, -1));
      if (vorWert > EPS) faktor *= vortag / vorWert;
      let zu = 0, ab = 0;
      for (; i < liste.length && liste[i].datum === tag; i++) { const r = anwenden(liste[i]); zu += r.zu; ab += r.ab; }
      const mve = wert(tag), nenner = vortag + zu;
      if (nenner > EPS) faktor *= (mve + ab) / nenner;
      vorWert = mve; zuS += zu; abS += ab;
      fl.push({ t: epoch(tag), a: ab - zu });
    }
    bisVor(plusTage(bis, 1));
    const wertBis = wert(bis);
    if (vorWert > EPS) faktor *= wertBis / vorWert;
    fl.push({ t: epoch(bis), a: wertBis });
    const tage = Math.max(1, epoch(bis) - epoch(vorher));
    const aktiv = wertVon > EPS || zuS > EPS;
    const ttwror = aktiv ? faktor - 1 : null;
    return { wertVon, wertBis, zu: zuS, ab: abS, gewinn: wertBis - wertVon - zuS + abS, ttwror,
      ttwrorPa: ttwror == null || faktor <= 0 ? null : Math.pow(faktor, 365 / tage) - 1, izf: aktiv ? xirr(fl.filter(f => Math.abs(f.a) > EPS || f === fl[0])) : null, tage, reihe };
  }

  /** Gleitender Durchschnitt über n Kurstage für ein Wertpapier → Funktion(index) */
  function gleitend(daten, wp, n) {
    const k = daten.kurse[wp]; if (!k) return () => null;
    const s = [0]; for (let i = 0; i < k.c.length; i++) s.push(s[i] + k.c[i]);
    return i => i >= n - 1 ? (s[i + 1] - s[i + 1 - n]) / n : null;
  }

  /** Letzter Tag mit Kursen über alle gehaltenen Wertpapiere */
  function stichtag(daten) {
    const heute = new Date().toISOString().slice(0, 10);
    const letzte = daten.buchungen.length ? daten.buchungen[daten.buchungen.length - 1].datum : heute;
    let t = letzte;
    for (const p of durchrechnen(daten, heute).lose) { const k = letzterKursTag(daten, p.wp); if (k && k > t) t = k; }
    return t > heute ? heute : t;
  }

  global.Rechnen = { kursAm, durchrechnen, bewerten, bestaende, zeitraum, verlauf, stichtag, plusTage, epoch, datumAus, kennzahlen, xirr, gleitend };
})(window);
