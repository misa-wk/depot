/*
 * Kurse aktualisieren über den eigenen Kursdienst (Cloudflare Worker, siehe kursdienst\worker.js).
 *  - Je Wertpapier ein Yahoo-Kürzel (w.yahoo). Fehlt es, wird es vorgeschlagen (Ticker, Börsenkürzel, ISIN-Suche)
 *    und das erste, das einen Kurs liefert, gemerkt.
 *  - Neue Kurse kommen in kurse-neu.json (klein); der große Kursverlauf (kurse.json) wird nur ab und zu neu geschrieben.
 *  - Fremdwährungen werden mit dem aktuellen Devisenkurs in Euro umgerechnet.
 */
(function (global) {
  'use strict';
  const DIENST = () => (global.KURSDIENST || '').replace(/\/$/, '');
  const TAG = 86400000;
  const epoch = datum => Math.round(Date.parse(datum + 'T00:00:00Z') / TAG);

  // Edelmetalle: Feinunze in US-Dollar (Terminkontrakt), umgerechnet in Euro
  const METALLE = { XC0009655157: 'GC=F', XC0009653103: 'SI=F', XC0009665545: 'PL=F', XC0009665529: 'PA=F',
    IE00B4NCWG09: 'SSLN.L',     // iShares Physical Silver: Yahoo kennt keinen deutschen Handelsplatz
    IE00B4L5Y983: 'EUNL.DE' };  // iShares Core MSCI World (USD-Fonds, in Euro an Xetra)
  const BOERSEN = ['.DE', '.F', '.DU', '.BE', '.MU', '.SG', '.HM'];

  /** Kandidaten für das Yahoo-Kürzel, bestes zuerst */
  function kandidaten(w) {
    if (w.yahoo) return [w.yahoo];
    const r = [];
    if (METALLE[w.isin]) r.push(METALLE[w.isin]);
    const t = (w.ticker || '').trim().toUpperCase();
    if (t) {
      const m = t.match(/^(.+?)(\.[A-Z]{1,3})$/);
      if (m) {
        if (m[2] !== '.TG') r.push(t);             // Tradegate kennt Yahoo nicht
        BOERSEN.forEach(b => r.push(m[1] + b));
      } else r.push(t);
    }
    return [...new Set(r)];
  }

  async function holen(weg) {
    if (!DIENST()) throw new Error('Der Kursdienst ist noch nicht eingerichtet (Einstellungen → Kursdienst).');
    let r;
    const schluessel = global.KURSDIENST_SCHLUESSEL || '';
    try { r = await fetch(DIENST() + weg, { cache: 'no-store', headers: schluessel ? { 'X-Schluessel': schluessel } : {} }); }
    catch (e) { throw Object.assign(new Error('Kursdienst nicht erreichbar. Bitte Internetverbindung und Adresse prüfen (Einstellungen → Kursdienst).'), { name: 'NetzFehler' }); }
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) throw new Error('Kursdienst: Zugangsschlüssel fehlt oder ist falsch (Einstellungen → Kursdienst).');
    if (r.status === 403) throw new Error('Kursdienst: Diese Seite ist dort nicht freigegeben.');
    if (!r.ok) throw new Error('Kursdienst: ' + (j.fehler || r.status));
    return j;
  }
  const kurseHolen = async liste => liste.length ? (await holen('/kurse?s=' + encodeURIComponent(liste.join(',')))).kurse : [];

  /** Umrechnung in Euro: Faktor je Währung */
  async function devisen(waehrungen) {
    const f = { EUR: 1 };
    const noetig = [...new Set(waehrungen)].filter(w => w && w !== 'EUR' && !/^(GBp|GBX|ZAc|ILA)$/.test(w));
    const unter = { GBp: 'GBP', GBX: 'GBP', ZAc: 'ZAR', ILA: 'ILS' };
    waehrungen.forEach(w => { if (unter[w]) noetig.push(unter[w]); });
    const l = await kurseHolen([...new Set(noetig)].map(w => w + 'EUR=X'));
    l.forEach(x => { if (x.kurs) f[x.kuerzel.slice(0, 3)] = x.kurs; });
    for (const u in unter) if (f[unter[u]]) f[u] = f[unter[u]] / 100;
    return f;
  }

  /**
   * Kurse für alle Wertpapiere im Bestand holen und eintragen.
   * Ergebnis: { geholt, fehlen: [Namen], gelernt: true wenn neue Kürzel gemerkt wurden (depot.json speichern) }
   */
  async function aktualisieren(daten, wpIds) {
    const wps = daten.wertpapiere.filter(w => wpIds.includes(w.id));
    // 1. Runde: bestes Kürzel je Wertpapier; 2./3. Runde: weitere Kandidaten für die, die nichts geliefert haben
    const versuch = new Map(wps.map(w => [w.id, kandidaten(w)]));
    const treffer = new Map();
    let gelernt = false;
    for (let runde = 0; runde < 4; runde++) {
      const offen = wps.filter(w => !treffer.has(w.id) && versuch.get(w.id).length > runde);
      if (!offen.length) break;
      const liste = offen.map(w => versuch.get(w.id)[runde]);
      const erg = await kurseHolen(liste);
      offen.forEach((w, i) => { const x = erg.find(e => e.kuerzel === liste[i]); if (x && x.kurs != null && !x.fehler) treffer.set(w.id, x); });
    }
    // ohne Ticker: über die ISIN suchen (deutsche Börsenplätze bevorzugt)
    for (const w of wps.filter(w => !treffer.has(w.id) && w.isin && !w.yahoo)) {
      try {
        const t = (await holen('/suche?q=' + encodeURIComponent(w.isin))).treffer || [];
        const wahl = t.sort((a, b) => (/\.(DE|F)$/.test(b.kuerzel) ? 1 : 0) - (/\.(DE|F)$/.test(a.kuerzel) ? 1 : 0))[0];
        if (wahl) { const x = (await kurseHolen([wahl.kuerzel]))[0]; if (x && x.kurs != null) treffer.set(w.id, x); }
      } catch (e) { /* weiter */ }
    }
    const f = await devisen([...treffer.values()].map(x => x.waehrung));
    const neu = daten.kurseNeu && daten.kurseNeu.punkte ? daten.kurseNeu : { punkte: {}, aktuell: {} };
    neu.aktuell = neu.aktuell || {};
    for (const w of wps) {
      const x = treffer.get(w.id);
      if (!x) continue;
      if (w.yahoo !== x.kuerzel) { w.yahoo = x.kuerzel; gelernt = true; }
      const faktor = f[x.waehrung] ?? null;
      if (faktor == null) continue;
      const k = daten.kurse[w.id] || (daten.kurse[w.id] = { d: [], c: [] });
      const p = neu.punkte[w.id] || (neu.punkte[w.id] = { d: [], c: [] });
      const setzen = (tag, wert) => { const e = epoch(tag); global.Ablage.punktSetzen(k, e, wert); global.Ablage.punktSetzen(p, e, wert); };
      (x.d || []).forEach((tag, i) => setzen(tag, x.k[i] * faktor));
      if (x.tag) setzen(x.tag, x.kurs * faktor);
      neu.aktuell[w.id] = { kurs: x.kurs * faktor, vortag: x.vortag != null ? x.vortag * faktor : null, zeit: x.zeit, kuerzel: x.kuerzel, waehrung: x.waehrung };
    }
    neu.stand = new Date().toISOString();
    daten.kurseNeu = neu;
    const fehlen = wps.filter(w => !treffer.has(w.id)).map(w => w.name);
    const punkte = Object.values(neu.punkte).reduce((s, p) => s + p.d.length, 0);
    return { geholt: treffer.size, fehlen, gelernt, punkte };
  }

  /** Einzelnes Kürzel prüfen (Einstellungen) */
  async function pruefen(kuerzel) { return (await kurseHolen([kuerzel]))[0]; }
  async function suchen(q) { return (await holen('/suche?q=' + encodeURIComponent(q))).treffer || []; }

  /**
   * Tagesverlauf (5-Minuten-Kurse) für Wertpapiere, in Euro: { wpId: { z: [ms], k: [€] } }.
   *  Umrechnung über das Verhältnis zum zuletzt gespeicherten Euro-Kurs (kurseNeu.aktuell). Ältere Kursdienste ohne /tag → Fehler.
   */
  async function tagesverlauf(daten, wpIds) {
    const a = (daten.kurseNeu && daten.kurseNeu.aktuell) || {};
    const ws = wpIds.filter(id => a[id] && a[id].kuerzel);
    if (!ws.length) return {};
    const j = await holen('/tag?s=' + encodeURIComponent([...new Set(ws.map(id => a[id].kuerzel))].join(',')));
    if (!j.kurse) throw new Error('Kursdienst ohne Tagesverlauf');
    const r = {};
    for (const id of ws) {
      const x = j.kurse.find(e => e.kuerzel === a[id].kuerzel);
      if (!x || x.fehler || !x.k || !x.k.length) continue;
      const f = a[id].kurs / x.k[x.k.length - 1];   // Euro je Einheit der Börsenwährung (inkl. Pence usw.)
      r[id] = { z: x.z, k: x.k.map(v => v * f), vortag: x.vortag != null ? x.vortag * f : null };
    }
    return r;
  }

  /** Langer Tagesverlauf in Börsenwährung (für die Elliott-Analyse): { kuerzel, waehrung, d: ['JJJJ-MM-TT'], k: [Kurs] } */
  async function verlauf(kuerzel, von = '1970-01-01') {
    const [j, l] = await Promise.all([holen('/verlauf?s=' + encodeURIComponent(kuerzel) + '&von=' + von), kurseHolen([kuerzel]).catch(() => [])]);
    if (!j.d || !j.d.length) throw new Error(`Für „${kuerzel}“ liefert der Kursdienst keinen Verlauf.`);
    // Yahoo trägt den letzten Handelstag (vor allem in Europa) verspätet ein: mit dem aktuellen Kurs ergänzen
    const q = l[0], n = j.d.length - 1;
    if (q && q.kurs != null && q.tag && q.waehrung === j.waehrung && q.tag >= j.d[n]) {
      if (q.tag > j.d[n]) { j.d.push(q.tag); j.k.push(q.kurs); if (j.h) j.h.push(q.kurs); if (j.l) j.l.push(q.kurs); }
      else { j.k[n] = q.kurs; if (j.h) j.h[n] = Math.max(j.h[n], q.kurs); if (j.l) j.l[n] = Math.min(j.l[n], q.kurs); }
    }
    return j;
  }

  /** Unternehmenskennzahlen zu einem Kürzel (Rohdaten; aufbereitet in fundamental.js) */
  async function kennzahlen(kuerzel) {
    const j = await holen('/kennzahlen?s=' + encodeURIComponent(kuerzel));
    if (!j.daten) throw Object.assign(new Error('Dein Kursdienst kennt noch keine Kennzahlen. Bitte den Programmcode in Cloudflare neu einspielen (Einstellungen → Kursdienst).'), { name: 'KursdienstAlt' });
    return j.daten;
  }

  /** Geprüfte ISINs zu Kürzeln [{ kuerzel, name }]: { Kürzel: { isin, wkn } }; undefined, wenn der Kursdienst das noch nicht kann */
  async function isins(liste) {
    const erg = {};
    for (let i = 0; i < liste.length; i += 12) {
      const l = liste.slice(i, i + 12);
      const t = (await holen('/isin?s=' + encodeURIComponent(l.map(x => x.kuerzel).join(',')) + '&name=' + encodeURIComponent(l.map(x => (x.name || '').replace(/\|/g, ' ')).join('|')))).treffer;
      if (!t) return undefined;
      Object.assign(erg, t);
    }
    return erg;
  }
  global.Kurse = { eingerichtet: () => !!DIENST(), aktualisieren, kandidaten, pruefen, suchen, tagesverlauf, verlauf, kennzahlen, isins, kurse: kurseHolen, devisen };
})(window);
