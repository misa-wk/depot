/*
 * Kursdienst der Depot-App (Cloudflare Worker).
 *  Holt Kurse bei Yahoo Finance und gibt sie mit CORS-Freigabe an die Depot-App weiter.
 *  Kennt keine Stückzahlen oder Beträge – nur Kürzel. Antwortet nur der eigenen App (Herkunft geprüft).
 *
 *  GET /kurse?s=XDWD.DE,TL0.DE,BTC-EUR          → aktuelle Kurse
 *  GET /tag?s=XDWD.DE,TL0.DE                     → Tagesverlauf (5-Minuten-Kurse) des letzten Handelstags
 *  GET /verlauf?s=XDWD.DE&von=2024-01-01         → Tagesschlusskurse ab Datum (für Lücken im Kursverlauf)
 *  GET /suche?q=IE00BJ0KDQ92                     → passende Yahoo-Kürzel zu Name, ISIN oder WKN (WKN über OpenFIGI)
 *  GET /kennzahlen?s=SAP.DE                      → Unternehmenskennzahlen (Bewertung, Wachstum, Bilanz, Dividende)
 *
 *  GET /isin?s=AMD,SAP.DE&name=Advanced+Micro|SAP → geprüfte ISIN/WKN je Kürzel (onvista, Gegenprobe über OpenFIGI)
 *
 *  Zugangsschlüssel (empfohlen): In Cloudflare unter Einstellungen → Variablen und Geheimnisse ein Geheimnis
 *  „SCHLUESSEL“ anlegen. Dann antwortet der Dienst nur, wenn die App denselben Schlüssel mitschickt
 *  (Depot-App: Einstellungen → Kursdienst). Ohne SCHLUESSEL ist der Dienst für die Depot-App offen.
 */
const ERLAUBT = ['https://misa-wk.github.io', 'http://localhost:8780', 'http://127.0.0.1:8780'];
const KOPF = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36', 'Accept': 'application/json' };

