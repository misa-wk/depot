/*
 * Watchlist: links die beobachteten Werte mit aktuellem Kurs, rechts Kursverlauf, Kennzahlen und Fundamental-Check.
 *  Die Liste ist dieselbe wie in der Elliott-Ansicht (elliott.json → liste), Kurse kommen live vom Kursdienst
 *  in Börsenwährung und werden nicht gespeichert. Adresse: #watchlist/<Kürzel>
 */
(function (global) {
  'use strict';
  const $ = s => document.querySelector(s);
  let C = null;
  const esc = s => C.esc(s == null ? '' : String(s));
  const S = { nr: 0, profilId: null, liste: [], daten: null, wahl: '', kurse: new Map(), devisen: { EUR: 1 }, verlauf: new Map(), stand: 0, timer: null, isin: new Map() };
  const ZEITEN = [['1m', '1 M', 31], ['6m', '6 M', 183], ['1j', '1 J', 365.25], ['5j', '5 J', 1826], ['alles', 'Gesamt', Infinity]];
  let zeit = localStorage.getItem('depot.watchlist.zeit') || '1j';
  let sort = localStorage.getItem('depot.watchlist.sort') || 'name';
  const nf = (v, s) => new Intl.NumberFormat('de-DE', { minimumFractionDigits: s, maximumFractionDigits: s }).format(v);
  const fmt = v => v == null ? '–' : nf(v, Math.abs(v) < 1 ? 4 : 2);
  const proz = v => v == null || !isFinite(v) ? '–' : (v > 0 ? '+' : '') + nf(v * 100, 2) + ' %';
  const farbe = v => v > 0 ? 'plus' : v < 0 ? 'minus' : '';
  const kuerzelVon = x => x.key.slice(2);
  const heute = q => q && q.kurs != null && q.vortag ? q.kurs / q.vortag - 1 : null;
  const eintrag = k => S.liste.find(x => kuerzelVon(x) === k);
  const offen = () => !!$('#wlListe');

  async function zeigen(arg, ctx) {
    C = ctx;
    const nr = ++S.nr, profil = C.Z.profil.id;
    if (S.profilId !== profil) { S.profilId = profil; S.wahl = ''; }
    if (!offen()) C.inhalt().innerHTML = '<p class="laden">Watchlist wird geladen …</p>';
    try { S.daten = await ElliottAnsicht.speicher(C); }
    catch (e) { if (nr === S.nr) C.inhalt().innerHTML = `<p class="warnung">${esc(e.message)}</p>`; return; }
    if (nr !== S.nr || !location.hash.startsWith('#watchlist')) return;
    S.liste = S.daten.liste;
    const w = arg ? decodeURIComponent(arg) : S.wahl;
    S.wahl = eintrag(w) ? w : S.liste.length ? kuerzelVon(sortiert()[0]) : '';
    if (!offen()) aufbauen();
    listeZeigen(); detailZeigen();
    if (arg && innerWidth <= 900 && eintrag(w)) setTimeout(() => { if (nr === S.nr && $('#wlDetail')) $('#wlDetail').scrollIntoView({ block: 'start' }); }, 60);   // nach dem Hochscrollen beim Seitenwechsel
    if (Date.now() - S.stand > 60000 || S.liste.some(x => !S.kurse.has(kuerzelVon(x)))) kurseHolen();
    isinsErgaenzen();
    clearInterval(S.timer);
    S.timer = setInterval(() => { if (!offen()) clearInterval(S.timer); else if (document.visibilityState === 'visible') kurseHolen(); }, 120000);
  }

  function aufbauen() {
    C.inhalt().innerHTML = `<h1>Watchlist</h1>
      <form id="wlForm" class="wl-suche"><input id="wlSuche" type="search" autocomplete="off" spellcheck="false" placeholder="Aktie suchen: Name, ISIN oder WKN" aria-label="Aktie suchen: Name, ISIN oder WKN"><button class="haupt">Suchen</button></form>
      <div id="wlTreffer" class="wl-treffer" hidden></div>
      <div class="wl-spalten"><div id="wlListe"></div><div id="wlDetail"></div></div>`;
    $('#wlForm').onsubmit = e => { e.preventDefault(); clearTimeout(S.suchT); suchen(); };
    $('#wlSuche').oninput = () => { clearTimeout(S.suchT); const q = $('#wlSuche').value.trim(); if (!q) { S.suchNr = (S.suchNr || 0) + 1; $('#wlTreffer').hidden = true; } else if (q.length >= 3) S.suchT = setTimeout(suchen, 500); };
  }

  // ---------- Suche ----------
  async function suchen() {
    const feld = $('#wlSuche'), box = $('#wlTreffer'); if (!feld) return;
    const q = feld.value.trim(); if (!q) return;
    const nr = S.suchNr = (S.suchNr || 0) + 1;
    box.hidden = false; box.innerHTML = '<span class="leise">Suche …</span>';
    // WKN eines Wertpapiers aus dem eigenen Bestand: gleich über dessen ISIN suchen
    const eigen = C.Z.daten.wertpapiere.find(w => w.wkn && w.isin && w.wkn.toUpperCase() === q.toUpperCase());
    const gesucht = eigen ? eigen.isin : /^[A-Z]{2}[A-Z0-9]{9}\d$/i.test(q) ? q.toUpperCase() : '';   // nach ISIN gesucht: Treffer tragen genau diese
    try {
      const t = await Kurse.suchen(eigen ? eigen.isin : q);
      if (nr !== S.suchNr || !$('#wlTreffer')) return;
      const art = { EQUITY: 'Aktie', ETF: 'ETF', CRYPTOCURRENCY: 'Krypto', FUTURE: 'Rohstoff', INDEX: 'Index', MUTUALFUND: 'Fonds', CURRENCY: 'Währung' };
      box.innerHTML = t.length ? t.slice(0, 12).map((x, i) => `<button type="button" data-t="${i}" ${eintrag(x.kuerzel) ? 'class="drin"' : ''}><b>${esc(x.name || x.kuerzel)}</b><span class="leise">${esc(x.kuerzel)} · ${esc(x.boerse)}${art[x.art] ? ' · ' + art[x.art] : ''} · <span data-isin="${i}">${isinText(x.kuerzel, gesucht)}</span></span><i>${eintrag(x.kuerzel) ? '✓ in der Liste' : '＋ Hinzufügen'}</i></button>`).join('')
        : `<span class="leise">Nichts gefunden zu „${esc(q)}“. Probiere den Namen oder die ISIN.</span>`;
      box.querySelectorAll('[data-t]').forEach(b => b.onclick = () => {
        const x = t[+b.dataset.t];
        if (!eintrag(x.kuerzel)) { S.liste.push({ key: 'y:' + x.kuerzel, name: x.name || x.kuerzel, ...(gesucht || S.isin.get(x.kuerzel) ? { isin: gesucht || S.isin.get(x.kuerzel) } : {}) }); ElliottAnsicht.speichern(); C.meldung(`„${x.name || x.kuerzel}“ ist auf der Watchlist.`); }
        feld.value = ''; box.hidden = true;
        waehlen(x.kuerzel); kurseHolen(); isinsErgaenzen();
      });
      if (!gesucht && t.length) {
        S.isinFehler = false;
        try { await isinsSuchen(t.slice(0, 12)); } catch (e) { S.isinFehler = true; }
        if (nr === S.suchNr) box.querySelectorAll('[data-isin]').forEach(s => { s.innerHTML = isinText(t[+s.dataset.isin].kuerzel); });
      }
    } catch (e) { if (nr === S.suchNr && $('#wlTreffer')) box.innerHTML = `<span class="leise">${esc(e.message)}</span>`; }
  }
  function waehlen(k) {
    const ziel = '#watchlist/' + encodeURIComponent(k);
    if (location.hash === ziel) { S.wahl = k; listeZeigen(); detailZeigen(); } else location.hash = ziel;
  }
  function entfernen(k) {
    const i = S.liste.findIndex(x => kuerzelVon(x) === k); if (i < 0) return;
    const [x] = S.liste.splice(i, 1);   // dieselbe Liste behalten: sie gehört zum gemeinsamen Speicher
    ElliottAnsicht.speichern(); C.meldung(`„${x.name}“ entfernt. Elliott-Zählungen dazu bleiben gespeichert.`);
    if (S.wahl === k) { S.wahl = ''; history.replaceState(null, '', '#watchlist'); S.wahl = S.liste.length ? kuerzelVon(sortiert()[0]) : ''; detailZeigen(); }
    listeZeigen();
  }

  // ---------- Kurse ----------
  async function kurseHolen() {
    if (!S.liste.length || S.holt) return;
    if (!Kurse.eingerichtet()) { S.fehler = 'Für Kurse und Suche braucht es den Kursdienst (Einstellungen → Kursdienst).'; listeZeigen(); return; }
    S.holt = true;
    const wahl = S.liste.map(kuerzelVon);
    try {
      const l = await Kurse.kurse(wahl);
      l.forEach(q => { if (!q.fehler || !S.kurse.has(q.kuerzel)) S.kurse.set(q.kuerzel, q); });
      S.stand = Date.now(); S.fehler = '';
      const w = [...new Set(l.map(q => q.waehrung).filter(x => x && S.devisen[x] == null))];
      if (w.length) try { Object.assign(S.devisen, await Kurse.devisen(w)); } catch (e) { /* ohne Euro-Wert weiter */ }
    } catch (e) { S.fehler = e.message; }
    S.holt = false;
    if (offen()) { listeZeigen(); kopfZeigen(); if (S.liste.some(x => !S.kurse.has(kuerzelVon(x))) && !S.fehler) kurseHolen(); }
  }

  /** ISINs zu [{ kuerzel, name }] in S.isin nachschlagen (null = nicht sicher bestätigt): erst eigener Bestand, sonst Kursdienst */
  async function isinsSuchen(liste) {
    const fehlt = liste.filter(x => {
      if (S.isin.has(x.kuerzel)) return false;
      const w = C.Z.daten.wertpapiere.find(w => w.yahoo === x.kuerzel && w.isin);
      if (w) S.isin.set(x.kuerzel, w.isin);
      return !w;
    });
    if (!fehlt.length || !Kurse.eingerichtet()) return;
    const t = await Kurse.isins(fehlt);
    S.isinAlt = !t;
    if (t) fehlt.forEach(x => S.isin.set(x.kuerzel, t[x.kuerzel] ? t[x.kuerzel].isin : null));
  }
  /** Fehlende ISINs der Watchlist ergänzen und mit der Liste speichern */
  async function isinsErgaenzen() {
    const daten = S.daten, offene = S.liste.filter(x => !x.isin);
    if (!offene.length) return;
    S.isinFehler = false;
    try { await isinsSuchen(offene.map(x => ({ kuerzel: kuerzelVon(x), name: x.name }))); } catch (e) { S.isinFehler = true; }
    if (S.daten !== daten) return;   // Bestand gewechselt oder neu geladen
    let neu = false;
    S.liste.forEach(x => { const i = S.isin.get(kuerzelVon(x)); if (!x.isin && i) { x.isin = i; neu = true; } });
    if (neu) ElliottAnsicht.speichern();
    if (offen()) { listeZeigen(); kopfZeigen(); }
  }
  function isinText(k, isin) {
    if (isin || S.isin.get(k)) return 'ISIN ' + esc(isin || S.isin.get(k));
    if (S.isin.has(k)) return '<span title="Zu diesem Kürzel ließ sich keine ISIN sicher bestätigen. Kryptowährungen, Rohstoffe und Indizes haben meist keine.">keine ISIN gefunden</span>';
    if (S.isinAlt) return '<span title="Bitte den Programmcode des Kursdienstes in Cloudflare neu einspielen">ISIN: Kursdienst veraltet</span>';
    return S.isinFehler ? '<span title="Die ISIN-Abfrage hat gerade nicht geklappt. Später noch einmal versuchen.">ISIN gerade nicht abrufbar</span>' : 'ISIN …';
  }
  // ---------- Liste links ----------
  function sortiert() {
    const q = x => S.kurse.get(kuerzelVon(x));
    return S.liste.slice().sort((a, b) => sort === 'heute' ? (heute(q(b)) ?? -9) - (heute(q(a)) ?? -9) : a.name.localeCompare(b.name, 'de'));
  }
  function listeZeigen() {
    const box = $('#wlListe'); if (!box) return;
    if (!S.liste.length) { box.innerHTML = '<div class="karte"><p class="leise" style="margin:0">Noch keine Werte. Suche oben nach einer Aktie und füge sie hinzu.</p></div>'; return; }
    const y = box.querySelector('.tabelle-rahmen') ? box.querySelector('.tabelle-rahmen').scrollTop : 0;
    box.innerHTML = `<div class="tabelle-rahmen wl-rahmen"><table><thead><tr>
        <th data-s="name" class="${sort === 'name' ? 'sortiert auf' : ''}" title="Nach Name sortieren">Wert</th><th class="z" style="cursor:default" title="Letzter Kurs in der Währung der Börse">Kurs</th><th data-s="heute" class="z ${sort === 'heute' ? 'sortiert' : ''}" title="Veränderung gegenüber dem Schlusskurs des vorigen Handelstags. Klick: nach Tagesveränderung sortieren">Heute</th><th style="cursor:default"></th></tr></thead>
      <tbody>${sortiert().map(x => { const k = kuerzelVon(x), q = S.kurse.get(k), h = heute(q);
        return `<tr class="klickbar${k === S.wahl ? ' wl-aktiv' : ''}" data-k="${esc(k)}"><td class="wl-name" title="${esc(x.name)}"><button type="button" class="wl-wahl">${esc(x.name)}</button><span class="leise klein">${esc(k)}${x.isin ? `<small title="ISIN"> · ${esc(x.isin)}</small>` : ''}</span></td>
          <td class="z">${!q ? '<span class="leise">…</span>' : q.kurs == null ? '<span class="leise" title="Für dieses Kürzel liefert der Kursdienst keinen Kurs">kein Kurs</span>' : `${fmt(q.kurs)}<span class="leise klein">${esc(q.waehrung)}</span>`}</td>
          <td class="z ${farbe(h)}">${proz(h)}</td><td class="aktionen"><button class="weg rot" data-weg title="Von der Watchlist nehmen" aria-label="${esc(x.name)} von der Watchlist nehmen">✕</button></td></tr>`; }).join('')}</tbody></table></div>
      <p class="leise klein">${S.fehler ? `<span class="minus">${esc(S.fehler)}</span>` : S.stand ? 'Stand ' + new Date(S.stand).toLocaleTimeString('de-DE', { timeStyle: 'short' }) + ' Uhr · Kurse je nach Börse bis zu 15 Minuten verzögert' : 'Kurse werden geladen …'}</p>`;
    box.querySelector('.tabelle-rahmen').scrollTop = y;
    box.querySelectorAll('[data-s]').forEach(t => t.onclick = () => { sort = t.dataset.s; localStorage.setItem('depot.watchlist.sort', sort); listeZeigen(); });
    box.querySelectorAll('[data-k]').forEach(z => {
      z.onclick = () => waehlen(z.dataset.k);
      z.querySelector('[data-weg]').onclick = e => { e.stopPropagation(); entfernen(z.dataset.k); };
    });
  }

  // ---------- Einzelansicht rechts ----------
  function detailZeigen() {
    const box = $('#wlDetail'); if (!box) return;
    const x = eintrag(S.wahl);
    if (!x) { box.innerHTML = ''; return; }
    if (box.dataset.k === S.wahl && box.firstChild) { kopfZeigen(); return; }
    box.dataset.k = S.wahl;
    box.innerHTML = `<div class="karte wl-kopf" id="wlKopf"></div>
      <div class="karte diagramm" id="wlChart"><p class="laden">Kursverlauf wird geladen …</p></div>
      <div class="karte el-klar" id="wlFund"></div>
      <div class="karte" id="wlKz"><h3>Kennzahlen</h3><p class="laden">Kennzahlen werden geladen …</p></div>`;
    $('#wlFund').hidden = true;
    kopfZeigen(); chartLaden(S.wahl); kennzahlenLaden(S.wahl);
  }
  function kopfZeigen() {
    const box = $('#wlKopf'), x = eintrag(S.wahl); if (!box || !x) return;
    const q = S.kurse.get(S.wahl), h = heute(q), f = q && S.devisen[q.waehrung], fu = Fundamental.gemerkt(S.wahl);
    const spanne = q && q.kurs != null && fu && fu.hoch52 > fu.tief52 ? Math.max(0, Math.min(1, (q.kurs - fu.tief52) / (fu.hoch52 - fu.tief52))) : null;
    box.innerHTML = `<div class="wl-titel"><div><h2>${esc((fu && fu.name) || x.name)}</h2><span class="leise klein">${esc(S.wahl)} · ${isinText(S.wahl, x.isin)}${fu && fu.sektor ? ' · ' + esc(fu.sektor) : ''}</span></div>
        <a class="wl-elliott" href="#elliott/${encodeURIComponent(x.key)}" title="Elliott-Wellen-Analyse für diesen Wert öffnen">Elliott-Wellen ›</a></div>
      ${q && q.kurs != null ? `<div class="wl-kurs"><b>${fmt(q.kurs)} ${esc(q.waehrung)}</b><span class="${farbe(h)}" title="Veränderung gegenüber dem Schlusskurs des vorigen Handelstags">${q.vortag ? (q.kurs > q.vortag ? '+' : '') + fmt(q.kurs - q.vortag) + ' (' + proz(h) + ')' : ''}</span>
        ${q.waehrung !== 'EUR' && f ? `<span class="leise" title="Umgerechnet mit dem aktuellen Devisenkurs">≈ ${fmt(q.kurs * f)} €</span>` : ''}
        ${q.zeit ? `<span class="leise klein">${new Date(q.zeit).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}</span>` : ''}</div>` : ''}
      ${spanne != null ? `<div class="wl-spanne" title="Wo der Kurs zwischen Tief und Hoch der letzten 52 Wochen liegt"><span>${fmt(fu.tief52)}</span><div><i style="left:${(spanne * 100).toFixed(1)}%"></i></div><span>${fmt(fu.hoch52)}</span><em class="leise klein">52 Wochen</em></div>` : ''}`;
  }
  async function chartLaden(k) {
    try {
      if (!S.verlauf.has(k)) S.verlauf.set(k, await Kurse.verlauf(k));
      if (S.wahl === k && $('#wlChart')) chartZeigen();
    } catch (e) { if (S.wahl === k && $('#wlChart')) $('#wlChart').innerHTML = `<p class="leise">${esc(e.message)}</p>`; }
  }
  function chartZeigen() {
    const box = $('#wlChart'), v = S.verlauf.get(S.wahl); if (!box || !v) return;
    const tage = (ZEITEN.find(z => z[0] === zeit) || ZEITEN[2])[2], ende = Date.parse(v.d[v.d.length - 1]);
    let ab = tage === Infinity ? 0 : v.d.findIndex(d => Date.parse(d) >= ende - tage * 864e5);
    const alle = v.d.length - ab, schritt = Math.max(1, Math.floor(alle / 1500)), p = [];   // lange Verläufe ausdünnen
    for (let i = ab; i < v.d.length; i++) if ((i - ab) % schritt === 0 || i === v.d.length - 1) p.push({ datum: v.d[i], wert: v.k[i] });
    const wandel = p.length > 1 ? p[p.length - 1].wert / p[0].wert - 1 : null;
    box.innerHTML = `<div class="zeitwahl">${ZEITEN.map(([a, t]) => `<button data-wz="${a}" class="${a === zeit ? 'aktiv' : ''}">${t}</button>`).join('')}<span class="${farbe(wandel)}" title="Kursveränderung im gewählten Zeitraum, ohne Dividenden">${proz(wandel)}</span></div>${C.diagramm(p, { kurs: true, waehrung: v.waehrung })}`;
    box.querySelectorAll('[data-wz]').forEach(b => b.onclick = () => { zeit = b.dataset.wz; localStorage.setItem('depot.watchlist.zeit', zeit); chartZeigen(); });
  }
  async function kennzahlenLaden(k) {
    let f;
    try { f = await Fundamental.laden(k); }
    catch (e) { if (S.wahl === k && $('#wlKz')) $('#wlKz').innerHTML = `<h3>Kennzahlen</h3><p class="leise">${esc(e.message)}</p>`; return; }
    if (S.wahl !== k || !$('#wlKz')) return;
    $('#wlKz').innerHTML = `<h3>Kennzahlen</h3>${Fundamental.kennzahlenHtml(f, C.esc)}${Fundamental.jahreHtml(f, C.esc)}`;
    $('#wlFund').hidden = false; $('#wlFund').innerHTML = Fundamental.checkHtml(f, C.esc, 0);
    kopfZeigen();
  }

  global.WatchlistAnsicht = { zeigen };
})(window);
