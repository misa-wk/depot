/*
 * Übernahme aus Portfolio Performance (.portfolio-Datei, Binärformat „PPPBV1“).
 *  Die Datei ist ein ZIP mit einem Eintrag „data.portfolio“: Kennung PPPBV1 + Protobuf (Schema client.proto von Portfolio Performance).
 *  Gelesen wird nur – die Datei wird nie verändert.
 *  Ergebnis: Datenbestand der Depot-App (siehe ppUmwandeln).
 */
(function (global) {
  'use strict';

  // ---------- ZIP ----------
  async function entpacken(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let ende = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { ende = i; break; }
    if (ende < 0) throw new Error('Das ist keine Portfolio-Performance-Datei (kein ZIP).');
    const anzahl = dv.getUint16(ende + 10, true);
    let p = dv.getUint32(ende + 16, true);
    for (let n = 0; n < anzahl; n++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const methode = dv.getUint16(p + 10, true), gepackt = dv.getUint32(p + 20, true);
      const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), kl = dv.getUint16(p + 32, true);
      const lokal = dv.getUint32(p + 42, true);
      const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nl));
      p += 46 + nl + xl + kl;
      if (name !== 'data.portfolio') continue;
      const start = lokal + 30 + dv.getUint16(lokal + 26, true) + dv.getUint16(lokal + 28, true);
      const roh = bytes.subarray(start, start + gepackt);
      if (methode === 0) return roh;
      if (methode !== 8) throw new Error('Unbekannte Packart in der Datei.');
      const strom = new Blob([roh]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Uint8Array(await new Response(strom).arrayBuffer());
    }
    throw new Error('In der Datei fehlt „data.portfolio“. Ist sie mit Passwort gespeichert? Dann bitte in Portfolio Performance ohne Passwort speichern.');
  }

  // ---------- Protobuf ----------
  // Felder: Nummer → [Name, Typ, wiederholt]; Typ: i (Ganzzahl), s (Text), b (Bytes), d (double) oder Name einer Nachricht
  const R = true;
  const SCHEMA = {
    Client: { 1: ['version', 'i'], 2: ['securities', 'Security', R], 3: ['accounts', 'Account', R], 4: ['portfolios', 'Portfolio', R],
      5: ['transactions', 'Transaction', R], 6: ['plans', 'Plan', R], 8: ['taxonomies', 'Taxonomy', R], 12: ['baseCurrency', 's'] },
    Timestamp: { 1: ['seconds', 'i'], 2: ['nanos', 'i'] },
    Decimal: { 1: ['scale', 'i'], 2: ['precision', 'i'], 3: ['value', 'b'] },
    Price: { 1: ['date', 'i'], 2: ['close', 'i'] },
    FullPrice: { 1: ['date', 'i'], 2: ['close', 'i'], 3: ['high', 'i'], 4: ['low', 'i'], 5: ['volume', 'i'] },
    KeyValue: { 1: ['key', 's'], 2: ['value', 'Any'] },
    Any: { 2: ['string', 's'], 3: ['int32', 'i'], 4: ['int64', 'i'], 5: ['double', 'd'], 6: ['bool', 'i'] },
    Event: { 1: ['type', 'i'], 2: ['date', 'i'], 3: ['details', 's'], 5: ['source', 's'] },
    Security: { 1: ['uuid', 's'], 2: ['onlineId', 's'], 3: ['name', 's'], 4: ['currencyCode', 's'], 5: ['targetCurrencyCode', 's'], 6: ['note', 's'],
      7: ['isin', 's'], 8: ['tickerSymbol', 's'], 9: ['wkn', 's'], 10: ['calendar', 's'], 11: ['feed', 's'], 12: ['feedURL', 's'],
      13: ['prices', 'Price', R], 14: ['latestFeed', 's'], 15: ['latestFeedURL', 's'], 16: ['latest', 'FullPrice'], 17: ['attributes', 'KeyValue', R],
      18: ['events', 'Event', R], 19: ['properties', 'KeyValue', R], 20: ['isRetired', 'i'] },
    Account: { 1: ['uuid', 's'], 2: ['name', 's'], 3: ['currencyCode', 's'], 4: ['note', 's'], 5: ['isRetired', 'i'] },
    Portfolio: { 1: ['uuid', 's'], 2: ['name', 's'], 3: ['note', 's'], 4: ['isRetired', 'i'], 5: ['referenceAccount', 's'] },
    Unit: { 1: ['type', 'i'], 2: ['amount', 'i'], 3: ['currencyCode', 's'], 4: ['fxAmount', 'i'], 5: ['fxCurrencyCode', 's'], 6: ['fxRateToBase', 'Decimal'] },
    Transaction: { 1: ['uuid', 's'], 2: ['type', 'i'], 3: ['account', 's'], 4: ['portfolio', 's'], 5: ['otherAccount', 's'], 6: ['otherPortfolio', 's'],
      7: ['otherUuid', 's'], 9: ['date', 'Timestamp'], 10: ['currencyCode', 's'], 11: ['amount', 'i'], 12: ['shares', 'i'], 13: ['note', 's'],
      14: ['security', 's'], 15: ['units', 'Unit', R], 17: ['source', 's'] },
    Plan: { 1: ['name', 's'], 3: ['security', 's'], 4: ['portfolio', 's'], 5: ['account', 's'], 7: ['autoGenerate', 'i'], 8: ['date', 'i'],
      9: ['interval', 'i'], 10: ['amount', 'i'], 11: ['fees', 'i'], 14: ['type', 'i'] },
    Taxonomy: { 1: ['id', 's'], 2: ['name', 's'], 5: ['classifications', 'Classification', R] },
    Classification: { 1: ['id', 's'], 2: ['parentId', 's'], 3: ['name', 's'], 4: ['note', 's'], 5: ['color', 's'], 6: ['weight', 'i'], 7: ['rank', 'i'], 9: ['assignments', 'Assignment', R] },
    Assignment: { 1: ['investmentVehicle', 's'], 2: ['weight', 'i'], 3: ['rank', 'i'] }
  };
  const TEXT = new TextDecoder();

  function lesen(buf, start, ende, typ) {
    const def = SCHEMA[typ], obj = {};
    for (const k in def) if (def[k][2]) obj[def[k][0]] = [];
    let p = start;
    const varint = () => {
      let wert = 0, faktor = 1, b, n = 0;
      do { b = buf[p++]; wert += (b & 0x7f) * faktor; faktor *= 128; n++; } while (b & 0x80);
      if (n === 10) wert -= 2 ** 64;   // negative int64 (Genauigkeit reicht für Beträge)
      return wert;
    };
    while (p < ende) {
      const tag = varint(), nr = Math.floor(tag / 8), art = tag & 7;
      const feld = def[nr];
      let wert;
      if (art === 0) wert = varint();
      else if (art === 1) { wert = new DataView(buf.buffer, buf.byteOffset + p, 8).getFloat64(0, true); p += 8; }
      else if (art === 5) { p += 4; continue; }
      else if (art === 2) {
        const len = varint(), a = p; p += len;
        if (!feld) continue;
        const t = feld[1];
        if (t === 's') wert = TEXT.decode(buf.subarray(a, p));
        else if (t === 'b') wert = buf.slice(a, p);
        else if (SCHEMA[t]) wert = lesen(buf, a, p, t);
        else continue;
      } else throw new Error('Datei beschädigt (Protobuf-Art ' + art + ').');
      if (!feld) continue;
      if (feld[2]) obj[feld[0]].push(wert); else obj[feld[0]] = wert;
    }
    return obj;
  }

  async function ppLesen(bytes) {
    if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
    if (bytes[0] === 0x3c) throw new Error('Diese Datei ist im alten XML-Format gespeichert. Bitte in Portfolio Performance mit „Speichern unter … Binär (.portfolio)“ speichern.');
    const daten = await entpacken(bytes);
    const kennung = TEXT.decode(daten.subarray(0, 6));
    if (kennung !== 'PPPBV1') throw new Error('Unbekanntes Dateiformat („' + kennung + '“). Verschlüsselte Dateien bitte ohne Passwort speichern.');
    return lesen(daten, 6, daten.length, 'Client');
  }

  // ---------- Umwandeln in den Datenbestand der Depot-App ----------
  // Portfolio Performance: Beträge in Cent (×100), Stück ×10^8, Kurse ×10^8
  // Einlieferung/Auslieferung aus PP werden wie Kauf/Verkauf gerechnet und heißen in der App auch so
  const ART = ['kauf', 'verkauf', 'kauf', 'verkauf', 'umbuchung', 'kontoumbuchung', 'einlage', 'entnahme',
    'dividende', 'zinsen', 'zinsbelastung', 'steuer', 'steuererstattung', 'gebuehr', 'gebuehrenerstattung'];
  const KONTO_ARTEN = ['einlage', 'entnahme', 'kontoumbuchung'];
  const tag = epochTag => new Date(epochTag * 86400000).toISOString().slice(0, 10);

  function ppUmwandeln(c, dateiname) {
    const wertpapiere = [], kurse = {};
    for (const s of c.securities) {
      const art = (s.attributes || []).find(a => /typ|type|art/i.test(a.key));
      wertpapiere.push({
        id: s.uuid, name: s.name, isin: s.isin || '', wkn: s.wkn || '', ticker: s.tickerSymbol || '',
        waehrung: s.currencyCode || '', notiz: s.note || '', inaktiv: !!s.isRetired,
        kursquelle: { feed: s.feed || '', url: s.feedURL || '', aktuellFeed: s.latestFeed || '', aktuellUrl: s.latestFeedURL || '' },
        ereignisse: (s.events || []).filter(e => !e.type).map(e => ({ art: 'split', datum: tag(e.date), text: e.details || '' }))
      });
      const preise = s.prices.slice().sort((a, b) => a.date - b.date);
      const k = { d: preise.map(x => x.date), c: preise.map(x => x.close / 1e8) };
      if (s.latest && s.latest.close && (!k.d.length || s.latest.date >= k.d[k.d.length - 1])) {
        if (k.d.length && s.latest.date === k.d[k.d.length - 1]) k.c[k.c.length - 1] = s.latest.close / 1e8;
        else { k.d.push(s.latest.date); k.c.push(s.latest.close / 1e8); }
      }
      if (k.d.length) kurse[s.uuid] = k;
    }
    const konten = c.accounts.map(a => ({ id: a.uuid, name: a.name, waehrung: a.currencyCode, notiz: a.note || '', inaktiv: !!a.isRetired }));
    const depots = c.portfolios.map(p => ({ id: p.uuid, name: p.name, notiz: p.note || '', inaktiv: !!p.isRetired, referenzkonto: p.referenceAccount || '' }));
    const buchungen = c.transactions.map(t => {
      const sek = (t.date && t.date.seconds) || 0;
      const iso = new Date(sek * 1000).toISOString();
      const summe = typ => t.units.filter(u => (u.type || 0) === typ).reduce((s, u) => s + u.amount, 0) / 100;
      const brutto = t.units.find(u => !u.type);
      const b = {
        id: t.uuid, art: ART[t.type || 0] || ('unbekannt' + t.type), datum: iso.slice(0, 10), zeit: iso.slice(11, 16),
        betrag: (t.amount || 0) / 100, waehrung: t.currencyCode || '',
        gebuehren: summe(2), steuern: summe(1)
      };
      if (t.account) b.konto = t.account;
      if (t.portfolio) b.depot = t.portfolio;
      if (t.otherAccount) b.gegenkonto = t.otherAccount;
      if (t.otherPortfolio) b.gegendepot = t.otherPortfolio;
      if (t.security) b.wp = t.security;
      if (t.shares) b.stueck = t.shares / 1e8;
      if (t.note) b.notiz = t.note;
      if (t.source) b.quelle = t.source;
      if (brutto && brutto.fxAmount) b.devise = { betrag: brutto.fxAmount / 100, waehrung: brutto.fxCurrencyCode, kurs: dezimal(brutto.fxRateToBase) };
      return b;
    }).filter(b => b.wp || !KONTO_ARTEN.includes(b.art))   // reine Kontobuchungen (Einlage/Entnahme/Umbuchung) braucht die App nicht
      .sort((a, b) => (a.datum + a.zeit).localeCompare(b.datum + b.zeit));
    const sparplaene = c.plans.map(p => ({ name: p.name, wp: p.security || '', depot: p.portfolio || '', konto: p.account || '',
      start: p.date ? tag(p.date) : '', intervall: p.interval || 0, betrag: (p.amount || 0) / 100, gebuehren: (p.fees || 0) / 100 }));
    return {
      format: 'depot-app', version: 1, waehrung: c.baseCurrency || 'EUR',
      herkunft: { art: 'Portfolio Performance', datei: dateiname || '', ppVersion: c.version, uebernommen: new Date().toISOString() },
      wertpapiere, konten, depots, buchungen, sparplaene, kurse, klassifizierungen: klassifizierungen(c)
    };
  }
  // Klassifizierungen (Taxonomien): Baum aus Klassen; jede Klasse ordnet Wertpapiere mit einem Gewicht (0–1) zu
  function klassifizierungen(c) {
    return (c.taxonomies || []).map(t => ({
      id: t.id, name: t.name,
      klassen: t.classifications.map(k => ({ id: k.id, eltern: k.parentId || null, name: k.name, farbe: k.color || '', rang: k.rank || 0,
        zuordnungen: k.assignments.filter(a => a.investmentVehicle).map(a => ({ wp: a.investmentVehicle, gewicht: (a.weight == null ? 10000 : a.weight) / 10000 })) }))
    }));
  }
  function dezimal(d) {
    if (!d || !d.value) return null;
    let v = 0n; for (const b of d.value) v = (v << 8n) | BigInt(b);       // big-endian, Vorzeichen (Java BigInteger)
    if (d.value.length && (d.value[0] & 0x80)) v -= 1n << BigInt(8 * d.value.length);
    return Number(v) / 10 ** (d.scale || 0);
  }

  global.PP = { KONTO_ARTEN, lesen: ppLesen, umwandeln: ppUmwandeln, async klassifizierungen(bytes) { return klassifizierungen(await ppLesen(bytes)); }, async uebernehmen(bytes, name) { return ppUmwandeln(await ppLesen(bytes), name); } };
})(window);
