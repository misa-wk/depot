/*
 * PDF-Import: Abrechnungen der Banken lesen (nur auf diesem Gerät, nichts wird hochgeladen).
 *  Text über pdf.js (Mozilla), wird erst beim ersten Import aus dem Paketverzeichnis npm (jsdelivr) geladen.
 *  Erkannt werden:
 *   Consorsbank   – Orderabrechnung Kauf/Verkauf (auch Sparplan), Dividenden-/Ertragsgutschrift
 *   Trade Republic – Wertpapierabrechnung Kauf/Verkauf/Sparplan/Saveback, Dividende
 *   Smartbroker+ (Baader Bank) – Wertpapierabrechnung Kauf/Verkauf, Dividenden-/Ertragsabrechnung, Krypto-Abrechnung
 *   finvesto (FNZ Bank) – Umsatzabrechnung (Käufe/Verkäufe, auch mehrere je Auszug)
 *  Ergebnis je Datei: { datei, bank, posten: [ { art, datum, zeit, isin, wkn, krypto, name, stueck, betrag, gebuehren, steuern, referenz, devise } ], fehler }
 *  Beträge wie in Portfolio Performance: Kauf = Kurswert + Gebühren, Verkauf = Gutschrift nach Gebühren und Steuern, Dividende = netto.
 */
