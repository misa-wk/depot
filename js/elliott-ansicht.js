/*
 * Elliott-Wellen – Ansicht (Stufe 2: die App zählt selbst, der Nutzer kann jede Zählung ändern).
 *  Automatische Primär- und Alternativzählung mit Klartext; eigene Zählungen per Klick; die App prüft die Regeln
 *  und zeichnet Zielzone, Invalidierung und Projektion der nächsten Welle. Dazu MACD und RSI mit Divergenzen.
 *  Zählungen liegen in elliott.json des Datenbestands (Ablage.elliottLaden/-Speichern).
 */
(function (global) {
  'use strict';
  const $ = s => document.querySelector(s);
  const EL = () => global.Elliott;
  const TAG = 864e5;
  const epoch = d => Math.round(Date.parse(d + 'T00:00:00Z') / TAG);
  const datum = t => new Date(t * TAG).toISOString().slice(0, 10);
  const datumDE = t => { const d = datum(t); return d.slice(8, 10) + '.' + d.slice(5, 7) + '.' + d.slice(0, 4); };
  const fmt = v => v == null || !isFinite(v) ? '–' : new Intl.NumberFormat('de-DE', { minimumFractionDigits: v < 1 ? 4 : v < 10 ? 3 : 2, maximumFractionDigits: v < 1 ? 4 : v < 10 ? 3 : 2 }).format(v);

  const EBENEN = [['M', 'Monat'], ['W', 'Woche'], ['T', 'Tag']];
  const ZEITEN = [['alles', 'Gesamt'], ['10', '10 J'], ['5', '5 J'], ['3', '3 J'], ['1', '1 J'], ['0.5', '6 M']];
  const MACD_P = { '12-26-9': [12, 26, 9], '10-30-8': [10, 30, 8], '8-21-9': [8, 21, 9], '13-34-8': [13, 34, 8] };
  // Zeithorizonte der einfachen Ansicht: eine Karte je Horizont, Klick stellt Zeitebene und Zeitraum ein
  const HORIZONTE = [
    { name: 'Langfristig', wort: 'langfristig', unter: 'gesamter Verlauf', ebene: 'W', zeitraum: 'alles', mind: 3.5 },
    { name: 'Mittelfristig', wort: 'mittelfristig', unter: 'letzte 3 Jahre', ebene: 'W', zeitraum: '3', mind: 1.3 },
    { name: 'Kurzfristig', wort: 'kurzfristig', unter: 'letztes Jahr', ebene: 'T', zeitraum: '1', mind: 0 }];
  const RECHNE_LOG = false;   // Fibonacci-Rechnung in Kurspunkten; der Schalter „log“ ändert nur die Achse
  const STD_ANSICHT = { ebene: 'W', zeitraum: '3', log: true, filter: 15, macd: '12-26-9' };

  let C = null;   // Kontext aus app.js: { Z, esc, meldung, fehlerZeigen, inhalt, neueId }
  const S = { profilId: null, daten: null, reihen: new Map(), key: null, ent: null, reihe: null, k: [], wp: [], aktiv: null, bearbeiten: false, ersetzen: null, geo: null, speichernT: null, laeuft: 0 };
  const esc = s => C.esc(s);
  let experte = localStorage.getItem('depot.elliott.experte') === '1';

  // ---------- Daten ----------
  const normal = d => { d = d && typeof d === 'object' ? d : {}; d.werte = d.werte || {}; d.liste = d.liste || []; return d; };
  function eintrag(key) {
    if (!S.daten.werte[key]) S.daten.werte[key] = { name: wertName(key), zaehlungen: [], ansicht: { ...STD_ANSICHT } };
    const e = S.daten.werte[key];
    e.ansicht = e.ansicht || {};   // dasselbe Objekt behalten: die Knöpfe der Leiste halten einen Verweis darauf
    for (const [k, v] of Object.entries(STD_ANSICHT)) if (e.ansicht[k] === undefined) e.ansicht[k] = v;
    return e;
  }
  function wertName(key) {
    if (key.startsWith('wp:')) { const w = C.Z.wpCache.get(key.slice(3)); return w ? w.name : '?'; }
    const l = S.daten.liste.find(x => x.key === key); return l ? l.name : key.slice(2);
  }
  function speichern() {
    clearTimeout(S.speichernT);
    const p = C.Z.profil, daten = S.daten;   // festhalten: der Bestand kann bis zum Speichern gewechselt sein
    S.speichernT = setTimeout(async () => {
      try { await Ablage.elliottSpeichern(p, daten); statusZeigen('gespeichert'); }
      catch (e) {
        if (e.name === 'KonfliktFehler') {
          C.meldung('Ein anderes Gerät hat Zählungen oder die Watchlist geändert – neuer Stand wird geladen. Bitte die letzte Änderung wiederholen.');
          if (S.daten === daten) S.daten = null;
          window.dispatchEvent(new HashChangeEvent('hashchange'));   // offene Ansicht neu aufbauen
        }
        else C.fehlerZeigen(e);
      }
    }, 500);
    statusZeigen('wird gespeichert …');
  }
  function statusZeigen(t) { const s = $('#elStatus'); if (s) s.textContent = t; }

  /** Gemeinsamer Speicher (elliott.json) – die Watchlist ist daten.liste: [{ key: 'y:KÜRZEL', name }] */
  async function speicher(ctx) {
    C = ctx;
    if (S.profilId !== C.Z.profil.id) { S.profilId = C.Z.profil.id; S.daten = null; S.reihen.clear(); S.aktiv = null; S.key = null; }
    if (!S.daten) { const id = S.profilId, d = normal(await Ablage.elliottLaden(C.Z.profil)); if (id === S.profilId && !S.daten) S.daten = d; }
    return S.daten;
  }

  /** Kursreihe: langer Verlauf über den Kursdienst (Börsenwährung), sonst die gespeicherten Kurse (Euro) */
  function reiheLaden(key) {
    const alt = S.reihen.get(key);
    if (alt && Date.now() - alt.zeit < 30 * 60000) return alt;   // danach neu holen, damit der Kurs aktuell bleibt
    const p = (async () => {
      let kuerzel = null, id = null, fehler = '';
      if (key.startsWith('wp:')) {
        id = key.slice(3);
        const w = C.Z.wpCache.get(id), a = C.Z.daten.kurseNeu && C.Z.daten.kurseNeu.aktuell;
        const eig = S.daten.werte[key] && S.daten.werte[key].kuerzel;
        kuerzel = eig || (w && (w.yahoo || (a && a[id] && a[id].kuerzel) || Kurse.kandidaten(w)[0]));
      } else kuerzel = key.slice(2);
      if (kuerzel && Kurse.eingerichtet()) {
        try {
          const j = await Kurse.verlauf(kuerzel), hl = j.h && j.l && j.h.length === j.k.length;
          return { t: j.d.map(epoch), c: j.k, h: hl ? j.h : null, l: hl ? j.l : null, waehrung: j.waehrung || '', kuerzel, quelle: 'Kursdienst (' + kuerzel + ')' + (hl ? '' : ' · nur Schlusskurse – Kursdienst neu einspielen für Tageshoch/-tief') };
        }
        catch (e) { fehler = e.message; if (!id) throw e; }
      }
      const k = id && C.Z.daten.kurse[id];
      if (k && k.d.length) return { t: k.d.slice(), c: k.c.slice(), waehrung: 'EUR', kuerzel, quelle: 'gespeicherte Kurse in Euro', hinweis: fehler || (kuerzel ? '' : 'Kein Kürzel für den Kursdienst bekannt.') };
      throw new Error(fehler || 'Für diesen Wert gibt es keine Kurse.');
    })();
    p.zeit = Date.now();
    S.reihen.set(key, p);
    p.catch(() => { if (S.reihen.get(key) === p) S.reihen.delete(key); });
    return p;
  }

  // ---------- Seite ----------
  async function zeigen(arg, ctx) {
    C = ctx;
    const nr = ++S.laeuft;
    if (S.profilId !== C.Z.profil.id) { S.profilId = C.Z.profil.id; S.daten = null; S.reihen.clear(); S.aktiv = null; }
    if (!S.daten) {
      C.inhalt().innerHTML = '<p class="laden">Elliott-Zählungen werden geladen …</p>';
      try { S.daten = normal(await Ablage.elliottLaden(C.Z.profil)); }
      catch (e) { C.inhalt().innerHTML = `<p class="warnung">${esc(e.message)}</p>`; return; }
      if (nr !== S.laeuft) return;
    }
    let key = arg ? decodeURIComponent(arg) : localStorage.getItem('depot.elliott.wert') || '';
    if (key && !gueltig(key)) key = '';
    if (key !== S.key) { S.aktiv = null; S.bearbeiten = false; S.ersetzen = null; }
    S.key = key;
    seiteAufbauen();
    if (!key) return;
    localStorage.setItem('depot.elliott.wert', key);
    S.ent = eintrag(key);
    $('#elChart').innerHTML = '<p class="laden">Kursverlauf wird geladen …</p>';
    try { S.reihe = await reiheLaden(key); }
    catch (e) { if (nr === S.laeuft) $('#elChart').innerHTML = `<p class="warnung">${esc(e.message)}</p>`; return; }
    if (nr !== S.laeuft || !$('#elChart')) return;
    neuRechnen();
    autoAktualisieren();
    allesZeichnen();
  }
  const gueltig = key => key.startsWith('y:') ? true : key.startsWith('wp:') && C.Z.wpCache.has(key.slice(3));

  function seiteAufbauen() {
    const Z = C.Z, d = S.daten;
    const mitZ = Object.keys(d.werte).filter(k => d.werte[k].zaehlungen && d.werte[k].zaehlungen.length && gueltig(k));
    const wps = Z.daten.wertpapiere.filter(w => !w.inaktiv && (Z.daten.kurse[w.id] || w.yahoo)).sort((a, b) => a.name.localeCompare(b.name, 'de'));
    const opt = (k, n) => `<option value="${esc(k)}" ${k === S.key ? 'selected' : ''}>${esc(n)}</option>`;
    C.inhalt().innerHTML = `<h1>Elliott-Wellen</h1>
      <div class="el-kopf">
        <select id="elWert" title="Wert für die Analyse wählen"><option value="">– Wert wählen –</option>
          ${mitZ.length ? `<optgroup label="Mit Zählung">${mitZ.map(k => opt(k, wertName(k))).join('')}</optgroup>` : ''}
          ${d.liste.length ? `<optgroup label="Watchlist">${d.liste.map(x => opt(x.key, x.name + ' · ' + x.key.slice(2))).join('')}</optgroup>` : ''}
          ${S.key.startsWith('y:') && !d.liste.some(x => x.key === S.key) && !mitZ.includes(S.key) ? opt(S.key, S.key.slice(2)) : ''}
          <optgroup label="Wertpapiere im Datenbestand">${wps.map(w => opt('wp:' + w.id, w.name)).join('')}</optgroup>
        </select>
        <button id="elSuchen" title="Einen Wert hinzufügen, der nicht im Depot liegt (z. B. eine Aktie auf der Beobachtungsliste)">＋ Weiteren Wert</button>
        ${S.key.startsWith('wp:') ? '<button id="elKuerzel" class="el-exp" title="Börsenkürzel für die Analyse ändern, z. B. die US-Notierung in Dollar (NFLX) statt des deutschen Börsenplatzes. Gilt nur für die Elliott-Ansicht.">Kürzel …</button>' : ''}
        ${S.key.startsWith('y:') ? '<button id="elListeWeg" class="weg rot" title="Diesen Wert von der Beobachtungsliste nehmen (Zählungen bleiben gespeichert)">✕ aus Liste</button>' : ''}
        ${S.key ? '<button id="elExperte" title="Blendet Zeitebene, Zählungen, Regelprüfung und Indikatoren ein oder aus. Zum Lesen der Einschätzung nicht nötig."></button>' : ''}
        <span id="elStatus" class="leise klein"></span>
      </div>
      <div id="elTreffer" class="w-treffer"></div>
      ${S.key ? `<div id="elHor"></div><div class="el-leisten el-exp"><div class="zeitwahl el-leiste"><span class="leise klein zw-titel">Zeitebene</span>${EBENEN.map(([k, t]) => `<button data-ebene="${k}">${t}</button>`).join('')}</div>
        <div class="zeitwahl el-leiste"><span class="leise klein zw-titel">Zeitraum</span>${ZEITEN.map(([k, t]) => `<button data-zeit="${k}">${t}</button>`).join('')}</div>
        <div class="zeitwahl el-leiste"><label class="el-schalter" title="Logarithmische Achse: gleiche Prozentbewegungen sind gleich hoch. Ändert nur das Bild, nicht die Zonen"><input type="checkbox" id="elLog"> log</label>
        <label class="el-schalter" title="Mindestbewegung, ab der die App einen Wendepunkt vorschlägt (graue Punkte). Größer = nur große Wellen."><span class="leise klein">Wendepunkte ab</span> <input type="number" id="elFilter" min="1" max="80" step="1" style="width:58px"> %</label>
        <label class="el-schalter" title="Einstellung des MACD: schnelle Linie – langsame Linie – Signallinie"><span class="leise klein">MACD</span> <select id="elMacd">${Object.keys(MACD_P).map(k => `<option>${k}</option>`).join('')}</select></label>
      </div></div>
      <div class="karte el-chart-karte"><div id="elChart" class="el-chart"></div></div>
      <div class="karte el-klar" id="elKlar"></div>
      <div class="karte el-klar" id="elFund"></div>
      <div class="el-spalten el-exp">
        <div class="karte"><h3>Zählungen</h3><div id="elZaehl"></div></div>
        <div class="karte"><h3>Auswertung</h3><div id="elAus"></div></div>
      </div>
      <div class="karte el-ind-karte el-exp"><h3>Indikatoren</h3><div id="elInd"></div></div>
      <p class="leise klein">Hinweise nach der Elliott-Wellen-Methode – Wahrscheinlichkeiten, keine Anlageempfehlung. Zählung, Zonen und Entscheidungen bleiben deine eigene Einschätzung.</p>`
      : '<p class="leise">Wähle oben einen Wert. Du kannst auch Werte hinzufügen, die nicht im Depot liegen.</p>'}`;
    $('#elWert').onchange = e => { location.hash = '#elliott/' + encodeURIComponent(e.target.value); };
    $('#elSuchen').onclick = suchen;
    if ($('#elListeWeg')) $('#elListeWeg').onclick = () => { S.daten.liste = S.daten.liste.filter(x => x.key !== S.key); speichern(); localStorage.removeItem('depot.elliott.wert'); location.hash = '#elliott'; };
    if ($('#elKuerzel')) $('#elKuerzel').onclick = () => {
      const e = eintrag(S.key), n = prompt('Yahoo-Kürzel für die Analyse (leer = wie im Depot):', e.kuerzel || '');
      if (n === null) return;
      if (n.trim()) e.kuerzel = n.trim().toUpperCase(); else delete e.kuerzel;
      S.reihen.delete(S.key); speichern(); zeigen(encodeURIComponent(S.key), C);
    };
    if (!S.key) return;
    const a = eintrag(S.key).ansicht;
    const exp = () => { C.inhalt().classList.toggle('el-einfach', !experte); $('#elExperte').textContent = experte ? 'Einfache Ansicht' : 'Expertenansicht'; };
    exp();
    $('#elExperte').onclick = () => { experte = !experte; localStorage.setItem('depot.elliott.experte', experte ? '1' : '0'); S.bearbeiten = false; S.ersetzen = null; exp(); if (S.ent && S.k.length) allesZeichnen(); };
    document.querySelectorAll('[data-ebene]').forEach(b => { b.classList.toggle('aktiv', b.dataset.ebene === a.ebene); b.onclick = () => { a.ebene = b.dataset.ebene; ansichtGeaendert(true); }; });
    document.querySelectorAll('[data-zeit]').forEach(b => { b.classList.toggle('aktiv', b.dataset.zeit === a.zeitraum); b.onclick = () => { a.zeitraum = b.dataset.zeit; ansichtGeaendert(false); }; });
    $('#elLog').checked = !!a.log; $('#elLog').onchange = e => { a.log = e.target.checked; ansichtGeaendert(false); };
    $('#elFilter').value = a.filter; $('#elFilter').onchange = e => { a.filter = Math.min(80, Math.max(1, +e.target.value || 15)); ansichtGeaendert(true); };
    $('#elMacd').value = a.macd; $('#elMacd').onchange = e => { a.macd = e.target.value; ansichtGeaendert(true); };
  }
  function ansichtGeaendert(neu) {
    const a = S.ent.ansicht;
    document.querySelectorAll('[data-ebene]').forEach(b => b.classList.toggle('aktiv', b.dataset.ebene === a.ebene));
    document.querySelectorAll('[data-zeit]').forEach(b => b.classList.toggle('aktiv', b.dataset.zeit === a.zeitraum));
    if (neu) neuRechnen();
    autoAktualisieren();
    allesZeichnen();
    speichern();
  }
  async function suchen() {
    const q = prompt('Wert suchen (Name, ISIN oder Kürzel, z. B. „Rocket Lab“ oder „RKLB“):');
    if (!q || !q.trim()) return;
    const ziel = $('#elTreffer');
    if (!Kurse.eingerichtet()) { ziel.textContent = 'Dafür braucht es den Kursdienst (Einstellungen → Kursdienst).'; return; }
    ziel.textContent = 'Suche …';
    try {
      const t = await Kurse.suchen(q.trim());
      ziel.innerHTML = t.length ? t.slice(0, 10).map((x, i) => `<button type="button" data-tr="${i}">${esc(x.kuerzel)} <span class="leise">${esc(x.name)} · ${esc(x.boerse)}</span></button>`).join('') : 'Nichts gefunden.';
      ziel.querySelectorAll('[data-tr]').forEach(b => b.onclick = () => {
        const x = t[+b.dataset.tr], key = 'y:' + x.kuerzel;
        if (!S.daten.liste.some(l => l.key === key)) S.daten.liste.push({ key, name: x.name || x.kuerzel });
        speichern(); location.hash = '#elliott/' + encodeURIComponent(key);
      });
    } catch (e) { ziel.textContent = e.message; }
  }

  // ---------- Rechnen ----------
  function neuRechnen() {
    const a = S.ent.ansicht;
    S.k = EL().kerzen(S.reihe, a.ebene);
    S.wp = EL().wendepunkte(S.k, a.filter / 100);
    const c = S.k.map(x => x.c), [f, s, g] = MACD_P[a.macd] || MACD_P['12-26-9'];
    S.macd = EL().macd(c, f, s, g);
    S.rsi = EL().rsi(c, 14);
  }
  const aktiveZ = () => S.ent && S.ent.zaehlungen.find(z => z.id === S.aktiv) || null;
  function zeitStart() { const a = S.ent.ansicht, tE = S.k[S.k.length - 1].t; return a.zeitraum === 'alles' ? -Infinity : tE - parseFloat(a.zeitraum) * 365.25; }

  /** Automatische Zählungen neu bestimmen (ersetzt nur automatische, eigene bleiben) */
  function autoAktualisieren(knopf) {
    if (!S.ent || !S.k.length) return;
    const a = S.ent.ansicht, zl = S.ent.zaehlungen, eigene = zl.filter(z => !z.auto), bisher = zl.filter(z => z.auto);
    let gefunden = [];
    try { gefunden = EL().autoZaehlen(S.k, RECHNE_LOG, { tStart: zeitStart() }); } catch (e) { console.error(e); }
    const neu = gefunden.map(z => ({ id: C.neueId(), muster: z.muster, grad: z.grad, alt: z.alt, prozent: z.prozent, null0: false, punkte: z.punkte, waehrung: S.reihe.waehrung, auto: true }));
    const sig = l => JSON.stringify(l.map(z => [z.muster, z.grad, z.alt, z.prozent, z.punkte.map(p => [p.t, p.p])]));
    const aktivWarAuto = !S.aktiv || !zl.some(z => z.id === S.aktiv) || bisher.some(z => z.id === S.aktiv);
    if (sig(bisher) !== sig(neu)) { S.ent.zaehlungen = [...neu, ...eigene]; speichern(); }
    if (aktivWarAuto) S.aktiv = (S.ent.zaehlungen.find(z => z.auto && !z.alt) || S.ent.zaehlungen[0] || {}).id || null;
    S.autoLeer = !neu.length;
    if (knopf) { S.bearbeiten = false; S.ersetzen = null; allesZeichnen(); C.meldung(neu.length ? 'Neu gezählt.' : 'In diesem Zeitraum findet die App keine stimmige Zählung.'); }
  }

  /** Fundamental-Check neben der Zählung: eigene Aussage, verändert die Zählung und ihre Prozente nicht */
  async function fundZeigen() {
    const box = $('#elFund'); if (!box) return;
    const key = S.key, kuerzel = S.reihe.kuerzel;
    if (!kuerzel || !Kurse.eingerichtet()) { box.hidden = true; return; }
    let f = Fundamental.gemerkt(kuerzel);
    if (!f) {
      box.innerHTML = '<h3>Fundamental-Check</h3><p class="leise">Kennzahlen werden geladen …</p>';
      try { f = await Fundamental.laden(kuerzel); }
      catch (e) { if (S.key === key && $('#elFund')) $('#elFund').innerHTML = `<h3>Fundamental-Check</h3><p class="leise">${esc(e.message)}</p>`; return; }
      if (S.key !== key || !$('#elFund')) return;
    }
    const z = aktiveZ(), n = z && z.punkte.length >= 2 ? EL().naechste(z, RECHNE_LOG) : null;
    $('#elFund').innerHTML = Fundamental.checkHtml(f, esc, n ? n.richtung : 0);
  }

  /** Automatische Hauptzählung je Zeithorizont; unabhängig von der gewählten Ansicht und nicht gespeichert */
  function horizonteRechnen() {
    const m = S.horizonte;
    if (m && m.reihe === S.reihe) return m.liste;
    const liste = horizonteFuer(S.reihe);
    S.horizonte = { reihe: S.reihe, liste };
    return liste;
  }
  function horizonteFuer(reihe) {
    const log = RECHNE_LOG, E = EL(), t = reihe.t, tE = t[t.length - 1], jahre = (tE - t[0]) / 365.25, kurs = reihe.c[reihe.c.length - 1];
    const liste = HORIZONTE.filter(h => jahre >= h.mind).map(h => {
      let z = null;
      try { z = E.autoZaehlen(E.kerzen(reihe, h.ebene), log, { tStart: h.zeitraum === 'alles' ? -Infinity : tE - parseFloat(h.zeitraum) * 365.25 }).find(x => !x.alt) || null; } catch (e) { console.error(e); }
      const n = z ? E.naechste(z, log) : null;
      return { h, z, n, ab: n ? E.abstand(n, kurs) : null, kurs };
    });
    // dieselbe Zählung in zwei Zeiträumen ist keine zweite Bestätigung
    const sig = x => x.z && x.z.punkte.map(p => datum(p.t).slice(0, 7) + p.p).join();
    liste.forEach((x, i) => { x.wie = x.z ? liste.slice(0, i).find(y => sig(y) === sig(x)) || null : null; });
    return liste;
  }
  function horizonteZeigen() {
    const box = $('#elHor'); if (!box) return;
    const a = S.ent.ansicht, l = horizonteRechnen(), E = EL();
    const karte = ({ h, z, n, ab, kurs, wie }, i) => {
      const aktiv = a.ebene === h.ebene && a.zeitraum === h.zeitraum, auf = n && n.richtung > 0;
      return `<button type="button" class="el-h${aktiv ? ' aktiv' : ''}" data-h="${i}" aria-pressed="${aktiv}" title="Im Chart anzeigen">
        <span class="el-h-kopf">${h.name} <span class="leise klein">${h.unter}</span></span>
        ${n ? `<b class="${ab.lage === 'in' ? (auf ? 'el-gold' : 'plus') : ab.lage === 'vorbei' ? 'leise' : auf ? 'plus' : 'minus'}">${ab.lage === 'in' ? `● Kurs in der ${auf ? 'Verkaufszone' : 'Kaufzone'}` : ab.lage === 'vorbei' ? 'Zielzone schon durchlaufen' : auf ? '▲ Zielzone oberhalb' : '▼ Zielzone unterhalb'}</b>
          <span>Zone ${fmt(n.zone[0])} – ${fmt(n.zone[1])}</span>
          <span class="leise klein">${esc(ab.text)}</span>
          ${E.chance(n, kurs) != null ? `<span class="klein" title="Chance, dass der Kurs die Zone erreicht, bevor die Zählung falsch ist. Berechnet aus den Abständen zur Zone und zur Ungültig-Marke, an 86 Aktien nachgeprüft.">Chance rund <b>${E.chance(n, kurs)} %</b></span>` : ''}
          ${ab.weit ? '<span class="el-warn klein">⚠ sehr weit weg, kein Ziel für heute</span>' : ''}
          <span class="el-inv-t klein">Falsch ${n.inv.preis < kurs ? 'unter' : 'über'} ${fmt(n.inv.preis)}</span>${E.wackelig(n, kurs) ? '<span class="el-warn klein">⚠ sehr unsicher, die Marke liegt direkt am Kurs</span>' : ''}${wie ? `<span class="leise klein">dieselbe Zählung wie ${wie.h.wort}</span>` : ''}`
        : `<b class="leise">${z ? 'Richtung offen' : 'Keine klare Zählung'}</b><span class="leise klein">${z ? 'Das Muster ist abgeschlossen, eine Zielzone gibt es nicht.' : 'Hier passt kein Muster gut genug zu den Regeln.'}</span>`}</button>`;
    };
    const alle = l.filter(x => x.n && !x.wie), drin = alle.filter(x => x.ab.lage === 'in'), mit = alle.filter(x => x.ab.lage === 'weg'), r = mit.map(x => x.n.richtung), wort = x => x > 0 ? 'Anstieg' : 'Rückgang';
    // gleiche Zählung in mehreren Zeiträumen: alle nennen
    const namen = x => [x, ...l.filter(y => y.wie === x && y.ab.lage === x.ab.lage)].map(y => y.h.wort).join(', ').replace(/, ([^,]*)$/, ' und $1');
    const satz = drin.map(x => `${namen(x)} in der ${x.n.richtung > 0 ? 'Verkaufszone, dort erwartet die Methode einen Rückschlag' : 'Kaufzone, dort erwartet die Methode den nächsten Anstieg'}`).join('; ');
    const fazit = !alle.length ? '' : drin.length ? `<b>Kurs in einer Zielzone:</b> ${satz}.${mit.length ? ` ${mit.map(x => `${x.n.richtung === drin[0].n.richtung ? 'Dagegen' : 'Passend dazu'} zeigt die Zählung ${namen(x)} auf einen ${wort(x.n.richtung)}.`).join(' ')}` : ''} Das ist eine Lesart der Methode, keine Vorhersage.` : !mit.length ? '<b>Zielzone schon durchlaufen:</b> Der Kurs hat dort nicht gedreht, die Zählung ist damit fraglich.' : mit.length < 2 ? '<b>Wenig Aussagekraft:</b> Es gibt hier nur eine auswertbare Zählung, also keinen Vergleich.' : r.every(x => x === r[0])
      ? `<b>Einheitliches Bild:</b> ${mit.length === 3 ? 'Alle drei Zeiträume' : 'Beide unterschiedlichen Zählungen'} zeigen auf einen ${wort(r[0])}. Das ist eine Lesart der Methode, keine Vorhersage.`
      : `<b>Uneinheitliches Bild:</b> ${mit.map(x => x.h.wort + ' ' + wort(x.n.richtung)).join(', ')}. Eine kürzere Bewegung kann gegen die größere laufen, eindeutig ist die Lage so aber nicht.`;
    box.innerHTML = `<div class="el-horizonte" style="--n:${l.length}">${l.map(karte).join('')}</div>${fazit ? `<p class="el-fazit">${fazit}</p>` : ''}`;
    box.querySelectorAll('[data-h]').forEach(b => b.onclick = () => {
      const h = l[+b.dataset.h].h; a.ebene = h.ebene; a.zeitraum = h.zeitraum;
      S.aktiv = null; S.bearbeiten = false; S.ersetzen = null;   // Karte zeigt die automatische Zählung
      ansichtGeaendert(true);
    });
  }

  /** Einschätzung in Worten (für die aktive bzw. erste Primärzählung) */
  function klarZeigen() {
    const box = $('#elKlar'); if (!box) return;
    const zl = S.ent.zaehlungen, E = EL(), a = S.ent.ansicht, letzt = S.k.length ? S.k[S.k.length - 1].c : null;
    const az = aktiveZ();
    const prim = (az && az.punkte.length >= 3 ? az : null) || zl.find(z => !z.alt && z.punkte.length >= 3);
    if (!prim) {
      box.innerHTML = `<h3>Einschätzung der App</h3><p class="leise">${S.autoLeer ? 'Die App findet in diesem Zeitraum keine stimmige Elliott-Zählung. Probiere einen anderen Zeitraum oder die Zeitebene Tag bzw. Monat.' : 'Noch keine Zählung.'}</p>`;
      return;
    }
    const zweite = zl.find(z => z !== prim && z.punkte.length >= 3 && z.alt !== prim.alt) || zl.find(z => z !== prim && z.punkte.length >= 3);
    const saetze = z => E.klartext(z, RECHNE_LOG, letzt, fmt);
    const html = saetze(prim).map(x => x.art === 'erwartung' ? `<p><b class="${x.lage === 'in' ? (x.richtung > 0 ? 'el-gold' : 'plus') : x.lage === 'vorbei' ? 'leise' : x.richtung > 0 ? 'plus' : 'minus'}">${esc(x.text)}</b></p>` : x.art === 'ungueltig' ? `<p class="el-inv-t">${esc(x.text)}</p>` : x.art === 'weit' ? `<p class="el-warn">⚠ ${esc(x.text)}</p>` : `<p>${esc(x.text)}</p>`).join('');
    const titel = z => `${z.alt ? 'Alternative' : 'Hauptszenario'}${!z.auto && z.prozent != null ? ' (' + z.prozent + ' %)' : ''}`;
    box.innerHTML = `<h3>Einschätzung der App <span class="leise klein" title="Hauptszenario = die Zählung, die am besten zu den Regeln passt. Das heißt nicht, dass sie wahrscheinlicher eintrifft.">${esc(titel(prim))}${prim.auto ? '' : ' · eigene Zählung'}</span></h3>${html}
      ${zweite ? `<p class="leise el-k-alt"><b>${esc(titel(zweite))}:</b> ${esc(saetze(zweite).filter(x => x.art !== 'kurs' || x.lage === 'weg').map(x => x.text).join(' '))}</p>` : ''}
      <p class="leise klein"><b>Gut zu wissen:</b> In einer Rückrechnung an 86 Aktien trafen die automatischen Zählungen nicht häufiger ein als der Zufall. Nutze Zonen und Marken zur Orientierung, nicht als Kauf- oder Verkaufssignal. Keine Anlageempfehlung. Im Chart: farbige Linie = Zählung, Kasten = Zielzone, orange gestrichelt = ab hier ist die Zählung falsch, grün/rot gepunktet = letztes Hoch darüber und Tief darunter.</p>`;
  }

  // ---------- Zeichnen ----------
  function allesZeichnen() { horizonteZeigen(); chartZeichnen(); klarZeigen(); fundZeigen(); zaehlungenZeigen(); auswertungZeigen(); indikatorenZeigen(); }

  /** Achsenwerte: runde Zahlen */
  function teilung(lo, hi, n, log) {
    if (log && hi / lo > 4) {
      const r = [];
      for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) for (const m of [1, 2, 5]) { const v = m * 10 ** e; if (v >= lo && v <= hi) r.push(v); }
      if (r.length >= 3) return r;
    }
    const roh = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(roh)), sch = [1, 2, 2.5, 5, 10].map(x => x * p).find(x => x >= roh);
    const r = []; for (let v = Math.ceil(lo / sch) * sch; v <= hi; v += sch) r.push(+v.toPrecision(12));
    return r;
  }

  function chartZeichnen() {
    const box = $('#elChart'); if (!box || !S.k.length) return;
    const a = S.ent.ansicht, B = Math.max(320, box.clientWidth || 900), H = B < 640 ? 330 : 460;
    const L = 6, Rr = 74, O = 14, U = 24;
    const tEnde = S.k[S.k.length - 1].t;
    let tStart = a.zeitraum === 'alles' ? S.k[0].t : tEnde - parseFloat(a.zeitraum) * 365.25;
    const vis = S.k.filter(x => x.t >= tStart); if (vis.length < 2) return;
    tStart = vis[0].t;
    const t1 = tEnde + (tEnde - tStart) * 0.22;
    const z0 = aktiveZ(), nx = z0 && z0.punkte.length >= 2 ? EL().naechste(z0, RECHNE_LOG) : null;
    // Wertebereich: sichtbare Kurse; Zone, Projektion und Zählpunkte nur, wenn sie nicht extrem weit weg liegen
    let lo = Math.min(...vis.map(x => x.l)), hi = Math.max(...vis.map(x => x.h));
    const extra = [];
    S.ent.zaehlungen.forEach(z => z.punkte.forEach(p => { if (p.t >= tStart) extra.push(p.p); }));
    if (nx) extra.push(nx.zone[0], nx.zone[1], nx.inv.preis);
    if (z0 && z0.punkte.length >= 2) EL().projektion(z0, RECHNE_LOG).forEach(p => extra.push(p.p));
    extra.forEach(v => { if (v > 0 && v > lo / 4 && v < hi * 4) { lo = Math.min(lo, v); hi = Math.max(hi, v); } });
    const log = a.log && lo > 0;
    const f = v => log ? Math.log(Math.max(v, 1e-9)) : v;
    const pad = (f(hi) - f(lo)) * 0.06 || 1, fmin = f(lo) - pad, fmax = f(hi) + pad;
    const x = t => L + (B - L - Rr) * (t - tStart) / (t1 - tStart);
    const y = v => O + (H - O - U) * (1 - (f(v) - fmin) / (fmax - fmin));
    const xi = px => tStart + (px - L) / (B - L - Rr) * (t1 - tStart);
    const yi = py => { const g = fmax - (py - O) / (H - O - U) * (fmax - fmin); return log ? Math.exp(g) : g; };
    S.geo = { B, H, L, Rr, O, U, x, y, xi, yi, vis, tStart, t1 };
    const xr = B - Rr, teile = [];
    // Gitter, Preisachse rechts
    const pl = log ? Math.exp(fmin) : fmin, ph = log ? Math.exp(fmax) : fmax;
    for (const v of teilung(Math.max(pl, log ? 1e-9 : -Infinity), ph, 6, log)) teile.push(`<line x1="${L}" x2="${xr}" y1="${y(v)}" y2="${y(v)}" class="el-gitter"/><text x="${xr + 6}" y="${y(v) + 4}" class="el-achse">${fmt(v)}</text>`);
    // Zeitachse
    const spanne = t1 - tStart, jahre = spanne > 900;
    const st = new Date(tStart * TAG);
    for (let d = new Date(Date.UTC(st.getUTCFullYear(), st.getUTCMonth() + 1, 1)); d.getTime() / TAG <= t1; d.setUTCMonth(d.getUTCMonth() + 1)) {
      const t = Math.round(d.getTime() / TAG), m = d.getUTCMonth();
      const schritt = spanne > 9000 ? (d.getUTCFullYear() % 5 === 0 && m === 0) : spanne > 4000 ? (d.getUTCFullYear() % 2 === 0 && m === 0) : jahre ? m === 0 : spanne > 400 ? m % 3 === 0 : true;
      if (!schritt) continue;
      teile.push(`<line x1="${x(t)}" x2="${x(t)}" y1="${O}" y2="${H - U}" class="el-gitter"/><text x="${x(t)}" y="${H - 7}" class="el-achse" text-anchor="middle">${jahre ? d.getUTCFullYear() : String(m + 1).padStart(2, '0') + '/' + String(d.getUTCFullYear()).slice(2)}</text>`);
    }
    // Zukunftsbereich leicht absetzen
    teile.push(`<rect x="${x(tEnde)}" y="${O}" width="${xr - x(tEnde)}" height="${H - O - U}" class="el-zukunft"/>`);
    // Kerzen (Hoch–Tief als Strich) und Schlusskurslinie
    if (a.ebene !== 'T' && vis.length < (B - Rr) / 2.5) teile.push(`<path d="${vis.map(k => `M${x(k.t).toFixed(1)} ${y(k.h).toFixed(1)}V${y(k.l).toFixed(1)}`).join('')}" class="el-spanne"/>`);
    teile.push(`<path d="${vis.map((k, i) => (i ? 'L' : 'M') + x(k.t).toFixed(1) + ' ' + y(k.c).toFixed(1)).join('')}" class="el-kurs"/>`);
    // Unterstützung / Widerstand aus den letzten Wendepunkten
    const letzt = S.k[S.k.length - 1].c, marken = markenFinden(letzt);
    marken.wid.slice(0, 1).forEach(v => teile.push(`<line x1="${L}" x2="${xr}" y1="${y(v)}" y2="${y(v)}" class="el-wid"/><text x="${xr - 4}" y="${y(v) - 4}" class="el-mtext gruen" text-anchor="end">▲ ${fmt(v)}</text>`));
    marken.unt.slice(0, 1).forEach(v => teile.push(`<line x1="${L}" x2="${xr}" y1="${y(v)}" y2="${y(v)}" class="el-unt"/><text x="${xr - 4}" y="${y(v) + 13}" class="el-mtext rot" text-anchor="end">▼ ${fmt(v)}</text>`));
    // Zielzone, Invalidierung und Projektion der aktiven Zählung
    if (nx) {
      const farbe = EL().GRADE[z0.grad].farbe, xa = x(nx.t0);
      const r1 = [y(nx.zone[1]), y(nx.zone[0])], r2 = [y(nx.kern[1]), y(nx.kern[0])];
      teile.push(`<rect x="${xa}" y="${r1[0]}" width="${Math.max(0, xr - xa)}" height="${Math.max(1, r1[1] - r1[0])}" fill="${farbe}" opacity=".13"><title>Zielzone der Welle ${esc(nx.welle)}: ${fmt(nx.zone[0])} – ${fmt(nx.zone[1])} (übliche Fibonacci-Spanne)</title></rect>`);
      teile.push(Math.abs(r2[1] - r2[0]) < 2 ? `<line x1="${xa}" x2="${xr}" y1="${r2[0]}" y2="${r2[0]}" stroke="${farbe}" stroke-width="2" opacity=".8"/>` : `<rect x="${xa}" y="${r2[0]}" width="${Math.max(0, xr - xa)}" height="${r2[1] - r2[0]}" fill="${farbe}" opacity=".28"><title>Häufigster Bereich: ${fmt(nx.kern[0])} – ${fmt(nx.kern[1])}</title></rect>`);
      teile.push(`<text x="${xr - 6}" y="${(r1[0] + r1[1]) / 2 + 4}" class="el-ztext" fill="${farbe}" text-anchor="end">Zone ${esc(nx.welle)}</text>`);
      const yv = y(nx.inv.preis);
      if (yv > O && yv < H - U) teile.push(`<line x1="${xa}" x2="${xr}" y1="${yv}" y2="${yv}" class="el-inv"/><text x="${xr + 6}" y="${yv + 4}" class="el-invtext">✕ ${fmt(nx.inv.preis)}</text>`);
      const pr = EL().projektion(z0, RECHNE_LOG);
      for (let i = 1; i < pr.length; i++) {
        const auf = pr[i].p > pr[i - 1].p;
        teile.push(`<line x1="${x(pr[i - 1].t)}" y1="${y(pr[i - 1].p)}" x2="${Math.min(x(pr[i].t), xr - 8)}" y2="${y(pr[i].p)}" class="el-proj ${auf ? 'auf' : 'ab'}" ${z0.alt ? 'stroke-dasharray="6 4"' : ''} marker-end="url(#elPfeil${auf ? 'A' : 'B'})"/>`);
      }
    }
    // vorgeschlagene Wendepunkte
    const wpVis = S.wp.filter(w => w.t >= tStart);
    S.wpVis = wpVis;
    if (experte) teile.push(wpVis.map(w => `<circle cx="${x(w.t)}" cy="${y(w.p)}" r="3" class="el-wp${w.offen ? ' offen' : ''}"/>`).join(''));
    // Zählungen
    for (const z of S.ent.zaehlungen) {
      if (!z.punkte.length) continue;
      const G = EL().GRADE[z.grad] || EL().GRADE[5], aktiv = z.id === S.aktiv;
      const pp = z.punkte.map(p => [x(p.t), y(p.p)]);
      teile.push(`<polyline points="${pp.map(q => q.map(v => v.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="${G.farbe}" stroke-width="${aktiv ? 1.8 : 1.2}" opacity="${z.alt ? 0.55 : 0.85}" ${z.alt ? 'stroke-dasharray="5 4"' : ''}/>`);
      z.punkte.forEach((p, i) => {
        const oben = i === 0 ? (z.punkte[1] ? p.p > z.punkte[1].p : p.typ === 'H') : p.p >= z.punkte[i - 1].p;
        const txt = i === 0 ? (z.null0 ? '0' : '•') : (z.alt ? 'alt.' : '') + EL().etikett(z.grad, z.muster, i);
        const ersetzt = aktiv && S.bearbeiten && S.ersetzen === i;
        teile.push(`<text x="${pp[i][0]}" y="${pp[i][1] + (oben ? -8 : 17)}" text-anchor="middle" class="el-lab${z.alt ? ' alt' : ''}${ersetzt ? ' ersetzen' : ''}" fill="${G.farbe}">${esc(txt)}</text>`);
      });
    }
    // aktueller Kurs
    teile.push(`<rect x="${xr + 2}" y="${y(letzt) - 9}" width="${Rr - 4}" height="18" rx="3" class="el-jetzt"/><text x="${xr + 6}" y="${y(letzt) + 4}" class="el-jetzttext">${fmt(letzt)}</text>`);
    const defs = `<defs><marker id="elPfeilA" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#5cd67a"/></marker><marker id="elPfeilB" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#ef5f57"/></marker></defs>`;
    box.innerHTML = `<div class="el-kopfzeile"><b>${esc(wertName(S.key))}</b> <span class="leise klein">${esc(S.reihe.waehrung)} · ${esc({ M: 'Monat', W: 'Woche', T: 'Tag' }[a.ebene])} · ${esc(S.reihe.quelle)}</span>
        ${S.bearbeiten ? `<span class="el-modus">Klick in den Chart setzt ${S.ersetzen != null ? 'Punkt ' + S.ersetzen + ' neu' : 'den nächsten Punkt'} · <button id="elFertig" class="klein">Fertig</button></span>` : ''}</div>
      ${S.reihe.hinweis ? `<p class="leise klein">${esc(S.reihe.hinweis)}</p>` : ''}
      <svg id="elSvg" viewBox="0 0 ${B} ${H}" width="${B}" height="${H}" class="${S.bearbeiten ? 'setzen' : ''}">${defs}${teile.join('')}<g id="elKreuz"></g></svg>`;
    const svg = $('#elSvg');
    svg.onpointermove = e => kreuz(e);
    svg.onpointerleave = () => { const g = $('#elKreuz'); if (g) g.innerHTML = ''; };
    svg.onclick = e => klick(e);
    if ($('#elFertig')) $('#elFertig').onclick = () => { S.bearbeiten = false; S.ersetzen = null; allesZeichnen(); };
  }
  function punktImSvg(e) { const r = $('#elSvg').getBoundingClientRect(); return [(e.clientX - r.left) * S.geo.B / r.width, (e.clientY - r.top) * S.geo.H / r.height]; }
  function kreuz(e) {
    const g = S.geo, [px, py] = punktImSvg(e), el = $('#elKreuz');
    if (!el || px < g.L || px > g.B - g.Rr || py < g.O || py > g.H - g.U) { if (el) el.innerHTML = ''; return; }
    const t = g.xi(px), v = g.yi(py), k = naechsteKerze(t);
    const tt = k && Math.abs(g.x(k.t) - px) < 30 ? k : null;
    el.innerHTML = `<line x1="${px}" x2="${px}" y1="${g.O}" y2="${g.H - g.U}" class="el-fk"/><line x1="${g.L}" x2="${g.B - g.Rr}" y1="${py}" y2="${py}" class="el-fk"/>
      <rect x="${g.B - g.Rr + 2}" y="${py - 9}" width="${g.Rr - 4}" height="18" rx="3" class="el-fkbox"/><text x="${g.B - g.Rr + 6}" y="${py + 4}" class="el-fktext">${fmt(v)}</text>
      ${tt ? `<text x="${Math.min(px + 8, g.B - g.Rr - 150)}" y="${g.O + 14}" class="el-fktext">${datumDE(tt.t)} · Schluss ${fmt(tt.c)}${tt.h !== tt.l ? ` · H ${fmt(tt.h)} · T ${fmt(tt.l)}` : ''}</text>` : ''}`;
  }
  function naechsteKerze(t) {
    const v = S.geo.vis; let lo = 0, hi = v.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (v[m].t < t) lo = m + 1; else hi = m; }
    if (lo > 0 && Math.abs(v[lo - 1].t - t) < Math.abs(v[lo].t - t)) lo--;
    return v[lo];
  }
  function markenFinden(kurs) {
    const fest = S.wp.filter(w => !w.offen).slice(-14);
    return {
      wid: fest.filter(w => w.typ === 'H' && w.p > kurs).map(w => w.p).sort((a, b) => a - b),
      unt: fest.filter(w => w.typ === 'T' && w.p < kurs).map(w => w.p).sort((a, b) => b - a)
    };
  }

  // ---------- Zählung setzen ----------
  function klick(e) {
    const z = aktiveZ();
    if (!S.bearbeiten || !z) return;
    const g = S.geo, [px, py] = punktImSvg(e);
    if (px < g.L || px > g.B - g.Rr) return;
    const i = S.ersetzen != null ? S.ersetzen : z.punkte.length;
    if (S.ersetzen == null && z.punkte.length - 1 >= EL().MUSTER[z.muster].wellen) { C.meldung('Die Zählung ist vollständig. Zum Ändern einen Punkt unten auswählen.'); return; }
    // erwarteter Typ (Hoch/Tief) aus dem Startpunkt der Zählung
    const t0 = z.punkte[0] && z.punkte[0].typ;
    const soll = t0 && !(i === 0) ? (i % 2 === 0 ? t0 : (t0 === 'H' ? 'T' : 'H')) : null;
    let p = null, best = 196;
    for (const w of S.wpVis || []) {
      if (soll && w.typ !== soll) continue;
      const dx = g.x(w.t) - px, dy = g.y(w.p) - py, dd = dx * dx + dy * dy;
      if (dd < best) { best = dd; p = { t: w.t, p: w.p, typ: w.typ }; }
    }
    if (!p) {
      const k = naechsteKerze(g.xi(px));
      const typ = soll || (Math.abs(g.y(k.h) - py) <= Math.abs(g.y(k.l) - py) ? 'H' : 'T');
      p = { t: k.t, p: typ === 'H' ? k.h : k.l, typ };
    }
    if (i === 0 && z.punkte.length > 1) {
      // Startpunkt ersetzt: Typen der übrigen Punkte passen sich an
      z.punkte.forEach((q, j) => { if (j) q.typ = j % 2 === 0 ? p.typ : (p.typ === 'H' ? 'T' : 'H'); });
    }
    z.auto = false;
    if (S.ersetzen != null) { z.punkte[i] = p; S.ersetzen = null; }
    else z.punkte.push(p);
    z.punkte.sort((a, b) => a.t - b.t);
    if (!z.waehrung) z.waehrung = S.reihe.waehrung;
    speichern(); allesZeichnen();
  }

  function zaehlungenZeigen() {
    const box = $('#elZaehl'); if (!box) return;
    const E = EL(), zl = S.ent.zaehlungen;
    const grad = g => `<select data-f="grad">${E.GRADE.map((G, i) => `<option value="${i}" ${i === g ? 'selected' : ''}>${G.name} – ${esc(E.etikett(i, 'impuls', 1))} / ${esc(E.etikett(i, 'zigzag', 1))}</option>`).join('')}</select>`;
    const muster = m => `<select data-f="muster">${Object.entries(E.MUSTER).map(([k, M]) => `<option value="${k}" ${k === m ? 'selected' : ''}>${esc(M.name)}</option>`).join('')}</select>`;
    box.innerHTML = `${zl.length ? `<div class="el-zliste">${zl.map(z => {
        const G = E.GRADE[z.grad], aktiv = z.id === S.aktiv;
        return `<div class="el-z${aktiv ? ' aktiv' : ''}" data-z="${z.id}">
          <div class="el-zkopf"><i style="background:${G.farbe}"></i><b>${z.alt ? 'Alternativ' : 'Primär'}${!z.auto && z.prozent != null ? ' ' + z.prozent + ' %' : ''}</b> <span class="el-herkunft">${z.auto ? 'automatisch' : 'eigene'}</span>
            <span class="leise klein">${esc(E.MUSTER[z.muster].name.split(' (')[0])} · ${esc(G.name)} · ${z.punkte.length ? Math.max(0, z.punkte.length - 1) + ' von ' + E.MUSTER[z.muster].wellen + ' Wellen' : 'noch keine Punkte'}</span>
            <span style="flex:1"></span>
            ${aktiv ? '' : '<button class="klein" data-a="waehlen" title="Diese Zählung im Chart auswerten">Auswählen</button>'}
            <button class="weg rot" data-a="weg" title="Zählung löschen">🗑</button></div>
          ${aktiv ? `<div class="el-zform">
            <label>Muster ${muster(z.muster)}</label>
            <label>Grad ${grad(z.grad)}</label>
            <label title="Primär = Hauptszenario, Alternativ = Nebenszenario (wird gestrichelt gezeichnet)"><input type="checkbox" data-f="alt" ${z.alt ? 'checked' : ''}> Alternativ</label>
            <label title="Geschätzte Wahrscheinlichkeit dieses Szenarios">Wahrsch. <input type="number" data-f="prozent" min="0" max="100" step="1" value="${z.prozent ?? ''}" style="width:62px"> %</label>
            <label title="Erster großer Zyklus nach dem Börsengang: Welle 1 wird ab Kurs 0 gemessen (dann linear gerechnet)"><input type="checkbox" data-f="null0" ${z.null0 ? 'checked' : ''}> Start bei 0</label>
          </div>
          <div class="el-punkte">${z.punkte.map((p, i) => `<button class="klein${S.ersetzen === i && S.bearbeiten ? ' aktiv' : ''}" data-p="${i}" title="Punkt ${i} neu setzen: anklicken, dann in den Chart klicken">${i === 0 ? 'Start' : esc(E.etikett(z.grad, z.muster, i))} <span class="leise">${datumDE(p.t)} · ${fmt(p.p)}</span></button>`).join('')}</div>
          <div class="zeile">
            <button data-a="setzen" class="${S.bearbeiten ? '' : 'haupt'}">${S.bearbeiten ? 'Setzen läuft …' : z.punkte.length ? 'Weitere Punkte setzen' : 'Punkte im Chart setzen'}</button>
            ${z.punkte.length ? '<button data-a="zurueck" title="Letzten Punkt entfernen">↶ Letzten entfernen</button>' : ''}
          </div>` : ''}
        </div>`; }).join('')}</div>` : '<p class="leise">Noch keine Zählung für diesen Wert.</p>'}
      <div class="zeile" style="margin-top:10px"><button id="elAuto" title="Die App sucht die Zählung neu (automatische Zählungen werden ersetzt, eigene bleiben)">↻ Automatisch neu zählen</button><button id="elNeu" title="Eine eigene Zählung per Klick in den Chart setzen">＋ Eigene Zählung</button></div>
      <p class="leise klein">Die App zählt selbst. Wer eine automatische Zählung ändert, macht sie zur eigenen – die bleibt dann so stehen.</p>`;
    $('#elAuto').onclick = () => autoAktualisieren(true);
    $('#elNeu').onclick = () => {
      const vor = aktiveZ();
      const z = { id: C.neueId(), muster: 'impuls', grad: vor ? vor.grad : 4, alt: zl.some(x => !x.alt), prozent: null, null0: false, punkte: [], waehrung: S.reihe.waehrung };
      zl.push(z); S.aktiv = z.id; S.bearbeiten = true; S.ersetzen = null; speichern(); allesZeichnen();
    };
    box.querySelectorAll('[data-z]').forEach(el => {
      const z = zl.find(x => x.id === el.dataset.z);
      el.querySelectorAll('[data-a]').forEach(b => b.onclick = () => {
        const a = b.dataset.a;
        if (a === 'waehlen') { S.aktiv = z.id; S.bearbeiten = false; S.ersetzen = null; }
        if (a === 'weg') { if (!confirm('Diese Zählung löschen?')) return; S.ent.zaehlungen = zl.filter(x => x !== z); if (S.aktiv === z.id) S.aktiv = (S.ent.zaehlungen[0] || {}).id || null; speichern(); }
        if (a === 'setzen') { S.bearbeiten = true; S.ersetzen = null; z.auto = false; }
        if (a === 'zurueck') { z.punkte.pop(); z.auto = false; speichern(); }
        allesZeichnen();
      });
      el.querySelectorAll('[data-f]').forEach(i => i.onchange = () => {
        const f = i.dataset.f;
        if (f === 'grad') z.grad = +i.value;
        else if (f === 'muster') z.muster = i.value;
        else if (f === 'alt' || f === 'null0') z[f] = i.checked;
        else if (f === 'prozent') z.prozent = i.value === '' ? null : Math.min(100, Math.max(0, +i.value));
        z.auto = false;
        speichern(); allesZeichnen();
      });
      el.querySelectorAll('[data-p]').forEach(b => b.onclick = () => { z.auto = false; S.bearbeiten = true; S.ersetzen = +b.dataset.p; allesZeichnen(); });
    });
  }

  function auswertungZeigen() {
    const box = $('#elAus'); if (!box) return;
    const z = aktiveZ(), a = S.ent.ansicht, E = EL();
    const letzt = S.k.length ? S.k[S.k.length - 1].c : null, mk = letzt != null ? markenFinden(letzt) : { wid: [], unt: [] };
    const markenHtml = `<div class="el-marken" title="Aus den letzten vorgeschlagenen Wendepunkten: nächste Hochs über und Tiefs unter dem aktuellen Kurs">
      <div><span class="leise klein">Widerstände</span> ${mk.wid.slice(0, 3).map(v => `<b class="plus">▲ ${fmt(v)}</b>`).join(' ') || '–'}</div>
      <div><span class="leise klein">Unterstützungen</span> ${mk.unt.slice(0, 3).map(v => `<b class="minus">▼ ${fmt(v)}</b>`).join(' ') || '–'}</div></div>`;
    if (!z || z.punkte.length < 2) { box.innerHTML = `<p class="leise">Setze mindestens zwei Punkte (Start und Ende der ersten Welle), dann prüft die App die Regeln und rechnet die nächste Zone.</p>${markenHtml}`; return; }
    const r = E.regeln(z, RECHNE_LOG), n = E.naechste(z, RECHNE_LOG);
    const verstoss = r.filter(x => x.stufe === 'hart' && !x.ok).length, abw = r.filter(x => x.stufe === 'richt' && !x.ok).length;
    const sym = x => x.stufe === 'info' ? ['ℹ', 'el-info'] : x.ok ? ['✓', 'plus'] : x.stufe === 'hart' ? ['✗', 'minus'] : ['⚠', 'el-warn'];
    const waeAbw = z.waehrung && S.reihe.waehrung && z.waehrung !== S.reihe.waehrung;
    box.innerHTML = `<div class="el-urteil ${verstoss ? 'minus' : 'plus'}">${verstoss ? `✗ ${verstoss} harte Regel${verstoss > 1 ? 'n' : ''} verletzt – so ist die Zählung nicht gültig` : '✓ Keine harte Regel verletzt'}${abw ? ` <span class="el-warn">· ${abw} Richtwert${abw > 1 ? 'e' : ''} außerhalb des Üblichen</span>` : ''}</div>
      ${waeAbw ? `<p class="el-warn klein">Die Punkte wurden in ${esc(z.waehrung)} gesetzt, der Kursverlauf ist jetzt in ${esc(S.reihe.waehrung)}.</p>` : ''}
      <div class="el-regeln">${r.map(x => { const [s, k] = sym(x); return `<div title="${esc(x.tipp || '')}"><span class="${k}">${s}</span> ${esc(x.text)}</div>`; }).join('')}</div>
      ${n ? `<h4>Nächste Welle: ${esc(n.welle)} ${n.richtung > 0 ? '↑' : '↓'}</h4>
        <div class="el-werte">
          <span title="Übliche Fibonacci-Spanne, in der die nächste Welle enden dürfte (${esc(n.art === 'ret' ? 'Rücklauf' : 'Ausdehnung')} ${E.pz(n.bereich[0])} – ${E.pz(n.bereich[1])})">Zielzone</span><b>${fmt(n.zone[0])} – ${fmt(n.zone[1])}</b>
          <span title="Häufigster Bereich innerhalb der Zone (${E.pz(n.kernR[0])}${n.kernR[0] !== n.kernR[1] ? ' – ' + E.pz(n.kernR[1]) : ''})">Häufig</span><b>${n.kern[0] === n.kern[1] || Math.abs(n.kern[0] - n.kern[1]) < 1e-9 ? fmt(n.kern[0]) : fmt(n.kern[0]) + ' – ' + fmt(n.kern[1])}</b>
          <span title="${n.seite === 'kauf' ? 'Die Welle läuft nach unten in die Zone; danach wird eine Gegenbewegung nach oben erwartet.' : 'Die Welle läuft nach oben in die Zone; danach wird eine Gegenbewegung nach unten erwartet (Gewinne sichern oder Short).'}">Art</span><b>${n.seite === 'kauf' ? 'Kaufzone (Long)' : 'Verkaufszone (Gewinne sichern / Short)'}</b>
          <span title="Einstieg an der Zonenkante, die der Kurs zuerst erreicht">Einstieg</span><b>${fmt(n.einstieg)}</b>
          <span title="1 % hinter der äußeren Zonenkante">Stopp</span><b>${fmt(n.stopp)}</b>
          <span title="Wird diese Marke überschritten bzw. unterschritten, gilt die Zählung nicht mehr">Ungültig ab</span><b class="el-inv-t">${fmt(n.inv.preis)} <span class="leise klein">(${esc(n.inv.text)})</span></b>
        </div>
        <div class="el-stufen" title="Fibonacci-Stufen der nächsten Welle">${n.stufen.map(s => `<span><span class="leise">${E.pz(s.r)}</span> ${fmt(s.preis)}</span>`).join('')}</div>`
      : `<p class="leise">${z.punkte.length - 1 >= E.MUSTER[z.muster].wellen ? 'Das Muster ist vollständig. Für die Bewegung danach eine Zählung im nächsthöheren Grad anlegen.' : 'Für diese Welle gibt es keine Zielzone.'}</p>`}
      ${markenHtml}`;
  }

  function indikatorenZeigen() {
    const box = $('#elInd'); if (!box || !S.geo) return;
    const g = S.geo, B = g.B, H = 120, O = 8, U = 8, xr = B - g.Rr;
    const idx0 = S.k.findIndex(k => k.t >= g.tStart);
    const bereich = (serien, fest) => { if (fest) return fest; const v = serien.flatMap(s => s.w.slice(idx0)).filter(x => x != null && isFinite(x)); return [Math.min(...v, 0), Math.max(...v, 0)]; };
    const panel = (titel, serien, fest, linien, extra) => {
      const [lo, hi] = bereich(serien, fest), y = v => O + (H - O - U) * (1 - (v - lo) / ((hi - lo) || 1));
      const pfad = w => { let s = '', an = false; for (let i = idx0; i < S.k.length; i++) { if (w[i] == null) { an = false; continue; } s += (an ? 'L' : 'M') + g.x(S.k[i].t).toFixed(1) + ' ' + y(w[i]).toFixed(1); an = true; } return s; };
      const t = [];
      linien.forEach(([v, k]) => t.push(`<line x1="${g.L}" x2="${xr}" y1="${y(v)}" y2="${y(v)}" class="${k}"/><text x="${xr + 6}" y="${y(v) + 4}" class="el-achse">${fmt(v)}</text>`));
      if (extra) t.push(extra(y));
      serien.forEach(s => t.push(s.balken ? S.k.slice(idx0).map((k, j) => { const v = s.w[idx0 + j]; return v == null ? '' : `<line x1="${g.x(k.t)}" x2="${g.x(k.t)}" y1="${y(0)}" y2="${y(v)}" stroke="${v >= 0 ? '#4caf6e' : '#e5534b'}" opacity=".55"/>`; }).join('') : `<path d="${pfad(s.w)}" fill="none" stroke="${s.f}" stroke-width="1.3"/>`));
      return { html: `<div class="el-ind"><div class="leise klein">${titel}</div><svg viewBox="0 0 ${B} ${H}" width="${B}" height="${H}">${t.join('')}</svg></div>`, y };
    };
    const divM = EL().divergenzen(S.wp, S.macd.linie, 'MACD'), divR = EL().divergenzen(S.wp, S.rsi, 'RSI');
    const divLinie = (liste, y, w) => liste.map(d => `<line x1="${g.x(d.a.t)}" y1="${y(w[d.a.i])}" x2="${g.x(d.b.t)}" y2="${y(w[d.b.i])}" stroke="${d.art === 'baerisch' ? '#ef5f57' : '#5cd67a'}" stroke-width="2"/>`).join('');
    const pm = panel(`MACD ${esc(S.ent.ansicht.macd)} · Linie <span style="color:#4c9be8">■</span> Signal <span style="color:#ffb74d">■</span> Histogramm`, [{ w: S.macd.hist, balken: true }, { w: S.macd.linie, f: '#4c9be8' }, { w: S.macd.signal, f: '#ffb74d' }], null, [[0, 'el-null']], y => divLinie(divM, y, S.macd.linie));
    const pr = panel('RSI 14 · überkauft über 70, überverkauft unter 30', [{ w: S.rsi, f: '#ce93d8' }], [0, 100], [[70, 'el-gitter'], [30, 'el-gitter']], y => divLinie(divR, y, S.rsi));
    const txt = d => `${d.art === 'baerisch' ? '<b class="minus">bärische</b>' : '<b class="plus">bullische</b>'} Divergenz im ${d.ind}: Kurs ${d.art === 'baerisch' ? 'höheres Hoch' : 'tieferes Tief'} (${datumDE(d.a.t)} → ${datumDE(d.b.t)}), ${d.ind} nicht${d.b.offen ? ' – <span class="el-warn">letzter Wendepunkt noch nicht bestätigt</span>' : ''}`;
    const alle = [...divM, ...divR];
    box.innerHTML = pm.html + pr.html + `<div class="el-div">${alle.length ? alle.map(d => `<div title="Divergenzen sind ein Warnsignal, kein Signal für sich. Bestätigt erst, wenn der Kurs ein Zwischenhoch/-tief in Gegenrichtung bricht.">${txt(d)}</div>`).join('') : '<span class="leise klein">Keine Divergenz an den letzten beiden Hochs bzw. Tiefs.</span>'}</div>`;
  }

  // Größe geändert: neu zeichnen
  let rT = null;
  addEventListener('resize', () => { clearTimeout(rT); rT = setTimeout(() => { if ($('#elChart') && S.k.length) { chartZeichnen(); indikatorenZeigen(); } }, 200); });

  // ---------- Signal-Spalte bei den Wertpapieren: wie nah ist der Kurs an einer Zielzone? ----------
  // Gezählt wird je Wertpapier wie auf der Elliott-Seite (drei Zeiträume, eigene Hauptzählung geht vor), höchstens zweimal am Tag und
  // nur auf diesem Gerät gemerkt. Der Abstand selbst folgt bei jedem Anzeigen dem aktuellen Depotkurs.
  const SIG_STUNDEN = 12, SIG_NAH = 0.05, SIG_MITTEL = 0.15;
  const sig = { profil: null, d: {}, lauf: 0, laeuft: false };
  const sigSchluessel = p => 'depot.elliott.signale1.' + p;
  function sigSpeicher(Z) {
    if (sig.profil !== Z.profil.id) {
      sig.profil = Z.profil.id; sig.lauf++; sig.laeuft = false;
      try { sig.d = JSON.parse(localStorage.getItem(sigSchluessel(sig.profil))) || {}; } catch { sig.d = {}; }
    }
    return sig.d;
  }
  const eurKurs = (Z, id) => { const k = Z.daten.kurse[id]; return k && k.c.length ? k.c[k.c.length - 1] : null; };
  /** Bewertung für ein Wertpapier: { art: 'in'|'nah'|'mittel'|'weit'|'vorbei'|'keine'|'laedt', wert (zum Sortieren), … } */
  function signal(Z, id) {
    const s = sigSpeicher(Z)[id];
    if (!s) return { art: 'laedt', wert: null };
    if (!s.l.length) return { art: 'keine', wert: null, s };
    const jetzt = eurKurs(Z, id), kurs = s.kurs * (s.eur && jetzt ? jetzt / s.eur : 1);
    const l = s.l.map(x => {
      const kauf = x.seite === 'kauf', nah = kauf ? x.zone[1] : x.zone[0];
      const falsch = x.unten ? kurs < x.inv : kurs > x.inv, lage = falsch ? 'falsch' : EL().abstand(x, kurs).lage;
      return { ...x, kauf, lage, dist: lage === 'in' ? 0 : Math.abs(nah / kurs - 1), unsicher: Math.abs(x.inv / kurs - 1) < 0.02 };
    });
    const eigen = l.find(x => x.eigen && x.lage !== 'falsch');
    // am dringendsten zuerst; bei Gleichstand der längere Zeitraum (steht vorn)
    const rang = x => x.lage === 'in' ? -1 : x.lage === 'weg' ? x.dist : 1e6;
    const b = eigen || l.filter(x => x.lage !== 'falsch').sort((x, y) => rang(x) - rang(y))[0];
    if (!b) return { art: 'keine', wert: null, s, l, kurs, hinfaellig: true };
    const art = b.lage === 'in' ? 'in' : b.lage === 'vorbei' ? 'vorbei' : b.dist <= SIG_NAH ? 'nah' : b.dist <= SIG_MITTEL ? 'mittel' : 'weit';
    return { art, wert: art === 'vorbei' ? -1000 : -b.dist, b, s, l, kurs };
  }
  const pz1 = v => new Intl.NumberFormat('de-DE', { minimumFractionDigits: v < 0.1 ? 1 : 0, maximumFractionDigits: v < 0.1 ? 1 : 0 }).format(v * 100) + ' %';
  const SIG_WARNUNG = 'Lesart der Elliott-Methode, kein Kauf- oder Verkaufssignal: In der Rückrechnung an 86 Aktien traf sie nicht öfter ein als der Zufall.';
  function signalHtml(Z, id, e) {
    const g = signal(Z, id);
    if (g.art === 'laedt') return '<span class="ez leer">…</span>';
    const zeile = x => `${x.wort}: ${x.kauf ? 'Kaufzone' : 'Verkaufszone'} ${fmt(x.zone[0])} – ${fmt(x.zone[1])}, ${x.lage === 'in' ? 'Kurs liegt drin' : x.lage === 'falsch' ? 'Zählung hinfällig' : x.lage === 'vorbei' ? 'Kurs ist schon hindurch' : pz1(x.dist) + (x.kauf ? ' tiefer' : ' höher')}`;
    const ziel = '#elliott/' + encodeURIComponent('wp:' + id), wae = g.s.waehrung;
    if (g.art === 'keine') return `<a class="ez leer" href="${ziel}" onclick="event.stopPropagation()" title="${e(g.s.fehler ? 'Keine Kurse für die Zählung: ' + g.s.fehler : g.hinfaellig ? 'Der Kurs hat die bisherige Zählung widerlegt. Beim nächsten Zählen sucht die App eine neue.' : 'Hier passt zurzeit kein Wellenmuster gut genug, deshalb gibt es keine Zone.')}">–</a>`;
    const b = g.b, z = b.kauf ? 'Kauf' : 'Verkauf';
    const text = g.art === 'in' ? `● In ${b.kauf ? 'Kaufzone' : 'Verkaufszone'}` : g.art === 'vorbei' ? 'Zone vorbei' : `${b.kauf ? '▼' : '▲'} ${pz1(b.dist)} bis ${z}`;
    const tip = `${b.kauf ? 'Kaufzone' : 'Verkaufszone'} ${fmt(b.zone[0])} – ${fmt(b.zone[1])} ${wae}, Kurs ${fmt(g.kurs)} ${wae}\n`
      + (b.kauf ? 'Hier würde nach der Methode ein Rückgang enden und der nächste Anstieg beginnen.' : 'Hier würde nach der Methode ein Anstieg enden und ein Rückschlag folgen.')
      + `\nFalsch, wenn der Kurs ${b.unten ? 'unter' : 'über'} ${fmt(b.inv)} ${b.unten ? 'fällt' : 'steigt'}.${b.unsicher ? ' Diese Marke liegt direkt am Kurs, also sehr unsicher.' : ''}`
      + `\n\n${g.l.map(zeile).join('\n')}\n\n${SIG_WARNUNG}\nKlick öffnet die Elliott-Analyse.`;
    const voll = g.art === 'in' ? 100 : g.art === 'vorbei' ? 0 : Math.round(Math.max(0, 1 - b.dist / 0.3) * 100);
    return `<a class="ez ${g.art} ${b.kauf ? 'kauf' : 'verkauf'}" style="--voll:${voll}%" href="${ziel}" onclick="event.stopPropagation()" title="${e(tip)}">${text}<small>${b.kurz}</small></a>`;
  }
  /** Übersicht über der Tabelle: wie viele Werte in einer Zone oder nah dran sind */
  function signalSumme(Z, ids) {
    const g = ids.map(id => signal(Z, id)), n = a => g.filter(x => x.art === a).length, offen = n('laedt');
    return (n('in') || n('nah') || !offen ? `<b>${n('in')}</b> in einer Zone · <b>${n('nah')}</b> nah dran (bis 5 %)` : '') + (offen ? ` <span class="leise">· ${offen} werden noch gezählt …</span>` : '');
  }
  async function signalRechnen(ctx, id) {
    const key = 'wp:' + id, Z = ctx.Z, vorher = S.reihen.has(key), E = EL();
    try {
      const r = await reiheLaden(key), kurs = r.c[r.c.length - 1], l = [];
      // unten: die Zählung ist falsch, wenn der Kurs UNTER die Marke fällt (sie kann auch hinter der Zone liegen)
      const dazu = (n, z, wort, kurz, eigen) => { const p = z.punkte[z.punkte.length - 1].p, inv = n.inv.preis; l.push({ wort, kurz, eigen: eigen ? 1 : 0, seite: n.seite, zone: n.zone, inv, unten: Math.abs(inv / p - 1) < 1e-6 ? n.richtung > 0 : inv < p }); };
      const ent = S.daten && S.daten.werte[key];
      const ez = ent && ent.zaehlungen.filter(z => !z.auto && !z.alt && z.punkte.length >= 2 && (!z.waehrung || z.waehrung === r.waehrung)).pop();
      if (ez && !E.regeln(ez, RECHNE_LOG).some(x => x.stufe === 'hart' && !x.ok)) { const n = E.naechste(ez, RECHNE_LOG); if (n) dazu(n, ez, 'Eigene Zählung', 'eigene', true); }
      horizonteFuer(r).forEach(x => { if (x.n && !x.wie) dazu(x.n, x.z, x.h.name, { Langfristig: 'lang', Mittelfristig: 'mittel', Kurzfristig: 'kurz' }[x.h.name]); });
      // Bezug zum Depotkurs in Euro nur, wenn er mindestens so aktuell ist wie der gezählte Verlauf
      const k = Z.daten.kurse[id], frisch = k && k.d.length && k.d[k.d.length - 1] >= r.t[r.t.length - 1];
      return { zeit: Date.now(), kurs, eur: frisch ? eurKurs(Z, id) : null, waehrung: r.waehrung, l };
    } catch (e) { return { zeit: Date.now(), l: [], fehler: e.message }; }
    finally { if (!vorher && S.key !== key) S.reihen.delete(key); }   // die langen Verläufe nicht alle im Speicher halten
  }
  /** Fehlende und veraltete Werte im Hintergrund zählen; je Ergebnis die Zelle auffrischen, am Ende fertig() */
  async function signaleLaden(ctx, ids, { warten, zelle, fertig }) {
    const d = sigSpeicher(ctx.Z);
    const alt = id => { const s = d[id]; if (!s) return true; const h = (Date.now() - s.zeit) / 36e5; return h > (s.fehler || !s.eur ? 1 : SIG_STUNDEN) || (h > 1 && signal(ctx.Z, id).hinfaellig); };
    const offen = ids.filter(alt);
    if (sig.laeuft || !offen.length) return;
    sig.laeuft = true; const nr = ++sig.lauf, gilt = () => nr === sig.lauf && ctx.Z.profil && ctx.Z.profil.id === sig.profil;
    const pause = ms => new Promise(r => setTimeout(r, ms));
    try {
      for (let i = 0; i < 60 && warten(); i++) await pause(500);   // erst die laufende Kursabfrage abwarten
      if (!gilt()) return;
      try { await speicher(ctx); } catch { S.daten = S.daten || null; }
      if (!gilt() || !S.daten) return;
      const arbeiter = async () => {
        while (offen.length && gilt()) {
          const id = offen.shift(), e = await signalRechnen(ctx, id);
          if (!gilt()) return;
          if (!(e.fehler && d[id] && d[id].l.length)) d[id] = e;   // ohne Netz den letzten Stand behalten
          zelle(id); await pause(20);
        }
      };
      await Promise.all([arbeiter(), arbeiter(), arbeiter()]);
      if (gilt()) { try { localStorage.setItem(sigSchluessel(sig.profil), JSON.stringify(d)); } catch { } }
    } finally { if (nr === sig.lauf) { sig.laeuft = false; if (gilt()) fertig(); } }
  }

  global.ElliottAnsicht = { zeigen, speicher, speichern, signal, signalHtml, signalSumme, signaleLaden };
})(window);