function antwort(daten, herkunft, status = 200) {
  return new Response(JSON.stringify(daten), { status, headers: {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': herkunft, 'Vary': 'Origin', 'Cache-Control': 'no-store' } });
}

async function chart(kuerzel, param) {
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(kuerzel)}?${param}`, { headers: KOPF, cf: { cacheTtl: 60 } });
  if (!r.ok) throw new Error('Yahoo ' + r.status);
  const j = await r.json();
  const e = j.chart && j.chart.result && j.chart.result[0];
  if (!e) throw new Error((j.chart && j.chart.error && j.chart.error.description) || 'kein Ergebnis');
  return e;
}

async function kurs(kuerzel) {
  try {
    // ein Monat Tageswerte: füllt Lücken, wenn die App ein paar Tage nicht geöffnet war
    const e = await chart(kuerzel, 'range=1mo&interval=1d');
    const m = e.meta;
    const zeit = m.regularMarketTime ? new Date(m.regularMarketTime * 1000).toISOString() : null;
    const t = e.timestamp || [], c = e.indicators.quote[0].close || [];
    const d = [], k = [];
    t.forEach((s, i) => { if (c[i] != null) { d.push(new Date((s + (m.gmtoffset || 0)) * 1000).toISOString().slice(0, 10)); k.push(c[i]); } });
    const heute = zeit ? new Date((m.regularMarketTime + (m.gmtoffset || 0)) * 1000).toISOString().slice(0, 10) : null;
    // Vortag = letzter Schlusskurs vor dem Tag des aktuellen Kurses
    let vortag = null; for (let i = d.length - 1; i >= 0; i--) if (d[i] < heute) { vortag = k[i]; break; }
    return { kuerzel, kurs: m.regularMarketPrice, waehrung: m.currency, zeit, tag: heute, vortag, d, k, name: m.shortName || m.longName || '' };
  } catch (x) { return { kuerzel, fehler: x.message }; }
}

async function verlauf(kuerzel, von) {
  const start = Math.floor(Date.parse(von + 'T00:00:00Z') / 1000), ende = Math.floor(Date.now() / 1000);
  const e = await chart(kuerzel, `period1=${start}&period2=${ende}&interval=1d`);
  const q = e.indicators.quote[0] || {}, t = e.timestamp || [], c = q.close || [], hh = q.high || [], ll = q.low || [];
  const d = [], k = [], h = [], l = [];   // h/l: Tageshoch/-tief (für die Elliott-Analyse)
  t.forEach((s, i) => { if (c[i] != null) { d.push(new Date((s + (e.meta.gmtoffset || 0)) * 1000).toISOString().slice(0, 10)); k.push(c[i]); h.push(hh[i] ?? c[i]); l.push(ll[i] ?? c[i]); } });
  return { kuerzel, waehrung: e.meta.currency, d, k, h, l };
}

// Tagesverlauf des letzten Handelstags in 5-Minuten-Schritten (für das 1-Tag-Diagramm)
async function tag(kuerzel) {
  try {
    const e = await chart(kuerzel, 'range=1d&interval=5m');
    const t = e.timestamp || [], c = e.indicators.quote[0].close || [];
    const z = [], k = [];
    t.forEach((s, i) => { if (c[i] != null) { z.push(s * 1000); k.push(c[i]); } });
    return { kuerzel, waehrung: e.meta.currency, vortag: e.meta.chartPreviousClose ?? e.meta.previousClose ?? null, z, k };
  } catch (x) { return { kuerzel, fehler: x.message }; }
}

// Kennzahlen: Yahoo verlangt dafür ein Sitzungs-Cookie samt Kennung („crumb“); beides wird eine Weile gemerkt
let sitzung = null;
async function yahooSitzung(neu) {
  if (!neu && sitzung && Date.now() - sitzung.zeit < 30 * 60000) return sitzung;
  const r = await fetch('https://fc.yahoo.com/', { headers: KOPF, redirect: 'manual' });
  const roh = r.headers.getSetCookie ? r.headers.getSetCookie() : [r.headers.get('set-cookie') || ''];
  const cookie = roh.map(c => c.split(';')[0]).filter(Boolean).join('; ');
  const c = await fetch('https://query1.finance.yahoo.com/v1/test/getcrumb', { headers: { 'User-Agent': KOPF['User-Agent'], 'Accept': '*/*', 'Cookie': cookie } });
  const crumb = c.ok ? (await c.text()).trim() : '';
  if (!crumb || crumb.length > 40 || crumb.includes('<')) throw new Error('Yahoo gibt gerade keine Kennzahlen heraus (' + c.status + ')');
  return (sitzung = { cookie, crumb, zeit: Date.now() });
}
const MODULE = 'price,summaryDetail,defaultKeyStatistics,financialData,assetProfile,calendarEvents,earnings';
async function kennzahlen(kuerzel) {
  for (let versuch = 0; versuch < 2; versuch++) {
    const s = await yahooSitzung(versuch > 0);
    const r = await fetch(`https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(kuerzel)}?modules=${MODULE}&formatted=false&crumb=${encodeURIComponent(s.crumb)}`, { headers: { ...KOPF, 'Cookie': s.cookie } });
    if ((r.status === 401 || r.status === 403) && !versuch) continue;   // Kennung abgelaufen: einmal neu holen
    if (r.status === 404) throw new Error('Für „' + kuerzel + '“ gibt es keine Kennzahlen');
    if (!r.ok) throw new Error('Yahoo ' + r.status);
    const j = await r.json(), e = j.quoteSummary && j.quoteSummary.result && j.quoteSummary.result[0];
    if (!e) throw new Error('kein Ergebnis');
    const p = e.assetProfile || {};
    e.assetProfile = { sector: p.sector, industry: p.industry, country: p.country, website: p.website, fullTimeEmployees: p.fullTimeEmployees };
    return { kuerzel, daten: e };
  }
}

/** WKN → Yahoo-Kürzel über OpenFIGI: US-Notierung ohne Zusatz (nicht der Freiverkehr mit …F/…Y), deutsche mit „.DE“ */
async function wknKuerzel(wkn) {
  const r = await fetch('https://api.openfigi.com/v3/mapping', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify([{ idType: 'ID_WERTPAPIER', idValue: wkn }]) });
  if (!r.ok) return null;
  const l = ((await r.json())[0] || {}).data || [];
  const us = l.find(x => x.exchCode === 'US' && !/^[A-Z]{4}[FY]$/.test(x.ticker)), de = l.find(x => x.exchCode === 'GR'), x = us || de || l[0];
  return x ? { kuerzel: us ? us.ticker.replace('/', '-') : de ? de.ticker + '.DE' : null, name: x.name } : null;
}
/** Kürzel → ISIN: Vorschläge von onvista, gültig nur, wenn OpenFIGI die ISIN an derselben Börse mit demselben Kürzel führt */
const PLATZ = { '': ['US'], DE: ['GY', 'GR'], F: ['GF', 'GR'], MU: ['GM'], SG: ['GS'], DU: ['GD'], HM: ['GH'], BE: ['GB'], L: ['LN'], PA: ['FP'], AS: ['NA'], BR: ['BB'], MI: ['IM'], MC: ['SM', 'SQ'],
  SW: ['SW', 'SE'], VI: ['AV'], ST: ['SS'], OL: ['NO'], CO: ['DC'], HE: ['FH'], TO: ['CT', 'CN'], HK: ['HK'], T: ['JT', 'JP'], AX: ['AT', 'AU'] };
async function isinsZu(kuerzel, namen) {
  const glatt = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const offen = [], fragen = new Set(), erg = {};
  kuerzel.forEach((k, i) => {
    const m = k.toUpperCase().match(/^([^.=^]+)(?:\.([A-Z]+))?$/), orte = m && PLATZ[m[2] || ''];
    if (!orte) return;
    offen.push({ k, basis: glatt(m[1]), orte });
    const w = (namen[i] || '').replace(/[,.()]/g, ' ').split(/\s+/).filter(Boolean);
    [m[1].replace('-', '.'), w.slice(0, 2).join(' '), w[0]].filter(Boolean).forEach(f => fragen.add(f.toUpperCase()));
  });
  if (!offen.length) return erg;
  const listen = await Promise.all([...fragen].slice(0, 30).map(async f => {
    const r = await fetch(`https://api.onvista.de/api/v1/instruments/search/facet?perType=5&searchValue=${encodeURIComponent(f)}`, { headers: KOPF });
    return r.ok ? ((await r.json()).facets || []).filter(x => x.type === 'STOCK' || x.type === 'FUND').flatMap(x => (x.results || []).map((y, rang) => ({ ...y, rang }))) : [];
  }));
  const alle = listen.flat().filter(x => x.isin).map(x => ({ ...x, rang: x.rang - (offen.some(o => o.basis === glatt(x.symbol)) ? 10 : 0) })).sort((a, b) => a.rang - b.rang);   // gleiches Kürzel zuerst, dann beste Treffer jeder Frage
  const kand = [...new Map(alle.map(x => [x.isin, x])).values()].slice(0, 30);   // höchstens 3 OpenFIGI-Abfragen (Grenze: 25 je Minute)
  for (let i = 0; i < kand.length && offen.some(o => !erg[o.k]); i += 10) {
    const teil = kand.slice(i, i + 10);
    const r = await fetch('https://api.openfigi.com/v3/mapping', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(teil.map(x => ({ idType: 'ID_ISIN', idValue: x.isin }))) });
    if (!r.ok) { if (Object.keys(erg).length) break; throw new Error('OpenFIGI ' + r.status); }
    const j = await r.json();
    offen.filter(o => !erg[o.k]).forEach(o => {
      const n = teil.findIndex((x, t) => ((j[t] || {}).data || []).some(d => o.orte.includes(d.exchCode) && glatt(d.ticker) === o.basis));
      if (n >= 0) erg[o.k] = { isin: teil[n].isin, wkn: teil[n].wkn || '' };
    });
  }
  return erg;
}
async function suche(q) {
  q = q.trim();
  if (/^(?=.*\d)[A-Za-z0-9]{6}$/.test(q)) {
    const w = await wknKuerzel(q.toUpperCase()).catch(() => null);
    if (w) {
      const genau = w.kuerzel ? (await yahooSuche(w.kuerzel)).filter(x => x.kuerzel === w.kuerzel) : [];
      const weitere = await yahooSuche(genau.length ? genau[0].name : w.name).catch(() => []);
      const alle = [...genau, ...weitere.filter(x => !genau.some(g => g.kuerzel === x.kuerzel) && x.name.split(/[ ,.]/)[0].toUpperCase() === w.name.split(/[ ,.]/)[0].toUpperCase())];
      if (alle.length) return alle;
    }
  }
  return yahooSuche(q);
}
async function yahooSuche(q) {
  const r = await fetch(`https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=15&newsCount=0`, { headers: KOPF });
  if (!r.ok) throw new Error('Yahoo ' + r.status);
  const j = await r.json();
  return (j.quotes || []).filter(x => x.symbol).map(x => ({ kuerzel: x.symbol, name: x.shortname || x.longname || '', boerse: x.exchDisp || x.exchange || '', art: x.quoteType || '' }));
}