(function (global) {
  'use strict';
  const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/';
  let pdfjs = null;
  async function bibliothek() {
    if (!pdfjs) {
      try { pdfjs = await import(PDFJS + 'pdf.min.mjs'); }
      catch (e) { throw new Error('Das PDF-Leseprogramm konnte nicht geladen werden. Bitte Internetverbindung prüfen.'); }
      pdfjs.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.mjs';
    }
    return pdfjs;
  }

  /** Text des PDFs, nach Zeilen geordnet (gleiche Höhe = eine Zeile, links nach rechts) */
  async function text(bytes) {
    const lib = await bibliothek();
    const doc = await lib.getDocument({ data: bytes }).promise;
    const seiten = [];
    for (let s = 1; s <= doc.numPages; s++) {
      const tc = await (await doc.getPage(s)).getTextContent();
      const zeilen = [];
      for (const it of tc.items) {
        if (!it.str || !it.str.trim()) continue;
        const y = it.transform[5];
        let z = zeilen.find(z => Math.abs(z.y - y) <= 2);
        if (!z) zeilen.push(z = { y, t: [] });
        z.t.push([it.transform[4], it.str]);
      }
      zeilen.sort((a, b) => b.y - a.y);
      seiten.push(zeilen.map(z => z.t.sort((a, b) => a[0] - b[0]).map(x => x[1]).join(' ').replace(/\s+/g, ' ').trim()).join('\n'));
    }
    return seiten.join('\n');
  }

  // ---------- Hilfen ----------
  const de = s => s == null ? null : +String(s).replace(/\s/g, '').replace(/\./g, '').replace(',', '.');   // 1.234,56
  const en = s => s == null ? null : +String(s).replace(/\s/g, '').replace(/,/g, '');                       // 1,234.56
  const iso = d => d && d.split('.').reverse().join('-');
  const rund = n => Math.round(n * 100) / 100;
  const STEUER = /kapitalertrag|solidarit|kirchensteuer|quellensteuer/i;
  const ISIN = /\b([A-Z]{2}[A-Z0-9]{9}\d)\b/;
  /** Betrag am Zeilenende: „8,01 EUR“, „EUR 14,54“, „EUR 302,50 -“, „-1,00 EUR“ */
  function betragAmEnde(z) {
    const m = z.match(/(?:(-?[\d.]+,\d{2}) EUR|EUR (-?[\d.]+,\d{2}))\s*-?$/);
    return m ? Math.abs(de(m[1] || m[2])) : null;
  }
  /** Gebühren und Steuern aus den Zeilen zwischen zwei Markierungen */
  function abzuege(zeilen, von, bis) {
    let gebuehren = 0, steuern = 0, an = false;
    for (const z of zeilen) {
      if (!an) { if (von.test(z)) an = true; continue; }
      if (bis.test(z)) break;
      const b = betragAmEnde(z);
      if (b == null || /^(zwischensumme|gesamt|summe|kurswert)/i.test(z)) continue;
      if (/anrechenbar|bemessungsgrundlage|erstattung|verrechnet|topf/i.test(z)) continue;
      if (STEUER.test(z)) steuern += b; else gebuehren += b;
    }
    return { gebuehren: rund(gebuehren), steuern: rund(steuern) };
  }
  const zeileNach = (zeilen, re, abstand = 1) => { const i = zeilen.findIndex(z => re.test(z)); return i >= 0 ? zeilen[i + abstand] || '' : ''; };
  const finde = (t, re, n = 1) => { const m = t.match(re); return m ? m[n] : null; };

  // ---------- Consorsbank ----------
  function consors(t, zeilen) {
    const posten = [];
    const order = t.match(/\b(KAUF|VERKAUF) AM (\d\d\.\d\d\.\d{4}) UM (\d\d:\d\d)/);
    if (/ORDERABRECHNUNG/.test(t) && order) {
      const kopf = zeileNach(zeilen, /^Bezeichnung WKN ISIN/);
      const m = kopf.match(/^(.+) (\S{6}) ([A-Z]{2}[A-Z0-9]{9}\d)$/) || [];
      const stueck = de(finde(t, /\nST ([\d.,]+)/));
      const kurswert = de(finde(t, /Kurswert (?:EUR )?([\d.]+,\d{2})/));
      let { gebuehren, steuern } = abzuege(zeilen, /^Kurswert/, /^(zulasten|zugunsten|Wert \d)/i);
      // Fonds (z. B. Nettoinventarwert statt Kurswert): Steuerzeilen „abzgl. Kapitalertragssteuer …“ direkt lesen
      if (!steuern) steuern = rund(zeilen.filter(z => /^abzgl\. (Kapitalertrag|Solidarit|Kirchensteuer)/i.test(z)).reduce((s, z) => s + (betragAmEnde(z) || 0), 0));
      let betrag = de(finde(t, /(?:zulasten|zugunsten) Konto-Nr\. \d+ ([\d.]+,\d{2}) EUR/)) || de(finde(t, /\nWert \d\d\.\d\d\.\d{4} EUR ([\d.]+,\d{2})/));
      const kauf = order[1] === 'KAUF';
      if (!betrag && kurswert != null) betrag = kauf ? kurswert + gebuehren : kurswert - gebuehren - steuern;
      posten.push({ art: kauf ? 'kauf' : 'verkauf', datum: iso(order[2]), zeit: order[3], name: m[1], wkn: m[2], isin: m[3], stueck, betrag, gebuehren, steuern,
        referenz: finde(t, /NR\. (\d+\.\d+)/) });
      return posten;
    }
    if (/Dividendengutschrift|Ertragsgutschrift|ERTRAGSGUTSCHRIFT|DIVIDENDENGUTSCHRIFT/.test(t)) {
      const kopf = zeileNach(zeilen, /^Wertpapierbezeichnung WKN ISIN/);
      let m = kopf.match(/^(.+) (\S{6}) ([A-Z]{2}[A-Z0-9]{9}\d)$/);
      if (m) {   // heutiges Format
        const brutto = de(finde(t, /\nBrutto ([\d.]+,\d{2}) EUR/));
        const netto = de(finde(t, /Netto zugunsten .*? ([\d.]+,\d{2}) EUR/));
        posten.push({ art: 'dividende', datum: iso(finde(t, /Valuta (\d\d\.\d\d\.\d{4})/) || finde(t, /Datum: (\d\d\.\d\d\.\d{4})/)), zeit: '',
          name: m[1], wkn: m[2], isin: m[3], stueck: de(finde(t, /\n([\d.,]+) Stück/)), betrag: netto, gebuehren: 0, steuern: brutto != null && netto != null ? rund(brutto - netto) : 0 });
      } else {   // älteres Format bis etwa 2020
        m = t.match(/\nST ([\d.,]+) WKN: (\S+)\n(.+)/);
        const wert = t.match(/\nWERT (\d\d\.\d\d\.\d{4}) EUR ([\d.]+,\d{2})/);
        const brutto = de(finde(t, /BRUTTO EUR ([\d.]+,\d{2})/));
        if (m && wert) posten.push({ art: 'dividende', datum: iso(wert[1]), zeit: '', name: m[3], wkn: m[2], isin: (t.match(ISIN) || [])[1] || '',
          stueck: de(m[1]), betrag: de(wert[2]), gebuehren: 0, steuern: brutto ? rund(brutto - de(wert[2])) : 0 });
      }
      return posten;
    }
    return posten;
  }

  // ---------- Trade Republic ----------
  function tradeRepublic(t, zeilen) {
    const posten = [];
    if (/WERTPAPIERABRECHNUNG/.test(t)) {
      const order = t.match(/(Kauf|Verkauf|BUY|SELL) am (\d\d\.\d\d\.\d{4}),? um (\d\d:\d\d)/);   // auch „Limit-OrderKauf am“ und „Market-Order BUY am … um …“
      const plan = t.match(/(?:Sparplanausführung|Ausführung von Saveback|Ausführung von Round up|Ausführung der Zeichnungsorder) am (\d\d\.\d\d\.\d{4})(?: um (\d\d:\d\d))?/);
      if (!order && !plan) return posten;
      const pos = zeileNach(zeilen, /^POSITION ANZAHL/).match(/^(.+) ([\d.,]+) Stk\. ([\d.,]+) EUR ([\d.]+,\d{2}) EUR$/) || [];
      const buchung = zeileNach(zeilen, /^VERRECHNUNGSKONTO WERTSTELLUNG/).match(/(-?[\d.]+,\d{2}) EUR$/);
      const { gebuehren, steuern } = abzuege(zeilen, /^ABRECHNUNG$/, /^GESAMT/);
      const kauf = plan || order[1] === 'Kauf' || order[1] === 'BUY';
      const kurswert = de(pos[4]);
      let betrag = buchung ? Math.abs(de(buchung[1])) : null;
      if (betrag == null && kurswert != null) betrag = kauf ? kurswert + gebuehren : kurswert - gebuehren - steuern;
      posten.push({ art: kauf ? 'kauf' : 'verkauf', datum: iso((order || [])[2] || plan[1]), zeit: (order || [])[3] || (plan && plan[2]) || '', name: pos[1], isin: finde(t, /ISIN: (\S+)/),
        stueck: de(pos[2]), betrag, gebuehren, steuern, notiz: plan ? (/Saveback/.test(plan[0]) ? 'Saveback' : /Zeichnung/.test(plan[0]) ? 'Zeichnung' : 'Sparplan') : '' });
      return posten;
    }
    if (/^DIVIDENDE$|^AUSSCHÜTTUNG$|^ZINSZAHLUNG$/m.test(t) && /POSITION ANZAHL ERTRAG/.test(t)) {
      // Übersicht in englischer Schreibweise (5.64 EUR), Buchung je nach Stand in deutscher
      const i = zeilen.findIndex(z => /^POSITION ANZAHL ERTRAG/.test(z));
      const name = (zeilen[i + 1] || '').replace(/ [\d.,]+ EUR$/, '');
      const stueck = en(finde(zeilen[i + 2] || '', /^([\d.,]+) Stücke/));
      const isin = (zeilen.slice(i, i + 5).join(' ').match(ISIN) || [])[1];
      const brutto = en(finde(t, /\nGESAMT ([\d.,]+) EUR/));
      const buchung = zeileNach(zeilen, /^VERRECHNUNGSKONTO DATUM DER ZAHLUNG/).match(/(\d\d\.\d\d\.\d{4}) ([\d.,]+) EUR$/);
      const zahl = s => /,\d{2}$/.test(s) ? de(s) : en(s);
      const netto = buchung ? zahl(buchung[2]) : brutto;
      posten.push({ art: 'dividende', datum: iso(buchung ? buchung[1] : finde(t, /Ex-Datum (\d\d\.\d\d\.\d{4})/)), zeit: '', name, isin, stueck,
        betrag: netto, gebuehren: 0, steuern: brutto != null && netto != null ? rund(brutto - netto) : 0 });
    }
    return posten;
  }

  // ---------- Smartbroker+ (Baader Bank) ----------
  function smartbroker(t, zeilen) {
    const posten = [];
    const zuKonto = t.match(/Zu (Lasten|Gunsten) Konto \d+ Valuta: (\d\d\.\d\d\.\d{4}) EUR ([\d.]+,\d{2})/);
    const krypto = t.match(/Abrechnung über den (Kauf|Verkauf) von Kryptowerten/);
    const wp = t.match(/Wertpapierabrechnung: (Kauf|Verkauf)/);
    if (wp || krypto) {
      const kauf = (wp || krypto)[1] === 'Kauf';
      // Ausführung („STK 17 EUR 132,00 GETTEX - MM Munich 14.11.2025 19:28:23:578“) – bei Limit-Orders später als der Auftrag
      const ausf = t.match(/\nSTK [\d.,]+ [A-Z]{3} [\d.,]+ [^\n]*?(\d\d\.\d\d\.\d{4}) (\d\d:\d\d)/);
      const datum = ausf ? ausf[1] : finde(t, /Auftragsdatum:? (\d\d\.\d\d\.\d{4})/), zeit = ausf ? ausf[2] : finde(t, /Auftragszeit:? (\d\d:\d\d)/) || '';
      const stk = t.match(/\nSTK ([\d.,]+) (.+?) EUR ([\d.]+,\d+)\n/);
      const { gebuehren, steuern } = abzuege(zeilen, /^Kurswert/, /^Zu (Lasten|Gunsten)/);
      const kurswert = de(finde(t, /Kurswert EUR ([\d.]+,\d{2})/));
      let betrag = zuKonto ? de(zuKonto[3]) : null;
      if (betrag == null && kurswert != null) betrag = kauf ? kurswert + gebuehren : kurswert - gebuehren - steuern;
      const p = { art: kauf ? 'kauf' : 'verkauf', datum: iso(datum), zeit, stueck: stk ? de(stk[1]) : null, betrag, gebuehren, steuern, referenz: finde(t, /Vorgangs-Nr\.: ([A-Z ]*\d+)/) };
      if (krypto) { p.krypto = finde(t, /Nominale Kennung: (\S+)/); p.name = p.krypto; }
      else { p.isin = finde(t, /Nominale ISIN: (\S+)/); p.wkn = finde(t, /WKN: (\S+)/); p.name = stk ? stk[2] : ''; }
      posten.push(p);
      return posten;
    }
    if (/Dividendenabrechnung|Ertragsabrechnung|Ausschüttung|Zinsabrechnung/.test(t) && zuKonto) {
      const stk = t.match(/\nSTK ([\d.,]+) (.+?) (?:[A-Z]{3}) [\d.,]+ p\.STK/);
      const brutto = de(finde(t, /Bruttobetrag EUR ([\d.]+,\d{2})/)) ?? de(finde(t, /Bruttobetrag(?: \w+)? EUR ([\d.]+,\d{2})/));
      const netto = de(zuKonto[3]);
      const fremd = t.match(/Bruttobetrag ([A-Z]{3}) ([\d.]+,\d{2})/);
      const p = { art: 'dividende', datum: iso(zuKonto[2]), zeit: '', isin: finde(t, /Nominale ISIN: (\S+)/), wkn: finde(t, /WKN: (\S+)/), name: stk ? stk[2] : '',
        stueck: stk ? de(stk[1]) : null, betrag: netto, gebuehren: 0, steuern: brutto != null ? rund(brutto - netto) : 0, referenz: finde(t, /Vorgangs-Nr\.: (\d+)/) };
      if (fremd && fremd[1] !== 'EUR') p.devise = { betrag: de(fremd[2]), waehrung: fremd[1], kurs: de(finde(t, /Umrechnungskurs: EUR\/\w+ ([\d.,]+)/)) };
      posten.push(p);
    }
    return posten;
  }

  // ---------- finvesto (FNZ Bank) ----------
  function finvesto(t) {
    const posten = [];
    t = t.replace(/(\d) ,(\d)/g, '$1,$2');
    const re = /\n(Kauf|Verkauf) ([\d.]+,\d{2}) EUR mit Kursdatum (\d\d\.\d\d\.\d{4}) in Depotposition[^\n]*\n([^\n]+)\nRef\. Nr\. ([^,\n]+)[^\n]*\n[^\n]*\n([A-Z]{2}[A-Z0-9]{9}\d) ([\d.,]+) ([\d.,]+) ([A-Z]{3})(?: ([\d.,]+))? ([\d.]+,\d{2}) EUR/g;
    let m;
    // Entgeltbelastung: Die Bank verkauft Anteile, um eine Gebühr (z. B. VL-Vertragsentgelt) zu bezahlen.
    // Es fließt kein Geld aus: Erlös 0 €, Kurswert = Gebühr + Steuer.
    const reE = /\nEntgeltbelastung Verkauf ([\d.]+,\d{2}) EUR mit Kursdatum \d\d\.\d\d\.\d{4} aus Depotposition[^\n]*\n([^\n]+)\nRef\. Nr\. ([^,\n]+), Buchungsdatum (\d\d\.\d\d\.\d{4})\n(?:[^\n]*\n){1,3}?([A-Z]{2}[A-Z0-9]{9}\d) -?([\d.,]+) ([\d.,]+) ([A-Z]{3})(?: ([\d.,]+))? ([\d.]+,\d{2}) EUR/g;
    while ((m = reE.exec(t))) {
      const gebuehr = de(m[1]), kurswert = de(m[10]);
      const nach = t.slice(m.index + m[0].length, m.index + m[0].length + 400);
      const st = nach.match(/abzgl\. Steuern\n([\d.]+,\d{2}) EUR ([\d.]+,\d{2}) EUR ([\d.]+,\d{2}) EUR/);
      const steuern = st ? rund(de(st[1]) + de(st[2]) + de(st[3])) : rund(Math.max(0, kurswert - gebuehr));
      const p = { art: 'verkauf', datum: iso(m[4]), zeit: '', name: m[2], referenz: m[3].trim(), isin: m[5], stueck: de(m[6]),
        betrag: rund(Math.max(0, kurswert - gebuehr - steuern)), gebuehren: gebuehr, steuern, notiz: 'Entgeltbelastung (Gebühr aus Anteilen bezahlt)' };
      if (m[8] !== 'EUR') p.devise = { betrag: rund(de(m[6]) * de(m[7])), waehrung: m[8], kurs: de(m[9]) };
      posten.push(p);
    }
    while ((m = re.exec(t))) {
      const betrag = de(m[2]), kurswert = de(m[11]);
      const p = { art: m[1] === 'Kauf' ? 'kauf' : 'verkauf', datum: iso(m[3]), zeit: '', name: m[4], referenz: m[5].trim(), isin: m[6], stueck: de(m[7]),
        betrag, gebuehren: rund(Math.abs(betrag - kurswert)), steuern: 0 };
      if (m[9] !== 'EUR') p.devise = { betrag: rund(de(m[7]) * de(m[8])), waehrung: m[9], kurs: de(m[10]) };
      posten.push(p);
    }
    return posten;
  }

  const BANKEN = [
    { name: 'Consorsbank', depot: /consors/i, erkennen: t => /Consorsbank/.test(t), lesen: consors },
    { name: 'Trade Republic', depot: /trade ?republic/i, erkennen: t => /TRADE REPUBLIC/i.test(t), lesen: tradeRepublic },
    { name: 'Smartbroker', depot: /smart ?broker/i, erkennen: t => /Baader Bank|Smartbroker/i.test(t), lesen: smartbroker },
    { name: 'finvesto', depot: /finvesto/i, erkennen: t => /finvesto/i.test(t), lesen: finvesto }
  ];

  /** Eine Datei lesen (File-Objekt oder { name, bytes }) */
  async function lesen(datei) {
    const name = datei.name;
    try {
      // Achtung: neuere Browser haben File.bytes() als Funktion – daher genau auf Uint8Array prüfen
      const bytes = datei.bytes instanceof Uint8Array ? datei.bytes : new Uint8Array(await datei.arrayBuffer());
      const t = await text(bytes);
      const bank = BANKEN.find(b => b.erkennen(t));
      if (!bank) return { datei: name, posten: [], fehler: 'Bank nicht erkannt (unterstützt: Consorsbank, Trade Republic, Smartbroker, finvesto).' };
      const posten = bank.lesen(t, t.split('\n')).filter(p => p && p.datum);
      if (!posten.length) return { datei: name, bank: bank.name, posten: [], fehler: 'Keine Kauf-, Verkauf- oder Dividendenabrechnung (z. B. Kontoauszug, Steuerbeleg).' };
      const unvollst = posten.find(p => !(p.betrag > 0) || (p.art !== 'dividende' && !(p.stueck > 0)) || (!p.isin && !p.wkn && !p.krypto));
      return { datei: name, bank: bank.name, depotMuster: bank.depot, posten, fehler: unvollst ? 'Nicht alle Angaben gefunden – bitte prüfen.' : '' };
    } catch (e) {
      return { datei: name, posten: [], fehler: e.message || String(e) };
    }
  }

  global.PdfImport = { lesen, text, BANKEN };
})(window);