export default {
  async fetch(req, env) {
    const herkunft = req.headers.get('Origin') || '';
    if (!ERLAUBT.includes(herkunft)) return new Response('Nicht erlaubt', { status: 403 });
    if (req.method === 'OPTIONS') return new Response(null, { headers: { 'Access-Control-Allow-Origin': herkunft, 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Allow-Headers': 'X-Schluessel', 'Access-Control-Max-Age': '86400', 'Vary': 'Origin' } });
    const geheim = env && env.SCHLUESSEL;
    if (geheim && req.headers.get('X-Schluessel') !== geheim) return antwort({ fehler: 'Zugangsschlüssel fehlt oder ist falsch' }, herkunft, 401);
    const url = new URL(req.url);
    try {
      if (url.pathname === '/kurse') {
        const liste = [...new Set((url.searchParams.get('s') || '').split(',').map(s => s.trim()).filter(Boolean))].slice(0, 150);
        const erg = [];
        for (let i = 0; i < liste.length; i += 10) erg.push(...await Promise.all(liste.slice(i, i + 10).map(kurs)));   // höchstens 10 gleichzeitig
        return antwort({ zeit: new Date().toISOString(), kurse: erg }, herkunft);
      }
      if (url.pathname === '/tag') {
        const liste = [...new Set((url.searchParams.get('s') || '').split(',').map(s => s.trim()).filter(Boolean))].slice(0, 150);
        const erg = [];
        for (let i = 0; i < liste.length; i += 10) erg.push(...await Promise.all(liste.slice(i, i + 10).map(tag)));
        return antwort({ zeit: new Date().toISOString(), kurse: erg }, herkunft);
      }
      if (url.pathname === '/verlauf') {
        const von = url.searchParams.get('von') || '2000-01-01';
        return antwort(await verlauf(url.searchParams.get('s') || '', von), herkunft);
      }
      if (url.pathname === '/kennzahlen') return antwort(await kennzahlen(url.searchParams.get('s') || ''), herkunft);
      if (url.pathname === '/isin') return antwort({ treffer: await isinsZu((url.searchParams.get('s') || '').split(',').filter(Boolean).slice(0, 15), (url.searchParams.get('name') || '').split('|')) }, herkunft);
      if (url.pathname === '/suche') return antwort({ treffer: await suche(url.searchParams.get('q') || '') }, herkunft);
      return antwort({ dienst: 'Kursdienst Depot-App', wege: ['/kurse', '/tag', '/verlauf', '/suche', '/kennzahlen', '/isin'] }, herkunft);
    } catch (x) { return antwort({ fehler: x.message }, herkunft, 502); }
  }
};
