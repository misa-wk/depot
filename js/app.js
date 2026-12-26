/* Depot-App – Oberfläche */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const inhalt = () => $('#inhalt');
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const R = window.Rechnen;

  // ---------- Zahlen ----------
  const nf2 = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const nf0 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
  const nfS = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 4 });
  const eur = (n, vz) => n == null ? '–' : (vz && n > 0 ? '+' : '') + nf2.format(n) + ' €';
  const eur0 = n => nf0.format(n) + ' €';
  const proz = (n, vz = true) => n == null || !isFinite(n) ? '–' : (vz && n > 0 ? '+' : '') + nf2.format(n * 100) + ' %';
  const stk = n => nfS.format(n);
  const farbe = n => n > 0.005 ? 'plus' : n < -0.005 ? 'minus' : '';
  const datumDE = d => d ? d.slice(8, 10) + '.' + d.slice(5, 7) + '.' + d.slice(0, 4) : '';
  const dauer = j => j < 1 ? Math.round(j * 12) + ' Mon.' : nf2.format(j).replace(/,?0+$/, '').replace(/,$/, '') + ' J.';

  // ---------- Zustand ----------
  const Z = {
    profil: null, daten: null, stichtag: null,
    zeit: JSON.parse(localStorage.getItem('depot.zeit') || '{"art":"lj"}'),
    depot: '', sort: {}, wpCache: null
  };
  const wpName = id => (Z.wpCache.get(id) || {}).name || '?';
  const depotName = id => (Z.daten.depots.find(d => d.id === id) || {}).name || '–';
  const depotFilter = () => Z.depot ? [Z.depot] : null;

  function meldung(text) {
    const m = $('#meldung'); m.textContent = text; m.classList.add('sichtbar');
    clearTimeout(meldung.t); meldung.t = setTimeout(() => m.classList.remove('sichtbar'), 3500);
  }
  document.addEventListener('click', e => { const k = e.target.closest && e.target.closest('[data-zu]'); if (k) { const dlg = k.closest('dialog'); if (dlg) dlg.close(); } });
  function fehlerZeigen(e) {
    console.error(e);
    alert(e.name === 'KonfliktFehler' ? 'Ein anderes Gerät hat inzwischen gespeichert. Die App lädt den neuen Stand – bitte danach noch einmal.' : e.message);
    if (e.name === 'KonfliktFehler') start();
  }

  // ---------- Zeitraum ----------
  const ZEITEN = [['1t', '1 T'], ['lw', 'Lfd. Woche'], ['vw', 'Letzte Woche'], ['1m', '1 M'], ['6m', '6 M'], ['lj', 'Lfd. Jahr'], ['vj', 'Letztes Jahr'], ['1j', '1 J'], ['3j', '3 J'], ['5j', '5 J'], ['10j', '10 J'], ['alles', 'Gesamt'], ['eigen', 'Eigener …']];
  /** Handelstag für „1 T“ und „Heute“: der Tag selbst, am Wochenende der Freitag */
  function handelstag(tag) { const w = (new Date(tag + 'T00:00:00Z').getUTCDay() + 6) % 7; return w >= 5 ? R.plusTage(tag, 4 - w) : tag; }
  function zeitraum() {
    let bis = Z.zeit.art === 'eigen' && Z.zeit.bis ? Z.zeit.bis : Z.stichtag;
    const erst = Z.daten.buchungen.length ? Z.daten.buchungen[0].datum : bis;
    const minus = (m) => { const d = new Date(bis + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() - m); return R.plusTage(d.toISOString().slice(0, 10), 1); };
    const wochentag = d => (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7;   // 0 = Montag … 6 = Sonntag
    let von;
    switch (Z.zeit.art) {
      // 1 Tag: Veränderung zum vorigen Handelstag (am Wochenende: der Freitag)
      case '1t': von = handelstag(bis); break;
      case 'lw': von = R.plusTage(bis, -wochentag(bis)); break;
      case 'vw': von = R.plusTage(bis, -wochentag(bis) - 7); bis = R.plusTage(von, 6); break;
      case '1m': von = minus(1); break;
      case '6m': von = minus(6); break;
      case 'lj': von = bis.slice(0, 4) + '-01-01'; break;
      case 'vj': { const j = +bis.slice(0, 4) - 1; von = j + '-01-01'; bis = j + '-12-31'; break; }   // voriges Kalenderjahr
      case '1j': von = minus(12); break;
      case '3j': von = minus(36); break;
      case '5j': von = minus(60); break;
      case '10j': von = minus(120); break;
      case 'eigen': von = Z.zeit.von || bis.slice(0, 4) + '-01-01'; break;
      default: von = erst;
    }
    if (von < erst) von = erst;
    if (von > bis && Z.zeit.art !== 'eigen') von = bis;   // Depot begann erst nach dem Zeitraum
    return { von, bis };
  }
  // Depot-Auswahl als eigene Gruppe (eigene Überschrift, am PC durch einen Strich vom Zeitraum getrennt)
  function depotWahlHtml() {
    const depots = Z.daten.depots.filter(d => !d.inaktiv || R.durchrechnen(Z.daten, Z.stichtag).lose.some(p => p.depot === d.id));
    return depots.length > 1 ? `<div class="zeitwahl zw-depot"><span class="leise klein zw-titel">Depot</span><select id="depotWahl"><option value="">Alle Depots</option>${depots.map(d => `<option value="${d.id}" ${Z.depot === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></div>` : '';
  }
  function zeitwahlHtml(mitDepot = true) {
    const zr = zeitraum();
    return `<div class="zeile kopfleiste"><div class="zeitwahl"><span class="leise klein zw-titel">Zeitraum</span>${ZEITEN.map(([k, t]) => `<button data-zeit="${k}" class="${Z.zeit.art === k ? 'aktiv' : ''}">${t}</button>`).join('')}
      ${Z.zeit.art === 'eigen' ? `<span class="eigen"><input type="date" id="zVon" value="${zr.von}"> bis <input type="date" id="zBis" value="${zr.bis}"></span>` : `<span class="leise zw-info">${datumDE(zr.von)} – ${datumDE(zr.bis)}</span>`}
    </div>${mitDepot ? depotWahlHtml() : ''}</div>`;
  }
  function zeitwahlVerbinden() {
    document.querySelectorAll('[data-zeit]').forEach(b => b.onclick = () => { Z.zeit = { ...Z.zeit, art: b.dataset.zeit }; zeitMerken(); zeigen(); });
    const v = $('#zVon'), b = $('#zBis');
    if (v) v.onchange = () => { Z.zeit.von = v.value; zeitMerken(); zeigen(); };
    if (b) b.onchange = () => { Z.zeit.bis = b.value; zeitMerken(); zeigen(); };
    const d = $('#depotWahl'); if (d) d.onchange = () => { Z.depot = d.value; zeigen(); };
  }
  const zeitMerken = () => localStorage.setItem('depot.zeit', JSON.stringify(Z.zeit));

  // ---------- Tabellen (sortierbar) ----------
  // Spalten-Einstellung je Tabelle: { reihe: [Spalten-IDs in Wunschreihenfolge], an: [eingeblendet], aus: [ausgeblendet] }
  const spaltenCfg = name => { try { return JSON.parse(localStorage.getItem('depot.spalten.' + name)) || {}; } catch { return {}; } };
  const spaltenCfgSetzen = (name, c) => c ? localStorage.setItem('depot.spalten.' + name, JSON.stringify(c)) : localStorage.removeItem('depot.spalten.' + name);
  const istHandy = () => matchMedia('(max-width: 700px)').matches;   // wie .nurpc in app.css
  const SPALTEN = {};   // zuletzt gezeichnete Spalten je Tabelle (für das Zahnrad-Menü)
  /**
   * Spalte: { t: Titel, id?, w: Wert (zum Sortieren), a?: Anzeige-HTML, k?: CSS-Klasse, z?: rechtsbündig, pc?: nur am PC,
   *           aus?: anfangs ausgeblendet, tip?: Erklärung, fest?: immer sichtbar am Ende (nicht wählbar) }
   * opt.fuss: Fußzeile, Einträge in der Reihenfolge der übergebenen Spalten.
   */
  function tabelle(name, spalten, zeilen, opt = {}) {
    const cfg = spaltenCfg(name);
    // PC-Spalten, die am Handy ausdrücklich eingeschaltet wurden (cfg.handy), gelten dort als normale Spalten
    const alle = spalten.map((c, i) => { const id = c.id || c.t || '_' + i; return { ...c, id, pc: c.pc && !(cfg.handy || []).includes(id), std: i, fw: opt.fuss ? opt.fuss[i] : undefined }; });
    // Reihenfolge: gespeicherte Reihe, neue Spalten an ihrer Standardstelle; feste Spalten ans Ende
    let reihe = (cfg.reihe || []).map(id => alle.find(c => c.id === id && !c.fest)).filter(Boolean);
    for (const c of alle) if (!c.fest && !reihe.includes(c)) reihe.splice(Math.min(c.std, reihe.length), 0, c);
    reihe = reihe.concat(alle.filter(c => c.fest));
    const sichtbar = c => c.fest || ((cfg.an || []).includes(c.id) ? true : (cfg.aus || []).includes(c.id) ? false : !c.aus);
    SPALTEN[name] = reihe.filter(c => !c.fest).map(c => ({ id: c.id, t: c.t, tip: c.tip, an: sichtbar(c), pc: c.pc }));
    const sp = reihe.filter(sichtbar);
    const std = opt.sort || { i: 0, auf: false };
    let s = Z.sort[name] || { id: alle[std.i].id, auf: std.auf };
    let sc = sp.find(c => c.id === s.id) || sp.find(c => c.id === alle[std.i].id) || sp[0];
    if (sc.id !== s.id) s = { id: sc.id, auf: std.auf };
    const sortiert = zeilen.slice().sort((a, b) => {
      const x = sc.w(a), y = sc.w(b);
      const r = typeof x === 'string' ? x.localeCompare(y, 'de') : (x ?? -Infinity) - (y ?? -Infinity);
      return s.auf ? r : -r;
    });
    const kl = c => (c.z ? 'z ' : '') + (c.pc ? 'nurpc ' : '');
    const kopf = sp.map(c => `<th ${c.fest ? '' : `data-tab="${name}"`} data-id="${esc(c.id)}" ${c.fest ? '' : 'draggable="true"'} ${c.tip ? `title="${esc(c.tip)}"` : ''} class="${kl(c)}${c.id === s.id ? 'sortiert' + (s.auf ? ' auf' : '') : ''}">${c.t}</th>`).join('')
      + `<th class="zahnrad-th"><button class="zahnrad" data-spalten="${name}" title="Spalten auswählen und anordnen" aria-label="Spalten auswählen und anordnen">⚙</button></th>`;
    const koerper = sortiert.map(r => `<tr ${opt.klick ? `class="klickbar" data-ziel="${opt.klick(r)}"` : ''}>${sp.map(c => { const k = c.k ? c.k(r) : '', x = c.a ? c.a(r) : esc(c.w(r)); return `<td class="${kl(c)}${k}">${/(^|\s)name(\s|$)/.test(k) ? `<span class="zelle-name" title="${esc(String(c.w(r) ?? ''))}">${x}</span>` : x}</td>`; }).join('')}<td class="zahnrad-td"></td></tr>`).join('');
    const fuss = opt.fuss ? `<tfoot><tr>${sp.map((c, i) => { const f = c.fw === 'Summe' ? (i === 0 ? 'Summe' : '') : (i === 0 && !(c.fw && (c.fw.a || typeof c.fw === 'number'))) ? 'Summe' : c.fw; return `<td class="${kl(c)}${f && f.k ? f.k : ''}">${f ? (f.a ?? f) : ''}</td>`; }).join('')}<td class="zahnrad-td"></td></tr></tfoot>` : '';
    return `<div class="tabelle-rahmen${opt.fuellen ? ' fuellen' : ''}"><table class="eng"><thead><tr>${kopf}</tr></thead><tbody>${koerper}</tbody>${fuss}</table></div>`;
  }
  function tabellenVerbinden() {
    document.querySelectorAll('th[data-tab]').forEach(th => {
      th.onclick = () => {
        const n = th.dataset.tab, id = th.dataset.id, alt = Z.sort[n];
        Z.sort[n] = { id, auf: alt && alt.id === id ? !alt.auf : false };
        zeigen();
      };
      // Spalten am Kopf an eine andere Stelle ziehen
      th.ondragstart = e => { e.dataTransfer.setData('text/plain', th.dataset.tab + '|' + th.dataset.id); e.dataTransfer.effectAllowed = 'move'; th.classList.add('zieht'); };
      th.ondragend = () => { th.classList.remove('zieht'); document.querySelectorAll('th.ziel').forEach(x => x.classList.remove('ziel')); };
      th.ondragover = e => { e.preventDefault(); th.classList.add('ziel'); };
      th.ondragleave = () => th.classList.remove('ziel');
      th.ondrop = e => {
        e.preventDefault(); th.classList.remove('ziel');
        const [n, id] = e.dataTransfer.getData('text/plain').split('|');
        if (n !== th.dataset.tab || id === th.dataset.id) return;
        spalteVerschieben(n, id, SPALTEN[n].findIndex(c => c.id === th.dataset.id)); zeigen();
      };
    });
    document.querySelectorAll('[data-spalten]').forEach(b => b.onclick = e => { e.stopPropagation(); spaltenMenue(b.dataset.spalten, b); });
    document.querySelectorAll('tr[data-ziel]').forEach(tr => tr.onclick = () => { location.hash = tr.dataset.ziel; });
  }
  /** Spalte id an die Stelle ziel (Index in der Gesamtreihe) setzen – beim Ziehen landet sie dort, wo die Zielspalte war */
  function spalteVerschieben(name, id, ziel) {
    const cfg = spaltenCfg(name), ids = SPALTEN[name].map(c => c.id).filter(x => x !== id);
    ids.splice(Math.max(0, Math.min(ziel, ids.length)), 0, id);
    spaltenCfgSetzen(name, { ...cfg, reihe: ids });
  }
  function spaltenSichtbar(name, id, an) {
    const cfg = spaltenCfg(name);
    const ohne = l => (l || []).filter(x => x !== id);
    if (istHandy()) cfg.handy = an ? ohne(cfg.handy).concat(id) : ohne(cfg.handy);
    spaltenCfgSetzen(name, { ...cfg, an: an ? ohne(cfg.an).concat(id) : ohne(cfg.an), aus: an ? ohne(cfg.aus) : ohne(cfg.aus).concat(id) });
  }
  /** Zahnrad-Menü einer Tabelle: Spalten an-/abhaken und mit ▲▼ verschieben */
  function spaltenMenue(name, anker) {
    const zeichnen = m => {
      const l = SPALTEN[name] || [];
      m.innerHTML = `<div class="em-titel">Spalten</div>
        <div class="em-liste">${l.map((c, i) => `<div class="em-zeile" data-id="${esc(c.id)}">
          <label ${c.tip ? `title="${esc(c.tip)}"` : ''}><input type="checkbox" ${c.an && !(c.pc && istHandy()) ? 'checked' : ''}> ${esc(c.t)}${c.pc && !istHandy() ? ' <span class="leise klein">(PC)</span>' : ''}</label>
          <button type="button" data-hoch ${i ? '' : 'disabled'} title="nach links">▲</button><button type="button" data-runter ${i < l.length - 1 ? '' : 'disabled'} title="nach rechts">▼</button></div>`).join('')}</div>
        <div class="em-fuss"><span class="leise klein">Tipp: Spaltenköpfe lassen sich auch ziehen.</span><button type="button" data-std>Standard</button></div>
        ${document.querySelector(`[data-ansicht-neu="${name}"]`) ? `<div class="em-titel">Gespeicherte Ansichten</div><div class="em-liste">${ansichten(name).map((a, i) => `<div class="em-zeile"><span>${esc(a.name)}</span><button type="button" data-weg="${i}" title="Ansicht „${esc(a.name)}“ löschen">✕</button></div>`).join('') || '<div class="leise klein">Keine – Spalten einstellen und oben „＋ Speichern“ klicken.</div>'}</div>
          <div class="em-fuss"><span></span><button type="button" data-vorlagen title="Die mitgelieferten Ansichten wiederherstellen (eigene bleiben erhalten)">Vorlagen zurückholen</button></div>` : ''}`;
      m.querySelectorAll('[data-weg]').forEach(b => b.onclick = () => {
        const l = ansichten(name), a = l[+b.dataset.weg];
        if (!confirm(`Ansicht „${a.name}“ löschen?`)) return;
        l.splice(+b.dataset.weg, 1); ansichtenSetzen(name, l); neu();
      });
      const vb = m.querySelector('[data-vorlagen]');
      if (vb) vb.onclick = () => { const l = ansichten(name); (ANSICHT_VORLAGEN[name] || []).forEach(v => { if (!l.some(a => a.name === v.name)) l.push({ ...v }); }); ansichtenSetzen(name, l); neu(); };
      m.querySelectorAll('.em-zeile[data-id]').forEach(z => {
        const id = z.dataset.id, l2 = SPALTEN[name], i = l2.findIndex(c => c.id === id);
        z.querySelector('input').onchange = e => { spaltenSichtbar(name, id, e.target.checked); neu(); };
        z.querySelector('[data-hoch]').onclick = () => { spalteVerschieben(name, id, i - 1); neu(); };
        z.querySelector('[data-runter]').onclick = () => { spalteVerschieben(name, id, i + 1); neu(); };
      });
      m.querySelector('[data-std]').onclick = () => { spaltenCfgSetzen(name, null); neu(); };
    };
    const neu = () => { zeigen.gleicheSeite = true; zeigen(); zeigen.gleicheSeite = false; zeichnen(m); };
    const m = einstellMenue(anker, 'spalten');
    zeichnen(m);
  }
  // ---------- Gespeicherte Ansichten einer Tabelle ----------
  // Ansicht: { name, spalten: [sichtbare Spalten-IDs in Reihenfolge], sort?: {id, auf} }. Gespeichert je Gerät (localStorage).
  const ANSICHT_VORLAGEN = {
    best: [
      { name: 'Kurz', spalten: ['Wertpapier', 'elliott', 'Stück', 'Kurs', 'Tag', 'Wert', 'Gewinn €', 'Gewinn %', 'Anteil'], sort: { id: 'Wert', auf: false } },
      { name: 'Zeitraum', spalten: ['Wertpapier', 'Wert', 'zrVon', 'zrZu', 'zrAb', 'zrDiv', 'zrGewinn', 'zrProz'], sort: { id: 'zrGewinn', auf: false } },
      { name: 'Performance', spalten: ['Wertpapier', 'Kosten', 'Wert', 'Dividenden', 'realisiert', 'ergebnis', 'ergebnisProz', 'izf', 'ttwror'], sort: { id: 'ergebnis', auf: false } },
      { name: 'Kosten & Steuern', spalten: ['Wertpapier', 'Käufe', 'Kosten', 'kaufgeb', 'abgaben', 'Dividenden', 'realisiert'], sort: { id: 'kaufgeb', auf: false } }
    ]
  };
  const ansichten = name => { try { const l = JSON.parse(localStorage.getItem('depot.ansichten.' + name)); if (Array.isArray(l)) return l; } catch { } return (ANSICHT_VORLAGEN[name] || []).map(a => ({ ...a })); };
  const ansichtenSetzen = (name, l) => localStorage.setItem('depot.ansichten.' + name, JSON.stringify(l));
  const sichtbareIds = name => (SPALTEN[name] || []).filter(c => c.an).map(c => c.id);
  /** Ansicht anwenden: ihre Spalten in ihrer Reihenfolge vorn und eingeblendet, alle anderen ausgeblendet dahinter */
  function ansichtAnwenden(name, a) {
    const alle = (SPALTEN[name] || []).map(c => c.id), sp = a.spalten.filter(id => alle.includes(id));
    spaltenCfgSetzen(name, { handy: spaltenCfg(name).handy, reihe: sp.concat(alle.filter(id => !sp.includes(id))), an: sp, aus: alle.filter(id => !sp.includes(id)) });
    if (a.sort) Z.sort[name] = { ...a.sort };
  }
  /** Knopfleiste: Standard, gespeicherte Ansichten, „＋ Speichern“. Die passende Ansicht ist hervorgehoben. */
  function ansichtenHtml(name) {
    const jetzt = JSON.stringify(sichtbareIds(name)), cfg = localStorage.getItem('depot.spalten.' + name);
    const alle = (SPALTEN[name] || []).map(c => c.id);
    const knopf = (a, i) => `<button data-ansicht="${name}" data-nr="${i}" class="${JSON.stringify(a.spalten.filter(id => alle.includes(id))) === jetzt && cfg ? 'aktiv' : ''}" title="${esc(a.spalten.map(id => ((SPALTEN[name] || []).find(c => c.id === id) || { t: id }).t).join(' · '))}">${esc(a.name)}</button>`;
    return `<div class="zeitwahl ansichten" style="margin:0"><span class="leise klein zw-titel">Ansicht</span>
      <button data-ansicht="${name}" data-nr="std" class="${cfg ? '' : 'aktiv'}" title="Alle Standardspalten">Standard</button>${ansichten(name).map(knopf).join('')}
      <button data-ansicht-neu="${name}" class="zw-extra" title="Die Spalten, wie sie gerade zu sehen sind (mit Sortierung), unter einem Namen speichern. Löschen über ⚙ in der Tabelle.">＋ Speichern</button></div>`;
  }
  function ansichtenVerbinden() {
    document.querySelectorAll('[data-ansicht]').forEach(b => b.onclick = () => {
      const name = b.dataset.ansicht;
      if (b.dataset.nr === 'std') { spaltenCfgSetzen(name, null); delete Z.sort[name]; } else ansichtAnwenden(name, ansichten(name)[+b.dataset.nr]);
      zeigen.gleicheSeite = true; zeigen(); zeigen.gleicheSeite = false;
    });
    document.querySelectorAll('[data-ansicht-neu]').forEach(b => b.onclick = () => {
      const name = b.dataset.ansichtNeu, l = ansichten(name);
      const n = (prompt('Name für diese Ansicht (aktuelle Spalten und Sortierung):') || '').trim();
      if (!n) return;
      const i = l.findIndex(a => a.name.toLowerCase() === n.toLowerCase());
      if (i >= 0 && !confirm(`Die Ansicht „${l[i].name}“ gibt es schon. Überschreiben?`)) return;
      const a = { name: n, spalten: sichtbareIds(name), sort: Z.sort[name] ? { ...Z.sort[name] } : undefined };
      if (i >= 0) l[i] = a; else l.push(a);
      ansichtenSetzen(name, l); ansichtAnwenden(name, a);
      zeigen.gleicheSeite = true; zeigen(); zeigen.gleicheSeite = false;
    });
  }

  /** Schwebendes Einstellungs-Menü neben einem Knopf; schließt bei Klick daneben oder Esc */
  function einstellMenue(anker, art) {
    const alt = document.getElementById('einstellMenue'); if (alt) alt.zu();
    const m = document.createElement('div'); m.id = 'einstellMenue'; m.className = 'einstellmenue ' + art;
    document.body.appendChild(m);
    const r = anker.getBoundingClientRect();
    const setzen = () => { m.style.top = Math.min(r.bottom + 6, innerHeight - m.offsetHeight - 8) + 'px'; m.style.left = Math.max(8, Math.min(r.right - m.offsetWidth, innerWidth - m.offsetWidth - 8)) + 'px'; };
    new ResizeObserver(setzen).observe(m);
    const aussen = e => { if (!m.contains(e.target) && !e.target.closest('[data-spalten],[data-diagramm]')) m.zu(); };
    const taste = e => { if (e.key === 'Escape') m.zu(); };
    m.zu = () => { m.remove(); removeEventListener('mousedown', aussen, true); removeEventListener('keydown', taste, true); removeEventListener('hashchange', m.zu); };
    setTimeout(() => { addEventListener('mousedown', aussen, true); addEventListener('keydown', taste, true); addEventListener('hashchange', m.zu); });
    return m;
  }
  const fussZahl = (n, f = eur) => ({ a: f(n), k: farbe(n) });

  // ---------- Diagramm ----------
  // Einstellungen je Diagramm (Zahnrad): [Schlüssel, Text, Standard]
  const DIA_OPT = {
    ueb: [['einstand', 'Eingesetztes Kapital (Einstand)', true], ['kaeufe', 'Käufe markieren', false], ['verkaeufe', 'Verkäufe markieren', false], ['dividenden', 'Dividenden markieren', false]],
    wp: [['kaeufe', 'Käufe markieren', true], ['verkaeufe', 'Verkäufe markieren', true], ['einstand', 'Einstandskurs (FIFO)', true], ['sma200', '200-Tage-Linie (gleitender Durchschnitt)', true],
      ['sma50', '50-Tage-Linie', false], ['dividenden', 'Dividenden markieren', false]]
  };
  const diaOpt = art => { let g = {}; try { g = JSON.parse(localStorage.getItem('depot.diagramm.' + art)) || {}; } catch { } return Object.fromEntries(DIA_OPT[art].map(([k, , s]) => [k, k in g ? g[k] : s])); };
  const FARBE = { wert: '#4c9be8', einstand: '#e9897e', kapital: '#9b9b9b', kauf: '#4caf6e', verkauf: '#e5534b', dividende: '#d8b35a', sma200: '#b07cd8', sma50: '#5ec8c0' };
  /**
   * Linien-/Flächendiagramm mit Zeitachse.
   *  punkte: [{datum, wert, kosten?}] · opt: { kurs: Kursdiagramm, art: 'ueb'|'wp' (Zahnrad), kosten: Einstandslinie zeigen,
   *  linien: [{name, farbe, punkte:[{datum, wert|null}], stufe, strich}], marken: [{datum, farbe, titel}] }
   */
  // ---------- Fadenkreuz: senkrechte Linie mit den Werten an der Mausposition ----------
  // d: { B, H, L, Rr, O, U, t0, t1, zeit: 'datum'|'uhr', yv(v), serien: [{name, farbe, fmt, pp: [[t, v]]}], zusatz(werte), marken: [{t, farbe, text}] }
  const FK = new Map(); let fkNr = 0, fkAktiv = null;
  /** Seitenrand im Diagramm (Einheiten von 1000): am Handy breiter, damit die Beträge/Prozente ganz zu sehen sind */
  const rand = (normal, px) => istHandy() ? Math.max(normal, Math.ceil(px / Math.max(200, innerWidth - 60) * 1000)) : normal;
  /** Untere Beschriftung ausdünnen, bis sich nichts mehr überdeckt (Uhrzeiten in glatten Schritten: alle 2, 3, 4, 6 … Stunden) */
  let fkPlan = 0;
  function achsenOrdnen() {
    fkPlan = 0;
    document.querySelectorAll('.fk').forEach(el => {
      const l = [...el.querySelectorAll('.fk-t.m')]; if (l.length < 2 || !el.clientWidth) return;
      l.forEach(s => { s.hidden = false; });
      const uhr = (FK.get(el.dataset.fk) || {}).zeit === 'uhr', m = l.map(s => { const r = s.getBoundingClientRect(); return [r.left, r.right]; });
      for (const n of uhr ? [1, 2, 3, 4, 6, 12, 24] : l.map((_, i) => i + 1)) {
        const an = l.map((s, i) => (uhr ? (s.textContent.includes('.') ? 0 : parseInt(s.textContent, 10)) : i) % n === 0), z = m.filter((_, i) => an[i]);
        if (z.every((r, i) => !i || r[0] - z[i - 1][1] >= 8)) { l.forEach((s, i) => { s.hidden = !an[i]; }); break; }
      }
    });
  }
  const achsenPlanen = () => { if (!fkPlan) fkPlan = requestAnimationFrame(achsenOrdnen); };
  addEventListener('resize', achsenPlanen);
  function fkHtml(svg, d) {
    achsenPlanen();
    const id = 'fk' + (++fkNr); FK.set(id, d); if (FK.size > 40) FK.delete(FK.keys().next().value);
    // Achsenbeschriftung als normale Schrift darüber: das SVG wird in die Breite gezogen und würde sie sonst verzerren
    const beschr = [];
    svg = svg.replace(/<text x="([-\d.e]+)" y="([-\d.e]+)"([^>]*)>([^<]*)<\/text>/g, (_, x, y, attr, txt) => {
      const anker = /text-anchor="end"/.test(attr) ? ' e' : /text-anchor="middle"/.test(attr) ? ' m' : '';
      beschr.push(`<span class="fk-t${anker}" style="left:${(x / d.B * 100).toFixed(3)}%;top:${(y / d.H * 100).toFixed(3)}%">${txt}</span>`); return '';
    });
    return `<div class="fk" data-fk="${id}">${svg}${beschr.join('')}<div class="fk-linie" hidden></div><div class="fk-punkt" hidden></div><div class="fk-box" hidden></div></div>`;
  }
  function fkVerstecken() {
    if (!fkAktiv) return;
    fkAktiv.querySelectorAll('.fk-linie,.fk-punkt,.fk-box').forEach(x => x.hidden = true); fkAktiv = null;
  }
  function fkZeigen(e) {
    const el = e.target && e.target.closest ? e.target.closest('.fk') : null;
    if (!el) { fkVerstecken(); return; }
    const d = FK.get(el.dataset.fk), svg = el.querySelector('svg'); if (!d || !svg) return;
    if (fkAktiv && fkAktiv !== el) fkVerstecken();
    const r = svg.getBoundingClientRect(), vx = (e.clientX - r.left) / r.width * d.B, x0 = d.L, x1 = d.B - d.Rr;
    if (vx < x0 - 6 || vx > x1 + 6) { fkVerstecken(); return; }
    const t = d.t0 + (d.t1 - d.t0) * Math.min(1, Math.max(0, (vx - x0) / (x1 - x0)));
    const pp = d.serien[0].pp; let lo = 0, hi = pp.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (pp[m][0] < t) lo = m + 1; else hi = m; }
    if (lo > 0 && t - pp[lo - 1][0] < pp[lo][0] - t) lo--;
    const tp = pp[lo][0];
    const wertAm = a => { let l = 0, h = a.length - 1, k = -1; while (l <= h) { const m = (l + h) >> 1; if (a[m][0] <= tp) { k = m; l = m + 1; } else h = m - 1; } return k < 0 ? null : a[k][1]; };
    const werte = d.serien.map((s, i) => i ? wertAm(s.pp) : pp[lo][1]);
    const zeile = (f, name, text) => `<div class="z"><span><i style="background:${f}"></i>${esc(name)}</span><b>${text}</b></div>`;
    let html = `<div class="fk-datum">${d.zeit === 'uhr' ? new Date(tp).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + ' Uhr' : datumDE(R.datumAus(tp))}</div>`
      + d.serien.map((s, i) => werte[i] == null || !isFinite(werte[i]) ? '' : zeile(s.farbe, s.name, s.fmt(werte[i]))).join('')
      + (d.zusatz ? d.zusatz(werte).map(([f, n, txt]) => zeile(f, n, txt)).join('') : '');
    // Käufe/Verkäufe/Dividenden, die zu diesem Punkt gehören (bis zur Mitte zum Nachbarpunkt)
    if (d.marken && d.marken.length) {
      const von = lo > 0 ? (pp[lo - 1][0] + tp) / 2 : -Infinity, bis = lo < pp.length - 1 ? (pp[lo + 1][0] + tp) / 2 : Infinity;
      const mk = d.marken.filter(m => m.t > von && m.t <= bis);
      if (mk.length) html += '<div class="fk-marken">' + mk.slice(0, 3).map(m => `<div style="border-color:${m.farbe}">${esc(m.text.split('\n').slice(0, 4).join('\n'))}</div>`).join('') + (mk.length > 3 ? `<div class="leise">… und ${mk.length - 3} weitere</div>` : '') + '</div>';
    }
    const er = el.getBoundingClientRect(), sx = r.width / d.B, sy = r.height / d.H, oben = r.top - er.top, links = r.left - er.left;   // SVG hat kein offsetTop
    const lx = links + (x0 + (x1 - x0) * (tp - d.t0) / ((d.t1 - d.t0) || 1)) * sx;
    const linie = el.querySelector('.fk-linie'), punkt = el.querySelector('.fk-punkt'), box = el.querySelector('.fk-box');
    Object.assign(linie.style, { left: lx + 'px', top: oben + d.O * sy + 'px', height: (d.H - d.O - d.U) * sy + 'px' }); linie.hidden = false;
    if (d.yv && werte[0] != null) { Object.assign(punkt.style, { left: lx + 'px', top: oben + d.yv(werte[0]) * sy + 'px', backgroundColor: d.serien[0].farbe }); punkt.hidden = false; } else punkt.hidden = true;
    box.innerHTML = html; box.hidden = false;
    const bw = box.offsetWidth, rechts = lx + 14 + bw <= el.clientWidth;
    box.style.left = (rechts ? lx + 14 : Math.max(0, lx - 14 - bw)) + 'px'; box.style.top = oben + 6 + 'px';
    fkAktiv = el;
  }
  document.addEventListener('pointermove', fkZeigen, { passive: true });
  document.addEventListener('pointerdown', fkZeigen, { passive: true });
  document.addEventListener('pointerout', e => { if (fkAktiv && e.pointerType === 'mouse' && !fkAktiv.contains(e.relatedTarget)) fkVerstecken(); });
  addEventListener('scroll', () => fkVerstecken(), { passive: true, capture: true });

  function diagramm(punkte, opt = {}) {
    if (punkte.length < 2) return '<p class="leise">Zu wenige Daten für ein Diagramm.</p>';
    const wae = opt.waehrung || '€', kurs = !!opt.kurs, linien = opt.linien || [], marken = opt.marken || [];
    const B = 1000, H = 260, L = rand(64, 48), U = 24, O = 10;
    const e0 = R.epoch(punkte[0].datum), e1 = Math.max(R.epoch(punkte[punkte.length - 1].datum), e0 + 1);
    const werte = punkte.map(p => p.wert).concat(!kurs && opt.kosten ? punkte.map(p => p.kosten) : [], ...linien.map(l => l.punkte.map(p => p.wert).filter(v => v != null)));
    const hoch = Math.max(...werte), tief = kurs ? Math.min(...werte) : 0;
    const min = kurs ? tief - (hoch - tief) * 0.08 : 0, max = (kurs ? hoch + (hoch - tief) * 0.08 : hoch * 1.05) || 1;
    const x = d => L + (B - L - 8) * (R.epoch(d) - e0) / (e1 - e0), y = v => O + (H - O - U) * (1 - (v - min) / (max - min));
    const pfad = (pp, f, stufe) => {
      let s = '', an = false, vy = 0;
      for (const p of pp) {
        const v = f(p);
        if (v == null || !isFinite(v)) { an = false; continue; }
        const px = Math.min(Math.max(x(p.datum), L), B - 8).toFixed(1), py = y(v).toFixed(1);
        s += !an ? `M${px} ${py}` : stufe ? ` H${px} V${py}` : ` L${px} ${py}`;
        an = true; vy = py;
      }
      return s;
    };
    const flaeche = pfad(punkte, p => p.wert) + ` L${x(punkte[punkte.length - 1].datum)} ${y(min)} L${x(punkte[0].datum)} ${y(min)} Z`;
    const gitter = [];
    for (let k = 0; k <= 4; k++) {
      const v = min + (max - min) * k / 4;
      gitter.push(`<line x1="${L}" x2="${B - 8}" y1="${y(v)}" y2="${y(v)}" stroke="#2e2e2e"/><text x="${L - 6}" y="${y(v) + 4}" fill="#8a8a8a" font-size="11" text-anchor="end">${kurs ? nf2.format(v) : nf0.format(v / 1000) + ' T€'}</text>`);
    }
    // Zeitachse: Jahre (lange Zeiträume) bzw. Monate
    const spanne = e1 - e0, ticks = [];
    const start = new Date(e0 * 86400000);
    for (let d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1)); R.epoch(d.toISOString().slice(0, 10)) <= e1; d.setUTCMonth(d.getUTCMonth() + 1)) {
      const iso = d.toISOString().slice(0, 10);
      if (spanne > 900 ? iso.slice(5, 7) === '01' : true) ticks.push(iso);
    }
    if (spanne <= 45) { ticks.length = 0; for (let e = e0 + 1; e <= e1; e++) { const iso = R.datumAus(e); if (new Date(e * 86400000).getUTCDay() === 1 || spanne <= 10) ticks.push(iso); } }
    const duenn = ticks.filter((_, i, a) => a.length <= 12 || i % Math.ceil(a.length / 12) === 0);
    const achse = duenn.map(t => `<line x1="${x(t)}" x2="${x(t)}" y1="${O}" y2="${H - U}" stroke="#262626"/><text x="${x(t)}" y="${H - 6}" fill="#8a8a8a" font-size="11" text-anchor="middle">${spanne > 900 ? t.slice(0, 4) : spanne > 45 ? t.slice(5, 7) + '/' + t.slice(2, 4) : t.slice(8, 10) + '.' + t.slice(5, 7) + '.'}</text>`).join('');
    // senkrechte Marken (Käufe, Verkäufe, Dividenden) mit Tooltip
    const mk = marken.filter(m => R.epoch(m.datum) >= e0 && R.epoch(m.datum) <= e1).map(m => `<g class="marke-d"><title>${esc(m.titel)}</title>
      <line x1="${x(m.datum)}" x2="${x(m.datum)}" y1="${O}" y2="${H - U}" stroke="${m.farbe}" stroke-width="1.5" ${m.strich ? 'stroke-dasharray="3 3"' : ''} vector-effect="non-scaling-stroke" opacity=".85"/>
      <line x1="${x(m.datum)}" x2="${x(m.datum)}" y1="${O}" y2="${H - U}" stroke="transparent" stroke-width="9"/></g>`).join('');
    const lin = linien.map(l => `<path d="${pfad(l.punkte, p => p.wert, l.stufe)}" fill="none" stroke="${l.farbe}" stroke-width="1.6" ${l.strich ? `stroke-dasharray="${l.strich}"` : ''} vector-effect="non-scaling-stroke"/>`).join('');
    const legende = [kurs ? [FARBE.wert, 'Kurs in ' + wae] : [FARBE.wert, 'Depotwert'], ...(!kurs && opt.kosten ? [[FARBE.kapital, 'Eingesetztes Kapital (Einstand)']] : []), ...linien.map(l => [l.farbe, l.name]),
      ...[...new Map(marken.map(m => [m.art, m])).values()].map(m => [m.farbe, m.art])].map(([f, t]) => `<span><i style="background:${f}"></i>${esc(t)}</span>`).join('');
    const fmt = kurs ? v => nf2.format(v) + ' ' + wae : eur, ep = pp => pp.map(p => [R.epoch(p.datum), p.wert]);
    const serien = [{ name: kurs ? 'Kurs' : 'Depotwert', farbe: FARBE.wert, fmt, pp: ep(punkte) }];
    if (!kurs && opt.kosten) serien.push({ name: 'Eingesetztes Kapital', farbe: FARBE.kapital, fmt, pp: punkte.map(p => [R.epoch(p.datum), p.kosten]) });
    linien.forEach(l => serien.push({ name: l.name, farbe: l.farbe, fmt, pp: ep(l.punkte) }));
    const fk = { B, H, L, Rr: 8, O, U, t0: e0, t1: e1, zeit: 'datum', yv: y, serien, marken: marken.map(m => ({ t: R.epoch(m.datum), farbe: m.farbe, text: m.titel })),
      zusatz: !kurs && opt.kosten ? w => w[0] != null && w[1] != null ? [[w[0] - w[1] >= 0 ? FARBE.kauf : FARBE.verkauf, 'Gewinn', `<span class="${farbe(w[0] - w[1])}">${eur(w[0] - w[1], true)}</span>`]] : [] : null };
    return `${opt.art ? `<button class="zahnrad dia" data-diagramm="${opt.art}" title="Diagramm einstellen" aria-label="Diagramm einstellen">⚙</button>` : ''}
      ${fkHtml(`<svg viewBox="0 0 ${B} ${H}" preserveAspectRatio="none">${gitter.join('')}${achse}
      <path d="${flaeche}" fill="rgba(76,155,232,.16)"/>${mk}<path d="${pfad(punkte, p => p.wert)}" fill="none" stroke="${FARBE.wert}" stroke-width="2" vector-effect="non-scaling-stroke"/>
      ${!kurs && opt.kosten ? `<path d="${pfad(punkte, p => p.kosten)}" fill="none" stroke="${FARBE.kapital}" stroke-width="1.5" stroke-dasharray="5 4" vector-effect="non-scaling-stroke"/>` : ''}${lin}</svg>`, fk)}
      <div class="legende">${legende}</div>`;
  }
  function diagrammVerbinden() {
    document.querySelectorAll('[data-diagramm]').forEach(b => b.onclick = e => {
      e.stopPropagation();
      const art = b.dataset.diagramm, m = einstellMenue(b, 'diagramm');
      const zeichnen = () => {
        const o = diaOpt(art);
        m.innerHTML = `<div class="em-titel">Diagramm</div><div class="em-liste">${DIA_OPT[art].map(([k, t]) => `<div class="em-zeile"><label><input type="checkbox" data-k="${k}" ${o[k] ? 'checked' : ''}> ${esc(t)}</label></div>`).join('')}</div>
          <div class="em-fuss"><span class="leise klein">Marken zeigen beim Darüberfahren Details.</span><button type="button" data-std>Standard</button></div>`;
        m.querySelectorAll('[data-k]').forEach(c => c.onchange = () => { localStorage.setItem('depot.diagramm.' + art, JSON.stringify({ ...diaOpt(art), [c.dataset.k]: c.checked })); neu(); });
        m.querySelector('[data-std]').onclick = () => { localStorage.removeItem('depot.diagramm.' + art); neu(); };
      };
      const neu = () => { zeigen.gleicheSeite = true; zeigen(); zeigen.gleicheSeite = false; zeichnen(); };
      zeichnen();
    });
  }
  /** Marken für Käufe/Verkäufe/Dividenden (je Tag zusammengefasst) */
  function buchungsMarken(liste, o, mitName) {
    const gruppen = new Map();
    for (const b of liste) {
      const g = b.art === 'kauf' || b.art === 'einlieferung' ? 'kaeufe' : b.art === 'verkauf' || b.art === 'auslieferung' ? 'verkaeufe' : b.art === 'dividende' ? 'dividenden' : null;
      if (!g || !o[g]) continue;
      const k = g + b.datum; if (!gruppen.has(k)) gruppen.set(k, { g, datum: b.datum, l: [] });
      gruppen.get(k).l.push(b);
    }
    const info = { kaeufe: ['Kauf', FARBE.kauf], verkaeufe: ['Verkauf', FARBE.verkauf], dividenden: ['Dividende', FARBE.dividende] };
    return [...gruppen.values()].map(({ g, datum, l }) => ({
      datum, farbe: info[g][1], strich: g === 'dividenden', art: { kaeufe: 'Käufe', verkaeufe: 'Verkäufe', dividenden: 'Dividenden' }[g],
      titel: `${info[g][0]} am ${datumDE(datum)}\n` + l.map(b => (mitName ? wpName(b.wp) + ': ' : '') + (b.stueck && g !== 'dividenden' ? `${stk(b.stueck)} Stk. zu ${eur(b.betrag / b.stueck)} = ` : '') + eur(b.betrag)
        + (b.gebuehren ? ` (Gebühren ${eur(b.gebuehren)})` : '')).slice(0, 12).join('\n') + (l.length > 12 ? `\n… und ${l.length - 12} weitere` : '')
    }));
  }

  // Rendite-Kennzahlen als zuschaltbare Spalten (r.kz aus Rechnen.kennzahlen)
  // Erklärungen für die Spaltenköpfe (beim Darüberfahren): was die Zahl bedeutet
  const TIPP = {
    wertpapier: 'Name des Wertpapiers. Ein Klick auf die Zeile öffnet die Einzelansicht mit Kursverlauf und allen Käufen.',
    depot: 'Depot, in dem die Stücke liegen.',
    stueck: 'Anzahl der Stücke, die du heute besitzt.',
    kaufkursO: 'Kaufkurs Ø: der durchschnittliche Kurs, zu dem du deine heutigen Stücke gekauft hast – ohne Gebühren (die stehen in „Kaufgebühren“).',
    kaufgeb: 'Gebühren, die du beim Kauf deiner heutigen Stücke bezahlt hast. Sie sind im Kaufwert enthalten.',
    realisiert: 'Realisiert: was bei bereits verkauften Stücken dieses Wertpapiers herausgekommen ist – Verkaufserlös minus Kaufwert, plus die Dividenden, die sie gebracht haben, nach Steuern und Gebühren.\nPlus = mit Gewinn verkauft, Minus = mit Verlust.',
    ergebnis: 'Absolute Performance: was dir das Wertpapier seit dem ersten Kauf unterm Strich gebracht hat – heutiger Kursgewinn, Gewinne/Verluste aus Verkäufen, alle Dividenden, abzüglich aller Steuern und Gebühren.\nDas ist das Geld, das wirklich bei dir angekommen bzw. noch im Depot ist.',
    ergebnisProz: 'Absolute Performance in Prozent von allem, was du jemals für dieses Wertpapier ausgegeben hast (Summe aller Käufe).',
    kurs: 'Letzter bekannter Kurs in Euro.',
    tag: 'Kursveränderung am laufenden Handelstag gegenüber dem Schlusskurs davor.\nLeer, wenn die Börse an dem Tag geschlossen ist oder noch kein neuer Kurs da ist.',
    kaufwert: 'Kaufwert: was du für die Stücke, die du heute noch hast, insgesamt bezahlt hast – inklusive Kaufgebühren.\nBereits verkaufte Stücke zählen nicht mit.',
    wert: 'Was deine Stücke heute wert sind.',
    gewinnEur: 'Kursgewinn in Euro: um so viel ist der heutige Wert höher als der Kaufwert.\nDividenden sind hier nicht enthalten.',
    gewinnProz: 'Kursgewinn in Prozent vom Kaufwert.\nDividenden sind hier nicht enthalten.',
    dividenden: 'Erhaltene Ausschüttungen (netto) für die Stücke, die du heute noch hast.',
    abgaben: 'Steuern und Gebühren, die direkt zu diesem Wertpapier gehören – z. B. die Steuer auf die Vorabpauschale bei thesaurierenden ETFs.\nMinus = bezahlt, Plus = erstattet.',
    kaeufe: 'Aus wie vielen einzelnen Käufen dein heutiger Bestand besteht.',
    anteil: 'Anteil dieses Wertpapiers am gesamten Depotwert.',
    gesamtEur: 'Gewinn gesamt: was dir deine HEUTIGEN Stücke gebracht haben – Kursgewinn plus Dividenden, abzüglich Steuern und Gebühren.\nBereits verkaufte Stücke zählen hier nicht mit; die stecken zusätzlich in „Abs. Perf.“ (der Unterschied ist „Realisiert“).',
    gesamtProz: 'Gewinn gesamt in Prozent vom Kaufwert – Kursgewinn plus Dividenden, abzüglich Steuern und Gebühren.',
    izf: 'Interner Zinsfuß (IZF): wie gut DEIN Geld gearbeitet hat – als jährliche Verzinsung, wie bei einem Sparkonto.\nEr berücksichtigt, wann du wie viel investiert hast: Wer günstig nachkauft, hat einen höheren IZF als das Wertpapier selbst gestiegen ist.\nGerechnet vor Steuern, wie in Portfolio Performance.',
    ttwror: 'Zeitgewichtete Rendite (TTWROR): wie sich das Wertpapier selbst entwickelt hat – unabhängig davon, wann und wie viel du gekauft oder verkauft hast.\nGut zum Vergleich mit anderen Wertpapieren, Fonds oder einem Index.\nGerechnet vor Steuern, wie in Portfolio Performance.',
    ttwrorPa: 'Zeitgewichtete Rendite pro Jahr: um wie viel Prozent das Wertpapier im Durchschnitt jedes Jahr zugelegt hat.'
  };
  const KZ_SPALTEN = [
    { id: 'izf', t: 'IZF', z: 1, aus: 1, tip: TIPP.izf, w: r => r.kz && r.kz.izf, a: r => proz(r.kz && r.kz.izf), k: r => farbe((r.kz && r.kz.izf) || 0) },
    { id: 'ttwror', t: 'TTWROR', z: 1, aus: 1, tip: TIPP.ttwror, w: r => r.kz && r.kz.ttwror, a: r => proz(r.kz && r.kz.ttwror), k: r => farbe((r.kz && r.kz.ttwror) || 0) },
    { id: 'ttwrorPa', t: 'TTWROR p. a.', z: 1, aus: 1, tip: TIPP.ttwrorPa, w: r => r.kz && r.kz.ttwrorPa, a: r => proz(r.kz && r.kz.ttwrorPa), k: r => farbe((r.kz && r.kz.ttwrorPa) || 0) }
  ];
  const kzMit = zusatz => KZ_SPALTEN.map(c => ({ ...c, tip: c.tip + '\n\n' + zusatz }));
  const kzFuss = kz => [{ a: proz(kz.izf), k: farbe(kz.izf || 0) }, { a: proz(kz.ttwror), k: farbe(kz.ttwror || 0) }, { a: proz(kz.ttwrorPa), k: farbe(kz.ttwrorPa || 0) }];

  // ---------- Ansichten ----------
  /** Je Wertpapier im Zeitraum: Wert Anfang/Ende, Käufe, Verkäufe, Dividenden, Steuern/Gebühren, Gewinn */
  function zeitraumJeWp(zr, df) {
    const vorher = R.plusTage(zr.von, -1), jeWp = new Map();
    const add = (wp, k, v) => { if (!jeWp.has(wp)) jeWp.set(wp, { wp, wertVon: 0, wertBis: 0, zu: 0, ab: 0, div: 0, abg: 0 }); jeWp.get(wp)[k] += v; };
    R.bewerten(Z.daten, R.durchrechnen(Z.daten, vorher).lose.filter(p => !df || df.includes(p.depot)), vorher).forEach(p => add(p.wp, 'wertVon', p.wert));
    const drBis = R.durchrechnen(Z.daten, zr.bis);
    R.bewerten(Z.daten, drBis.lose.filter(p => !df || df.includes(p.depot)), zr.bis).forEach(p => add(p.wp, 'wertBis', p.wert));
    for (const b of Z.daten.buchungen) {
      if (b.datum < zr.von || b.datum > zr.bis || !b.wp || (df && b.depot && !df.includes(b.depot))) continue;
      if (b.art === 'kauf' || b.art === 'einlieferung') add(b.wp, 'zu', b.betrag);
      if (b.art === 'verkauf' || b.art === 'auslieferung') add(b.wp, 'ab', b.betrag);
    }
    drBis.ertraege.forEach(x => { if (x.datum >= zr.von && x.datum <= zr.bis && (!df || (x.depot && df.includes(x.depot)))) add(x.wp, x.art === 'dividende' ? 'div' : 'abg', x.betrag); });
    for (const w of jeWp.values()) { w.gewinn = w.wertBis - w.wertVon - w.zu + w.ab + w.div + w.abg; w.basis = w.wertVon + w.zu; w.prozent = w.basis > 0 ? w.gewinn / w.basis : null; }
    return jeWp;
  }
  /** Bogenstück eines Rings (Winkel im Bogenmaß, 0 = oben, im Uhrzeigersinn) */
  function bogen(M, ri, ra, w1, w2) {
    const pt = (r, w) => [(M + r * Math.sin(w)).toFixed(2), (M - r * Math.cos(w)).toFixed(2)];
    if (w2 - w1 >= 2 * Math.PI - 1e-6) return `M${M - ra},${M}a${ra},${ra} 0 1,0 ${2 * ra},0a${ra},${ra} 0 1,0 ${-2 * ra},0M${M - ri},${M}a${ri},${ri} 0 1,1 ${2 * ri},0a${ri},${ri} 0 1,1 ${-2 * ri},0Z`;
    const g = w2 - w1 > Math.PI ? 1 : 0, [a, b] = pt(ra, w1), [c, d] = pt(ra, w2), [e, f] = pt(ri, w2), [g2, h] = pt(ri, w1);
    return `M${a},${b}A${ra},${ra} 0 ${g},1 ${c},${d}L${e},${f}A${ri},${ri} 0 ${g},0 ${g2},${h}Z`;
  }
  /** Aufteilung für Ring und Allokation: erste Ebene einer Klassifizierung, sonst die größten Wertpapiere */
  const STD_FARBEN = ['#4c9be8', '#e9897e', '#5ec8c0', '#d8b35a', '#b07cd8', '#4caf6e', '#e5534b', '#8b87e8', '#c98a5a', '#6f8fa8'];
  function aufteilung(best, nrWahl) {
    const tx = Z.daten.klassifizierungen || [];
    const nr = nrWahl != null && tx[nrWahl] ? nrWahl : Math.max(0, tx.findIndex(t => /anlage/i.test(t.name)));
    if (tx.length) {
      const w = klassenBaum(tx[nr], best);
      return { titel: tx[nr].name, nr, teile: w.kinder.map((k, i) => ({ name: k.name, farbe: k.f || STD_FARBEN[i % 10], wert: k.wert })) };
    }
    const s = best.slice().sort((a, b) => b.wert - a.wert), teile = s.slice(0, 8).map((b, i) => ({ name: wpName(b.wp), farbe: STD_FARBEN[i], wert: b.wert, wp: b.wp }));
    const rest = s.slice(8).reduce((x, b) => x + b.wert, 0); if (rest > 0) teile.push({ name: 'Weitere', farbe: '#555', wert: rest });
    return { titel: 'Wertpapiere', nr: -1, teile };
  }
  function ringHtml(teile, mitte, unter) {
    const G = 240, M = G / 2, sum = teile.reduce((s, x) => s + x.wert, 0) || 1; let w = 0;
    const st = teile.map(x => { const w2 = w + 2 * Math.PI * x.wert / sum, p = `<path d="${bogen(M, 82, 116, w, w2)}" fill="${x.farbe}" stroke="#151515" stroke-width="1.5" data-name="${esc(x.name)}" data-proz="${proz(x.wert / sum, false)}"><title>${esc(x.name)}: ${eur(x.wert)} (${proz(x.wert / sum, false)})</title></path>`; w = w2; return p; }).join('');
    return `<svg viewBox="0 0 ${G} ${G}" class="dash-ring">${st}<text x="${M}" y="${M + 2}" text-anchor="middle" class="ring-wert">${mitte}</text><text x="${M}" y="${M + 22}" text-anchor="middle" class="ring-unter">${esc(unter || '')}</text></svg>`;
  }
  /** Performance in % über die Zeit: Fläche grün über, rot unter null */
  function renditeDiagramm(reihe, titel = 'Zeitgewichtete Rendite (TTWROR)') {
    if (reihe.length < 2) return '<p class="leise">Zu wenige Daten für ein Diagramm.</p>';
    const B = 1000, H = 260, L = 8, Rr = rand(56, 44), U = 24, O = 10;
    const e0 = R.epoch(reihe[0].datum), e1 = Math.max(R.epoch(reihe[reihe.length - 1].datum), e0 + 1);
    const v = reihe.map(p => p.wert), hoch = Math.max(0, ...v), tief = Math.min(0, ...v), pad = (hoch - tief) * 0.08 || 0.01;
    const min = tief - pad, max = hoch + pad;
    const x = d => L + (B - L - Rr) * (R.epoch(d) - e0) / (e1 - e0), y = w => O + (H - O - U) * (1 - (w - min) / (max - min));
    const linie = reihe.map((p, i) => (i ? 'L' : 'M') + x(p.datum).toFixed(1) + ' ' + y(p.wert).toFixed(1)).join(' ');
    const flaeche = linie + ` L${x(reihe[reihe.length - 1].datum).toFixed(1)} ${y(0).toFixed(1)} L${x(reihe[0].datum).toFixed(1)} ${y(0).toFixed(1)} Z`;
    const gitter = [];
    for (let k = 0; k <= 4; k++) { const w = min + (max - min) * k / 4; gitter.push(`<line x1="${L}" x2="${B - Rr}" y1="${y(w)}" y2="${y(w)}" stroke="#2e2e2e"/><text x="${B - Rr + 6}" y="${y(w) + 4}" fill="#8a8a8a" font-size="11">${nf0.format(w * 100)} %</text>`); }
    const spanne = e1 - e0, ticks = [], start = new Date(e0 * 86400000);
    for (let d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1)); R.epoch(d.toISOString().slice(0, 10)) <= e1; d.setUTCMonth(d.getUTCMonth() + 1)) { const iso = d.toISOString().slice(0, 10); if (spanne > 900 ? iso.slice(5, 7) === '01' : true) ticks.push(iso); }
    if (spanne <= 45) { ticks.length = 0; for (let e = e0 + 1; e <= e1; e++) if (new Date(e * 86400000).getUTCDay() === 1 || spanne <= 10) ticks.push(R.datumAus(e)); }
    const achse = ticks.filter((_, i, a) => a.length <= 12 || i % Math.ceil(a.length / 12) === 0).map(t => `<text x="${x(t)}" y="${H - 6}" fill="#8a8a8a" font-size="11" text-anchor="middle">${spanne > 900 ? t.slice(0, 4) : spanne > 45 ? t.slice(5, 7) + '/' + t.slice(2, 4) : t.slice(8, 10) + '.' + t.slice(5, 7) + '.'}</text>`).join('');
    const nl = y(0), letzt = reihe[reihe.length - 1].wert, id = 'rd' + Math.random().toString(36).slice(2, 7);
    const fk = { B, H, L, Rr, O, U, t0: e0, t1: e1, zeit: 'datum', yv: y, serien: [{ name: titel.replace(/^Zeitgewichtete Rendite \(TTWROR\)/, 'TTWROR'), farbe: '#bbb', fmt: w => `<span class="${farbe(w)}">${proz(w)}</span>`, pp: reihe.map(p => [R.epoch(p.datum), p.wert]) }] };
    return `${fkHtml(`<svg viewBox="0 0 ${B} ${H}" preserveAspectRatio="none">
      <defs><clipPath id="${id}o"><rect x="0" y="0" width="${B}" height="${nl}"/></clipPath><clipPath id="${id}u"><rect x="0" y="${nl}" width="${B}" height="${H - nl}"/></clipPath></defs>
      ${gitter.join('')}${achse}
      <path d="${flaeche}" fill="rgba(76,175,110,.55)" clip-path="url(#${id}o)"/><path d="${flaeche}" fill="rgba(229,83,75,.6)" clip-path="url(#${id}u)"/>
      <path d="${linie}" fill="none" stroke="#bbb" stroke-width="1" vector-effect="non-scaling-stroke"/>
      <line x1="${L}" x2="${B - Rr}" y1="${nl}" y2="${nl}" stroke="#777" stroke-width="1" vector-effect="non-scaling-stroke"/></svg>`, fk)}
      <div class="legende"><span><i style="background:${letzt >= 0 ? FARBE.kauf : FARBE.verkauf}"></i>${esc(titel)}: ${proz(letzt)}</span></div>`;
  }

  /** Diagramm über einen Tag (x = Uhrzeit). pp: [{z: ms, wert}], basis: Schlussstand Vortag; opt.prozent: Werte sind Veränderung in % */
  function tagesDiagramm(pp, basis, opt = {}) {
    if (pp.length < 2) return '<p class="leise">Noch keine Kurse vom heutigen Handelstag.</p>';
    const B = 1000, H = 260, L = opt.prozent ? 8 : rand(64, 62), Rr = opt.prozent ? rand(56, 50) : 8, U = 24, O = 10;
    const z0 = pp[0].z, z1 = Math.max(pp[pp.length - 1].z, z0 + 60000);
    const v = pp.map(p => p.wert).concat(basis), hoch = Math.max(...v), tief = Math.min(...v), pad = (hoch - tief) * 0.1 || Math.abs(hoch) * 0.002 || 0.001;
    const min = tief - pad, max = hoch + pad;
    const x = z => L + (B - L - Rr) * (z - z0) / (z1 - z0), y = w => O + (H - O - U) * (1 - (w - min) / (max - min));
    const linie = pp.map((p, i) => (i ? 'L' : 'M') + x(p.z).toFixed(1) + ' ' + y(p.wert).toFixed(1)).join(' ');
    const flaeche = linie + ` L${x(pp[pp.length - 1].z).toFixed(1)} ${y(basis).toFixed(1)} L${x(z0).toFixed(1)} ${y(basis).toFixed(1)} Z`;
    const fmt = w => opt.prozent ? nf2.format(w * 100) + ' %' : (opt.kurs ? nf2 : nf0).format(w) + ' €';
    const gitter = [];
    for (let k = 0; k <= 4; k++) { const w = min + (max - min) * k / 4; gitter.push(`<line x1="${L}" x2="${B - Rr}" y1="${y(w)}" y2="${y(w)}" stroke="#2e2e2e"/><text x="${opt.prozent ? B - Rr + 6 : L - 6}" y="${y(w) + 4}" fill="#8a8a8a" font-size="11" ${opt.prozent ? '' : 'text-anchor="end"'}>${fmt(w)}</text>`); }
    const uhr = z => new Date(z).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    const achse = [];
    for (let s = Math.ceil(z0 / 3600000) * 3600000; s <= z1; s += 3600000) achse.push(`<line x1="${x(s)}" x2="${x(s)}" y1="${O}" y2="${H - U}" stroke="#262626"/><text x="${x(s)}" y="${H - 6}" fill="#8a8a8a" font-size="11" text-anchor="middle">${z1 - z0 > 26 * 3600000 && !new Date(s).getHours() ? new Date(s).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }) : uhr(s)}</text>`);
    const yb = y(basis), id = 'td' + Math.random().toString(36).slice(2, 7), letzt = pp[pp.length - 1].wert;
    const flaechen = opt.prozent
      ? `<defs><clipPath id="${id}o"><rect x="0" y="0" width="${B}" height="${yb}"/></clipPath><clipPath id="${id}u"><rect x="0" y="${yb}" width="${B}" height="${H - yb}"/></clipPath></defs>
         <path d="${flaeche}" fill="rgba(76,175,110,.55)" clip-path="url(#${id}o)"/><path d="${flaeche}" fill="rgba(229,83,75,.6)" clip-path="url(#${id}u)"/>`
      : `<path d="${flaeche}" fill="rgba(76,155,232,.16)"/>`;
    const fk = { B, H, L, Rr, O, U, t0: z0, t1: z1, zeit: 'uhr', yv: y,
      serien: [opt.prozent ? { name: 'Veränderung zum Vortag', farbe: '#bbb', fmt: w => `<span class="${farbe(w)}">${proz(w)}</span>`, pp: pp.map(p => [p.z, p.wert]) }
        : { name: opt.kurs ? 'Kurs' : 'Depotwert', farbe: FARBE.wert, fmt: eur, pp: pp.map(p => [p.z, p.wert]) }],
      zusatz: opt.prozent ? null : w => w[0] == null ? [] : [[FARBE.kapital, 'zum Vortag', `<span class="${farbe(w[0] - basis)}">${eur(w[0] - basis, true)}</span>`]] };
    return `${fkHtml(`<svg viewBox="0 0 ${B} ${H}" preserveAspectRatio="none">${gitter.join('')}${achse.join('')}${flaechen}
      <line x1="${L}" x2="${B - Rr}" y1="${yb}" y2="${yb}" stroke="#9b9b9b" stroke-width="1.2" stroke-dasharray="5 4" vector-effect="non-scaling-stroke"/>
      <path d="${linie}" fill="none" stroke="${opt.prozent ? '#bbb' : FARBE.wert}" stroke-width="${opt.prozent ? 1 : 2}" vector-effect="non-scaling-stroke"/></svg>`, fk)}
      <div class="legende">${opt.prozent ? `<span><i style="background:${letzt >= 0 ? FARBE.kauf : FARBE.verkauf}"></i>Veränderung zum Vortag: ${proz(letzt)}</span>`
        : `<span><i style="background:${FARBE.wert}"></i>${opt.kurs ? 'Kurs' : 'Depotwert'} (${uhr(pp[pp.length - 1].z)} Uhr)</span><span><i style="background:${FARBE.kapital}"></i>${opt.kurs ? 'Schlusskurs' : 'Schlussstand'} Vortag: ${eur(basis)}</span>`}
        ${opt.hinweis ? `<span class="leise">${opt.hinweis}</span>` : ''}</div>`;
  }
  /** Depotwert im Tagesverlauf: lädt die 5-Minuten-Kurse (5 Min. zwischengespeichert) und zeichnet die Übersicht danach neu */
  function tagesWerte(lose, einzeln = false) {
    const h = (einzeln ? heuteAlle() : heute()) || {}, stk = new Map();
    lose.forEach(p => stk.set(p.wp, (stk.get(p.wp) || 0) + p.stueck));
    const ids = [...stk.keys()], schluessel = ids.sort().join(',') + '|' + ((Z.daten.kurseNeu || {}).stand || '');
    const kursJetzt = id => h[id] ? h[id].kurs : ((R.kursAm(Z.daten, id, Z.stichtag) || {}).kurs || 0);
    const kursVortag = id => h[id] && h[id].vortag != null ? h[id].vortag : kursJetzt(id);
    const basis = ids.reduce((s, id) => s + stk.get(id) * kursVortag(id), 0), jetzt = ids.reduce((s, id) => s + stk.get(id) * kursJetzt(id), 0);
    const c = Z.tagCache;
    if (!c || c.schluessel !== schluessel || Date.now() - c.zeit > 5 * 60000) {
      if (!tagesWerte.laeuft && Kurse.eingerichtet()) {
        tagesWerte.laeuft = true;
        Kurse.tagesverlauf(Z.daten, ids).then(d => { Z.tagCache = { schluessel, zeit: Date.now(), d }; }).catch(() => { Z.tagCache = { schluessel, zeit: Date.now(), d: null }; })
          .finally(() => { tagesWerte.laeuft = false; const box = $('#wpTag'); if (box) { box.innerHTML = wpTagHtml(box.dataset.wp); return; } if (Z.zeit.art === '1t' && /^#?(uebersicht)?$/.test(location.hash.replace('#', '')) ) { zeigen.gleicheSeite = true; zeigen(); zeigen.gleicheSeite = false; } });
      }
      if (!c || c.schluessel !== schluessel) return { laedt: true, basis };
    }
    let d = c.d;
    if (d && !einzeln) {   // nur Kurse vom laufenden Handelstag; ruhende Börsen bleiben beim letzten Schlusskurs
      const ab = new Date(handelstag(Z.stichtag) + 'T00:00:00').getTime(), nur = {};
      for (const id in d) { if (!h[id]) continue; const i = d[id].z.findIndex(z => z >= ab); if (i >= 0) nur[id] = { z: d[id].z.slice(i), k: d[id].k.slice(i), vortag: h[id].vortag }; }
      if (Object.keys(d).length && !Object.keys(nur).length) return { basis, pp: [] };
      d = nur;
    }
    if (!d || !Object.keys(d).length) {
      // Kursdienst ohne Tagesverlauf: Linie vom Schlussstand des Vortags zum aktuellen Stand
      const zt = Object.values(h).reduce((m, x) => x.zeit > m ? x.zeit : m, '') || new Date().toISOString();
      const ende = Date.parse(zt), start = new Date(ende); start.setHours(9, 0, 0, 0);
      return { basis, pp: [{ z: Math.min(start.getTime(), ende - 3600000), wert: basis }, { z: ende, wert: jetzt }], hinweis: 'Nur Anfangs- und Endstand – für den Tagesverlauf den Kursdienst erneuern.' };
    }
    // Zeitpunkte aller Börsen zusammenführen; je Wertpapier der letzte bekannte Kurs (vor dem ersten: Vortag)
    const zeiten = [...new Set(Object.values(d).flatMap(x => x.z))].sort((a, b) => a - b);
    const pos = Object.fromEntries(Object.keys(d).map(id => [id, -1]));
    const pp = zeiten.map(z => {
      let w = 0;
      for (const id of ids) {
        const x = d[id];
        if (!x) { w += stk.get(id) * kursJetzt(id); continue; }
        while (pos[id] + 1 < x.z.length && x.z[pos[id] + 1] <= z) pos[id]++;
        w += stk.get(id) * (pos[id] >= 0 ? x.k[pos[id]] : (x.vortag ?? kursVortag(id)));
      }
      return { z, wert: w };
    });
    return { basis, pp };
  }

  // ---------- Monatsrenditen (Heatmap) ----------
  /** Zeitgewichtete Rendite je Monat über die ganze Laufzeit → [{ jahr, monate: [12× Zahl|null], jahr: Zahl }] (neueste zuerst) */
  function monatsRenditen(df, nurWp = null) {
    const erste = Z.daten.buchungen.find(b => b.wp && (b.art === 'kauf' || b.art === 'einlieferung') && (!df || df.includes(b.depot)) && (!nurWp || nurWp.has(b.wp)));
    if (!erste || !Z.stichtag) return [];
    const bis = Z.stichtag, punkte = [];
    let y = +erste.datum.slice(0, 4), m = +erste.datum.slice(5, 7) - 1;
    for (;;) {
      const ende = new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10);
      punkte.push(ende < bis ? ende : bis);
      if (ende >= bis) break;
      if (++m === 12) { m = 0; y++; }
    }
    const kz = R.kennzahlen(Z.daten, erste.datum, bis, df, nurWp, { punkte });
    const kum = new Map(kz.reihe.map(p => [p.datum, p.wert]));
    const jahre = new Map();
    let vor = 0, jahrStart = 0;
    for (const d of punkte) {
      const j = +d.slice(0, 4), mo = +d.slice(5, 7) - 1, c = kum.has(d) ? kum.get(d) : vor;
      if (!jahre.has(j)) { jahre.set(j, { jahr: j, monate: Array(12).fill(null), summe: null }); jahrStart = vor; }
      const z = jahre.get(j);
      // Monat ohne jede Änderung = kein Bestand → leer lassen
      z.monate[mo] = c === vor && mo !== +erste.datum.slice(5, 7) - 1 ? null : (1 + c) / (1 + vor) - 1;
      z.summe = (1 + c) / (1 + jahrStart) - 1;
      vor = c;
    }
    return [...jahre.values()].reverse();
  }
  function heatmapHtml(zeilen) {
    if (!zeilen.length) return '<p class="leise">Keine Daten.</p>';
    const farbe = (v, s) => { if (v == null) return ''; const x = Math.max(-1, Math.min(1, v / s)); return `background:hsl(${60 + 60 * x},${45 + 30 * Math.abs(x)}%,${24 + 8 * Math.abs(x)}%)`; };
    const zahl = v => v == null ? '' : (v * 100).toFixed(1).replace('.', ',').replace('-0,0', '0,0');
    const MN = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
    return `<table class="hm"><thead><tr><th class="hm-j"></th>${'JFMAMJJASOND'.split('').map((b, i) => `<th title="${MN[i]}">${b}</th>`).join('')}<th class="hm-s" title="Ganzes Jahr">Jahr</th></tr></thead><tbody>
      ${zeilen.map(z => `<tr><td class="hm-j">${z.jahr}</td>${z.monate.map((v, i) => `<td style="${farbe(v, 0.08)}" ${v == null ? '' : `title="${MN[i]} ${z.jahr}: ${proz(v)}"`}>${zahl(v)}</td>`).join('')}<td class="hm-s" style="${farbe(z.summe, 0.25)}" title="${z.jahr}: ${proz(z.summe)}">${zahl(z.summe)}</td></tr>`).join('')}
    </tbody></table>`;
  }

  // ---------- Performance je Anlagekategorie (wie die Übersicht in Portfolio Performance) ----------
  // Oberste Klassen einer Klassifizierung mit allen Wertpapieren darunter (Unterklassen eingeschlossen, Anteil ≥ 50 %)
  function klassenGruppen(t) {
    const gruppen = [], kn = new Map(t.klassen.map(k => [k.id, k]));
    const wurzel = t.klassen.find(k => !k.eltern || !kn.has(k.eltern));
    const sammeln = (k, s) => { (k.zuordnungen || []).forEach(z => { if ((z.gewicht == null ? 1 : z.gewicht) >= 0.5) s.add(z.wp); }); t.klassen.filter(x => x.eltern === k.id).forEach(x => sammeln(x, s)); return s; };
    t.klassen.filter(k => wurzel && k.eltern === wurzel.id).sort((a, b) => (a.rang || 0) - (b.rang || 0))
      .forEach(k => { const s = sammeln(k, new Set()); if (s.size) gruppen.push({ name: k.name, farbe: k.farbe, wps: s }); });
    return gruppen;
  }

  /** Spaltenzahl der Performance-Karten: die ganze Breite nutzen, Reihen gleichmäßig füllen (höchstens k je Reihe) */
  const perfSpalten = n => ['', 6, 4, 2].slice(1).map((k, i) => `--perf-n${i ? k : ''}:${n <= k ? n : Math.ceil(n / Math.ceil(n / k))}`).join(';');
  function performance() {
    const zr = zeitraum(), df = depotFilter();
    const tx = Z.daten.klassifizierungen || [];
    const gespeichert = localStorage.getItem('depot.perfKlasse');
    const nr = gespeichert != null && tx[+gespeichert] ? +gespeichert : Math.max(0, tx.findIndex(t => /anlage/i.test(t.name)));
    // Gruppen: oberste Klassen der Klassifizierung (mit allen Unterklassen), dazu „Gesamt“
    const gruppen = tx.length ? klassenGruppen(tx[nr]) : [];
    gruppen.push({ name: 'Gesamt', wps: null });
    const jeWp = zeitraumJeWp(zr, df), dr = R.durchrechnen(Z.daten, zr.bis);
    const e0 = R.epoch(zr.von) - 1, e1 = R.epoch(zr.bis), n = Math.max(1, Math.min(120, e1 - e0)), punkte = [];
    for (let i = 0; i <= n; i++) punkte.push(R.datumAus(e0 + Math.round((e1 - e0) * i / n)));
    const T = {
      izf: TIPP.izf, ttwror: TIPP.ttwror + '\nHier: insgesamt im Zeitraum, nicht pro Jahr.',
      geld: 'Rendite auf eingesetztes Geld: Gewinn im Zeitraum in Prozent vom höchsten eigenen Geld, das gleichzeitig in dieser Gruppe steckte – insgesamt, nicht pro Jahr.',
      gewinn: 'Gewinn im Zeitraum: Kursänderung plus Dividenden, abzüglich Steuern/Gebühren. Käufe und Verkäufe verfälschen die Zahl nicht.',
      unreal: 'Kursgewinn der Wertpapiere, die noch im Depot liegen (Wertänderung im Zeitraum, noch nicht verkauft).',
      real: 'Gewinne/Verluste aus Verkäufen im Zeitraum – Verkaufserlös (nach Gebühren und Steuern) minus Kaufwert der verkauften Stücke.',
      div: 'Im Zeitraum erhaltene Ausschüttungen – netto, also nach Abzug der Steuern.',
      abg: 'Steuern und Gebühren, die einzeln gebucht wurden (z. B. Vorabpauschale, Depotgebühr). Steuern auf Verkäufe und Dividenden stecken schon in den Netto-Beträgen.',
      kapital: 'Höchstes eigenes Geld, das im Zeitraum gleichzeitig in dieser Gruppe steckte: Wert am Anfang plus Käufe minus Verkäufe, an seinem höchsten Stand.',
      summe: 'Was die Wertpapiere dieser Gruppe am Ende des Zeitraums wert sind.'
    };
    const paOk = R.epoch(zr.bis) - R.epoch(zr.von) >= 89;
    const alleZeigen = localStorage.getItem('depot.perfAlle') === '1', ohneBestand = [];
    const diaArt = localStorage.getItem('depot.perfDia') === 'ttwror' ? 'ttwror' : 'geld';
    const spalten = gruppen.map(g => {
      const passt = wp => !g.wps || g.wps.has(wp);
      const s = { wertVon: 0, wertBis: 0, zu: 0, ab: 0, div: 0, abg: 0, gewinn: 0 };
      for (const w of jeWp.values()) if (passt(w.wp)) for (const k in s) s[k] += w[k] || 0;
      if (g.wps && s.wertVon < 0.005 && s.wertBis < 0.005 && s.zu < 0.005 && s.ab < 0.005) return '';
      if (g.wps && s.wertBis < 0.005 && !alleZeigen) { ohneBestand.push(g.name); return ''; }
      // Diagramm erst ab dem ersten Kauf der Gruppe
      const erster = Z.daten.buchungen.find(b => b.wp && (b.art === 'kauf' || b.art === 'einlieferung') && passt(b.wp) && (!df || df.includes(b.depot)));
      const start = erster && erster.datum > zr.von ? erster.datum : zr.von;
      const ga = R.epoch(start) - 1, gn = Math.max(1, Math.min(120, e1 - ga)), gp = [];
      for (let i = 0; i <= gn; i++) gp.push(R.datumAus(ga + Math.round((e1 - ga) * i / gn)));
      const kz = R.kennzahlen(Z.daten, zr.von, zr.bis, df, g.wps, { punkte: gp });
      // Rendite auf eingesetztes Geld im Verlauf: Gewinn bis zum Tag ÷ höchstes bis dahin eingesetztes Geld (nach Steuern, wie die Kachel)
      const kzN = R.kennzahlen(Z.daten, zr.von, zr.bis, df, g.wps, { punkte: gp, vorSteuern: false });
      const geldReihe = []; { let j = 0, laufG = kzN.wertVon, maxG = kzN.wertVon; const bl = Z.daten.buchungen;
        for (const p of kzN.reihe) {
          for (; j < bl.length && bl[j].datum <= p.datum; j++) { const b = bl[j];
            if (!b.wp || b.datum < zr.von || !passt(b.wp) || (df && !df.includes(b.depot))) continue;
            if (b.art === 'kauf' || b.art === 'einlieferung') laufG += b.betrag; else if (b.art === 'verkauf' || b.art === 'auslieferung') laufG -= b.betrag; else continue;
            maxG = Math.max(maxG, laufG); }
          geldReihe.push({ datum: p.datum, wert: maxG > 0 ? (p.depot - kzN.wertVon - p.zu + p.ab) / maxG : 0 });
        } }
      const realisiert = dr.verkauft.filter(t => t.verkaufDatum >= zr.von && t.verkaufDatum <= zr.bis && (!df || df.includes(t.depot)) && passt(t.wp)).reduce((x, t) => x + t.erloes - t.kosten, 0);
      const kurs = s.wertBis - s.wertVon - s.zu + s.ab;
      let lauf = s.wertVon, maxK = s.wertVon;
      for (const b of Z.daten.buchungen) {
        if (!b.wp || b.datum < zr.von || b.datum > zr.bis || !passt(b.wp) || (df && !df.includes(b.depot))) continue;
        if (b.art === 'kauf' || b.art === 'einlieferung') lauf += b.betrag; else if (b.art === 'verkauf' || b.art === 'auslieferung') lauf -= b.betrag; else continue;
        maxK = Math.max(maxK, lauf);
      }
      const geld = maxK > 0 ? s.gewinn / maxK : null;
      const zahl = (t, w, k, tip) => `<div class="dk" title="${esc(tip)}"><div class="dk-t">${t}</div><div class="dk-w ${k || ''}">${w}</div></div>`;
      const zeile = (t, w, k, tip) => `<tr title="${esc(tip)}"><td>${t}</td><td class="z ${k || ''}">${w}</td></tr>`;
      // Top Mover der Gruppe: heutiger Bestand; gibt es keinen mehr, die im Zeitraum verkauften
      const imZr = [...jeWp.values()].filter(w => passt(w.wp) && w.prozent != null), da = imZr.filter(w => w.wertBis > 0);
      const mover = (da.length ? da : imZr).sort((a, b) => b.prozent - a.prozent);
      const moverHtml = (l, k) => `<table class="dash-tab ${k}"><tbody>${l.map(w => `<tr class="klickbar" data-ziel="#wp/${w.wp}" title="${esc(wpName(w.wp) + (w.wertBis > 0 ? '\nHeutiger Wert: ' + eur(w.wertBis) : '\nNicht mehr im Bestand'))}"><td class="name">${esc(wpName(w.wp))}</td><td class="z ${farbe(w.gewinn)}">${eur(w.gewinn, true)}</td><td class="z"><span class="badge ${farbe(w.gewinn)}">${proz(w.prozent)}</span></td></tr>`).join('') || '<tr><td class="leise">Keine Daten im Zeitraum.</td></tr>'}</tbody></table>`;
      return `<div class="karte perf-spalte">
        <h2>${g.farbe ? `<i class="kl-punkt" style="background:${g.farbe}"></i>` : ''}${esc(g.name)}</h2>
        <div class="perf-zahlen">
          ${zahl('IZF p. a.', paOk ? proz(kz.izf) : '–', paOk ? farbe(kz.izf || 0) : '', T.izf)}
          ${zahl('TTWROR', proz(kz.ttwror), farbe(kz.ttwror || 0), T.ttwror)}
          ${zahl('Rendite auf eingesetztes Geld', proz(geld), farbe(s.gewinn), T.geld)}
          ${zahl('Gewinn im Zeitraum', eur(s.gewinn, true), farbe(s.gewinn), T.gewinn)}
        </div>
        <div class="perf-titel">Performance-Berechnung seit ${datumDE(zr.von)}</div>
        <table class="dash-tab"><tbody>
          ${zeile('+ Kursgewinn (nicht realisiert)', eur(kurs - realisiert, true), farbe(kurs - realisiert), T.unreal)}
          ${zeile('+ Realisiert (nach Steuern)', eur(realisiert, true), farbe(realisiert), T.real)}
          ${zeile('+ Dividenden (netto)', eur(s.div, true), farbe(s.div), T.div)}
          ${zeile('+ Steuern/Gebühren', eur(s.abg, true), farbe(s.abg), T.abg)}
          ${zeile('<b>= Gewinn im Zeitraum</b>', '<b>' + eur(s.gewinn, true) + '</b>', farbe(s.gewinn), T.gewinn)}
          ${zeile('Höchstes eingesetztes Geld', eur(maxK), '', T.kapital)}
        </tbody></table>
        <div class="perf-titel" title="${esc(T.summe)}">Gesamtsumme</div>
        <div class="perf-summe" title="${esc(T.summe)}">${eur(s.wertBis)}</div>
        <div class="perf-titel">${diaArt === 'ttwror' ? 'Zeitgewichtete Rendite (TTWROR) – wie sich die Wertpapiere entwickelt haben' : 'Rendite auf eingesetztes Geld – wie sich dein Geld entwickelt hat'}</div>
        <div class="perf-dia">${diaArt === 'ttwror' ? renditeDiagramm(kz.reihe, 'TTWROR ' + g.name) : renditeDiagramm(geldReihe, 'Rendite auf eingesetztes Geld ' + g.name)}</div>
        <div class="perf-titel perf-mover-kopf"><span title="Die Wertpapiere dieser Gruppe, die im gewählten Zeitraum am besten bzw. am schlechtesten gelaufen sind – Gewinn in Euro und in Prozent vom eingesetzten Kapital.\nSortiert nach Prozent, weitere durch Scrollen.">Top Mover</span><span class="zeitwahl mini"><button data-pmover="gewinner">Gewinner</button><button data-pmover="verlierer">Verlierer</button></span></div>
        <div class="perf-mover">${moverHtml(mover, 'pm-g')}${moverHtml(mover.slice().reverse(), 'pm-v')}</div>
        <div class="perf-titel" title="Wie sich diese Gruppe in jedem Monat und Jahr entwickelt hat (zeitgewichtet, vor Steuern) – immer über die ganze Laufzeit.">Monatsrenditen in %</div>
        <div class="perf-hm">${heatmapHtml(monatsRenditen(df, g.wps))}</div>
      </div>`;
    }).join('');
    inhalt().innerHTML = `<div class="zeile"><h1 style="margin:0">Performance</h1>
      ${tx.length > 1 ? `<div class="zeitwahl" style="margin:0"><span class="leise klein zw-titel">Aufteilung</span><select id="perfKlasse" title="Nach welcher Klassifizierung aufgeteilt wird">${tx.map((t, i) => `<option value="${i}" ${i === nr ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></div>` : ''}
      <div class="zeitwahl" style="margin:0"><span class="leise klein zw-titel">Diagramm</span><button data-perfdia="geld" class="${diaArt === 'geld' ? 'aktiv' : ''}" title="${esc(T.geld)}">Rendite auf eingesetztes Geld</button><button data-perfdia="ttwror" class="${diaArt === 'ttwror' ? 'aktiv' : ''}" title="${esc(TIPP.ttwror)}">TTWROR</button></div></div>
      ${zeitwahlHtml()}
      ${tx.length ? '' : '<p class="leise">Tipp: Mit einer Klassifizierung (z. B. Anlagekategorien aus Portfolio Performance) erscheinen hier Aktien, ETF, Edelmetalle … nebeneinander.</p>'}
      <div class="perf-raster" style="${perfSpalten((spalten.match(/class="karte perf-spalte/g) || []).length || 1)}">${spalten}</div>
      ${ohneBestand.length || alleZeigen ? `<p class="leise klein"><label><input type="checkbox" id="perfAlle" ${alleZeigen ? 'checked' : ''}> Auch Gruppen ohne heutigen Bestand zeigen${ohneBestand.length ? ' (' + ohneBestand.map(esc).join(', ') + ')' : ''}</label> – in „Gesamt“ sind sie immer enthalten.</p>` : ''}`;
    const kl = $('#perfKlasse'); if (kl) kl.onchange = () => { localStorage.setItem('depot.perfKlasse', kl.value); performance(); };
    document.querySelectorAll('[data-perfdia]').forEach(b => b.onclick = () => { localStorage.setItem('depot.perfDia', b.dataset.perfdia); performance(); });
    const al = $('#perfAlle'); if (al) al.onchange = () => { localStorage.setItem('depot.perfAlle', al.checked ? '1' : ''); performance(); };
    // Gewinner/Verlierer: beide Listen stehen schon da, umgeschaltet wird für alle Spalten gemeinsam
    const moverZeigen = art => { $('.perf-raster').dataset.mover = art; document.querySelectorAll('[data-pmover]').forEach(b => b.classList.toggle('aktiv', b.dataset.pmover === art)); document.querySelectorAll('.perf-mover').forEach(l => { l.scrollTop = 0; }); };
    moverZeigen(localStorage.getItem('depot.perfMover') === 'verlierer' ? 'verlierer' : 'gewinner');
    document.querySelectorAll('[data-pmover]').forEach(b => b.onclick = () => { localStorage.setItem('depot.perfMover', b.dataset.pmover); moverZeigen(b.dataset.pmover); });
    zeitwahlVerbinden(); tabellenVerbinden(); diagrammVerbinden();
  }

  // ---------- Übersicht (Dashboard) ----------
  function ersteSchritte() {
    const d = Z.daten, kd = !!window.KURSDIENST, schritt = (fertig, text, knopf) => `<li class="${fertig ? 'erledigt' : ''}"><span class="haken">${fertig ? '✓' : ''}</span><div>${text}${knopf ? '<div style="margin-top:6px">' + knopf + '</div>' : ''}</div></li>`;
    inhalt().innerHTML = `<h1>Willkommen, ${esc(Z.profil.name)}</h1>
      <div class="karte"><p style="margin-top:0">So füllst du deinen neuen Datenbestand:</p><ol class="schritte">
        ${schritt(kd, '<b>Kursdienst einrichten</b> – damit die App aktuelle Kurse holen kann.', '<a class="knopf" href="#einstellungen">Einstellungen → Kursdienst</a>')}
        ${schritt(d.depots.length, '<b>Depot anlegen</b> – z. B. „Trade Republic“. Beim PDF-Import entsteht es auf Wunsch auch automatisch.', '<button id="esDepot">＋ Depot anlegen …</button>')}
        ${schritt(d.buchungen.length, '<b>Käufe erfassen</b> – die PDFs deiner Bank einlesen oder von Hand buchen. Neue Wertpapiere legst du dabei gleich mit an.', '<button class="haupt" id="esPdf">PDF importieren …</button> <button id="esBuchung">＋ Buchung von Hand</button>')}
        ${schritt(false, '<b>Wertpapiere einordnen</b> – beim Wertpapier über „✎ Bearbeiten“ die Kategorie wählen (Aktien, ETF …). Daraus entstehen Allokation und die Performance je Kategorie.')}
      </ol></div>`;
    $('#esDepot').onclick = async () => { if (await depotAnlegen()) zeigen(); };
    $('#esPdf').onclick = () => pdfWahl.click();
    $('#esBuchung').onclick = () => buchungNeu();
  }
  function uebersicht() {
    if (!Z.daten.buchungen.some(b => b.wp)) { ersteSchritte(); return; }
    const zr = zeitraum(), df = depotFilter();
    const e = R.zeitraum(Z.daten, zr.von, zr.bis, df);
    const lose = e.posten, best = R.bestaende(lose), wert = e.wertBis;
    const punkte = R.verlauf(Z.daten, zr.von, zr.bis, df, 140);
    const kz = R.kennzahlen(Z.daten, zr.von, zr.bis, df, null, { punkte: punkte.map(p => p.datum) });
    const dr = R.durchrechnen(Z.daten, zr.bis);
    const realisiert = dr.verkauft.filter(t => t.verkaufDatum >= zr.von && t.verkaufDatum <= zr.bis && (!df || df.includes(t.depot))).reduce((s, t) => s + t.erloes - t.kosten, 0);
    const dOpt = diaOpt('ueb');
    const marken = buchungsMarken(Z.daten.buchungen.filter(b => b.wp && b.datum >= zr.von && b.datum <= zr.bis && (!df || !b.depot || df.includes(b.depot))), dOpt, true);
    // Tagesveränderung
    const h = heute(); let tag = null;
    if (h) { const t = R.zeitraum(Z.daten, handelstag(Z.stichtag), Z.stichtag, df); tag = { diff: t.gewinn, proz: t.wertVon ? t.gewinn / t.wertVon : null }; }   // dieselbe Rechnung wie „1 T“
    // Aufteilung (Ring + Allokation)
    const klNr = localStorage.getItem('depot.dashKlasse'), auf = aufteilung(best, klNr == null ? null : +klNr), tx = Z.daten.klassifizierungen || [];
    const summe = auf.teile.reduce((s, x) => s + x.wert, 0) || 1;
    // Top Mover im Zeitraum
    const zrListe = [...zeitraumJeWp(zr, df).values()].filter(w => w.wertBis > 0 && w.prozent != null);
    const mover = localStorage.getItem('depot.dashMover') === 'verlierer' ? 'verlierer' : 'gewinner';
    const top = zrListe.slice().sort((a, b) => mover === 'gewinner' ? b.prozent - a.prozent : a.prozent - b.prozent).slice(0, 30);
    // Letzte Aktivitäten
    const akt = Z.daten.buchungen.filter(b => b.wp && (!df || !b.depot || df.includes(b.depot))).slice(-50).reverse();
    // Rendite auf eingesetztes Geld: Gewinn ÷ höchstes eigenes Geld im Depot (Saldo: Wert am Anfang + Käufe − Verkäufe, laufend).
    // Wiederangelegte Verkaufserlöse zählen so nicht doppelt.
    const flussTage = [];
    for (const b of Z.daten.buchungen) {
      if (!b.wp || b.datum < zr.von || b.datum > zr.bis || (df && !df.includes(b.depot))) continue;
      if (b.art === 'kauf' || b.art === 'einlieferung') flussTage.push({ datum: b.datum, zu: b.betrag });
      if (b.art === 'verkauf' || b.art === 'auslieferung') flussTage.push({ datum: b.datum, ab: b.betrag });
    }
    dr.ertraege.forEach(x => { if (x.datum >= zr.von && x.datum <= zr.bis && (df ? x.depot && df.includes(x.depot) : true)) flussTage.push({ datum: x.datum, ert: x.betrag }); });
    flussTage.sort((a, b) => a.datum.localeCompare(b.datum));
    const einfach = []; let maxKapital = e.wertVon; { let i = 0, zu = 0, ab = 0, ert = 0;
      for (const p of punkte) { while (i < flussTage.length && flussTage[i].datum <= p.datum) { const f = flussTage[i++]; zu += f.zu || 0; ab += f.ab || 0; ert += f.ert || 0; maxKapital = Math.max(maxKapital, e.wertVon + zu - ab); }
        einfach.push({ datum: p.datum, wert: maxKapital > 0 ? (p.wert - e.wertVon - zu + ab + ert) / maxKapital : 0 }); }
      for (; i < flussTage.length; i++) { const f = flussTage[i]; zu += f.zu || 0; ab += f.ab || 0; maxKapital = Math.max(maxKapital, e.wertVon + zu - ab); } }
    const renditeGeld = maxKapital > 0 ? e.gewinn / maxKapital : null;
    const perfArt = localStorage.getItem('depot.dashPerf') === 'einfach' ? 'einfach' : 'ttwror';
    const tw = Z.zeit.art === '1t' ? tagesWerte(lose) : null;
    const paOk = kz.tage >= 90, paTxt = paOk ? '' : '\n\nErst ab 3 Monaten Zeitraum angezeigt – kürzere Zeiträume auf ein Jahr hochzurechnen ergibt keine sinnvolle Zahl.';   // 1 Tag: Verlauf über den Tag statt Tageswerte
    const DT = {
      gewinn: 'Gewinn im Zeitraum: Kursänderung plus Dividenden, abzüglich Steuern/Gebühren je Wertpapier. Käufe und Verkäufe verfälschen die Zahl nicht.\nNach Steuern: Dividenden und Verkaufserlöse sind netto gebucht.',
      rendite: 'Rendite auf eingesetztes Geld: Gewinn im Zeitraum in Prozent vom höchsten eigenen Geld, das gleichzeitig im Depot steckte – insgesamt, nicht pro Jahr.\nWiederangelegte Verkaufserlöse zählen dabei nicht als neues Geld.\nWie gut sich das Geld pro Jahr verzinst hat, zeigt der IZF.',
      kapital: 'Höchstes eigenes Geld, das im Zeitraum gleichzeitig im Depot steckte: Wert am Anfang plus Käufe minus Verkäufe, an seinem höchsten Stand.\nVerkaufserlöse, die wieder angelegt wurden, zählen nicht doppelt.',
      kurs: 'Kursgewinn: Wertänderung der Wertpapiere im Zeitraum, Käufe und Verkäufe herausgerechnet. Gewinne/Verluste aus Verkäufen sind enthalten (Verkaufserlös netto, also nach Steuern). Ohne Dividenden.',
      div: 'Im Zeitraum erhaltene Ausschüttungen – netto, also nach Abzug der Steuern (so wie sie gutgeschrieben wurden).',
      real: 'Davon realisiert: Gewinne/Verluste aus Verkäufen im Zeitraum. Der Betrag steckt schon im Kursgewinn und im Gewinn im Zeitraum – nicht noch einmal dazurechnen.\nEr zählt ab dem Kauf, der Gewinn im Zeitraum erst ab Beginn des Zeitraums. Deshalb kann er auch höher sein als der Gewinn im Zeitraum.\n\nBerechnung: Verkaufserlös minus Kaufwert der verkauften Stücke.\nNach Steuern und Gebühren: Der Erlös ist der Betrag, der gutgeschrieben wurde (nach Abzug von Gebühren und einbehaltener Steuer); der Kaufwert enthält die Kaufgebühren.',
      heute: 'Veränderung am ' + datumDE(handelstag(Z.stichtag)) + ' gegenüber dem Schlussstand davor – dieselbe Zahl wie beim Zeitraum „1 T“.\nWertpapiere, deren Börse an dem Tag geschlossen ist, zählen mit 0.',
      depotwert: 'Was alle Wertpapiere am Ende des Zeitraums wert sind.',
      anfang: 'Was die Wertpapiere am Tag vor Beginn des Zeitraums wert waren.',
      kaeufe: 'Summe aller Käufe im Zeitraum, inklusive Kaufgebühren.',
      verkaeufe: 'Summe aller Verkaufserlöse im Zeitraum, netto (nach Gebühren und Steuern).',
      steuern: TIPP.abgaben + '\nSteuern, die direkt bei Verkäufen oder Dividenden einbehalten wurden, stehen nicht hier – die stecken schon in den Netto-Beträgen.'
    };
    const mitAbg = Math.abs(e.steuern) > 0.005;   // nur zeigen, wenn im Zeitraum etwas gebucht wurde
    const kenn = (t, w, k, tip, kl) => `<div class="dk ${kl || ''}" ${tip ? `title="${esc(tip)}"` : ''}><div class="dk-t">${t}</div><div class="dk-w ${k || ''}">${w}</div></div>`;
    const zeile = (t, w, k, tip) => `<tr ${tip ? `title="${esc(tip)}"` : ''}><td>${t}</td><td class="z ${k || ''}">${w}</td></tr>`;
    const name = Z.depot ? depotName(Z.depot) : Z.profil.name;
    inhalt().innerHTML = `${zeitwahlHtml()}
      <div class="karte dash-kopf">
        <div class="dash-ring-box">${ringHtml(auf.teile, eur0(wert), auf.titel)}</div>
        <div class="dash-rechts"><div class="dash-haupt">
          <div class="dash-name">${esc(name)} <span class="leise klein">· ${best.length} Wertpapiere · Stand ${datumDE(zr.bis)}</span></div>
          <div class="dk-t">Depotwert <span class="badge ${farbe(kz.ttwror || 0)}" title="${esc(TIPP.ttwror)}">${proz(kz.ttwror)}</span></div>
          <div class="dash-wert">${eur(wert)}</div>
          <table class="dash-mini"><tr><td>Wert am ${datumDE(R.plusTage(zr.von, -1))}</td><td class="z">${eur(e.wertVon)}</td></tr>
            <tr><td>Investiert im Zeitraum</td><td class="z">${eur(e.zufluss - e.abfluss, true)}</td></tr></table>
        </div>
        <div class="dash-kennzahlen" style="--dk-n:${mitAbg ? 5 : 4}">
          ${kenn('Kursgewinn', eur(e.kursGewinn, true), farbe(e.kursGewinn), DT.kurs)}
          ${kenn('Dividenden <span class="klein">netto</span>', eur(e.dividenden), '', DT.div)}
          ${mitAbg ? kenn('Steuern/Gebühren', eur(e.steuern, true), farbe(e.steuern), DT.steuern) : ''}
          ${kenn('Gewinn im Zeitraum', eur(e.gewinn, true), farbe(e.gewinn), DT.gewinn)}
          ${kenn('davon realisiert <span class="klein">nach Steuern</span>', eur(realisiert, true), farbe(realisiert), DT.real)}
          ${kenn('Rendite auf eingesetztes Geld', proz(renditeGeld), farbe(e.gewinn), DT.rendite, 'dk-neu')}
          ${kenn('IZF p. a.', paOk ? proz(kz.izf) : '–', paOk ? farbe(kz.izf || 0) : '', TIPP.izf + paTxt)}
          ${kenn('TTWROR', proz(kz.ttwror), farbe(kz.ttwror || 0), TIPP.ttwror + '\nHier: insgesamt im Zeitraum, nicht pro Jahr.')}
          ${kenn('TTWROR p. a.', paOk ? proz(kz.ttwrorPa) : '–', paOk ? farbe(kz.ttwrorPa || 0) : '', TIPP.ttwrorPa + paTxt)}
          ${tag ? kenn('Heute', eur(tag.diff, true) + ` <span class="klein">${proz(tag.proz)}</span>`, farbe(tag.diff), DT.heute, 'dk-heute') : ''}
        </div></div>
      </div>
      <div class="dash-zwei">
        <div><h2>Wertentwicklung${tw ? ' <span class="leise klein">heute</span>' : ''}</h2><div class="karte diagramm">${tw ? (tw.laedt ? '<p class="leise">Tagesverlauf wird geladen …</p>' : tagesDiagramm(tw.pp, tw.basis, { hinweis: tw.hinweis })) : diagramm(punkte, { art: 'ueb', kosten: dOpt.einstand, marken })}</div></div>
        <div><h2 class="zeile-h">Performance <span class="zeitwahl mini"><button data-perf="ttwror" class="${perfArt === 'ttwror' ? 'aktiv' : ''}" title="${esc(TIPP.ttwror)}">TTWROR</button><button data-perf="einfach" class="${perfArt === 'einfach' ? 'aktiv' : ''}" title="${esc(DT.rendite)}">Rendite</button></span></h2><div class="karte diagramm">${tw ? (tw.laedt ? '<p class="leise">Tagesverlauf wird geladen …</p>' : tagesDiagramm(tw.pp.map(p => ({ z: p.z, wert: tw.basis ? p.wert / tw.basis - 1 : 0 })), 0, { prozent: true })) : perfArt === 'einfach' ? renditeDiagramm(einfach, 'Rendite auf eingesetztes Geld') : renditeDiagramm(kz.reihe, 'Zeitgewichtete Rendite (TTWROR)')}</div></div>
      </div>
      <div class="dash-vier">
        <div><h2>Rendite</h2><div class="karte"><table class="dash-tab"><tbody>
          <tr><td class="leise klein">seit ${datumDE(zr.von)}</td><td class="z leise klein">in EUR</td></tr>
          ${zeile('Depotwert', eur(wert), '', DT.depotwert)}${zeile('Wert am Anfang', eur(e.wertVon), '', DT.anfang)}${zeile('Käufe', eur(e.zufluss), '', DT.kaeufe)}${zeile('Verkäufe', eur(e.abfluss), '', DT.verkaeufe)}
          ${zeile('Kursgewinn', eur(e.kursGewinn, true), farbe(e.kursGewinn), DT.kurs)}${zeile('Dividenden (netto)', eur(e.dividenden), '', DT.div)}${zeile('Steuern/Gebühren', eur(e.steuern, true), farbe(e.steuern), DT.steuern)}
          ${zeile('<b>Gewinn im Zeitraum</b>', '<b>' + eur(e.gewinn, true) + '</b>', farbe(e.gewinn), DT.gewinn)}${zeile('davon realisiert (nach Steuern)', eur(realisiert, true), farbe(realisiert), DT.real)}${zeile('Höchstes eingesetztes Geld', eur(maxKapital), '', DT.kapital)}${zeile('Rendite auf eingesetztes Geld', proz(renditeGeld), farbe(e.gewinn), DT.rendite)}
          ${zeile('IZF p. a.', paOk ? proz(kz.izf) : '–', paOk ? farbe(kz.izf || 0) : '', TIPP.izf + paTxt)}${zeile('TTWROR', proz(kz.ttwror), farbe(kz.ttwror || 0), TIPP.ttwror + '\nHier: insgesamt im Zeitraum, nicht pro Jahr.')}${zeile('TTWROR p. a.', paOk ? proz(kz.ttwrorPa) : '–', paOk ? farbe(kz.ttwrorPa || 0) : '', TIPP.ttwrorPa + paTxt)}
        </tbody></table></div></div>
        <div><h2 class="zeile-h">Allokation ${tx.length ? `<select id="dashKlasse">${tx.map((t, i) => `<option value="${i}" ${i === auf.nr ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>` : ''}<a href="#klassen${auf.nr >= 0 ? '/' + auf.nr : ''}" class="mehr">Alle Analysen →</a></h2>
          <div class="karte"><table class="dash-tab"><thead><tr><th></th><th class="z">Wert</th><th class="z">Anteil</th></tr></thead><tbody>
          ${auf.teile.map(x => `<tr ${x.wp ? `class="klickbar" data-ziel="#wp/${x.wp}"` : ''}><td class="name"><i class="kl-punkt" style="background:${x.farbe}"></i>${esc(x.name)}</td><td class="z">${eur(x.wert)}</td><td class="z">${proz(x.wert / summe, false)}</td></tr>`).join('')}
          </tbody></table>${tx.length ? '' : '<p class="leise klein">Tipp: Unter „Klassifizierung“ lassen sich Anlagekategorien und Regionen aus Portfolio Performance übernehmen.</p>'}</div>
          <h2 title="${esc('Wie sich das Depot in jedem Monat und jedem Jahr entwickelt hat, in Prozent – zeitgewichtet (TTWROR), also unabhängig davon, wann wie viel gekauft oder verkauft wurde. Vor Steuern.\nImmer über die ganze Laufzeit, unabhängig vom gewählten Zeitraum. Grün = Plus, Rot = Minus.')}">Monatsrenditen <span class="leise klein">in %</span></h2>
          <div class="karte dash-liste">${heatmapHtml(monatsRenditen(df))}</div></div>
        <div><h2 class="zeile-h">Top Mover <span class="zeitwahl mini"><button data-mover="gewinner" class="${mover === 'gewinner' ? 'aktiv' : ''}">Gewinner</button><button data-mover="verlierer" class="${mover === 'verlierer' ? 'aktiv' : ''}">Verlierer</button></span><a href="#bestaende" class="mehr">Alle →</a></h2>
          <div class="karte dash-liste"><table class="dash-tab"><tbody>
          ${top.map(w => `<tr class="klickbar" data-ziel="#wp/${w.wp}"><td class="name"><div>${esc(wpName(w.wp))}</div><div class="leise klein">${eur(w.wertBis)}</div></td>
            <td class="z"><span class="badge ${farbe(w.gewinn)}">${proz(w.prozent)}</span><div class="${farbe(w.gewinn)}">${eur(w.gewinn, true)}</div></td></tr>`).join('') || '<tr><td class="leise">Keine Daten im Zeitraum.</td></tr>'}
          </tbody></table></div></div>
        <div><h2 class="zeile-h">Letzte Aktivitäten <a href="#buchungen" class="mehr">Alle Buchungen →</a></h2>
          <div class="karte dash-liste"><table class="dash-tab"><tbody>
          ${akt.map(b => `<tr ${b.wp ? `class="klickbar" data-ziel="#wp/${b.wp}"` : ''}><td class="name"><div>${esc(b.wp ? wpName(b.wp) : ((Z.daten.konten.find(k => k.id === b.konto) || {}).name || ''))}</div><div class="leise klein">${datumDE(b.datum)}</div></td>
            <td class="z"><span class="art-marke">${esc(ARTNAME[b.art] || b.art)}</span><div>${eur(b.betrag)}</div></td></tr>`).join('')}
          </tbody></table></div></div>
      </div>`;
    const kl = $('#dashKlasse'); if (kl) kl.onchange = () => { localStorage.setItem('depot.dashKlasse', kl.value); uebersicht(); };
    document.querySelectorAll('[data-mover]').forEach(b => b.onclick = () => { localStorage.setItem('depot.dashMover', b.dataset.mover); uebersicht(); });
    document.querySelectorAll('[data-perf]').forEach(b => b.onclick = () => { localStorage.setItem('depot.dashPerf', b.dataset.perf); uebersicht(); });
    zeitwahlVerbinden(); tabellenVerbinden(); diagrammVerbinden();
  }

  function bestaende() {
    const df = depotFilter();
    const dr = R.durchrechnen(Z.daten, Z.stichtag);
    const lose = R.bewerten(Z.daten, dr.lose.filter(p => !df || df.includes(p.depot)), Z.stichtag);
    // Bereits verkaufte Stücke je Wertpapier: Ergebnis = Erlös − Kaufwert + Dividenden/Steuern/Gebühren, die auf sie entfielen
    const realisiert = new Map(), plusR = (w, v) => realisiert.set(w, (realisiert.get(w) || 0) + v);
    dr.verkauft.filter(t => !df || df.includes(t.depot)).forEach(t => plusR(t.wp, t.erloes - t.kosten + t.dividenden + t.abgaben));
    if (!df) dr.ertraege.filter(x => !x.depot).forEach(x => plusR(x.wp, x.betrag));   // z. B. Steuer nach dem Verkauf aller Stücke
    const offen = R.bestaende(lose);
    // Geschlossene Positionen: Wertpapiere, die einmal gekauft wurden, von denen heute aber nichts mehr da ist
    const offenSet = new Set(offen.map(b => b.wp)), zu = new Map();
    for (const x of Z.daten.buchungen) {
      if (!x.wp || offenSet.has(x.wp) || !['kauf', 'einlieferung', 'verkauf', 'auslieferung'].includes(x.art) || (df && !df.includes(x.depot))) continue;
      if (!zu.has(x.wp)) zu.set(x.wp, { wp: x.wp, depots: new Set(), stueck: 0, kosten: 0, wert: 0, gewinn: 0, prozent: null, dividenden: 0, abgaben: 0, gebuehren: 0, posten: 0, geschlossen: true, kurs: null, kaufkurs: null, letzter: '' });
      const z = zu.get(x.wp); z.depots.add(x.depot); if (x.datum > z.letzter) z.letzter = x.datum;
    }
    const filter = ['offen', 'zu', 'alle'].includes(localStorage.getItem('depot.bestFilter')) ? localStorage.getItem('depot.bestFilter') : 'offen';
    const best = filter === 'offen' ? offen : filter === 'zu' ? [...zu.values()] : [...offen, ...zu.values()];
    const summe = best.reduce((s, b) => s + b.wert, 0), kosten = best.reduce((s, b) => s + b.kosten, 0), div = best.reduce((s, b) => s + b.dividenden, 0);
    const h = heute() || {};
    best.forEach(b => { if (b.geschlossen) return; const x = h[b.wp]; b.heute = x ? (x.kurs - x.vortag) / x.vortag : null; b.heuteEur = x ? b.stueck * (x.kurs - x.vortag) : null; });
    const heuteSumme = best.reduce((s, b) => s + (b.heuteEur || 0), 0);
    // Kennzahlen seit dem ersten Kauf des jeweiligen Wertpapiers (Summe: seit dem ersten Kauf überhaupt)
    const erster = new Map(); for (const b of Z.daten.buchungen) if (b.wp && !erster.has(b.wp) && (b.art === 'kauf' || b.art === 'einlieferung') && (!df || df.includes(b.depot))) erster.set(b.wp, b.datum);
    best.forEach(b => { b.kz = R.kennzahlen(Z.daten, erster.get(b.wp) || Z.stichtag, Z.stichtag, df, b.wp); b.gesamtEur = b.gewinn + b.dividenden + b.abgaben; b.gesamtProz = b.kosten ? b.gesamtEur / b.kosten : null;
      b.realisiert = realisiert.get(b.wp) || 0; b.ergebnis = b.gesamtEur + b.realisiert;
      const eingesetzt = Z.daten.buchungen.reduce((s, x) => s + (x.wp === b.wp && (x.art === 'kauf' || x.art === 'einlieferung') && (!df || df.includes(x.depot)) ? x.betrag : 0), 0);
      b.ergebnisProz = eingesetzt > 0 ? b.ergebnis / eingesetzt : null; });
    const abg = best.reduce((s, b) => s + b.abgaben, 0), geb = best.reduce((s, b) => s + b.gebuehren, 0);
    const real = best.reduce((s, b) => s + b.realisiert, 0), erg = best.reduce((s, b) => s + b.ergebnis, 0);
    const imBest = new Set(best.map(b => b.wp));
    const kzSumme = R.kennzahlen(Z.daten, [...imBest].map(w => erster.get(w)).filter(Boolean).sort()[0] || Z.stichtag, Z.stichtag, df, imBest);
    const posten = best.reduce((s, b) => s + b.posten, 0);
    // Zeitraum-Spalten (gewählter Zeitraum oben): Gewinn, Käufe, Verkäufe, Dividenden im Zeitraum; IZF/TTWROR nur, wenn eingeblendet (aufwendig)
    const zr = zeitraum(), zrMap = zeitraumJeWp(zr, df), leerZr = { wertVon: 0, wertBis: 0, zu: 0, ab: 0, div: 0, abg: 0, gewinn: 0, prozent: null };
    const anCfg = spaltenCfg('best').an || [], zrKzAn = anCfg.includes('zrIzf') || anCfg.includes('zrTtwror');
    best.forEach(b => { b.zr = zrMap.get(b.wp) || leerZr; b.zrKz = zrKzAn ? R.kennzahlen(Z.daten, zr.von, zr.bis, df, b.wp) : {}; });
    const zrSum = k => best.reduce((s, b) => s + b.zr[k], 0), zrG = zrSum('gewinn'), zrBasis = zrSum('wertVon') + zrSum('zu');
    const zrKzSumme = zrKzAn ? R.kennzahlen(Z.daten, zr.von, zr.bis, df, imBest) : {};
    const zrTxt = `\n\nZeitraum: ${datumDE(zr.von)} – ${datumDE(zr.bis)} (Knöpfe oben).`;
    const fw = (k, t, tip) => `<button data-bfilter="${k}" class="${filter === k ? 'aktiv' : ''}" title="${tip}">${t} <span class="leise">${k === 'offen' ? offen.length : k === 'zu' ? zu.size : offen.length + zu.size}</span></button>`;
    inhalt().innerHTML = `<div class="zeile"><h1 style="margin:0">Wertpapiere</h1><span class="leise zw-info">am ${datumDE(Z.stichtag)}</span>
      <div class="zeitwahl" style="margin:0"><span class="leise klein zw-titel">Bestand</span>${fw('offen', 'Offen', 'Wertpapiere, die du heute noch besitzt')}${fw('zu', 'Geschlossen', 'Wertpapiere, die du komplett verkauft hast – Bestand 0')}${fw('alle', 'Alle', 'Offene und geschlossene Positionen')}</div>
      <div id="ansichtLeiste"></div><button type="button" id="ezInfo" class="ez-info" title="Elliott-Wellen: Klick sortiert die Tabelle so, dass die Werte in oder nah an einer Zone oben stehen"></button><button id="wpNeu" style="margin-left:auto" title="Neues Wertpapier mit ISIN, Kürzel und Klassifizierung anlegen">＋ Wertpapier</button></div>
      ${zeitwahlHtml()}
      ${tabelle('best', [
        { t: 'Wertpapier', tip: TIPP.wertpapier, w: r => wpName(r.wp), a: r => esc(wpName(r.wp)) + (r.altbestand ? '<span class="marke-alt" title="Kauf vor 2009: Kursgewinne steuerfrei">Altbestand</span>' : '') + (r.ohneKurs && !r.geschlossen ? '<span class="marke-leise">ohne Kurs</span>' : '') + (r.geschlossen ? '<span class="marke-leise" title="Letzte Buchung: ' + datumDE(r.letzter) + '">geschlossen</span>' : ''), k: r => r.geschlossen ? 'name leise' : 'name' },
        { id: 'elliott', t: 'Elliott', tip: 'Wie nah ist der Kurs an einer Zone, in der nach der Elliott-Wellen-Methode eine Wende erwartet wird?\n\n● In Kaufzone / In Verkaufszone: Der Kurs liegt jetzt drin.\n▼ 3 % bis Kauf: Der Kurs müsste noch 3 % fallen, dann beginnt die Kaufzone.\n▲ 3 % bis Verkauf: Der Kurs müsste noch 3 % steigen, dann beginnt die Verkaufszone.\n\nKräftig = drin, farbiger Rand = bis 5 % entfernt, blass = bis 15 %, grau = weiter weg.\nGezeigt wird der Zeitraum (kurz, mittel, lang), dessen Zone am nächsten liegt. Deine eigene Zählung geht vor.\n\nNur zur Orientierung, kein Kauf- oder Verkaufssignal.', w: r => r.geschlossen ? null : ElliottAnsicht.signal(Z, r.wp).wert, a: r => r.geschlossen ? '' : `<span data-ez="${r.wp}">${ElliottAnsicht.signalHtml(Z, r.wp, esc)}</span>` },
        { t: 'Depot', tip: TIPP.depot, pc: 1, w: r => [...r.depots].map(depotName).join(', ') },
        { t: 'Stück', tip: TIPP.stueck, z: 1, w: r => r.stueck, a: r => stk(r.stueck) },
        { id: 'Einstand', t: 'Kaufkurs Ø', tip: TIPP.kaufkursO, z: 1, pc: 1, w: r => r.kaufkurs, a: r => r.geschlossen ? '' : eur(r.kaufkurs) },
        { t: 'Kurs', tip: TIPP.kurs, z: 1, w: r => r.kurs, a: r => r.geschlossen ? '' : eur(r.kurs) },
        { t: 'Tag', tip: TIPP.tag, z: 1, w: r => r.heute, a: r => r.heute == null ? '' : proz(r.heute), k: r => farbe(r.heute || 0) },
        { id: 'Kosten', t: 'Kaufwert', tip: TIPP.kaufwert, z: 1, pc: 1, w: r => r.kosten, a: r => r.geschlossen ? '' : eur(r.kosten) },
        { t: 'Wert', tip: TIPP.wert, z: 1, w: r => r.wert, a: r => r.geschlossen ? '' : eur(r.wert) },
        { t: 'Gewinn €', tip: TIPP.gewinnEur, z: 1, w: r => r.gewinn, a: r => r.geschlossen ? '' : eur(r.gewinn, true), k: r => farbe(r.gewinn) },
        { t: 'Gewinn %', tip: TIPP.gewinnProz, z: 1, w: r => r.prozent, a: r => r.geschlossen ? '' : proz(r.prozent), k: r => farbe(r.gewinn) },
        { t: 'Dividenden', tip: TIPP.dividenden, z: 1, pc: 1, w: r => r.dividenden, a: r => r.dividenden ? eur(r.dividenden) : '' },
        { t: 'Käufe', tip: TIPP.kaeufe, z: 1, pc: 1, w: r => r.posten },
        { t: 'Anteil', tip: TIPP.anteil, pc: 1, w: r => r.wert, a: r => summe > 0 && r.wert > 0 ? `<div class="balken" title="${proz(r.wert / summe, false)}"><i style="width:${(100 * r.wert / summe).toFixed(1)}%"></i></div>` : '' },
        { id: 'gesamtEur', t: 'Gewinn gesamt € (nur Bestand)', z: 1, aus: 1, tip: TIPP.gesamtEur, w: r => r.gesamtEur, a: r => r.geschlossen ? '' : eur(r.gesamtEur, true), k: r => farbe(r.gesamtEur) },
        { id: 'gesamtProz', t: 'Gewinn gesamt % (nur Bestand)', z: 1, aus: 1, tip: TIPP.gesamtProz, w: r => r.gesamtProz, a: r => proz(r.gesamtProz), k: r => farbe(r.gesamtEur) },
        ...kzMit('Hier: seit dem ersten Kauf.'),
        { id: 'abgaben', t: 'Steuern/Gebühren', tip: TIPP.abgaben, z: 1, pc: 1, w: r => r.abgaben, a: r => Math.abs(r.abgaben) > 0.005 ? eur(r.abgaben, true) : '', k: r => farbe(r.abgaben) },
        { id: 'kaufgeb', t: 'Kaufgebühren', tip: TIPP.kaufgeb, z: 1, pc: 1, w: r => r.gebuehren, a: r => r.gebuehren > 0.005 ? eur(r.gebuehren) : '' },
        { id: 'realisiert', t: 'Realisiert', tip: TIPP.realisiert, z: 1, pc: 1, aus: 1, w: r => r.realisiert, a: r => Math.abs(r.realisiert) > 0.005 ? eur(r.realisiert, true) : '', k: r => farbe(r.realisiert) },
        { id: 'ergebnis', t: 'Abs. Perf. € (inkl. Verkäufe)', tip: TIPP.ergebnis, z: 1, w: r => r.ergebnis, a: r => eur(r.ergebnis, true), k: r => farbe(r.ergebnis) },
        { id: 'ergebnisProz', t: 'Abs. Perf. % (inkl. Verkäufe)', tip: TIPP.ergebnisProz, z: 1, aus: 1, w: r => r.ergebnisProz, a: r => proz(r.ergebnisProz), k: r => farbe(r.ergebnis) },
        { id: 'zrGewinn', t: 'Gewinn im Zeitraum €', tip: 'Was du im gewählten Zeitraum mit dem Wertpapier verdient (oder verloren) hast – Kursänderung plus Dividenden, abzüglich Steuern/Gebühren. Käufe und Verkäufe verfälschen die Zahl nicht.' + zrTxt, z: 1, w: r => r.zr.gewinn, a: r => Math.abs(r.zr.gewinn) > 0.005 ? eur(r.zr.gewinn, true) : '', k: r => farbe(r.zr.gewinn) },
        { id: 'zrProz', t: 'Gewinn im Zeitraum %', tip: 'Gewinn im Zeitraum in Prozent vom eingesetzten Kapital (Wert am Anfang plus Käufe im Zeitraum).' + zrTxt, z: 1, w: r => r.zr.prozent, a: r => r.zr.prozent == null ? '' : proz(r.zr.prozent), k: r => farbe(r.zr.gewinn) },
        { id: 'zrVon', t: 'Wert am Anfang', tip: 'Was die Stücke am Beginn des Zeitraums wert waren.' + zrTxt, z: 1, pc: 1, aus: 1, w: r => r.zr.wertVon, a: r => r.zr.wertVon ? eur(r.zr.wertVon) : '' },
        { id: 'zrZu', t: 'Käufe im Zeitraum', tip: 'Geld, das du im Zeitraum in Käufe gesteckt hast.' + zrTxt, z: 1, pc: 1, aus: 1, w: r => r.zr.zu, a: r => r.zr.zu ? eur(r.zr.zu) : '' },
        { id: 'zrAb', t: 'Verkäufe im Zeitraum', tip: 'Geld, das du im Zeitraum aus Verkäufen bekommen hast.' + zrTxt, z: 1, pc: 1, aus: 1, w: r => r.zr.ab, a: r => r.zr.ab ? eur(r.zr.ab) : '' },
        { id: 'zrDiv', t: 'Dividenden im Zeitraum', tip: 'Im Zeitraum erhaltene Ausschüttungen (netto).' + zrTxt, z: 1, pc: 1, aus: 1, w: r => r.zr.div, a: r => r.zr.div ? eur(r.zr.div) : '' },
        { id: 'zrIzf', t: 'IZF im Zeitraum', tip: TIPP.izf + zrTxt, z: 1, aus: 1, w: r => r.zrKz.izf, a: r => proz(r.zrKz.izf), k: r => farbe(r.zrKz.izf || 0) },
        { id: 'zrTtwror', t: 'TTWROR im Zeitraum', tip: TIPP.ttwror + zrTxt, z: 1, aus: 1, w: r => r.zrKz.ttwror, a: r => proz(r.zrKz.ttwror), k: r => farbe(r.zrKz.ttwror || 0) }
      ], best, { sort: { i: 8, auf: false }, klick: r => '#wp/' + r.wp, fuellen: true,
        fuss: ['Summe', '', '', '', '', '', heuteSumme ? fussZahl(heuteSumme) : '', fussZahl(kosten), fussZahl(summe), fussZahl(summe - kosten), { a: proz(kosten ? (summe - kosten) / kosten : null), k: farbe(summe - kosten) }, fussZahl(div), posten, '',
          fussZahl(summe - kosten + div + abg), { a: proz(kosten ? (summe - kosten + div + abg) / kosten : null), k: farbe(summe - kosten + div + abg) }, ...kzFuss(kzSumme), fussZahl(abg), fussZahl(geb), fussZahl(real), fussZahl(erg), '',
          fussZahl(zrG), { a: proz(zrBasis > 0 ? zrG / zrBasis : null), k: farbe(zrG) }, fussZahl(zrSum('wertVon')), fussZahl(zrSum('zu')), fussZahl(zrSum('ab')), fussZahl(zrSum('div')),
          { a: proz(zrKzSumme.izf), k: farbe(zrKzSumme.izf || 0) }, { a: proz(zrKzSumme.ttwror), k: farbe(zrKzSumme.ttwror || 0) }] })}
      <p class="leise klein">Fahre mit der Maus über einen Spaltenkopf, um zu sehen, was die Zahl bedeutet. Die Spalten „… im Zeitraum“ richten sich nach den Zeitraum-Knöpfen oben; die übrigen gelten seit dem Kauf. Weitere Spalten und die Reihenfolge über ⚙ oben rechts in der Tabelle oder durch Ziehen der Spaltenköpfe.</p>`;
    document.getElementById('ansichtLeiste').outerHTML = ansichtenHtml('best');   // erst nach der Tabelle: braucht deren Spaltenliste
    $('#wpNeu').onclick = () => wpDialog(null, wp => { location.hash = '#wp/' + wp.id; });
    elliottSpalte(best.filter(b => !b.geschlossen).map(b => b.wp));
    ansichtenVerbinden();
    document.querySelectorAll('[data-bfilter]').forEach(b => b.onclick = () => { localStorage.setItem('depot.bestFilter', b.dataset.bfilter); bestaende(); });
    zeitwahlVerbinden(); tabellenVerbinden();
  }

  /** Elliott-Spalte: Zeile über der Tabelle füllen und fehlende Zählungen im Hintergrund nachholen (nur wenn die Spalte zu sehen ist) */
  function elliottSpalte(ids) {
    const info = $('#ezInfo'), da = !!document.querySelector('[data-ez]');
    info.hidden = !da; if (!da) return;
    const summe = () => { const i = $('#ezInfo'); if (i) i.innerHTML = 'Elliott: ' + ElliottAnsicht.signalSumme(Z, ids); };
    summe();
    info.onclick = () => { Z.sort.best = { id: 'elliott', auf: false }; zeigen(); };
    ElliottAnsicht.signaleLaden({ Z, esc, meldung, fehlerZeigen, inhalt, neueId }, ids, {
      warten: () => kurseLaufen,
      zelle: id => { document.querySelectorAll(`[data-ez="${id}"]`).forEach(x => { x.innerHTML = ElliottAnsicht.signalHtml(Z, id, esc); }); summe(); },
      fertig: () => { if ($('#ezInfo') && Z.sort.best && Z.sort.best.id === 'elliott') { zeigen.gleicheSeite = true; zeigen(); zeigen.gleicheSeite = false; } }
    });
  }

  /** Gewinn eines Postens im Zeitraum */
  function postenImZeitraum(lose, zr) {
    const vorher = R.plusTage(zr.von, -1);
    const ertr = R.durchrechnen(Z.daten, zr.bis).ertraege.filter(x => x.datum >= zr.von && x.datum <= zr.bis && x.posten);
    return lose.map(p => {
      if (p.datum > zr.bis) return { ...p, zrGewinn: null, zrProzent: null };   // erst nach dem Zeitraum gekauft
      const div = ertr.filter(x => x.posten === p.id && x.depot === p.depot).reduce((s, x) => s + x.betrag, 0);
      let anfang;
      if (p.datum >= zr.von) anfang = p.kosten;
      else { const k = R.kursAm(Z.daten, p.wp, vorher); anfang = p.stueck * (k ? k.kurs : p.einstand); }
      // endet der Zeitraum vor heute (z. B. „Letztes Jahr“), zählt der Kurs von damals
      const kb = zr.bis < Z.stichtag ? R.kursAm(Z.daten, p.wp, zr.bis) : null;
      const g = (zr.bis < Z.stichtag ? p.stueck * (kb ? kb.kurs : p.einstand) : p.wert) - anfang + div;
      return { ...p, zrGewinn: g, zrProzent: anfang > 0 ? g / anfang : null };
    });
  }

  // Verkaufte Teile eines Kaufs (FIFO je Depot) so aufbereiten wie offene Posten: „Wert“ = Verkaufserlös, Haltedauer bis zum Verkauf
  function verkaufteBewerten(teile, zr) {
    const vorher = R.plusTage(zr.von, -1);
    const ertr = R.durchrechnen(Z.daten, zr.bis).ertraege.filter(x => x.datum >= zr.von && x.datum <= zr.bis && x.posten);
    const vb = new Map(Z.daten.buchungen.filter(b => b.art === 'verkauf' || b.art === 'auslieferung').map(b => [b.id, b]));
    return teile.map(t => {
      // Erlös vor Abzug der Verkaufsgebühren und -steuern; diese stehen anteilig in „Steuern/Gebühren“ (unterm Strich wie netto)
      const b = vb.get(t.verkaufId), anteil = b && b.stueck ? t.stueck / b.stueck : 0;
      const vAbz = ((b && b.gebuehren) || 0) * anteil + ((b && b.steuern) || 0) * anteil;
      const wert = t.erloes + vAbz, abgaben = (t.abgaben || 0) - vAbz, gewinn = wert - t.kosten, gesamt = gewinn + t.dividenden + abgaben;
      const jahre = Math.max((R.epoch(t.verkaufDatum) - R.epoch(t.datum)) / 365.25, 0);
      let zrGewinn = null, zrProzent = null;
      if (t.verkaufDatum >= zr.von && t.datum <= zr.bis) {
        let anfang;
        if (t.datum >= zr.von) anfang = t.kosten;
        else { const k = R.kursAm(Z.daten, t.wp, vorher); anfang = t.stueck * (k ? k.kurs : t.kosten / t.stueck); }
        const div = ertr.filter(x => x.posten === t.id && x.depot === t.depot && x.datum <= t.verkaufDatum).reduce((s, x) => s + x.betrag, 0) * (t.stueckKauf ? t.stueck / t.stueckKauf : 0);
        const kb = t.verkaufDatum > zr.bis ? R.kursAm(Z.daten, t.wp, zr.bis) : null;   // erst nach dem Zeitraum verkauft: Wert am Ende des Zeitraums
        zrGewinn = (t.verkaufDatum > zr.bis ? t.stueck * (kb ? kb.kurs : t.kosten / t.stueck) : t.erloes) - anfang + div; zrProzent = anfang > 0 ? zrGewinn / anfang : null;
      }
      return { ...t, abgaben, wert, gewinn, gesamt, jahre, zrGewinn, zrProzent, verkauft: true,
        prozent: t.kosten ? gewinn / t.kosten : 0, gesamtProzent: t.kosten ? gesamt / t.kosten : 0,
        proJahr: t.kosten > 0 && jahre >= 1 && wert + t.dividenden + abgaben > 0 ? Math.pow((wert + t.dividenden + abgaben) / t.kosten, 1 / jahre) - 1 : null,
        altbestand: t.datum < '2009-01-01', einstand: t.kosten / t.stueck, gebuehren: t.gebuehren || 0, kaufkurs: (t.kosten - (t.gebuehren || 0)) / t.stueck };
    });
  }

  function posten(wpFilter) {
    const zr = zeitraum(), df = depotFilter(), dr = R.durchrechnen(Z.daten, Z.stichtag);
    const modus = ['offen', 'verkauft', 'alle'].includes(localStorage.getItem('depot.postenFilter')) ? localStorage.getItem('depot.postenFilter') : 'offen';
    const imDepot = p => !df || df.includes(p.depot);
    // Auswahl nach Anlagekategorie (Aktien, ETF, …): angeklickte Kategorien werden ausgeblendet
    const tx = Z.daten.klassifizierungen || [], tA = tx[Math.max(0, tx.findIndex(t => /anlage/i.test(t.name)))];
    const kats = tA ? klassenGruppen(tA) : [];
    let ohne = []; try { ohne = JSON.parse(localStorage.getItem('depot.postenOhne') || '[]'); } catch (e) { ohne = []; }
    if (kats.length) { const zugeordnet = new Set(kats.flatMap(k => [...k.wps])); kats.push({ name: 'Ohne Kategorie', rest: true, wps: { has: w => !zugeordnet.has(w) } }); }
    const katVon = w => kats.find(k => k.wps.has(w));
    const sichtbar = p => { const k = katVon(p.wp); return !k || !ohne.includes(k.name); };
    const alleOffen = dr.lose.filter(imDepot), alleWeg = dr.verkauft.filter(imDepot);
    const katZahl = k => (modus !== 'verkauft' ? alleOffen.filter(p => katVon(p.wp) === k).length : 0) + (modus !== 'offen' ? alleWeg.filter(p => katVon(p.wp) === k).length : 0);
    const katKnoepfe = kats.filter(k => katZahl(k) > 0);
    let offen = postenImZeitraum(R.bewerten(Z.daten, alleOffen.filter(sichtbar), Z.stichtag), zr);
    let weg = verkaufteBewerten(alleWeg.filter(sichtbar), zr);
    const wps = [...new Set((modus === 'offen' ? offen : modus === 'verkauft' ? weg : offen.concat(weg)).map(p => p.wp))].sort((a, b) => wpName(a).localeCompare(wpName(b), 'de'));
    if (wpFilter) { offen = offen.filter(p => p.wp === wpFilter); weg = weg.filter(p => p.wp === wpFilter); }
    const lose = modus === 'offen' ? offen : modus === 'verkauft' ? weg : offen.concat(weg);
    const sum = f => lose.reduce((s, p) => s + f(p), 0);
    const fk = (k, t, n, tip) => `<button data-pfilter="${k}" class="${modus === k ? 'aktiv' : ''}" title="${tip}">${t} <span class="leise">${n}</span></button>`;
    inhalt().innerHTML = `<div class="zeile"><h1 style="margin:0">Einzelne Käufe</h1>
      <div class="zeitwahl" style="margin:0"><span class="leise klein zw-titel">Käufe</span>${fk('offen', 'Offen', offen.length, 'Käufe, von denen du heute noch Stücke besitzt')}${fk('verkauft', 'Verkauft', weg.length, 'Käufe, deren Stücke schon verkauft sind – je Verkauf eine Zeile. Verkauft wird je Depot immer der älteste Kauf zuerst (wie beim Finanzamt).')}${fk('alle', 'Alle', offen.length + weg.length, 'Offene und verkaufte Käufe')}</div>
      ${katKnoepfe.length > 1 ? `<div class="zeitwahl mehrfach" style="margin:0"><span class="leise klein zw-titel">Kategorie</span>${katKnoepfe.map(k => `<button data-pkat="${esc(k.name)}" class="${ohne.includes(k.name) ? 'aus' : 'aktiv'}" title="${ohne.includes(k.name) ? 'Ausgeblendet – klicken zum Einblenden' : 'Angezeigt – klicken zum Ausblenden'}">${k.farbe ? `<i class="kat-punkt" style="background:${k.farbe}"></i>` : ''}${esc(k.name)} <span class="leise">${katZahl(k)}</span></button>`).join('')}</div>` : ''}</div>
      ${zeitwahlHtml()}
      <div class="zeile"><select id="wpWahl"><option value="">Alle Wertpapiere</option>${wps.map(w => `<option value="${w}" ${w === wpFilter ? 'selected' : ''}>${esc(wpName(w))}</option>`).join('')}</select>
      <span class="leise klein">${lose.length} ${modus === 'offen' ? 'offene' : modus === 'verkauft' ? 'verkaufte' : ''} Käufe · „Zeitraum“-Spalten zeigen den Gewinn von ${datumDE(zr.von)} bis ${datumDE(zr.bis)} (bei späterem Kauf ab Kaufdatum${modus === 'offen' ? '' : ', bei Verkauf bis zum Verkaufstag'})</span></div>
      ${postenTabelle('posten', lose, !wpFilter, sum, true, modus)}
      <p class="leise klein"><span class="marke-alt">Altbestand</span> Kauf vor 2009 – Kursgewinne sind steuerfrei. „Gesamt“ = Kursgewinn + anteilige Dividenden. „p. a.“ = durchschnittlicher Zuwachs pro Jahr (ab 1 Jahr Haltedauer).</p>`;
    $('#wpWahl').onchange = e => { location.hash = e.target.value ? '#posten/' + e.target.value : '#posten'; };
    document.querySelectorAll('[data-pfilter]').forEach(b => b.onclick = () => { localStorage.setItem('depot.postenFilter', b.dataset.pfilter); posten(wpFilter); });
    document.querySelectorAll('[data-pkat]').forEach(b => b.onclick = () => {
      const n = b.dataset.pkat, neu = ohne.includes(n) ? ohne.filter(x => x !== n) : ohne.concat(n);
      localStorage.setItem('depot.postenOhne', JSON.stringify(neu)); posten(wpFilter); });
    zeitwahlVerbinden(); tabellenVerbinden();
  }
  function postenTabelle(name, lose, mitName, sum, fuellen, modus = 'offen') {
    const kosten = sum(p => p.kosten), wert = sum(p => p.wert), div = sum(p => p.dividenden), abg = sum(p => p.abgaben || 0), zrg = sum(p => p.zrGewinn || 0);
    const mitV = modus !== 'offen';
    const spalten = [
      { t: 'Kaufdatum', tip: 'Tag des Kaufs.\n„Altbestand“ = vor 2009 gekauft: Kursgewinne sind steuerfrei.', w: r => r.datum, a: r => datumDE(r.datum) + (r.altbestand ? '<span class="marke-alt">Altbestand</span>' : '') },
      ...(mitV ? [{ id: 'vdatum', t: 'Verkauft am', tip: 'Tag, an dem diese Stücke verkauft wurden. Leer = du besitzt sie noch.', w: r => r.verkaufDatum || '', a: r => r.verkaufDatum ? datumDE(r.verkaufDatum) : '' }] : []),
      ...(mitName ? [{ t: 'Wertpapier', tip: TIPP.wertpapier, w: r => wpName(r.wp), k: () => 'name' }] : []),
      { t: 'Depot', tip: TIPP.depot, pc: 1, w: r => depotName(r.depot) },
      { t: 'Stück', tip: mitV ? 'Stücke aus diesem Kauf – bei verkauften: wie viele bei diesem Verkauf abgegeben wurden.' : 'Stücke aus diesem Kauf, die du heute noch besitzt.', z: 1, w: r => r.stueck, a: r => stk(r.stueck) },
      { t: 'Kaufkurs', tip: 'Kurs, zu dem du bei diesem Kauf gekauft hast – ohne Gebühren.', z: 1, w: r => r.kaufkurs, a: r => eur(r.kaufkurs) },
      ...(mitV ? [{ id: 'vkurs', t: 'Verkaufskurs', tip: 'Kurs, zu dem diese Stücke verkauft wurden – ohne Gebühren und Steuern. Leer = du besitzt sie noch.', z: 1, aus: 1, w: r => r.verkauft && r.stueck ? r.wert / r.stueck : null, a: r => r.verkauft && r.stueck ? eur(r.wert / r.stueck) : '' }] : []),
      { id: 'kaufgeb', t: 'Kaufgebühren', tip: 'Gebühren dieses Kaufs (anteilig für die noch vorhandenen Stücke). Sie sind im Kaufwert enthalten.', z: 1, pc: 1, aus: 1, w: r => r.gebuehren || 0, a: r => r.gebuehren > 0.005 ? eur(r.gebuehren) : '' },
      { id: 'Kosten', t: 'Kaufwert', tip: mitV ? 'Was du für die Stücke dieser Zeile beim Kauf bezahlt hast, inklusive Kaufgebühren.' : 'Was du für die noch vorhandenen Stücke dieses Kaufs bezahlt hast, inklusive Kaufgebühren.', z: 1, pc: 1, w: r => r.kosten, a: r => eur(r.kosten) },
      { id: 'Wert', t: modus === 'verkauft' ? 'Erlös' : 'Wert', tip: mitV ? 'Offene Käufe: was die Stücke heute wert sind.\nVerkaufte Käufe: Verkaufserlös vor Gebühren und Steuern – die stehen unter „Steuern/Gebühren“.' : 'Was die Stücke dieses Kaufs heute wert sind.', z: 1, w: r => r.wert, a: r => eur(r.wert) },
      { t: 'Gewinn €', tip: TIPP.gewinnEur, z: 1, w: r => r.gewinn, a: r => eur(r.gewinn, true), k: r => farbe(r.gewinn) },
      { t: 'Gewinn %', tip: TIPP.gewinnProz, z: 1, w: r => r.prozent, a: r => proz(r.prozent), k: r => farbe(r.gewinn) },
      { t: 'Dividenden', tip: 'Ausschüttungen (netto), die auf die Stücke dieses Kaufs entfallen sind.', z: 1, pc: 1, w: r => r.dividenden, a: r => r.dividenden ? eur(r.dividenden) : '' },
      { id: 'abgaben', t: 'Steuern/Gebühren', tip: mitV ? 'Was dir von diesem Kauf abgezogen wurde: Gebühren und Steuern beim Verkauf (z. B. Abgeltungsteuer, Soli, Kirchensteuer) und Steuern, die direkt zu diesem Wertpapier gehören (z. B. Vorabpauschale). Erstattungen stehen mit Plus.' : TIPP.abgaben, z: 1, pc: 1, aus: 1, w: r => r.abgaben || 0, a: r => Math.abs(r.abgaben || 0) > 0.005 ? eur(r.abgaben, true) : '', k: r => farbe(r.abgaben || 0) },
      { id: 'gesamtEur', t: 'Gesamt €', tip: mitV ? 'Was unterm Strich bei diesem Kauf herausgekommen ist: Erlös (bzw. heutiger Wert) minus Kaufwert, plus Dividenden, minus Steuern und Gebühren.' : 'Was unterm Strich bei diesem Kauf herausgekommen ist: heutiger Wert minus Kaufwert, plus Dividenden, minus Steuern und Gebühren.', z: 1, w: r => r.gesamt, a: r => eur(r.gesamt, true), k: r => farbe(r.gesamt) },
      { t: 'Gesamt %', tip: TIPP.gesamtProz, z: 1, pc: 1, w: r => r.gesamtProzent, a: r => proz(r.gesamtProzent), k: r => farbe(r.gesamt) },
      { t: 'p. a.', tip: 'Wie viel Prozent dieser Kauf im Durchschnitt pro Jahr gebracht hat – Dividenden eingerechnet.\nErst ab 1 Jahr Haltedauer.', z: 1, w: r => r.proJahr, a: r => proz(r.proJahr), k: r => farbe(r.proJahr || 0) },
      { t: 'Zeitraum €', tip: 'Gewinn dieses Kaufs im gewählten Zeitraum (bei späterem Kauf ab dem Kaufdatum).\nLeer = du hattest diese Stücke im Zeitraum nicht.', z: 1, w: r => r.zrGewinn, a: r => r.zrGewinn == null ? '' : eur(r.zrGewinn, true), k: r => farbe(r.zrGewinn || 0) },
      { t: 'Zeitraum %', tip: 'Gewinn dieses Kaufs im gewählten Zeitraum in Prozent.', z: 1, pc: 1, w: r => r.zrProzent, a: r => proz(r.zrProzent), k: r => farbe(r.zrGewinn || 0) },
      { t: 'Haltedauer', tip: mitV ? 'Wie lange du die Stücke aus diesem Kauf hattest (bis zum Verkauf) bzw. schon hast.' : 'Wie lange du die Stücke aus diesem Kauf schon hast.', z: 1, pc: 1, w: r => r.jahre, a: r => dauer(r.jahre) }
    ];
    const fuss = spalten.map(c => {
      switch (c.id || c.t) {
        case 'Kaufdatum': return 'Summe';
        case 'Kosten': return fussZahl(kosten); case 'Wert': return fussZahl(wert);
        case 'Gewinn €': return fussZahl(wert - kosten); case 'Gewinn %': return { a: proz(kosten ? (wert - kosten) / kosten : null), k: farbe(wert - kosten) };
        case 'Dividenden': return fussZahl(div); case 'abgaben': return abg ? fussZahl(abg) : ''; case 'Zeitraum €': return fussZahl(zrg);
        case 'gesamtEur': return fussZahl(wert - kosten + div + abg);
        case 'Gesamt %': return { a: proz(kosten ? (wert - kosten + div + abg) / kosten : null), k: farbe(wert - kosten + div + abg) };
        case 'Stück': return mitName ? '' : stk(sum(p => p.stueck));
        default: return '';
      }
    });
    return tabelle(name, spalten, lose, { sort: { i: 0, auf: true }, klick: mitName ? (r => '#wp/' + r.wp) : null, fuss, fuellen });
  }

  /** Zeitraum „1 T“ beim einzelnen Wertpapier: Kurs über den Tag. Wird nach dem Laden allein neu gezeichnet, damit Eingaben auf der Seite bleiben */
  function wpTagHtml(id) {
    if (!(heuteAlle() || {})[id]) return '<p class="leise">Für dieses Wertpapier gibt es keinen aktuellen Tageskurs. Wähle oben einen längeren Zeitraum.</p>';
    const tw = tagesWerte([{ wp: id, stueck: 1 }], true);
    if (tw.laedt) return `<p class="leise">${Kurse.eingerichtet() ? 'Tagesverlauf wird geladen …' : 'Der Tagesverlauf braucht den Kursdienst (Einstellungen → Kursdienst).'}</p>`;
    const tag = tw.pp.length ? new Date(tw.pp[tw.pp.length - 1].z) : null;
    return (tag && tag.toDateString() !== new Date().toDateString() ? `<p class="leise klein" style="margin-top:0">Letzter Handelstag: ${tag.toLocaleDateString('de-DE')}</p>` : '') + tagesDiagramm(tw.pp, tw.basis, { kurs: true, hinweis: tw.hinweis });
  }

  function wertpapier(id) {
    const w = Z.wpCache.get(id);
    if (!w) { location.hash = '#bestaende'; return; }
    const zr = zeitraum(), df = depotFilter();
    const alle = R.bewerten(Z.daten, R.durchrechnen(Z.daten, Z.stichtag).lose.filter(p => p.wp === id && (!df || df.includes(p.depot))), Z.stichtag);
    const lose = postenImZeitraum(alle, zr);
    const sum = f => lose.reduce((s, p) => s + f(p), 0);
    const k = R.kursAm(Z.daten, id, Z.stichtag);
    const depotsMit = [...new Set(lose.map(p => p.depot))];
    const buchungen = Z.daten.buchungen.filter(b => b.wp === id).reverse();
    const dOpt = diaOpt('wp');
    const sma200 = dOpt.sma200 ? R.gleitend(Z.daten, id, 200) : null, sma50 = dOpt.sma50 ? R.gleitend(Z.daten, id, 50) : null;
    const kursPunkte = (() => {
      const kk = Z.daten.kurse[id]; if (!kk) return [];
      const v = R.epoch(zr.von), b = R.epoch(zr.bis), r = [], punkt = i => ({ datum: R.datumAus(kk.d[i]), wert: kk.c[i], kosten: 0, s200: sma200 && sma200(i), s50: sma50 && sma50(i) });
      for (let i = 0; i < kk.d.length; i++) if (kk.d[i] >= v && kk.d[i] <= b)
        r.push(punkt(i));
      // nur ein Kurs im Zeitraum (z. B. montags „Lfd. Woche“): mit dem letzten Schlusskurs davor beginnen
      if (r.length === 1) { let i = kk.d.length - 1; while (i >= 0 && kk.d[i] >= v) i--; if (i >= 0) r.unshift(punkt(i)); }
      const schritt = Math.max(1, Math.floor(r.length / 300)); return r.filter((_, i) => i % schritt === 0 || i === r.length - 1);
    })();
    const diaLinien = [];
    if (dOpt.einstand && kursPunkte.length > 1) {
      // Einstandskurs (FIFO) als Treppe: ändert sich bei jedem Kauf/Verkauf
      const einstandAm = t => { const l = R.durchrechnen(Z.daten, t).lose.filter(p => p.wp === id && (!df || df.includes(p.depot))); const s = l.reduce((a, p) => a + p.stueck, 0); return s > 1e-9 ? l.reduce((a, p) => a + p.kosten, 0) / s : null; };
      const tage = [...new Set(Z.daten.buchungen.filter(b => b.wp === id && b.stueck && b.datum >= zr.von && b.datum <= zr.bis && b.art !== 'dividende').map(b => b.datum))];
      const pp = [{ datum: kursPunkte[0].datum, wert: einstandAm(R.plusTage(kursPunkte[0].datum, 0)) }, ...tage.map(t => ({ datum: t, wert: einstandAm(t) }))];
      pp.push({ datum: kursPunkte[kursPunkte.length - 1].datum, wert: pp[pp.length - 1].wert });
      diaLinien.push({ name: 'Einstandskurs (FIFO)', farbe: FARBE.einstand, punkte: pp, stufe: true });
    }
    if (sma200) diaLinien.push({ name: '200-Tage-Linie', farbe: FARBE.sma200, punkte: kursPunkte.map(p => ({ datum: p.datum, wert: p.s200 })) });
    if (sma50) diaLinien.push({ name: '50-Tage-Linie', farbe: FARBE.sma50, punkte: kursPunkte.map(p => ({ datum: p.datum, wert: p.s50 })) });
    const diaMarken = buchungsMarken(Z.daten.buchungen.filter(b => b.wp === id && (!df || !b.depot || df.includes(b.depot))), dOpt, false);
    inhalt().innerHTML = `<p><a href="#bestaende">‹ Wertpapiere</a></p>
      <h1>${esc(w.name)} <button id="wpName" class="klein" title="Namen ändern, z. B. kürzer. Gilt überall in der App und für die Dateinamen abgelegter PDFs." style="vertical-align:middle;font-size:13px">✎ Bearbeiten</button></h1>
      ${w.nameOriginal ? `<p class="leise klein" style="margin-top:-6px">Ursprünglicher Name: ${esc(w.nameOriginal)}</p>` : ''}
      <p class="leise">${[w.isin && 'ISIN ' + w.isin, w.wkn && 'WKN ' + w.wkn, w.ticker && 'Ticker ' + w.ticker, w.waehrung].filter(Boolean).map(esc).join(' · ')}</p>
      ${zeitwahlHtml()}
      <div class="kacheln">
        <div class="kachel"><div class="titel">Kurs</div><div class="wert">${k ? eur(k.kurs) : '–'}</div><div class="unter">${k ? 'vom ' + datumDE(k.datum) : 'kein Kurs vorhanden'}</div></div>
        <div class="kachel"><div class="titel">Bestand</div><div class="wert">${stk(sum(p => p.stueck))} Stk.</div><div class="unter">${lose.length} Käufe · Wert ${eur(sum(p => p.wert))}</div></div>
        <div class="kachel"><div class="titel">Gewinn seit Kauf</div><div class="wert ${farbe(sum(p => p.gewinn))}">${eur(sum(p => p.gewinn), true)}</div><div class="unter">${proz(sum(p => p.kosten) ? sum(p => p.gewinn) / sum(p => p.kosten) : null)} · Dividenden ${eur(sum(p => p.dividenden))}${Math.abs(sum(p => p.abgaben || 0)) > 0.005 ? ' · Steuern/Gebühren ' + eur(sum(p => p.abgaben || 0), true) : ''}</div></div>
        <div class="kachel"><div class="titel">Gewinn im Zeitraum</div><div class="wert ${farbe(sum(p => p.zrGewinn))}">${eur(sum(p => p.zrGewinn), true)}</div><div class="unter">nur heutiger Bestand</div></div>
      </div>
      <h2>Kursverlauf <a href="#elliott/${encodeURIComponent('wp:' + id)}" class="klein el-link" title="Elliott-Wellen-Analyse für dieses Wertpapier öffnen">Elliott-Analyse ›</a></h2>
      ${Z.zeit.art === '1t' ? `<div class="karte diagramm" id="wpTag" data-wp="${esc(id)}">${wpTagHtml(id)}</div>`
        : `<div class="karte diagramm">${kursPunkte.length > 1 ? diagramm(kursPunkte, { kurs: true, art: 'wp', linien: diaLinien, marken: diaMarken }) : '<p class="leise">Für diesen Zeitraum gibt es keine Kurse. Wähle oben einen längeren Zeitraum.</p>'}</div>`}
      <h2>Jeder einzelne Kauf</h2>
      ${lose.length ? postenTabelle('wpPosten', lose, false, sum) : '<p class="leise">Kein Bestand mehr.</p>'}
      ${lose.length ? verkaufVorschauHtml(depotsMit) : ''}
      <h2>Buchungen</h2>
      ${buchungenTabelle('wpBuch', buchungen, false, undefined, true, true)}`;
    if (lose.length) verkaufVorschauVerbinden(id, alle);
    $('#wpName').onclick = () => wpDialog(w, () => zeigen());
    buchungAktionenVerbinden();
    zeitwahlVerbinden(); tabellenVerbinden(); diagrammVerbinden();
  }

  // ---------- Wertpapier anlegen / bearbeiten, mit Klassifizierung (wie in Portfolio Performance) ----------
  const KL_FARBEN = ['#4e79a7', '#59a14f', '#f28e2b', '#e15759', '#76b7b2', '#edc948', '#b07aa1', '#ff9da7', '#9c755f', '#bab0ac'];
  const neueId = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID() : 'id' + Date.now().toString(36) + Math.random().toString(36).slice(2));
  /** Neue Klassifizierung; „Anlagekategorien“ bekommt gleich die üblichen Kategorien */
  function klassifizierungNeu(name) {
    const wurzel = { id: neueId(), eltern: null, name, farbe: '', rang: 0, zuordnungen: [] };
    const t = { id: neueId(), name, klassen: [wurzel] };
    if (/anlage/i.test(name)) ['Aktien', 'ETF', 'Fonds', 'Anleihen', 'Edelmetalle', 'Kryptowährungen']
      .forEach((n, i) => t.klassen.push({ id: neueId(), eltern: wurzel.id, name: n, farbe: KL_FARBEN[i], rang: i, zuordnungen: [] }));
    return t;
  }
  /** Klassen einer Klassifizierung in Baumreihenfolge (ohne die Wurzel) */
  function klassenListe(t) {
    const kn = new Map(t.klassen.map(k => [k.id, k])), wurzel = t.klassen.find(k => !k.eltern || !kn.has(k.eltern)), liste = [];
    const ab = (id, tiefe) => t.klassen.filter(k => k.eltern === id).sort((a, b) => (a.rang || 0) - (b.rang || 0)).forEach(k => { liste.push({ k, tiefe }); ab(k.id, tiefe + 1); });
    if (wurzel) ab(wurzel.id, 0);
    return { wurzel, liste };
  }
  /** Klasse mit dem größten Anteil eines Wertpapiers; geteilt = auf mehrere Klassen verteilt */
  function klasseVon(t, wpId) {
    let klasse = null, g = -1, n = 0;
    t.klassen.forEach(k => (k.zuordnungen || []).forEach(z => { if (z.wp === wpId) { n++; const x = z.gewicht == null ? 1 : z.gewicht; if (x > g) { g = x; klasse = k; } } }));
    return { klasse, geteilt: n > 1 };
  }
  /** Neues Depot (Name abfragen), gespeichert; Ergebnis: das Depot oder null */
  async function depotAnlegen() {
    const n = prompt('Name des neuen Depots (z. B. „Trade Republic“):');
    if (!n || !n.trim()) return null;
    const dep = { id: neueId(), name: n.trim(), notiz: '', inaktiv: false };
    const d = { ...Z.daten, depots: [...Z.daten.depots, dep] };
    try { await Ablage.speichern(Z.profil, d); datenSetzen(d); meldung(`Depot „${dep.name}“ angelegt.`); return dep; }
    catch (e) { fehlerZeigen(e); return null; }
  }
  /** Dialog für ein Wertpapier: w = null → neues Wertpapier. fertig(wp) nach dem Speichern */
  function wpDialog(w, fertig) {
    const alt = document.getElementById('wpFenster'); if (alt) alt.remove();
    const istNeu = !w;
    const kls = JSON.parse(JSON.stringify(Z.daten.klassifizierungen || []));   // Arbeitskopie – erst beim Speichern übernommen
    const vorher = new Map(kls.map(t => [t.id, klasseVon(t, w ? w.id : '')]));
    const wahl = new Map(kls.map(t => [t.id, (vorher.get(t.id).klasse || {}).id || '']));
    const f = document.createElement('dialog'); f.id = 'wpFenster'; f.className = 'fenster';
    f.innerHTML = `<form method="dialog">
      <div class="fkopf"><h2>${istNeu ? 'Neues Wertpapier' : 'Wertpapier bearbeiten'}</h2></div>
      <div class="maske">
        <label for="wName">Name</label><div><input id="wName" name="name" required value="${esc(w ? w.name : '')}" style="width:100%">${w && w.nameOriginal ? `<div class="leise klein">Ursprünglich: ${esc(w.nameOriginal)}</div>` : ''}</div>
        <label for="wIsin">ISIN</label><div class="reihe"><input id="wIsin" name="isin" value="${esc(w ? w.isin : '')}" maxlength="12" style="text-transform:uppercase;width:150px">
          <label for="wWkn" class="leise" style="margin-left:8px">WKN</label><input id="wWkn" name="wkn" value="${esc(w ? w.wkn : '')}" maxlength="6" style="text-transform:uppercase;width:90px"></div>
        <label for="wYahoo">Kürzel für Kurse</label><div><div class="reihe"><input id="wYahoo" name="yahoo" value="${esc(w ? w.yahoo || '' : '')}" placeholder="${esc(w ? Kurse.kandidaten(w)[0] || 'automatisch' : 'automatisch')}" style="width:150px">
          ${Kurse.eingerichtet() ? '<button type="button" id="wSuchen">Suchen</button>' : ''}</div><div id="wTreffer" class="w-treffer"></div>
          <div class="leise klein">Yahoo-Kürzel, z. B. EUNL.DE. Leer = die App sucht selbst über ISIN/Ticker.</div></div>
        <label for="wWae">Währung</label><div><input id="wWae" name="waehrung" value="${esc(w ? w.waehrung || 'EUR' : 'EUR')}" maxlength="3" style="text-transform:uppercase;width:70px"></div>
      </div>
      <h3 class="w-kl-titel">Klassifizierung</h3>
      <div class="maske" id="wKl"></div>
      <p class="fehler minus" hidden></p>
      <div class="zeile knoepfe"><span style="flex:1"></span><button type="button" value="abbruch" data-zu>Abbrechen</button><button value="ok" class="haupt">Speichern</button></div>
    </form>`;
    document.body.appendChild(f);
    const form = f.querySelector('form'), fehler = f.querySelector('.fehler');
    const klZeigen = () => {
      $('#wKl').innerHTML = kls.map(t => { const { liste } = klassenListe(t), v = vorher.get(t.id) || {};
        return `<label>${esc(t.name)}</label><div><select data-tx="${t.id}"><option value="">– keine –</option>${liste.map(({ k, tiefe }) => `<option value="${k.id}" ${wahl.get(t.id) === k.id ? 'selected' : ''}>${'\u00a0\u00a0\u00a0'.repeat(tiefe)}${esc(k.name)}</option>`).join('')}<option value="+neu">＋ Neue Kategorie …</option></select>
          ${v.geteilt ? '<div class="leise klein">Ist auf mehrere Kategorien aufgeteilt. Wählst du eine andere, kommt das Wertpapier ganz dorthin.</div>' : ''}</div>`; }).join('')
        + `<span></span><div><button type="button" id="txNeu">＋ Klassifizierung anlegen …</button>${kls.length ? '' : '<div class="leise klein">Zum Beispiel „Anlagekategorien“ (Aktien, ETF, Edelmetalle …) oder „Regionen“.</div>'}</div>`;
      f.querySelectorAll('[data-tx]').forEach(s => s.onchange = () => {
        const t = kls.find(x => x.id === s.dataset.tx);
        if (s.value !== '+neu') { wahl.set(t.id, s.value); return; }
        const n = prompt(`Name der neuen Kategorie in „${t.name}“:`);
        if (n && n.trim()) {
          const { wurzel, liste } = klassenListe(t);
          const k = { id: neueId(), eltern: wurzel.id, name: n.trim(), farbe: KL_FARBEN[liste.length % KL_FARBEN.length], rang: liste.length, zuordnungen: [] };
          t.klassen.push(k); wahl.set(t.id, k.id);
        }
        klZeigen();
      });
      $('#txNeu').onclick = () => {
        const n = prompt('Name der neuen Klassifizierung:', kls.some(t => /anlage/i.test(t.name)) ? '' : 'Anlagekategorien');
        if (!n || !n.trim()) return;
        const t = klassifizierungNeu(n.trim()); kls.push(t); vorher.set(t.id, { klasse: null }); wahl.set(t.id, ''); klZeigen();
      };
    };
    klZeigen();
    if ($('#wSuchen')) $('#wSuchen').onclick = async () => {
      const q = form.elements.isin.value.trim() || form.elements.name.value.trim(), ziel = $('#wTreffer');
      if (!q) { ziel.textContent = 'Erst ISIN oder Name eingeben.'; return; }
      ziel.textContent = 'Suche …';
      try {
        const t = await Kurse.suchen(q);
        ziel.innerHTML = t.length ? t.slice(0, 8).map((x, i) => `<button type="button" data-tr="${i}" title="${esc(x.boerse)}">${esc(x.kuerzel)} <span class="leise">${esc(x.name)} · ${esc(x.boerse)}</span></button>`).join('') : 'Nichts gefunden.';
        ziel.querySelectorAll('[data-tr]').forEach(b => b.onclick = () => { const x = t[+b.dataset.tr]; form.elements.yahoo.value = x.kuerzel; if (!form.elements.name.value.trim()) form.elements.name.value = x.name; ziel.innerHTML = ''; });
      } catch (e) { ziel.textContent = e.message; }
    };
    f.addEventListener('close', () => setTimeout(() => f.remove(), 0));
    form.onsubmit = async e => {
      if (e.submitter && e.submitter.value !== 'ok') return;
      e.preventDefault();
      const el = n => form.elements[n].value.trim();
      const name = el('name'), isin = el('isin').toUpperCase();
      if (!name) { fehler.textContent = 'Bitte einen Namen eingeben.'; fehler.hidden = false; return; }
      if (isin && !/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(isin)) { fehler.textContent = 'Die ISIN hat 12 Zeichen, z. B. IE00B4L5Y983.'; fehler.hidden = false; return; }
      const doppelt = isin && Z.daten.wertpapiere.find(x => x.isin === isin && (!w || x.id !== w.id));
      if (doppelt) { fehler.textContent = `Diese ISIN gibt es schon: „${doppelt.name}“.`; fehler.hidden = false; return; }
      const wp = w ? { ...w } : { id: neueId(), name, isin: '', wkn: '', ticker: '', waehrung: 'EUR', notiz: '', inaktiv: false, ereignisse: [] };
      if (w && name !== w.name) { if (!w.nameOriginal) wp.nameOriginal = w.name; if (name === wp.nameOriginal) delete wp.nameOriginal; }
      Object.assign(wp, { name, isin, wkn: el('wkn').toUpperCase(), waehrung: (el('waehrung') || 'EUR').toUpperCase() });
      const y = el('yahoo').toUpperCase(); if (y) wp.yahoo = y; else delete wp.yahoo;
      // Klassifizierung: nur geänderte Zuordnungen anfassen (Aufteilungen aus Portfolio Performance bleiben sonst erhalten)
      for (const t of kls) {
        const neuK = wahl.get(t.id) || '', altK = ((vorher.get(t.id) || {}).klasse || {}).id || '';
        if (neuK === altK) continue;
        t.klassen.forEach(k => { k.zuordnungen = (k.zuordnungen || []).filter(z => z.wp !== wp.id); });
        if (neuK) t.klassen.find(k => k.id === neuK).zuordnungen.push({ wp: wp.id, gewicht: 1 });
      }
      const d = { ...Z.daten, klassifizierungen: kls, wertpapiere: w ? Z.daten.wertpapiere.map(x => x === w ? wp : x) : [...Z.daten.wertpapiere, wp] };
      form.querySelector('[value="ok"]').disabled = true;
      try { await Ablage.speichern(Z.profil, d); datenSetzen(d); f.close(); meldung(istNeu ? `„${wp.name}“ angelegt.` : `„${wp.name}“ gespeichert.`); if (fertig) fertig(wp); }
      catch (err) { form.querySelector('[value="ok"]').disabled = false; fehlerZeigen(err); }
    };
    f.showModal();
    if (istNeu) form.elements.name.focus();
  }

  function verkaufVorschauHtml(depots) {
    return `<h2>Verkaufs-Vorschau (FIFO)</h2>
      <div class="karte">
        <p class="leise klein" style="margin-top:0">Beim Verkauf nimmt die Bank immer die ältesten Käufe im jeweiligen Depot zuerst. Hier siehst du, welche Käufe wegfallen und wie viel Gewinn entsteht.</p>
        <div class="vorschau-eingabe">
          ${depots.length > 1 ? `<select id="vDepot">${depots.map(d => `<option value="${d}">${esc(depotName(d))}</option>`).join('')}</select>` : `<input type="hidden" id="vDepot" value="${depots[0]}">`}
          <label>Stück <input type="number" id="vStueck" min="0" step="any" inputmode="decimal"></label>
          <label>Kurs <input type="number" id="vKurs" min="0" step="any" inputmode="decimal"></label>
          <button id="vAlle">Alles</button>
        </div>
        <div id="vErgebnis"></div>
      </div>`;
  }
  function verkaufVorschauVerbinden(id, lose) {
    const k = R.kursAm(Z.daten, id, Z.stichtag);
    $('#vKurs').value = k ? k.kurs.toFixed(2) : '';
    const rechnen = () => {
      const depot = $('#vDepot').value, kurs = parseFloat($('#vKurs').value) || 0;
      const l = lose.filter(p => p.depot === depot).sort((a, b) => a.datum.localeCompare(b.datum));
      let rest = parseFloat($('#vStueck').value) || 0;
      if (rest <= 0) { $('#vErgebnis').innerHTML = `<p class="leise">Im Depot ${esc(depotName(depot))}: ${stk(l.reduce((s, p) => s + p.stueck, 0))} Stück. Stückzahl eingeben.</p>`; return; }
      const teile = [];
      for (const p of l) {
        if (rest <= 1e-9) break;
        const n = Math.min(p.stueck, rest); rest -= n;
        const kosten = p.kosten * n / p.stueck, erloes = n * kurs;
        teile.push({ p, n, kosten, erloes, gewinn: erloes - kosten });
      }
      const s = f => teile.reduce((a, t) => a + f(t), 0);
      const steuerpfl = teile.filter(t => !t.p.altbestand).reduce((a, t) => a + t.gewinn, 0);
      $('#vErgebnis').innerHTML = `${rest > 1e-9 ? `<p class="warnung">Im Depot sind nur ${stk(l.reduce((a, p) => a + p.stueck, 0))} Stück.</p>` : ''}
        <div class="tabelle-rahmen vorschau"><table><thead><tr><th>Kauf vom</th><th class="z">Stück raus</th><th class="z">Kaufkurs</th><th class="z">Kosten</th><th class="z">Erlös</th><th class="z">Gewinn</th><th class="z">Gewinn %</th></tr></thead><tbody>
        ${teile.map(t => `<tr><td>${datumDE(t.p.datum)}${t.p.altbestand ? '<span class="marke-alt">steuerfrei</span>' : ''}</td><td class="z">${stk(t.n)}${t.n < t.p.stueck - 1e-9 ? ' <span class="leise">von ' + stk(t.p.stueck) + '</span>' : ''}</td><td class="z">${eur(t.p.einstand)}</td><td class="z">${eur(t.kosten)}</td><td class="z">${eur(t.erloes)}</td><td class="z ${farbe(t.gewinn)}">${eur(t.gewinn, true)}</td><td class="z ${farbe(t.gewinn)}">${proz(t.gewinn / t.kosten)}</td></tr>`).join('')}
        </tbody><tfoot><tr><td>Summe</td><td class="z">${stk(s(t => t.n))}</td><td></td><td class="z">${eur(s(t => t.kosten))}</td><td class="z">${eur(s(t => t.erloes))}</td><td class="z ${farbe(s(t => t.gewinn))}">${eur(s(t => t.gewinn), true)}</td><td class="z">${proz(s(t => t.gewinn) / s(t => t.kosten))}</td></tr></tfoot></table></div>
        <p class="klein">Steuerpflichtiger Gewinn (ohne Altbestand): <b class="${farbe(steuerpfl)}">${eur(steuerpfl, true)}</b>
        <span class="leise">– vor Teilfreistellung (Aktien-ETF 30 %), Sparerpauschbetrag und Verlustverrechnung. Gebühren beim Verkauf sind nicht eingerechnet.</span></p>`;
    };
    ['#vDepot', '#vStueck', '#vKurs'].forEach(s => { const e = $(s); if (e) e.oninput = e.onchange = rechnen; });
    $('#vAlle').onclick = () => { const d = $('#vDepot').value; $('#vStueck').value = +lose.filter(p => p.depot === d).reduce((a, p) => a + p.stueck, 0).toFixed(6); rechnen(); };
    rechnen();
  }

  const ARTNAME = { kauf: 'Kauf', verkauf: 'Verkauf', umbuchung: 'Depotwechsel', kontoumbuchung: 'Umbuchung',
    einlage: 'Einlage', entnahme: 'Entnahme', dividende: 'Dividende', zinsen: 'Zinsen', zinsbelastung: 'Zinsbelastung', steuer: 'Steuer', steuererstattung: 'Steuererstattung', gebuehr: 'Gebühr', gebuehrenerstattung: 'Gebührenerstattung' };
  /** Ergebnis je Verkauf (FIFO): welche Käufe weggingen, was sie gekostet und gebracht haben – Schlüssel = Buchungs-ID des Verkaufs */
  function verkaufsErgebnisse() {
    const m = new Map(), heute = R.epoch(new Date().toISOString().slice(0, 10));
    for (const t of R.durchrechnen(Z.daten, '9999-12-31').verkauft) {
      if (!m.has(t.verkaufId)) m.set(t.verkaufId, { stueck: 0, kosten: 0, erloes: 0, dividenden: 0, abgaben: 0, tage: 0, erster: t.datum });
      const e = m.get(t.verkaufId);
      e.stueck += t.stueck; e.kosten += t.kosten; e.erloes += t.erloes; e.dividenden += t.dividenden || 0; e.abgaben += t.abgaben || 0;
      e.tage += t.stueck * (R.epoch(t.verkaufDatum) - R.epoch(t.datum)); if (t.datum < e.erster) e.erster = t.datum;
    }
    for (const e of m.values()) { e.kursgewinn = e.erloes - e.kosten; e.gesamt = e.kursgewinn + e.dividenden + e.abgaben; e.jahre = e.stueck ? e.tage / e.stueck / 365.25 : 0; }
    return m;
  }
  /**
   * Zu welchem Depot gehört eine Buchung? Dividenden aus Portfolio Performance haben nur ein Konto, kein Depot.
   * Dann der Reihe nach: Dateiname der Bank-PDF, Stückzahl passt genau zu einem Depot, nur ein Depot hatte das Wertpapier.
   * Ergebnis: Funktion b => Depot-ID oder '' (nicht eindeutig).
   */
  function depotFinder() {
    const jeWp = new Map();
    for (const x of Z.daten.buchungen) if (x.wp && x.stueck && x.depot && x.art !== 'dividende') { if (!jeWp.has(x.wp)) jeWp.set(x.wp, []); jeWp.get(x.wp).push(x); }
    const einzig = re => { const l = Z.daten.depots.filter(d => re.test(d.name)); return l.length === 1 ? l[0].id : ''; };
    const consors = einzig(/consors/i), tr = einzig(/trade\s*republic/i);
    const bestand = (wp, bis) => { const m = new Map(), plus = (d, n) => m.set(d, (m.get(d) || 0) + n);
      for (const x of jeWp.get(wp) || []) { if (x.datum > bis) continue;
        if (x.art === 'kauf' || x.art === 'einlieferung') plus(x.depot, x.stueck);
        else if (x.art === 'verkauf' || x.art === 'auslieferung') plus(x.depot, -x.stueck);
        else if (x.art === 'umbuchung' && x.gegendepot) { plus(x.depot, -x.stueck); plus(x.gegendepot, x.stueck); } }
      return [...m].filter(([, n]) => n > 1e-6); };
    return b => {
      if (b.depot) return b.depot;
      if (!b.wp || b.art !== 'dividende') return '';
      const q = b.quelle || '';
      if (consors && /(DIVIDENDEN|ERTRAGS)GUTSCHRIFT_\d+_wkn/i.test(q)) return consors;
      if (tr && /(^|\s)pb\d{12,}\.pdf$/i.test(q)) return tr;
      const l = bestand(b.wp, b.datum);
      if (b.stueck) { const g = l.filter(([, n]) => Math.abs(n - b.stueck) < 1e-4); if (g.length === 1) return g[0][0]; if (l.length > 1) return ''; }
      return l.length === 1 ? l[0][0] : '';
    };
  }
  function buchungenTabelle(name, liste, mitWp, fuellen, loeschbar, mitErgebnis) {
    const depotVon = depotFinder();
    const vk = mitErgebnis ? verkaufsErgebnisse() : null, e = r => vk && vk.get(r.id);
    const gz = (f, prozent) => r => { const x = e(r); if (!x) return ''; const v = f(x); return v == null ? '' : prozent ? proz(v) : eur(v, true); };
    const ergebnis = vk ? [
      { id: 'vkKaufwert', t: 'Kaufwert', tip: 'Was du für die verkauften Stücke damals bezahlt hast – inklusive Kaufgebühren.\nDie Bank verkauft immer die ältesten Stücke im Depot zuerst (FIFO).', z: 1, aus: 1, w: r => (e(r) || {}).kosten, a: r => e(r) ? eur(e(r).kosten) : '' },
      { id: 'vkKaufkurs', t: 'Kaufkurs Ø', tip: 'Zu welchem Kurs du die verkauften Stücke im Durchschnitt gekauft hattest – inklusive Kaufgebühren.', z: 1, aus: 1, w: r => e(r) && e(r).stueck ? e(r).kosten / e(r).stueck : null, a: r => e(r) && e(r).stueck ? eur(e(r).kosten / e(r).stueck) : '' },
      { id: 'vkKaufdatum', t: 'Gekauft ab', tip: 'Datum des ältesten Kaufs, aus dem die verkauften Stücke stammen.', aus: 1, w: r => (e(r) || {}).erster || '', a: r => e(r) ? datumDE(e(r).erster) : '' },
      { id: 'vkHalte', t: 'Haltedauer', tip: 'Wie lange du die verkauften Stücke im Durchschnitt besessen hast.', z: 1, aus: 1, w: r => (e(r) || {}).jahre, a: r => e(r) ? dauer(e(r).jahre) : '' },
      { id: 'vkGewinn', t: 'Gewinn €', tip: 'Was der Verkauf gebracht hat: Erlös nach Gebühren und Steuern minus Kaufwert.\nPlus = mit Gewinn verkauft, Minus = mit Verlust.', z: 1, w: r => (e(r) || {}).kursgewinn, a: gz(x => x.kursgewinn), k: r => e(r) ? farbe(e(r).kursgewinn) : '' },
      { id: 'vkGewinnProz', t: 'Gewinn %', tip: 'Gewinn des Verkaufs in Prozent vom Kaufwert.', z: 1, w: r => e(r) && e(r).kosten ? e(r).kursgewinn / e(r).kosten : null, a: gz(x => x.kosten ? x.kursgewinn / x.kosten : null, true), k: r => e(r) ? farbe(e(r).kursgewinn) : '' },
      { id: 'vkDiv', t: 'Dividenden', tip: 'Dividenden, die die verkauften Stücke während der Haltezeit gebracht haben (netto).', z: 1, aus: 1, w: r => (e(r) || {}).dividenden, a: r => e(r) && e(r).dividenden ? eur(e(r).dividenden) : '' },
      { id: 'vkGesamt', t: 'Gesamt €', tip: 'Was dir die verkauften Stücke unterm Strich gebracht haben: Gewinn aus dem Verkauf plus Dividenden, abzüglich sonstiger Steuern und Gebühren (z. B. Vorabpauschale).', z: 1, w: r => (e(r) || {}).gesamt, a: gz(x => x.gesamt), k: r => e(r) ? farbe(e(r).gesamt) : '' },
      { id: 'vkGesamtProz', t: 'Gesamt %', tip: 'Gesamtergebnis der verkauften Stücke in Prozent vom Kaufwert.', z: 1, aus: 1, w: r => e(r) && e(r).kosten ? e(r).gesamt / e(r).kosten : null, a: gz(x => x.kosten ? x.gesamt / x.kosten : null, true), k: r => e(r) ? farbe(e(r).gesamt) : '' }
    ] : [];
    return tabelle(name, [
      { t: 'Datum', tip: 'Tag der Buchung.', w: r => r.datum + r.zeit, a: r => datumDE(r.datum) },
      { t: 'Art', tip: 'Was gebucht wurde: Kauf, Verkauf, Dividende, Steuer …', w: r => ARTNAME[r.art] || r.art },
      ...(mitWp ? [{ t: 'Wertpapier', tip: 'Zu welchem Wertpapier die Buchung gehört.', w: r => r.wp ? wpName(r.wp) : '', k: () => 'name' }] : []),
      { t: 'Stück', tip: 'Gekaufte bzw. verkaufte Stücke – bei Dividenden die Stücke, für die gezahlt wurde.', z: 1, w: r => r.stueck || 0, a: r => r.stueck ? stk(r.stueck) : '' },
      { t: 'Betrag', tip: 'Bei Kauf: was dir insgesamt abgebucht wurde, inklusive Gebühren.\nBei Verkauf und Dividende: was dir gutgeschrieben wurde, nach Gebühren und Steuern.', z: 1, w: r => r.betrag, a: r => eur(r.betrag) },
      { t: 'Gebühren', tip: 'Gebühren der Bank für diese Buchung (sind im Betrag schon enthalten).', z: 1, pc: 1, w: r => r.gebuehren, a: r => r.gebuehren ? eur(r.gebuehren) : '' },
      { t: 'Steuern', tip: 'Einbehaltene Steuern für diese Buchung (sind im Betrag schon berücksichtigt).', z: 1, pc: 1, w: r => r.steuern, a: r => r.steuern ? eur(r.steuern) : '' },
      ...ergebnis,
      { t: 'Depot / Konto', tip: 'Depot bzw. Konto, in dem gebucht wurde.', w: r => depotVon(r) ? depotName(depotVon(r)) : ((Z.daten.konten.find(k => k.id === r.konto) || {}).name || '') },
      { t: 'Notiz', tip: 'Eigene Notiz bzw. Herkunft der Buchung (z. B. Auftragsnummer oder PDF-Datei).', pc: 1, w: r => r.notiz || r.quelle || '', k: () => 'name leise' },
      ...(loeschbar ? [{ t: '', id: '_aktion', fest: 1, w: () => '', k: () => 'aktionen', a: r => `<button class="weg" data-bbearb="${esc(r.id)}" title="Buchung bearbeiten" aria-label="Buchung bearbeiten">✎</button><button class="weg rot" data-bweg="${esc(r.id)}" title="Buchung löschen" aria-label="Buchung löschen">✕</button>` }] : [])
    ], liste, { sort: { i: 0, auf: false }, fuellen });
  }

  // ---------- Buchung bearbeiten / löschen ----------
  const buchungText = b => `${datumDE(b.datum)} · ${ARTNAME[b.art] || b.art}${b.wp ? ' · ' + wpName(b.wp) : ''}${b.stueck ? ' · ' + stk(b.stueck) + ' Stk.' : ''} · ${eur(b.betrag)}`;
  async function buchungLoeschen(b) {
    const text = buchungText(b);
    if (!confirm('Diese Buchung löschen?\n\n' + text + '\n\nDas lässt sich nicht rückgängig machen (eine Buchung aus einer Bank-PDF kann aber per PDF-Import neu eingelesen werden).')) return;
    const d = { ...Z.daten, buchungen: Z.daten.buchungen.filter(x => x !== b) };
    try { await Ablage.speichern(Z.profil, d); datenSetzen(d); meldung('Buchung gelöscht: ' + text); zeigen(); }
    catch (err) { fehlerZeigen(err); }
  }
  // Zahl aus Eingabe: „1.234,56“, „1234,56“ oder „1234.56“
  const zahlLesen = s => { s = String(s || '').replace(/\s|€/g, ''); if (!s) return 0; if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); const n = Number(s); return Number.isFinite(n) ? n : NaN; };
  const zahlZeigen = n => n ? String(+n.toFixed(6)).replace('.', ',') : '';
  const geldZeigen = (n, null0) => n || null0 ? (n || 0).toFixed(2).replace('.', ',') : '';
  /** Neue Buchung von Hand */
  function buchungNeu() {
    const deps = Z.daten.depots.filter(d => !d.inaktiv);
    buchungBearbeiten({ id: neueId(), art: 'kauf', datum: new Date().toISOString().slice(0, 10), zeit: '00:00', betrag: 0, gebuehren: 0, steuern: 0, waehrung: 'EUR',
      depot: Z.depot || (deps.length === 1 ? deps[0].id : undefined), quelle: 'von Hand' }, true);
  }
  function buchungBearbeiten(b, istNeu = false) {
    const alt = document.getElementById('bearbFenster'); if (alt) alt.remove();
    const opt = (liste, wert, leer) => (leer ? `<option value="">${leer}</option>` : '') + liste.map(([v, t]) => `<option value="${esc(v)}" ${v === wert ? 'selected' : ''}>${esc(t)}</option>`).join('');
    const wps = Z.daten.wertpapiere.filter(w => !w.inaktiv || w.id === b.wp).map(w => [w.id, w.name + (w.isin ? ' (' + w.isin + ')' : '')]).sort((a, c) => a[1].localeCompare(c[1], 'de'));
    const deps = Z.daten.depots.filter(d => !d.inaktiv || d.id === b.depot).map(d => [d.id, d.name]);
    wps.push(['+wp', '＋ Neues Wertpapier …']); deps.push(['+dep', '＋ Neues Depot …']);
    const arten = Object.entries(ARTNAME).filter(([k]) => b.wp || istNeu ? ['kauf', 'verkauf', 'dividende', 'umbuchung'].includes(k) : true);
    // Aufbau wie in Portfolio Performance: Stück × Kurs = Kurswert, + Gebühren, + Steuern = Belastung (bzw. − … = Gutschrift)
    const mitWp = !!(b.wp || !b.konto);
    const plus = a => a === 'kauf' || a === 'einlieferung';   // Kosten kommen dazu; sonst gehen sie ab
    const vz = plus(b.art) ? 1 : -1;
    const kurswert0 = Math.round(((b.betrag || 0) - vz * ((b.gebuehren || 0) + (b.steuern || 0))) * 100) / 100;
    const f = document.createElement('dialog'); f.id = 'bearbFenster'; f.className = 'fenster';
    f.innerHTML = `<form method="dialog">
      <div class="fkopf"><h2 id="bTitel">${esc(ARTNAME[b.art] || b.art)}</h2><select name="art" title="Art der Buchung">${opt(arten, b.art)}</select></div>
      <div class="maske">
        ${mitWp ? `<label for="bWp">Wertpapier</label><div><select id="bWp" name="wp">${opt(wps, b.wp, '– kein Wertpapier –')}</select></div>` : ''}
        ${b.depot || !b.konto ? `<label for="bDep">Depot</label><div><select id="bDep" name="depot">${opt(deps, b.depot, '– kein Depot –')}</select></div>` : ''}
        <label for="bDat">Datum</label><div class="reihe"><input id="bDat" type="date" name="datum" value="${esc(b.datum)}" required><input type="time" name="zeit" value="${esc((b.zeit || '00:00').slice(0, 5))}" aria-label="Uhrzeit"></div>
        ${mitWp ? `<label for="bStk">Stück</label><div class="reihe rechnung">
            <input id="bStk" name="stueck" inputmode="decimal" class="z" value="${zahlZeigen(b.stueck)}">
            <span>× Kurs</span><input name="kurs" inputmode="decimal" class="z" aria-label="Kurs">
            <span>=</span><input name="kurswert" inputmode="decimal" class="z" aria-label="Kurswert" value="${geldZeigen(kurswert0, true)}"><span>EUR</span></div>
          <span></span><div class="leise klein" id="bKwText">${b.art === 'dividende' ? 'Bruttobetrag' : 'Kurswert'}</div>` : ''}
        <label for="bGeb" id="bGebL">${vz > 0 ? '+' : '−'} Gebühren</label><div class="reihe rechnung"><input id="bGeb" name="gebuehren" inputmode="decimal" class="z" value="${geldZeigen(b.gebuehren, true)}"><span>EUR</span></div>
        <label for="bSt" id="bStL">${vz > 0 ? '+' : '−'} Steuern</label><div class="reihe rechnung"><input id="bSt" name="steuern" inputmode="decimal" class="z" value="${geldZeigen(b.steuern, true)}"><span>EUR</span></div>
        <label for="bBet" id="bBetL" class="summe">= ${vz > 0 ? 'Belastung' : 'Gutschrift'}</label><div class="reihe rechnung"><input id="bBet" name="betrag" inputmode="decimal" class="z summe" value="${geldZeigen(b.betrag, true)}"><span>EUR</span></div>
        <label for="bNotiz">Notiz</label><div><textarea id="bNotiz" name="notiz" rows="3">${esc(b.notiz || '')}</textarea></div>
      </div>
      <p class="fehler minus" hidden></p>
      <div class="zeile knoepfe">${istNeu ? '' : '<button type="button" class="rot" data-x="weg">Löschen</button>'}<span style="flex:1"></span>
        <button type="button" value="abbruch" data-zu>Abbrechen</button><button value="ok" class="haupt">Speichern</button></div>
    </form>`;
    document.body.appendChild(f);
    const form = f.querySelector('form'), fehler = f.querySelector('.fehler'), el = n => form.elements[n];
    // Mitrechnen: Kurs ↔ Kurswert über die Stückzahl, Summe aus Kurswert ± Gebühren/Steuern
    const v = n => el(n) ? zahlLesen(el(n).value) || 0 : 0;
    const setzen = (n, x, stellen = 2) => { if (el(n) && Number.isFinite(x)) el(n).value = stellen === 2 ? geldZeigen(x, true) : zahlZeigen(+x.toFixed(stellen)); };
    const vorz = () => plus(el('art').value) ? 1 : -1;
    const summe = () => setzen('betrag', Math.round((v('kurswert') + vorz() * (v('gebuehren') + v('steuern'))) * 100) / 100);
    const kursAusWert = () => { if (el('kurs')) setzen('kurs', v('stueck') ? v('kurswert') / v('stueck') : 0, 6); };
    kursAusWert();
    if (el('stueck')) {
      el('stueck').oninput = () => { if (v('kurs')) setzen('kurswert', v('stueck') * v('kurs')); summe(); };
      el('kurs').oninput = () => { setzen('kurswert', v('stueck') * v('kurs')); summe(); };
      el('kurswert').oninput = () => { kursAusWert(); summe(); };
    }
    el('gebuehren').oninput = el('steuern').oninput = () => summe();
    // Gesamtbetrag direkt geändert: Kurswert passt sich an (wie Rückrechnung)
    el('betrag').oninput = () => { if (el('kurswert')) { setzen('kurswert', v('betrag') - vorz() * (v('gebuehren') + v('steuern'))); kursAusWert(); } };
    el('art').onchange = () => {
      const p = vorz() > 0, a = el('art').value;
      f.querySelector('#bTitel').textContent = ARTNAME[a] || a;
      f.querySelector('#bGebL').textContent = (p ? '+' : '−') + ' Gebühren';
      f.querySelector('#bStL').textContent = (p ? '+' : '−') + ' Steuern';
      f.querySelector('#bBetL').textContent = '= ' + (p ? 'Belastung' : 'Gutschrift');
      const kt = f.querySelector('#bKwText'); if (kt) kt.textContent = a === 'dividende' ? 'Bruttobetrag' : 'Kurswert';
      summe();
    };
    if (!istNeu) f.querySelector('[data-x="weg"]').onclick = () => { f.close(); buchungLoeschen(b); };
    // „＋ Neues Wertpapier …“ / „＋ Neues Depot …“ direkt aus der Auswahl
    const auswahlNeu = (sel, plus, anlegen) => { if (!sel) return; let vorher = sel.value;
      sel.onchange = async () => {
        if (sel.value !== plus) { vorher = sel.value; return; }
        sel.value = vorher;
        const x = await anlegen(); if (!x) return;
        const o = document.createElement('option'); o.value = x.id; o.textContent = x.name + (x.isin ? ' (' + x.isin + ')' : '');
        sel.insertBefore(o, sel.querySelector(`option[value="${plus}"]`)); sel.value = vorher = x.id;
      }; };
    auswahlNeu(el('wp'), '+wp', () => new Promise(ok => { let fertig = false; wpDialog(null, wp => { fertig = true; ok(wp); });
      const wf = document.getElementById('wpFenster'); if (wf) wf.addEventListener('close', () => setTimeout(() => { if (!fertig) ok(null); }, 0)); }));
    auswahlNeu(el('depot'), '+dep', depotAnlegen);
    f.addEventListener('close', () => setTimeout(() => f.remove(), 0));
    form.onsubmit = async e => {
      if (e.submitter && e.submitter.value !== 'ok') return;
      e.preventDefault();
      const w = Object.fromEntries(new FormData(form));
      const neu = { ...b, datum: w.datum, zeit: w.zeit || '00:00', art: w.art, notiz: w.notiz.trim() };
      const namen = { betrag: plus(w.art) ? 'Belastung' : 'Gutschrift', gebuehren: 'Gebühren', steuern: 'Steuern', stueck: 'Stück' };
      for (const k of ['betrag', 'gebuehren', 'steuern', ...('stueck' in w ? ['stueck'] : [])]) {
        const n = zahlLesen(w[k]);
        if (Number.isNaN(n) || n < 0) { fehler.textContent = 'Ungültige Zahl bei „' + namen[k] + '“.'; fehler.hidden = false; return; }
        neu[k] = k === 'stueck' ? n : Math.round(n * 100) / 100;
      }
      if ('wp' in w) neu.wp = w.wp || undefined;
      if ('depot' in w) neu.depot = w.depot || undefined;
      if (!neu.stueck) delete neu.stueck;
      if (['kauf', 'verkauf', 'einlieferung', 'auslieferung'].includes(neu.art) && (!neu.wp || !neu.stueck || !neu.depot)) {
        fehler.textContent = 'Für ' + ARTNAME[neu.art] + ' braucht es Wertpapier, Stück und Depot.'; fehler.hidden = false; return;
      }
      if (neu.wp && neu.wp.startsWith('+') || neu.depot && neu.depot.startsWith('+')) { fehler.textContent = 'Bitte Wertpapier und Depot auswählen.'; fehler.hidden = false; return; }
      const d = { ...Z.daten, buchungen: istNeu ? [...Z.daten.buchungen, neu] : Z.daten.buchungen.map(x => x === b ? neu : x) };
      d.buchungen.sort((a, c) => (a.datum + a.zeit).localeCompare(c.datum + c.zeit));
      form.querySelector('[value="ok"]').disabled = true;
      try { await Ablage.speichern(Z.profil, d); datenSetzen(d); f.close(); meldung('Buchung gespeichert: ' + buchungText(neu)); zeigen(); }
      catch (err) { form.querySelector('[value="ok"]').disabled = false; fehlerZeigen(err); }
    };
    f.showModal();
  }
  /** Knöpfe ✎/✕ je Zeile und Kontextmenü (Rechtsklick) in der Buchungstabelle */
  function buchungAktionenVerbinden() {
    const finde = id => Z.daten.buchungen.find(x => x.id === id);
    document.querySelectorAll('[data-bweg]').forEach(k => k.onclick = e => { e.stopPropagation(); const b = finde(k.dataset.bweg); if (b) buchungLoeschen(b); });
    document.querySelectorAll('[data-bbearb]').forEach(k => k.onclick = e => { e.stopPropagation(); const b = finde(k.dataset.bbearb); if (b) buchungBearbeiten(b); });
    document.querySelectorAll('tbody tr').forEach(tr => {
      const knopf = tr.querySelector('[data-bbearb]'); if (!knopf) return;
      tr.ondblclick = () => { const b = finde(knopf.dataset.bbearb); if (b) buchungBearbeiten(b); };
      tr.oncontextmenu = e => {
        e.preventDefault();
        const b = finde(knopf.dataset.bbearb); if (!b) return;
        menueZeigen(e.clientX, e.clientY, [['✎ Bearbeiten', () => buchungBearbeiten(b)], ['✕ Löschen', () => buchungLoeschen(b), 'rot']]);
      };
    });
  }
  function menueZeigen(x, y, eintraege) {
    const alt = document.getElementById('kontextMenue'); if (alt) alt.remove();
    const m = document.createElement('div'); m.id = 'kontextMenue'; m.className = 'kontextmenue';
    eintraege.forEach(([t, f, k]) => { const b = document.createElement('button'); b.textContent = t; if (k) b.className = k; b.onclick = () => { zu(); f(); }; m.appendChild(b); });
    document.body.appendChild(m);
    m.style.left = Math.min(x, innerWidth - m.offsetWidth - 8) + 'px'; m.style.top = Math.min(y, innerHeight - m.offsetHeight - 8) + 'px';
    const zu = () => { m.remove(); removeEventListener('mousedown', aussen, true); removeEventListener('keydown', taste, true); removeEventListener('scroll', zu, true); };
    const aussen = e => { if (!m.contains(e.target)) zu(); };
    const taste = e => { if (e.key === 'Escape') zu(); };
    addEventListener('mousedown', aussen, true); addEventListener('keydown', taste, true); addEventListener('scroll', zu, true);
  }
  function buchungen() {
    const zr = zeitraum();
    const art = buchungen.art || '', depotVon = depotFinder();
    const liste = Z.daten.buchungen.filter(b => b.datum >= zr.von && b.datum <= zr.bis && (!art || b.art === art) && (!Z.depot || b.depot === Z.depot || b.gegendepot === Z.depot || (!b.depot && b.wp && [Z.depot, ''].includes(depotVon(b)))));
    const arten = [...new Set(Z.daten.buchungen.map(b => b.art))];
    inhalt().innerHTML = `<h1>Buchungen</h1>${zeitwahlHtml()}
      <div class="zeile"><select id="artWahl"><option value="">Alle Arten</option>${arten.map(a => `<option value="${a}" ${a === art ? 'selected' : ''}>${ARTNAME[a] || a}</option>`).join('')}</select><span class="leise klein">${liste.length} Buchungen</span>
        <button id="buchNeu" style="margin-left:auto" title="Kauf, Verkauf, Dividende … von Hand erfassen">＋ Buchung</button>
        ${downloadsMoeglich() ? `<button id="dlKnopf" title="Öffnet deinen Ordner für Handy-PDFs (z. B. Downloads › Mobile Devices). Ausgewählte Bank-PDFs werden gebucht, umbenannt im OneDrive abgelegt und dort gelöscht. Rechtsklick: anderen Ordner festlegen.">PDFs aus Downloads …</button>` : ''}
        <button id="pdfKnopf" class="haupt">PDF importieren …</button></div>
      ${buchungenTabelle('buch', liste, true, true, true)}`;
    $('#artWahl').onchange = e => { buchungen.art = e.target.value; zeigen(); };
    $('#buchNeu').onclick = () => buchungNeu();
    $('#pdfKnopf').onclick = () => pdfWahl.click();
    const dk = $('#dlKnopf');
    if (dk) { dk.onclick = () => downloadsEinlesen(false).catch(fehlerZeigen); dk.oncontextmenu = e => { e.preventDefault(); downloadsEinlesen(true).catch(fehlerZeigen); }; }
    zeitwahlVerbinden(); tabellenVerbinden(); buchungAktionenVerbinden();
  }

  // ---------- PDF-Import ----------
  const pdfWahl = document.createElement('input');
  pdfWahl.type = 'file'; pdfWahl.accept = 'application/pdf,.pdf'; pdfWahl.multiple = true;
  pdfWahl.onchange = () => { const f = [...pdfWahl.files]; pdfWahl.value = ''; if (f.length) pdfLesen(f); };
  let imp = null;   // { erg: [Ergebnis je Datei], zeilen: [{ r, p, wp, depot, dublette, an }] }
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) { window.testPdfLesen = (...a) => pdfLesen(...a); window.testImport = { imp: () => imp, ablegen: i => belegeAblegen(i), geteilt: () => geteiltEinlesen(), ziel: (r, zs) => belegZiel(r, zs) }; }   // nur Testserver
  const ARTGRUPPE = a => a === 'einlieferung' ? 'kauf' : a === 'auslieferung' ? 'verkauf' : a;
  function wpFinden(p) {
    const l = Z.daten.wertpapiere;
    if (p.isin) { const w = l.find(w => w.isin === p.isin && !w.inaktiv) || l.find(w => w.isin === p.isin); if (w) return w; }
    if (p.wkn) { const w = l.find(w => w.wkn && w.wkn === p.wkn); if (w) return w; }
    if (p.krypto) { const k = p.krypto.toUpperCase(); return l.find(w => (w.ticker || '').toUpperCase().startsWith(k + '-') || (w.yahoo || '').toUpperCase().startsWith(k + '-') || w.name.toUpperCase() === k) || null; }
    return null;
  }
  /**
   * Schon vorhanden? Ergebnis { b, sicher } oder null.
   *  sicher: gleiche Vorgangsnummer, oder gleiches Wertpapier/Art mit gleicher Stückzahl (Datum bis 4 Tage, bei krummer Stückzahl
   *          bis 60 Tage – in Portfolio Performance sind manche Sparplankäufe mit anderem Datum gebucht), Dividende mit gleichem Betrag.
   *  unsicher („evtl.“): gleiches Wertpapier/Art in der Nähe, aber andere Stückzahl bzw. anderer Betrag – wird nicht angehakt.
   *  Buchungen, die zu einem anderen Depot gehören, zählen nicht (auch nicht am selben Tag).
   */
  function dublette(p, wp, depot, schon) {
    const alle = Z.daten.buchungen.concat(schon);
    const tage = b => Math.abs(Date.parse(b.datum) - Date.parse(p.datum)) / 864e5;
    const passt = b => wp && b.wp === wp.id && ARTGRUPPE(b.art) === ARTGRUPPE(p.art) && (!depot || !b.depot || b.depot === depot);
    let b = p.referenz && p.referenz.length >= 6 && alle.find(b => ((b.notiz || '') + ' ' + (b.quelle || '')).includes(p.referenz));
    if (b) return { b, sicher: true };
    if (p.art === 'dividende') {
      // Dasselbe Wertpapier kann in zwei Depots liegen: Dividende eines anderen Depots ist keine Dublette
      const depotVon = depotFinder();
      const nah = alle.filter(b => { if (!passt(b) || tage(b) > 10) return false; const d = depotVon(b); return !depot || !d || d === depot; });
      b = nah.find(b => Math.abs(b.betrag - p.betrag) < 0.05);
      if (b) return { b, sicher: true };
      // Depot nicht bekannt, aber andere Stückzahl und anderer Betrag: gehört zu einem anderen Depot, also neu
      b = nah.find(b => depotVon(b) || !b.stueck || !p.stueck || Math.abs(b.stueck - p.stueck) < 1e-4);
      return b ? { b, sicher: false } : null;
    }
    const gleicheStueck = b => Math.abs((b.stueck || 0) - p.stueck) <= 1e-5 * Math.max(1, p.stueck);
    const krumm = Math.abs(p.stueck - Math.round(p.stueck)) > 1e-6;
    b = alle.find(b => passt(b) && gleicheStueck(b) && (tage(b) <= 4 || (tage(b) <= 60 && (krumm || Math.abs(b.betrag - p.betrag) <= 0.05 * p.betrag))));
    if (b) return { b, sicher: true };
    b = alle.find(b => passt(b) && tage(b) <= 4);
    return b ? { b, sicher: false } : null;
  }
  /**
   * PDFs lesen und zur Prüfung zeigen. opt.downloads: Ordner-Griff (PC) – erledigte PDFs werden dort gelöscht.
   * opt.geteilt: kam über „Teilen“ (Handy).
   */
  async function pdfLesen(dateien, opt = {}) {
    const status = n => { inhalt().innerHTML = `<p class="laden">PDFs werden gelesen … ${n} von ${dateien.length}</p>`; };
    status(0);
    const erg = [];
    for (const f of dateien) { const r = await PdfImport.lesen(f); r.f = f; erg.push(r); status(erg.length); }
    const zeilen = [], schon = [];
    for (const r of erg) for (const p of r.posten) {
      const wp = wpFinden(p);
      const dep = Z.daten.depots.filter(d => r.depotMuster && r.depotMuster.test(d.name));
      const depot = (dep.find(d => !d.inaktiv) || dep[0] || {}).id || '';
      const d = dublette(p, wp, depot, schon);
      const vollst = (p.betrag > 0 || (p.art === 'verkauf' && p.betrag === 0 && p.gebuehren > 0)) &&(p.art === 'dividende' || p.stueck > 0) && (p.isin || p.wkn || p.krypto);
      zeilen.push({ r, p, wp, depot, dublette: d, an: !d && !!vollst, vollst: !!vollst });
      schon.push({ wp: wp && wp.id, art: p.art, datum: p.datum, stueck: p.stueck, betrag: p.betrag, depot, notiz: p.referenz || '', quelle: r.datei });
    }
    zeilen.sort((a, b) => (b.p.datum + b.p.zeit).localeCompare(a.p.datum + a.p.zeit));
    imp = { erg, zeilen, downloads: opt.downloads || null, ablegen: belegeMoeglich() };
    if (location.hash === '#import') zeigen(); else location.hash = '#import';
  }

  // ---------- Belege: Bank-PDFs umbenennen und im OneDrive ablegen ----------
  const belegeMoeglich = () => !!(Z.profil && Z.profil.quelle === 'onedrive');
  const dateiSicher = s => String(s || '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  /** „2026-12-18 - Kauf - TESLA.pdf“ in „<Bestand>/Belege/<Depot>/Orderabrechnungen“ bzw. „…/Erträge“ */
  function belegZiel(r, zs) {
    const z = zs[0], p = z.p;
    const dep = z.depot.startsWith('neu:') ? z.depot.slice(4) : (Z.daten.depots.find(d => d.id === z.depot) || {}).name || r.bank || 'Depot';
    const name = (z.wp ? z.wp.name : p.name) || p.isin || p.krypto || '';
    const weitere = zs.length > 1 ? ` (+${zs.length - 1})` : '';
    const art = (ARTNAME[p.art] || p.art).replace(/^./, c => c.toUpperCase());
    const ordner = p.art === 'dividende' ? 'Erträge' : 'Orderabrechnungen';
    return { pfad: `${Z.profil.ordner}/Belege/${dateiSicher(dep)}/${ordner}`, datei: `${dateiSicher(`${p.datum} - ${art} - ${name}${weitere}`)}.pdf`, anzeige: `Belege\\${dateiSicher(dep)}\\${ordner}` };
  }
  /** Erledigte PDFs (jede Buchung übernommen oder sicher schon vorhanden) ablegen und ggf. aus Downloads löschen */
  async function belegeAblegen(i) {
    const erledigt = i.erg.filter(r => { const zs = i.zeilen.filter(z => z.r === r); return zs.length && zs.every(z => z.an || (z.dublette && z.dublette.sicher)); });
    let abgelegt = 0, geloescht = 0; const fehler = [];
    for (const r of erledigt) {
      try {
        const ziel = belegZiel(r, i.zeilen.filter(z => z.r === r));
        await OneDrive.ablegen(`${ziel.pfad}/${ziel.datei}`, new Uint8Array(await r.f.arrayBuffer()));
        abgelegt++;
        if (i.downloads && r.f.dlWeg) {
          let d = i.downloads; for (const teil of r.f.dlWeg.slice(0, -1)) d = await d.getDirectoryHandle(teil);
          await d.removeEntry(r.f.dlWeg[r.f.dlWeg.length - 1]); geloescht++;
        }
      } catch (e) { fehler.push(r.datei + ': ' + (e.message || e)); }
    }
    return { abgelegt, geloescht, fehler, offen: i.erg.filter(r => r.posten.length).length - erledigt.length };
  }

  // ---------- Handy: über „Teilen“ an die App geschickte PDFs ----------
  const teilenStand = { sw: 'serviceWorker' in navigator ? 'wird angemeldet …' : 'vom Browser nicht unterstützt', install: null };
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').then(() => { teilenStand.sw = 'aktiv'; }, e => { teilenStand.sw = 'Fehler: ' + (e.message || e); });
  else if ('serviceWorker' in navigator) teilenStand.sw = 'nur online (https)';
  // Chrome/Edge melden, wenn die Seite als App installiert werden kann
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); teilenStand.install = e; if (location.hash === '#einstellungen') zeigen(); });
  window.addEventListener('appinstalled', () => { teilenStand.install = null; meldung('Depot ist als App installiert. Teilen-Eintrag erscheint ggf. nach einer Minute.'); });
  function teilenHtml() {
    const app = matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: minimal-ui)').matches;
    return `<h2>Am Handy teilen</h2><div class="karte"><p class="leise klein" style="margin-top:0">Damit „Depot“ beim Teilen einer PDF erscheint, muss die App installiert sein und der Hintergrund-Helfer laufen.</p>
      <table class="eng"><tbody>
        <tr><td>Hintergrund-Helfer</td><td class="${teilenStand.sw === 'aktiv' ? 'plus' : teilenStand.sw.startsWith('Fehler') ? 'minus' : 'leise'}">${esc(teilenStand.sw)}</td></tr>
        <tr><td>Geöffnet als</td><td>${app ? '<span class="plus">installierte App</span>' : 'Browser-Seite'}</td></tr>
        <tr><td>Browser</td><td class="leise klein">${esc((navigator.userAgent.match(/(EdgA|EdgiOS|Edg|SamsungBrowser|Firefox|CriOS|Chrome)\/[\d.]+/) || ['?'])[0])}</td></tr>
      </tbody></table>
      ${teilenStand.install ? '<p style="margin-bottom:0"><button id="appInstall" class="haupt">App installieren</button></p>' : app ? '' : '<p class="leise klein" style="margin-bottom:0">Der Browser bietet gerade keine Installation an (oder die App ist schon installiert).</p>'}</div>`;
  }
  /** Nach dem Laden: liegen geteilte PDFs im Cache? Dann einlesen (true) */
  async function geteiltEinlesen() {
    if (!new URLSearchParams(location.search).has('geteilt') || !('caches' in window)) return false;
    history.replaceState(null, '', location.pathname + '#import');
    const c = await caches.open('geteilt'), dateien = [];
    for (const req of await c.keys()) { const r = await c.match(req); const b = await r.blob(); dateien.push(new File([b], decodeURIComponent(req.url.split('/').pop()), { type: b.type || 'application/pdf' })); }
    await caches.delete('geteilt');
    if (!dateien.length) { location.hash = '#buchungen'; return false; }
    await pdfLesen(dateien, { geteilt: true });
    return true;
  }

  // ---------- PC: PDFs aus dem Download-Ordner ----------
  const griffDb = () => new Promise((ok, nein) => { const q = indexedDB.open('depot-griffe', 1); q.onupgradeneeded = () => q.result.createObjectStore('g'); q.onsuccess = () => ok(q.result); q.onerror = () => nein(q.error); });
  const griff = async (k, v) => { const db = await griffDb(); return new Promise((ok, nein) => { const t = db.transaction('g', v === undefined ? 'readonly' : 'readwrite'), s = t.objectStore('g');
    const q = v === undefined ? s.get(k) : v === null ? s.delete(k) : s.put(v, k); q.onsuccess = () => ok(q.result); q.onerror = () => nein(q.error); }); };
  const downloadsMoeglich = () => 'showDirectoryPicker' in window && !matchMedia('(pointer: coarse)').matches;
  async function downloadsEinlesen(neuWaehlen) {
    let dir = neuWaehlen ? null : await griff('downloads').catch(() => null);
    if (dir && (await dir.queryPermission({ mode: 'readwrite' })) !== 'granted' && (await dir.requestPermission({ mode: 'readwrite' })) !== 'granted') dir = null;
    if (!dir) {
      if (!confirm('Einmalig: Bitte im nächsten Fenster den Ordner auswählen, in dem die PDFs vom Handy landen (z. B. Downloads › Mobile Devices) – einmal anklicken, dann „Ordner auswählen“ – und den Zugriff erlauben.\n\nDanach öffnet dieser Knopf immer direkt diesen Ordner und du wählst die PDFs aus. Eingelesene PDFs löscht die App dort, nachdem sie gebucht und im OneDrive abgelegt sind.')) return;
      try { dir = await window.showDirectoryPicker({ id: 'depot-downloads', mode: 'readwrite', startIn: 'downloads' }); } catch (e) { return; }
      await griff('downloads', dir);
    }
    // Dateiauswahl startet im gemerkten Ordner; du wählst die PDFs selbst aus
    let griffe;
    try { griffe = await window.showOpenFilePicker({ id: 'depot-pdf', startIn: dir, multiple: true, types: [{ description: 'Bank-PDFs', accept: { 'application/pdf': ['.pdf'] } }] }); }
    catch (e) { return; }   // abgebrochen
    const dateien = [];
    for (const h of griffe) {
      const f = await h.getFile();
      // löschen geht nur für Dateien im gemerkten Ordner (auch in Unterordnern)
      const weg = await dir.resolve(h).catch(() => null);
      if (weg && weg.length) f.dlWeg = weg;
      dateien.push(f);
    }
    if (!dateien.length) return;
    await pdfLesen(dateien, { downloads: dir });
  }
  function importAnsicht() {
    if (!imp) { location.hash = '#buchungen'; return; }
    const { erg, zeilen } = imp;
    // aus Downloads: fremde PDFs (keine Bank) nur zählen, nicht einzeln auflisten
    const fremd = imp.downloads ? erg.filter(r => !r.bank && !r.posten.length) : [];
    const ohne = erg.filter(r => !r.posten.length && !fremd.includes(r));
    const banken = [...new Set(erg.filter(r => r.bank).map(r => r.bank))];
    const depotWahl = (z, i) => `<select data-idep="${i}"><option value="">– Depot wählen –</option>${Z.daten.depots.filter(d => !d.inaktiv || d.id === z.depot).map(d => `<option value="${d.id}" ${d.id === z.depot ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}
      ${z.r.bank ? `<option value="neu:${esc(z.r.bank)}" ${z.depot === 'neu:' + z.r.bank ? 'selected' : ''}>Neues Depot „${esc(z.r.bank)}“</option>` : ''}</select>`;
    const vorh = x => `${x.datum ? datumDE(x.datum) : ''}${x.stueck ? ', ' + stk(x.stueck) + ' Stk.' : ''}${x.betrag ? ', ' + eur(x.betrag) : ''}`;
    const status = z => z.dublette ? (z.dublette.sicher ? `<span class="leise">schon vorhanden (${vorh(z.dublette.b)})</span>` : `<span style="color:var(--gold)" title="Ähnliche Buchung gefunden – bitte selbst prüfen">evtl. schon vorhanden (${vorh(z.dublette.b)})</span>`)
      : !z.vollst ? '<span class="minus">unvollständig</span>' : '<span class="plus">neu</span>';
    inhalt().innerHTML = `<h1>PDF-Import</h1>
      <p class="leise">${erg.length} Datei${erg.length === 1 ? '' : 'en'} gelesen${banken.length ? ' (' + banken.map(esc).join(', ') + ')' : ''} · ${zeilen.length} Buchungen erkannt · ${zeilen.filter(z => z.dublette && z.dublette.sicher).length} davon schon vorhanden${zeilen.some(z => z.dublette && !z.dublette.sicher) ? ', ' + zeilen.filter(z => z.dublette && !z.dublette.sicher).length + ' evtl. vorhanden (bitte prüfen)' : ''}.
        Angehakte Buchungen kommen in den Bestand „${esc(Z.profil.name)}“.${fremd.length ? ` ${fremd.length} andere PDFs im Ordner (keine Bankabrechnung) bleiben unberührt.` : ''}</p>
      ${belegeMoeglich() && zeilen.length ? `<label class="klein" style="display:block;margin:4px 0 10px" title="Jede PDF, deren Buchungen übernommen oder schon vorhanden sind, wird umbenannt (z. B. „2026-12-18 - Kauf - TESLA.pdf“) und im OneDrive unter Apps\\Depot\\${esc(Z.profil.ordner)}\\Belege\\<Depot>\\Orderabrechnungen bzw. \\Erträge gespeichert.">
        <input type="checkbox" id="impAblegen" ${imp.ablegen ? 'checked' : ''}> PDFs umbenennen und im OneDrive ablegen (Apps\\Depot\\…\\Belege)${imp.downloads ? ' und danach aus dem Download-Ordner löschen' : ''}</label>` : ''}
      ${ohne.length ? `<div class="warnung"><b>Nicht übernommen:</b><br>${ohne.map(r => esc(r.datei) + ' – ' + esc(r.fehler)).join('<br>')}</div>` : ''}
      ${zeilen.length ? `<div class="imp-knoepfe">
        <span class="imp-los"><button id="impLos" class="haupt"></button><button id="impWeg">Abbrechen</button></span>
        ${zeilen.some(z => z.vollst && !(z.dublette && z.dublette.sicher)) ? '<span class="imp-wahl"><button id="impAlle">Alle neuen anhaken</button><button id="impKeine">Keine</button></span>' : ''}</div>
      <div class="tabelle-rahmen fuellen"><table><thead><tr><th></th><th>Datum</th><th>Art</th><th>Wertpapier</th><th class="z">Stück</th><th class="z">Betrag</th><th class="z nurpc">Gebühren</th><th class="z nurpc">Steuern</th><th>Depot</th><th>Status</th><th class="nurpc">Datei</th></tr></thead><tbody>
      ${zeilen.map((z, i) => `<tr><td><input type="checkbox" data-ian="${i}" ${z.an ? 'checked' : ''} ${z.vollst && !(z.dublette && z.dublette.sicher) ? '' : 'disabled'} ${z.dublette && z.dublette.sicher ? 'title="Schon vorhanden – kann nicht ein zweites Mal übernommen werden."' : ''}></td>
        <td>${datumDE(z.p.datum)}${z.p.zeit ? ' <span class="leise">' + z.p.zeit + '</span>' : ''}</td><td>${ARTNAME[z.p.art]}${z.p.notiz ? ' <span class="leise">' + esc(z.p.notiz) + '</span>' : ''}</td>
        <td class="name">${esc(z.wp ? z.wp.name : z.p.name || z.p.isin || '')}${z.wp ? '' : '<span class="marke-leise" title="Wird als neues Wertpapier angelegt">neues Wertpapier</span>'}<br><span class="leise klein">${esc(z.p.isin || z.p.krypto || z.p.wkn || '')}</span></td>
        <td class="z">${z.p.stueck ? stk(z.p.stueck) : ''}</td><td class="z">${eur(z.p.betrag)}</td><td class="z nurpc">${z.p.gebuehren ? eur(z.p.gebuehren) : ''}</td><td class="z nurpc">${z.p.steuern ? eur(z.p.steuern) : ''}</td>
        <td>${depotWahl(z, i)}</td><td>${status(z)}</td><td class="nurpc leise klein">${esc(z.r.datei.replace(/^.*[\\/]/, ''))}</td></tr>`).join('')}
      </tbody></table></div>` : '<p><button id="impWeg">Zurück</button></p>'}`;
    const knopf = () => {
      const n = zeilen.filter(z => z.an).length, nurAblegen = !n && imp.ablegen && zeilen.some(z => z.dublette && z.dublette.sicher);
      if ($('#impLos')) { $('#impLos').textContent = nurAblegen ? 'Nur PDFs ablegen' : `${n} Buchung${n === 1 ? '' : 'en'} übernehmen`; $('#impLos').disabled = !n && !nurAblegen; }
    };
    knopf();
    if ($('#impAblegen')) $('#impAblegen').onchange = e => { imp.ablegen = e.target.checked; knopf(); };
    document.querySelectorAll('[data-ian]').forEach(c => c.onchange = () => { zeilen[c.dataset.ian].an = c.checked; knopf(); });
    document.querySelectorAll('[data-idep]').forEach(s => s.onchange = () => { zeilen[s.dataset.idep].depot = s.value; });
    if ($('#impAlle')) $('#impAlle').onclick = () => { zeilen.forEach(z => z.an = z.vollst && !z.dublette); importAnsicht(); };
    if ($('#impKeine')) $('#impKeine').onclick = () => { zeilen.forEach(z => z.an = false); importAnsicht(); };
    $('#impWeg').onclick = () => { imp = null; location.hash = '#buchungen'; };
    if ($('#impLos')) $('#impLos').onclick = () => importUebernehmen();
  }
  async function importUebernehmen() {
    const wahl = imp.zeilen.filter(z => z.an && !(z.dublette && z.dublette.sicher));   // sicher vorhandene nie doppelt
    if (imp.ablegen && imp.zeilen.some(z => z.dublette && z.dublette.sicher && !z.depot)) { meldung('Bitte auch für die schon vorhandenen Buchungen ein Depot wählen (für den Ablageordner).'); return; }
    if (wahl.some(z => !z.depot)) { meldung('Bitte für jede angehakte Buchung ein Depot wählen.'); return; }
    const d = Z.daten, neuWp = new Map(), neuDep = new Map();
    for (const z of wahl) {
      let wp = z.wp || wpFinden(z.p);
      if (!wp) {
        const schluessel = z.p.isin || z.p.wkn || z.p.krypto;
        wp = neuWp.get(schluessel);
        if (!wp) {
          wp = { id: crypto.randomUUID(), name: z.p.krypto ? z.p.krypto : (z.p.name || schluessel), isin: z.p.isin || '', wkn: z.p.wkn || '', ticker: z.p.krypto ? z.p.krypto + '-EUR' : '',
            waehrung: 'EUR', notiz: 'Aus PDF-Import angelegt', inaktiv: false, kursquelle: {}, ereignisse: [] };
          if (z.p.krypto) wp.yahoo = z.p.krypto.toUpperCase() + '-EUR';
          d.wertpapiere.push(wp); neuWp.set(schluessel, wp);
        }
      }
      if (wp.inaktiv && z.p.art === 'kauf') wp.inaktiv = false;
      let depot = z.depot;
      if (depot.startsWith('neu:')) {
        const name = depot.slice(4);
        if (!neuDep.has(name)) { const dep = { id: crypto.randomUUID(), name, notiz: '', inaktiv: false, referenzkonto: '' }; d.depots.push(dep); neuDep.set(name, dep); }
        depot = neuDep.get(name).id;
      }
      const b = { id: crypto.randomUUID(), art: z.p.art, datum: z.p.datum, zeit: z.p.zeit || '00:00', betrag: Math.round(z.p.betrag * 100) / 100, waehrung: 'EUR',
        gebuehren: z.p.gebuehren || 0, steuern: z.p.steuern || 0, depot, wp: wp.id,
        notiz: [z.p.notiz, z.p.referenz ? 'Ref. ' + z.p.referenz : ''].filter(Boolean).join(' · '), quelle: 'PDF ' + (z.r.bank || '') + ': ' + z.r.datei.replace(/^.*[\\/]/, '') };
      if (z.p.stueck) b.stueck = z.p.stueck;
      if (z.p.devise) b.devise = z.p.devise;
      d.buchungen.push(b);
    }
    d.buchungen.sort((a, b) => (a.datum + a.zeit).localeCompare(b.datum + b.zeit));
    $('#impLos').disabled = true; $('#impLos').textContent = 'Wird gespeichert …';
    const i = imp;
    try {
      if (wahl.length) { await Ablage.speichern(Z.profil, d); datenSetzen(d); }
      let text = wahl.length ? `${wahl.length} Buchung${wahl.length === 1 ? '' : 'en'} übernommen` + (neuWp.size ? `, ${neuWp.size} neue Wertpapiere` : '') + '.' : '';
      if (i.ablegen && belegeMoeglich()) {
        $('#impLos').textContent = 'PDFs werden abgelegt …';
        const a = await belegeAblegen(i);
        text += ` ${a.abgelegt} PDF${a.abgelegt === 1 ? '' : 's'} im OneDrive abgelegt` + (i.downloads ? `, ${a.geloescht} aus Downloads gelöscht` : '') + '.'
          + (a.offen ? ` ${a.offen} PDF${a.offen === 1 ? '' : 's'} mit nicht übernommenen Buchungen ${i.downloads ? 'bleiben im Download-Ordner' : 'nicht abgelegt'}.` : '');
        if (a.fehler.length) alert('Nicht abgelegt:\n\n' + a.fehler.join('\n'));
      }
      imp = null;
      meldung(text.trim());
      location.hash = '#buchungen';
      if (neuWp.size) kurseAktualisieren(true);
    } catch (e) { fehlerZeigen(e); start(); }
  }

  // ---------- Klassifizierungen (wie in Portfolio Performance: Regionen, Anlagekategorien, …) ----------
  function klassenUebernehmen(bytes) {
    return PP.klassifizierungen(bytes).then(async k => {
      if (!k.length) { alert('In dieser Datei sind keine Klassifizierungen.'); return; }
      Z.daten.klassifizierungen = k;
      await Ablage.speichern(Z.profil, Z.daten);
      meldung(k.length + ' Klassifizierungen übernommen: ' + k.map(t => t.name).join(', ') + '.');
    });
  }
  /** Klassifizierung als Baum: Klasse → Unterklassen + Wertpapiere (Wert × Gewicht), mit Farben (f) */
  function klassenBaum(t, best, aufteilen = false) {
    const jeWp = new Map(best.map(b => [b.wp, b]));
    // „ETFs aufteilen“: Länderanteile laut Anbieter (wp.aufteilungen[Klassifizierung]); der Rest bleibt bei der normalen Zuordnung
    const teile = new Map();
    if (aufteilen) for (const w of Z.daten.wertpapiere) { const a = (w.aufteilungen || {})[t.name]; if (a && jeWp.has(w.id)) teile.set(w.id, a.anteile.filter(x => t.klassen.some(k => k.id === x.klasse))); }
  // Baum: Klasse → Unterklassen + Wertpapiere (Wert × Gewicht)
  const knoten = new Map(t.klassen.map(k => [k.id, { ...k, kinder: [], wert: 0, gewinn: 0 }]));
  let wurzel = null; const zugeordnet = new Map();
  for (const k of knoten.values()) { const e = k.eltern && knoten.get(k.eltern); if (e) e.kinder.push(k); else if (!wurzel) wurzel = k; }
  for (const k of knoten.values()) {
    for (const z of k.zuordnungen) {
      const b = jeWp.get(z.wp); if (!b) continue;
      const g = teile.has(z.wp) ? z.gewicht * Math.max(0, 1 - teile.get(z.wp).reduce((s, x) => s + x.anteil, 0)) : z.gewicht;
      k.kinder.push({ name: wpName(z.wp), wp: z.wp, wert: b.wert * g, gewinn: b.gewinn * g, kinder: [], rang: 1e9, teil: teile.has(z.wp) ? 'übrige Länder' : '' });
      zugeordnet.set(z.wp, (zugeordnet.get(z.wp) || 0) + z.gewicht);
    }
  }
  for (const [wp, liste] of teile) { const b = jeWp.get(wp); for (const x of liste) { const k = knoten.get(x.klasse);
    k.kinder.push({ name: wpName(wp), wp, wert: b.wert * x.anteil, gewinn: b.gewinn * x.anteil, kinder: [], rang: 1e9, teil: `Anteil ${k.name}: ${proz(x.anteil, false)}` }); } }
  const ohne = best.filter(b => (zugeordnet.get(b.wp) || 0) < 0.999);
  if (ohne.length) wurzel.kinder.push({ name: 'Ohne Klassifizierung', farbe: '#666666', rang: 2e9, wert: 0, gewinn: 0,
    kinder: ohne.map(b => { const g = 1 - (zugeordnet.get(b.wp) || 0); return { name: wpName(b.wp), wp: b.wp, wert: b.wert * g, gewinn: b.gewinn * g, kinder: [] }; }) });
  const summieren = k => { if (k.kinder.length) { k.kinder.forEach(summieren); k.wert = k.kinder.reduce((s, x) => s + x.wert, 0); k.gewinn = k.kinder.reduce((s, x) => s + x.gewinn, 0); }
    k.kinder = k.kinder.filter(x => x.wert > 0.005).sort((a, b) => (a.wp ? 1 : 0) - (b.wp ? 1 : 0) || (a.wp ? b.wert - a.wert : (a.rang || 0) - (b.rang || 0))); };
  summieren(wurzel);
  // Farben: Klassen ohne eigene Farbe erben sie, Wertpapiere heller
  const hell = (hex, f) => { const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return '#888'; const n = parseInt(m[1], 16);
    return '#' + [16, 8, 0].map(s => Math.round(((n >> s) & 255) + (255 - ((n >> s) & 255)) * f).toString(16).padStart(2, '0')).join(''); };
  const faerben = (k, f) => { k.f = k.wp ? hell(f, 0.6) : (k.farbe || hell(f, 0.3)); k.kinder.forEach(x => faerben(x, k.wp ? k.f : (k.farbe || f))); };
  faerben(wurzel, '#8b87e8'); wurzel.f = '#8b87e8';
    return wurzel;
  }

  function klassen(arg) {
    const tx = Z.daten.klassifizierungen || [];
    if (!tx.length) {
      inhalt().innerHTML = `<h1>Klassifizierung</h1><div class="karte"><p style="margin-top:0">Noch keine Klassifizierungen vorhanden.</p>
        <p class="leise">Lege eine an (z. B. „Anlagekategorien“ mit Aktien, ETF, Edelmetalle …) und ordne die Wertpapiere beim Wertpapier über „✎ Bearbeiten“ zu. Oder übernimm sie aus einer Portfolio-Performance-Datei – deine Buchungen bleiben dabei, wie sie sind.</p>
        <div class="zeile"><button class="haupt" id="klNeu">＋ Klassifizierung anlegen …</button><button id="klUeb">Aus .portfolio-Datei übernehmen …</button></div></div>`;
      $('#klUeb').onclick = () => dateiWaehlen(async b => { await klassenUebernehmen(b); klassen(); });
      $('#klNeu').onclick = async () => {
        const n = prompt('Name der Klassifizierung:', 'Anlagekategorien'); if (!n || !n.trim()) return;
        const d = { ...Z.daten, klassifizierungen: [klassifizierungNeu(n.trim())] };
        try { await Ablage.speichern(Z.profil, d); datenSetzen(d); meldung(`„${n.trim()}“ angelegt.`); klassen(); } catch (e) { fehlerZeigen(e); }
      };
      return;
    }
    const nr = Math.max(0, Math.min(tx.length - 1, parseInt(arg, 10) || 0)), t = tx[nr];
    const df = depotFilter();
    const best = R.bestaende(R.bewerten(Z.daten, R.durchrechnen(Z.daten, Z.stichtag).lose.filter(p => !df || df.includes(p.depot)), Z.stichtag));
    const mitTeilen = Z.daten.wertpapiere.some(w => (w.aufteilungen || {})[t.name] && best.some(b => b.wp === w.id));
    const aufteilen = mitTeilen && localStorage.getItem('depot.klAufteilen') === '1';
    const gesamt = best.reduce((s, b) => s + b.wert, 0), wurzel = klassenBaum(t, best, aufteilen);
    const tiefe = k => 1 + Math.max(0, ...k.kinder.map(tiefe)), T = tiefe(wurzel) - 1;
    // Ringdiagramm (Sunburst)
    const G = 640, M = G / 2, r0 = T > 2 ? 90 : 120, ring = (M - 6 - r0) / Math.max(1, T);
    const pt = (r, w) => [M + r * Math.sin(w), M - r * Math.cos(w)];
    const stueck = (ri, ra, w1, w2) => { const g = w2 - w1 > Math.PI ? 1 : 0, [a, b] = pt(ra, w1), [c, d] = pt(ra, w2), [e, f] = pt(ri, w2), [g2, h] = pt(ri, w1);
      if (w2 - w1 >= 2 * Math.PI - 1e-6) return `M${M - ra},${M}a${ra},${ra} 0 1,0 ${2 * ra},0a${ra},${ra} 0 1,0 ${-2 * ra},0M${M - ri},${M}a${ri},${ri} 0 1,1 ${2 * ri},0a${ri},${ri} 0 1,1 ${-2 * ri},0Z`;
      return `M${a},${b}A${ra},${ra} 0 ${g},1 ${c},${d}L${e},${f}A${ri},${ri} 0 ${g},0 ${g2},${h}Z`; };
    // Stück in L-Form: innen über den ganzen Winkel, ab wTeil bis ganz nach außen (rE) – für Klassen mit Unterklassen und direkten Wertpapieren
    const lStueck = (ri, ra, rE, w1, wT, w2) => { const [a, b] = pt(ri, w1), [c, d] = pt(ra, w1), [e, f] = pt(ra, wT), [g, h] = pt(rE, wT), [i, j] = pt(rE, w2), [k2, l] = pt(ri, w2);
      const gr = x => x > Math.PI ? 1 : 0;
      return `M${a},${b}L${c},${d}A${ra},${ra} 0 ${gr(wT - w1)},1 ${e},${f}L${g},${h}A${rE},${rE} 0 ${gr(w2 - wT)},1 ${i},${j}L${k2},${l}A${ri},${ri} 0 ${gr(w2 - w1)},0 ${a},${b}Z`; };
    let svg = '';
    // Wertpapiere stehen immer im äußersten Ring; Klassen ohne Unterklassen reichen bis an diesen Ring heran
    const zeichnen = (k, d, w1, w2) => {
      if (d > 0) {
        const ri = r0 + (d - 1) * ring, rWp = r0 + (T - 1) * ring, wm = (w1 + w2) / 2;
        const mitKl = k.kinder.some(x => !x.wp), mitWp = k.kinder.some(x => x.wp);
        const ra = k.wp ? ri + ring : !mitKl && mitWp ? rWp : ri + ring, rm = (ri + ra) / 2;
        const tip = `${k.name}${k.teil ? ' (' + k.teil + ')' : ''}: ${eur(k.wert)} (${proz(gesamt ? k.wert / gesamt : 0, false)})`;
        let form = stueck(ri, ra, w1, w2);
        if (!k.wp && mitKl && mitWp && ri + ring < rWp && w2 - w1 < 2 * Math.PI - 1e-6) {
          const wT = w1 + (w2 - w1) * k.kinder.filter(x => !x.wp).reduce((s, x) => s + x.wert, 0) / (k.wert || 1);
          form = lStueck(ri, ri + ring, rWp, w1, wT, w2);
        }
        svg += `<path d="${form}" fill="${k.f}" stroke="#1b1b1b" stroke-width="1" data-kl="${esc(k.name)}"><title>${esc(tip)}</title></path>`;
        if ((w2 - w1) * rm > 13) {
          const grad = wm * 180 / Math.PI, links = grad > 180, [x, y] = pt(rm, wm), maxZ = Math.floor((ra - ri - 10) / 6.2);
          const text = k.name.length > maxZ ? k.name.slice(0, Math.max(3, maxZ - 1)) + '…' : k.name;
          svg += `<text x="${x}" y="${y}" transform="rotate(${links ? grad + 90 : grad - 90} ${x} ${y})" text-anchor="middle" dominant-baseline="central" class="kl-text">${esc(text)}</text>`;
        }
      }
      let w = w1;
      for (const x of k.kinder) { const w2x = w + (w2 - w1) * x.wert / (k.wert || 1); zeichnen(x, x.wp ? T : d + 1, w, w2x); w = w2x; }
    };
    zeichnen(wurzel, 0, 0, 2 * Math.PI);
    svg = `<svg viewBox="0 0 ${G} ${G}" class="sunburst"><circle cx="${M}" cy="${M}" r="${r0}" fill="${wurzel.f}" stroke="#1b1b1b"/>
      <text x="${M}" y="${M - 10}" text-anchor="middle" class="kl-mitte">${esc(t.name)}</text><text x="${M}" y="${M + 14}" text-anchor="middle" class="kl-mitte klein">${eur0(gesamt)}</text>${svg}</svg>`;
    // Tabelle: Baum mit Wert, Anteil, Gewinn
    const zeilen = [];
    const liste = (k, d) => { for (const x of k.kinder) { zeilen.push(`<tr class="${x.wp ? 'kl-wp' : 'kl-klasse'}"${x.wp ? ` data-href="#wp/${x.wp}"` : ''}><td class="name" style="padding-left:${8 + d * 16}px"><i class="kl-punkt" style="background:${x.f}"></i>${esc(x.name)}</td>
      <td class="z">${eur(x.wert)}</td><td class="z">${proz(gesamt ? x.wert / gesamt : 0, false)}</td><td class="z nurpc ${farbe(x.gewinn)}">${eur(x.gewinn, true)}</td></tr>`); liste(x, d + 1); } };
    liste(wurzel, 0);
    inhalt().innerHTML = `<div class="zeile"><h1 style="margin:0">Klassifizierung</h1>
      <div class="zeitwahl" style="margin:0"><span class="leise klein zw-titel">Aufteilung</span>${tx.map((x, i) => `<button data-kl-nr="${i}" class="${i === nr ? 'aktiv' : ''}">${esc(x.name)}</button>`).join('')}</div>
      ${mitTeilen ? `<div class="zeitwahl" style="margin:0" title="${esc('„Nach Ländern“ zeigt weltweit anlegende ETFs und Fonds aufgeteilt auf die Länder, in die sie investieren – nach den letzten Angaben der Anbieter.\nWas keinem der größten Länder zugeordnet ist, bleibt als „übrige Länder“ an der bisherigen Stelle.')}"><span class="leise klein zw-titel">ETFs</span><button data-klteilen="0" class="${aufteilen ? '' : 'aktiv'}">Als Ganzes</button><button data-klteilen="1" class="${aufteilen ? 'aktiv' : ''}">Nach Ländern</button></div>` : ''}
      ${depotWahlHtml()}</div>
      <div class="kl-flaeche"><div class="karte kl-diagramm">${svg}</div>
      <div class="tabelle-rahmen kl-tabelle"><table><thead><tr><th>${esc(t.name)}</th><th class="z">Wert</th><th class="z">Anteil</th><th class="z nurpc" title="Kursgewinn der heutigen Stücke (ohne Dividenden)">Gewinn €</th></tr></thead>
      <tbody>${zeilen.join('')}</tbody><tfoot><tr><td>Summe</td><td class="z">${eur(gesamt)}</td><td class="z">100 %</td><td class="z nurpc"></td></tr></tfoot></table></div></div>
      <p class="leise klein">Übernommen aus Portfolio Performance. Fahre über ein Segment, um Wert und Anteil zu sehen; ein Klick auf ein Wertpapier öffnet es. <button id="klNeu">Aus Portfolio Performance neu übernehmen …</button> <button id="klDatei" title="Zuordnungen aus einer Vorschlagsdatei (.json) übernehmen – vorher siehst du jede Änderung">Zuordnungen aus Datei übernehmen …</button></p>`;
    document.querySelectorAll('[data-kl-nr]').forEach(b => b.onclick = () => { location.hash = '#klassen/' + b.dataset.klNr; });
    document.querySelectorAll('tr[data-href]').forEach(r => r.onclick = () => { location.hash = r.dataset.href; });
    $('#klNeu').onclick = () => dateiWaehlen(async b => { await klassenUebernehmen(b); klassen(arg); });
    $('#klDatei').onclick = () => zuordnungenAusDatei(() => klassen(arg));
    document.querySelectorAll('[data-klteilen]').forEach(b => b.onclick = () => { localStorage.setItem('depot.klAufteilen', b.dataset.klteilen); klassen(arg); });
    zeitwahlVerbinden();
  }

  function einstellungen() {
    const profile = Ablage.profile(), h = Z.daten.herkunft || {}, od = Ablage.onedriveMoeglich();
    const kontoB = Z.daten.buchungen.filter(b => !b.wp && PP.KONTO_ARTEN.includes(b.art));
    inhalt().innerHTML = `<h1>Einstellungen</h1>
      <h2>Datenbestände</h2>
      <div class="tabelle-rahmen"><table><tbody>${profile.map(p => `<tr><td class="name"><b>${esc(p.name)}</b>${p.id === Z.profil.id ? ' <span class="marke-leise">aktiv</span>' : ''}</td>
        <td class="leise">${Ablage.ortText(p)}${p.ordner ? ' · Apps\\Depot\\' + esc(p.ordner) : ''}</td>
        <td class="z">${od && p.quelle !== 'onedrive' && OneDrive.angemeldet() ? `<button data-nachod="${p.id}">Nach OneDrive verschieben</button> ` : ''}<button data-umbenennen="${p.id}">Umbenennen</button> <button data-loeschen="${p.id}">Von diesem Gerät entfernen</button></td></tr>`).join('')}</tbody></table></div>
      <div class="zeile" style="margin-top:10px"><button class="haupt" id="neuBestand">Weiteren Datenbestand anlegen …</button>
        ${od ? (OneDrive.angemeldet() ? '<button id="odSuchen">Datenbestände im OneDrive suchen</button> <button id="odAbmelden">Von OneDrive abmelden</button>' : '<button id="odAnmelden">Bei OneDrive anmelden</button>') : ''}</div>
      ${od ? '' : '<p class="leise klein">OneDrive ist in dieser Fassung noch nicht eingerichtet – die Daten liegen nur in diesem Browser.</p>'}
      <h2>Aktueller Datenbestand: ${esc(Z.profil.name)}</h2>
      <div class="karte">
        <p style="margin-top:0">Gespeichert: <b>${Ablage.ortText(Z.profil)}</b>${Z.offline ? ' <span class="marke-leise">gerade offline – Stand der letzten Verbindung</span>' : ''}</p>
        <p>${h.art === 'Neu angelegt' ? '<b>Neu angelegt</b>' : `Übernommen aus <b>${esc(h.art || '–')}</b>`}${h.datei ? ', Datei „' + esc(h.datei) + '“' : ''}${h.uebernommen ? ' am ' + new Date(h.uebernommen).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) + ' Uhr' : ''}.</p>
        <p class="leise">${Z.daten.wertpapiere.length} Wertpapiere · ${Z.daten.buchungen.length} Buchungen · ${Z.daten.depots.length} Depots · Kurse bis ${datumDE(Z.stichtag)}</p>
        ${h.art === 'Portfolio Performance' ? '<button id="neuUebernehmen">Erneut aus Portfolio Performance übernehmen …</button>' : ''}
        ${kontoB.length ? `<button id="kontoWeg" title="Ein- und Auszahlungen auf Konten (z. B. die Entnahme nach jeder Dividende aus Portfolio Performance). Die App rechnet nicht mit Konten – diese Buchungen haben keinen Einfluss auf Gewinn, IZF oder TTWROR.">Kontobuchungen entfernen (${kontoB.length}) …</button>` : ''}
        ${h.art === 'Portfolio Performance' ? '<p class="leise klein">Solange Portfolio Performance noch parallel läuft: Dort Kurse aktualisieren und speichern, dann hier die .portfolio-Datei erneut übernehmen.</p>' : ''}
      </div>
      <h2>Kursdienst</h2>
      <div class="karte" id="kdKarte">
        <p class="leise" style="margin-top:0">Die Kurse holt die App über einen eigenen kleinen Dienst bei Cloudflare (kostenlos). Er kennt nur Kürzel wie „EUNL.DE“, keine Stückzahlen oder Beträge. Adresse und Zugangsschlüssel gelten für diesen Datenbestand.</p>
        <div class="maske">
          <label for="kdAdresse">Adresse</label><div><input id="kdAdresse" type="url" value="${esc(window.KURSDIENST || '')}" placeholder="https://kursdienst.DEIN-NAME.workers.dev" style="width:100%;max-width:420px"></div>
          <label for="kdSchluessel">Zugangsschlüssel</label><div><input id="kdSchluessel" type="password" value="${esc(window.KURSDIENST_SCHLUESSEL || '')}" placeholder="leer = Dienst ohne Schlüssel" autocomplete="off" style="width:100%;max-width:260px"> <button type="button" id="kdZeigen" class="klein" title="Schlüssel sichtbar machen">👁</button></div>
          <span></span><div class="zeile" style="margin:4px 0 0"><button class="haupt" id="kdSpeichern">Speichern und prüfen</button><span id="kdErgebnis" class="leise"></span></div>
        </div>
        <details style="margin-top:12px"><summary>So richtest du deinen eigenen Kursdienst ein (einmalig, ca. 10 Minuten)</summary>
          <ol class="anleitung">
            <li>Kostenloses Konto bei <b>Cloudflare</b> anlegen: <a href="https://dash.cloudflare.com/sign-up" target="_blank" rel="noopener">dash.cloudflare.com/sign-up</a>.</li>
            <li>Links <b>Workers &amp; Pages</b> → <b>Erstellen</b> → <b>Worker</b> (mit „Hello World“ beginnen) → Name z. B. <b>kursdienst</b> → <b>Bereitstellen</b>.</li>
            <li><b>Code bearbeiten</b>, den vorhandenen Code ganz löschen und unseren einfügen: <button type="button" id="kdCode">Programmcode kopieren</button> → <b>Bereitstellen</b>.</li>
            <li>Beim Worker <b>Einstellungen</b> → <b>Variablen und Geheimnisse</b> → <b>Hinzufügen</b>: Typ <b>Geheimnis</b>, Name <b>SCHLUESSEL</b>, Wert: ein selbst ausgedachtes langes Passwort → <b>Bereitstellen</b>.</li>
            <li>Oben die Adresse des Workers (steht bei Cloudflare, z. B. <i>https://kursdienst.dein-name.workers.dev</i>) und dasselbe Passwort als Zugangsschlüssel eintragen → <b>Speichern und prüfen</b>.</li>
          </ol>
          <p class="leise klein">Der Schlüssel liegt nur in deinen Depotdaten (OneDrive bzw. dieser Browser), nicht in der App. Ohne Schlüssel könnte jeder, der die Adresse kennt, über deinen Dienst Kurse abfragen.</p>
        </details>
      </div>
      <h2>Kursquellen</h2>
      ${Kurse.eingerichtet() ? `<p class="leise klein">Kürzel bei Yahoo Finance je Wertpapier. Leer = die App sucht selbst (Ticker, ISIN) und merkt sich das erste, das einen Kurs liefert. Gold/Silber/Platin: Feinunze in US-Dollar (GC=F, SI=F, PL=F), umgerechnet in Euro.</p>
      <div class="tabelle-rahmen"><table><thead><tr><th>Wertpapier</th><th class="nurpc">ISIN</th><th>Kürzel</th><th class="z">Letzter Abruf</th><th></th></tr></thead><tbody>
      ${imBestand().map(id => Z.wpCache.get(id)).sort((a, b) => a.name.localeCompare(b.name, 'de')).map(w => { const a = ((Z.daten.kurseNeu || {}).aktuell || {})[w.id];
        return `<tr><td class="name">${esc(w.name)}</td><td class="nurpc leise">${esc(w.isin)}</td><td><input type="text" data-kuerzel="${w.id}" value="${esc(w.yahoo || '')}" placeholder="${esc(Kurse.kandidaten(w)[0] || 'automatisch')}" style="width:120px"></td>
          <td class="z" id="kp-${w.id}">${a ? eur(a.kurs) + (a.waehrung && a.waehrung !== 'EUR' ? ' <span class="leise">(' + esc(a.waehrung) + ')</span>' : '') : ''}</td><td><button data-kpruefen="${w.id}">Prüfen</button></td></tr>`; }).join('')}
      </tbody></table></div>` : '<p class="leise">Der Kursdienst ist noch nicht eingerichtet.</p>'}
      ${Z.profil.quelle === 'onedrive' ? `<h2>Sicherungen</h2><div class="karte" id="sicherungen"><p class="leise" style="margin:0">Vor jedem Speichern wird die bisherige Fassung gesichert (die 10 neuesten bleiben). <button id="sichZeigen">Anzeigen</button></p></div>` : ''}
      <h2>Depots in diesem Bestand</h2>
      ${tabelle('dep', [
        { t: 'Depot', w: r => r.name, a: r => esc(r.name) + (r.inaktiv ? '<span class="marke-leise">inaktiv</span>' : '') },
        { t: 'Buchungen', z: 1, w: r => Z.daten.buchungen.filter(b => b.depot === r.id || b.gegendepot === r.id).length }
      ], Z.daten.depots, { sort: { i: 0, auf: true } })}
      <div class="zeile" style="margin-top:10px"><button id="depNeu">＋ Depot anlegen …</button></div>`;
    const fehlerZeigen = e => { console.error(e); alert(e.name === 'KonfliktFehler' ? 'Ein anderes Gerät hat inzwischen gespeichert. Die App lädt den neuen Stand – bitte danach noch einmal.' : e.message); if (e.name === 'KonfliktFehler') start(); };
    document.querySelectorAll('[data-umbenennen]').forEach(b => b.onclick = async () => {
      const p = profile.find(x => x.id === b.dataset.umbenennen), n = prompt('Neuer Name:', p.name);
      if (!n || !n.trim()) return;
      try {
        const d = p.id === Z.profil.id ? Z.daten : await Ablage.ausCache(p);
        await Ablage.umbenennen(p, n.trim(), d); if (p.id === Z.profil.id) Z.profil = Ablage.aktiv(); kopfZeigen(); einstellungen();
      } catch (e) { fehlerZeigen(e); }
    });
    document.querySelectorAll('[data-loeschen]').forEach(b => b.onclick = async () => {
      const p = profile.find(x => x.id === b.dataset.loeschen);
      if (!confirm(`„${p.name}“ von diesem Gerät entfernen?\n\n${p.quelle === 'onedrive' ? 'Im OneDrive bleibt alles liegen und lässt sich mit „Datenbestände im OneDrive suchen“ wieder holen.' : 'Achtung: Die Daten liegen nur in diesem Browser und sind danach weg. Die Portfolio-Performance-Datei bleibt unverändert.'}`)) return;
      await Ablage.entfernen(p.id); start();
    });
    document.querySelectorAll('[data-nachod]').forEach(b => b.onclick = async () => {
      const p = profile.find(x => x.id === b.dataset.nachod);
      b.disabled = true; b.textContent = 'Wird hochgeladen …';
      try { await Ablage.nachOneDrive(p); meldung(`„${p.name}“ liegt jetzt im OneDrive.`); start(); } catch (e) { fehlerZeigen(e); b.disabled = false; b.textContent = 'Nach OneDrive verschieben'; }
    });
    document.querySelectorAll('[data-kpruefen]').forEach(b => b.onclick = async () => {
      const w = Z.wpCache.get(b.dataset.kpruefen), feld = document.querySelector(`[data-kuerzel="${w.id}"]`), z = $('#kp-' + w.id);
      const k = feld.value.trim() || Kurse.kandidaten(w)[0];
      if (!k) { z.textContent = 'kein Kürzel'; return; }
      z.textContent = '…';
      try { const x = await Kurse.pruefen(k); z.innerHTML = x && x.kurs != null ? `${nf2.format(x.kurs)} ${esc(x.waehrung)} <span class="leise">${esc(x.name)}</span>` : '<span class="minus">kein Kurs</span>'; }
      catch (e) { z.textContent = e.message; }
    });
    document.querySelectorAll('[data-kuerzel]').forEach(f => f.onchange = async () => {
      const w = Z.wpCache.get(f.dataset.kuerzel), v = f.value.trim().toUpperCase();
      if (v) w.yahoo = v; else delete w.yahoo;
      try { await Ablage.speichern(Z.profil, Z.daten); meldung('Kürzel für „' + w.name + '“ gespeichert.'); } catch (e) { fehlerZeigen(e); }
    });
    $('#neuBestand').onclick = () => startseite(true);
    $('#kdZeigen').onclick = () => { const s = $('#kdSchluessel'); s.type = s.type === 'password' ? 'text' : 'password'; };
    $('#kdCode').onclick = async () => {
      try { const t = await (await fetch('kursdienst/worker.js', { cache: 'no-store' })).text(); await navigator.clipboard.writeText(t); meldung('Programmcode kopiert – jetzt bei Cloudflare einfügen.'); }
      catch (e) { alert('Kopieren ging nicht: ' + e.message); }
    };
    $('#kdSpeichern').onclick = async () => {
      const adresse = $('#kdAdresse').value.trim().replace(/\/+$/, ''), schluessel = $('#kdSchluessel').value.trim(), erg = $('#kdErgebnis');
      if (adresse && !/^https:\/\//.test(adresse) && !/^\/|^http:\/\/(localhost|127\.0\.0\.1)/.test(adresse)) { erg.innerHTML = '<span class="minus">Die Adresse muss mit https:// beginnen.</span>'; return; }
      Z.daten.einstellungen = { ...(Z.daten.einstellungen || {}), kursdienst: { adresse, schluessel } };
      kursdienstSetzen(Z.daten);
      try { await Ablage.speichern(Z.profil, Z.daten); } catch (e) { fehlerZeigen(e); return; }
      if (!adresse) { erg.textContent = 'Gespeichert – ohne Kursdienst werden keine Kurse abgerufen.'; return; }
      erg.textContent = 'Gespeichert, wird geprüft …';
      try { const x = await Kurse.pruefen('EUNL.DE'); erg.innerHTML = x && x.kurs != null ? `<span class="plus">✓ Kursdienst antwortet</span> <span class="leise">(Probe: iShares Core MSCI World ${nf2.format(x.kurs)} ${esc(x.waehrung)})</span>` : '<span class="minus">Der Dienst antwortet, liefert aber keinen Kurs.</span>'; }
      catch (e) { erg.innerHTML = `<span class="minus">${esc(e.message)}</span>`; }
    };
    $('#depNeu').onclick = async () => { if (await depotAnlegen()) einstellungen(); };
    if ($('#appInstall')) $('#appInstall').onclick = async () => { const e = teilenStand.install; teilenStand.install = null; e.prompt(); await e.userChoice; einstellungen(); };
    if ($('#odAnmelden')) $('#odAnmelden').onclick = () => OneDrive.anmelden(true);
    if ($('#odAbmelden')) $('#odAbmelden').onclick = () => { if (confirm('Von OneDrive abmelden? Die Daten bleiben im OneDrive.')) { OneDrive.abmelden(); start(); } };
    if ($('#odSuchen')) $('#odSuchen').onclick = async () => { try { const n = await Ablage.verbinden(); meldung(n ? n + ' Datenbestand/-bestände gefunden.' : 'Keine weiteren Datenbestände im OneDrive.'); kopfZeigen(); einstellungen(); } catch (e) { fehlerZeigen(e); } };
    if ($('#sichZeigen')) $('#sichZeigen').onclick = async () => {
      try {
        const l = await Ablage.sicherungen(Z.profil);
        $('#sicherungen').innerHTML = l.length ? `<p class="leise" style="margin-top:0">Wiederherstellen ersetzt die Buchungen durch die gewählte Fassung (die jetzige wird vorher gesichert).</p>
          <div class="tabelle-rahmen"><table><tbody>${l.map(n => { const m = n.match(/(\d{4})-(\d\d)-(\d\d)_(\d\d)-(\d\d)/); return `<tr><td>${m ? `${m[3]}.${m[2]}.${m[1]} ${m[4]}:${m[5]} Uhr` : esc(n)}</td><td class="z"><button data-wieder="${esc(n)}">Wiederherstellen</button></td></tr>`; }).join('')}</tbody></table></div>`
          : '<p class="leise" style="margin:0">Noch keine Sicherungen.</p>';
        document.querySelectorAll('[data-wieder]').forEach(b => b.onclick = async () => {
          if (!confirm('Diese Fassung wiederherstellen?')) return;
          try { const d = await Ablage.sicherungLaden(Z.profil, b.dataset.wieder); await Ablage.speichern(Z.profil, { ...d, kurse: Z.daten.kurse }); meldung('Wiederhergestellt.'); start(); } catch (e) { fehlerZeigen(e); }
        });
      } catch (e) { fehlerZeigen(e); }
    };
    if ($('#kontoWeg')) $('#kontoWeg').onclick = async () => {
      const n = kontoB.reduce((m, b) => (m[b.art] = (m[b.art] || 0) + 1, m), {});
      if (!confirm(`Diese ${kontoB.length} Kontobuchungen aus „${Z.profil.name}“ entfernen?\n\n${Object.entries(n).map(([a, z]) => z + ' × ' + (ARTNAME[a] || a)).join(', ')}\n\nSie haben keinen Einfluss auf Gewinn, IZF oder TTWROR. Die bisherige Fassung wird vorher gesichert (Einstellungen → Sicherungen) und lässt sich wiederherstellen.`)) return;
      try { const weg = new Set(kontoB); Z.daten.buchungen = Z.daten.buchungen.filter(b => !weg.has(b)); await Ablage.speichern(Z.profil, Z.daten); meldung(kontoB.length + ' Kontobuchungen entfernt.'); start(); } catch (e) { fehlerZeigen(e); }
    };
    if ($('#neuUebernehmen')) $('#neuUebernehmen').onclick = () => dateiWaehlen(async (bytes, name) => {
      const d = await PP.uebernehmen(bytes, name);
      try { await Ablage.speichern(Z.profil, { ...d, name: Z.profil.name, ...(Z.daten.einstellungen ? { einstellungen: Z.daten.einstellungen } : {}) }, { kurse: true }); } catch (e) { fehlerZeigen(e); return; }
      meldung('Übernommen: ' + d.buchungen.length + ' Buchungen.'); start();
    });
    tabellenVerbinden();
  }

  // ---------- Start / Anlegen ----------
  /** Zuordnungen aus einer Vorschlagsdatei übernehmen: { eintraege: [{ isin|wkn, name, klassifizierung, klasse: "Europa" oder "Europa › Westeuropa" }] }
      Je Eintrag ersetzt die Datei die bisherige Zuordnung des Wertpapiers in dieser Klassifizierung (100 %). Erst nach Bestätigung gespeichert. */
  function zuordnungenAusDatei(fertig) {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = async () => {
      const datei = inp.files[0]; if (!datei) return;
      let liste, umbauListe = [], teileListe = [];
      try { const j = JSON.parse(await datei.text()); liste = Array.isArray(j) ? j : j.eintraege || []; umbauListe = Array.isArray(j.umbau) ? j.umbau : []; teileListe = Array.isArray(j.aufteilungen) ? j.aufteilungen : [];
        if (!Array.isArray(liste) || (!liste.length && !umbauListe.length && !teileListe.length)) throw 0; }
      catch (e) { alert('Die Datei ist keine gültige Vorschlagsdatei.'); return; }
      const kls = JSON.parse(JSON.stringify(Z.daten.klassifizierungen || []));
      const pfad = (t, k) => { const kn = new Map(t.klassen.map(x => [x.id, x])); const p = []; let x = k; while (x && x.eltern && kn.has(x.eltern)) { p.unshift(x.name); x = kn.get(x.eltern); } return p.join(' › '); };
      const norm = s => String(s || '').replace(/\s*(›|>)\s*/g, ' › ').trim().toLowerCase();
      const aend = [], probleme = [], umbau = [];
      // Umbau vor den Zuordnungen: { klassifizierung, zwischenebenenEntfernen: true } oder { klassifizierung, umbenennen: { von: "Pfad", nach: "Name" } }
      for (const u of umbauListe) {
        const t = kls.find(x => norm(x.name) === norm(u.klassifizierung));
        if (!t) { probleme.push(`Umbau: Klassifizierung „${u.klassifizierung}“ fehlt`); continue; }
        if (u.zwischenebenenEntfernen) {
          const wurzel = t.klassen.find(x => !x.eltern), oben = new Set(t.klassen.filter(x => x.eltern === wurzel.id).map(x => x.id));
          const weg = t.klassen.filter(x => oben.has(x.eltern) && t.klassen.some(y => y.eltern === x.id));
          for (const z of weg) {
            const e = t.klassen.find(x => x.id === z.eltern);
            t.klassen.filter(x => x.eltern === z.id).forEach(x => { x.eltern = e.id; });
            for (const zu of z.zuordnungen || []) { (e.zuordnungen ||= []).push(zu); umbau.push(`${t.name}: ${wpName(zu.wp)} von „${pfad(t, z)}“ nach „${e.name}“`); }
          }
          if (weg.length) { t.klassen = t.klassen.filter(x => !weg.includes(x)); umbau.push(`${t.name}: ${weg.length} Zwischenebenen entfernt (${weg.slice(0, 6).map(x => x.name).join(', ')}${weg.length > 6 ? ' …' : ''}) – die Länder hängen direkt am Erdteil`); }
        }
        if (u.umbenennen) {
          const k = t.klassen.find(x => x.eltern && norm(pfad(t, x)) === norm(u.umbenennen.von));
          if (!k) { if (!t.klassen.some(x => x.eltern && x.name === u.umbenennen.nach)) probleme.push(`Umbau: „${u.umbenennen.von}“ nicht gefunden`); continue; }
          umbau.push(`${t.name}: „${k.name}“ heißt jetzt „${u.umbenennen.nach}“`); k.name = u.umbenennen.nach;
        }
      }
      // Länderanteile für „ETFs aufteilen“: { isin, name, klassifizierung, stand, quelle, anteile: [{ klasse: "USA" oder "Amerika › USA", anteil: 0.72 }] }
      const teilAend = [];
      for (const e of teileListe) {
        const id = String(e.isin || e.wkn || '').toUpperCase();
        const wp = Z.daten.wertpapiere.find(w => id && ((w.isin || '').toUpperCase() === id || (w.wkn || '').toUpperCase() === id));
        const t = kls.find(x => norm(x.name) === norm(e.klassifizierung));
        if (!wp || !t) { probleme.push(`${e.name || id}: ${!wp ? 'Wertpapier nicht gefunden' : `Klassifizierung „${e.klassifizierung}“ fehlt`}`); continue; }
        const anteile = [];
        for (const a of e.anteile || []) {
          const nachPfad = t.klassen.find(x => x.eltern && norm(pfad(t, x)) === norm(a.klasse));
          const nachName = t.klassen.filter(x => x.eltern && norm(x.name) === norm(a.klasse));
          const k = nachPfad || (nachName.length === 1 ? nachName[0] : null);
          if (!k || !(a.anteil > 0)) { probleme.push(`${e.name || id}: Land „${a.klasse}“ nicht gefunden`); continue; }
          anteile.push({ klasse: k.id, anteil: a.anteil, name: k.name });
        }
        if (!anteile.length) continue;
        const summe = anteile.reduce((s, a) => s + a.anteil, 0);
        if (summe > 1.0001) { probleme.push(`${e.name || id}: Anteile ergeben zusammen mehr als 100 %`); continue; }
        teilAend.push({ wp, t, a: { stand: e.stand || '', quelle: e.quelle || '', anteile: anteile.map(({ klasse, anteil }) => ({ klasse, anteil })) },
          text: `${wp.name}: ${anteile.map(a => `${a.name} ${proz(a.anteil, false)}`).join(', ')}, übrige ${proz(Math.max(0, 1 - summe), false)}${e.stand ? ' (Stand ' + e.stand + ')' : ''}` });
      }
      for (const e of liste) {
        const id = String(e.isin || e.wkn || '').toUpperCase();
        const wp = Z.daten.wertpapiere.find(w => id && ((w.isin || '').toUpperCase() === id || (w.wkn || '').toUpperCase() === id));
        const t = kls.find(x => norm(x.name) === norm(e.klassifizierung));
        const k = t && t.klassen.find(x => x.eltern && norm(pfad(t, x)) === norm(e.klasse));
        if (!wp || !t || !k) { probleme.push(`${e.name || id}: ${!wp ? 'Wertpapier nicht gefunden' : !t ? `Klassifizierung „${e.klassifizierung}“ fehlt` : `Klasse „${e.klasse}“ fehlt in ${t.name}`}`); continue; }
        const bisher = t.klassen.filter(x => (x.zuordnungen || []).some(z => z.wp === wp.id));
        if (bisher.length === 1 && bisher[0] === k && k.zuordnungen.find(z => z.wp === wp.id).gewicht === 1) continue;
        aend.push({ wp, t, k, bisher: bisher.map(x => pfad(t, x)).join(', ') });
      }
      if (!aend.length && !umbau.length && !teilAend.length) { alert(probleme.length ? 'Nichts zu ändern.\n\n' + probleme.join('\n') : 'Nichts zu ändern – alle Zuordnungen stimmen schon.'); return; }
      const f = document.createElement('dialog'); f.className = 'fenster';
      f.innerHTML = `<form method="dialog"><div class="fkopf"><h2>Zuordnungen übernehmen</h2></div>
        ${umbau.length ? `<p style="margin-top:0"><b>Umbau:</b><br>${umbau.map(esc).join('<br>')}</p>` : ''}
        ${teilAend.length ? `<p style="margin-top:0"><b>Länderanteile für „ETFs aufteilen“:</b><br>${teilAend.map(x => esc(x.text)).join('<br>')}</p>` : ''}<p class="leise" style="margin-top:0">Aus „${esc(datei.name)}“: ${aend.length ? aend.length + ' Änderungen bei Zuordnungen.' : 'keine Änderungen bei Zuordnungen.'} Gespeichert wird erst mit „Übernehmen“; der alte Stand wird vorher gesichert.</p>
        ${aend.length ? `<div class="tabelle-rahmen" style="max-height:55vh;overflow:auto"><table><thead><tr><th>Wertpapier</th><th>Klassifizierung</th><th>Bisher</th><th>Neu</th></tr></thead><tbody>
        ${aend.map(a => `<tr><td class="name">${esc(a.wp.name)}</td><td>${esc(a.t.name)}</td><td class="leise">${esc(a.bisher || '–')}</td><td><b>${esc(pfad(a.t, a.k))}</b></td></tr>`).join('')}</tbody></table></div>` : ''}
        ${probleme.length ? `<p class="neg klein">Nicht übernommen:<br>${probleme.map(esc).join('<br>')}</p>` : ''}
        <div class="zeile knoepfe"><span style="flex:1"></span><button type="button" data-zu>Abbrechen</button><button value="ok" class="haupt">Übernehmen</button></div></form>`;
      document.body.appendChild(f); f.addEventListener('close', () => f.remove());
      f.querySelector('form').onsubmit = async ev => {
        ev.preventDefault();
        for (const a of aend) { a.t.klassen.forEach(x => { x.zuordnungen = (x.zuordnungen || []).filter(z => z.wp !== a.wp.id); }); (a.k.zuordnungen ||= []).push({ wp: a.wp.id, gewicht: 1 }); }
        const wps = Z.daten.wertpapiere.map(w => { const x = teilAend.filter(a => a.wp === w); if (!x.length) return w;
          const n = { ...w, aufteilungen: { ...(w.aufteilungen || {}) } }; x.forEach(a => { n.aufteilungen[a.t.name] = a.a; }); return n; });
        const d = { ...Z.daten, klassifizierungen: kls, wertpapiere: wps };
        f.querySelector('[value="ok"]').disabled = true;
        try { await Ablage.speichern(Z.profil, d); datenSetzen(d); f.close(); meldung([umbau.length ? 'Umbau' : '', aend.length ? `${aend.length} Zuordnungen` : '', teilAend.length ? `Länderanteile für ${teilAend.length} ETFs` : ''].filter(Boolean).join(', ') + ' übernommen.'); if (fertig) fertig(); }
        catch (err) { f.querySelector('[value="ok"]').disabled = false; fehlerZeigen(err); }
      };
      f.showModal();
    };
    inp.click();
  }

  function dateiWaehlen(fertig) {
    const i = $('#ppDatei'); i.value = '';
    i.onchange = async () => {
      const f = i.files[0]; if (!f) return;
      try { await fertig(new Uint8Array(await f.arrayBuffer()), f.name); } catch (e) { alert(e.message); }
    };
    i.click();
  }
  function anmeldeseite(text) {
    $('#hauptnav').hidden = true;
    inhalt().innerHTML = `<div class="start"><div class="karte">
      <h1>Bei OneDrive anmelden</h1>
      <p>${text || 'Die Depotdaten liegen in deinem OneDrive (Ordner Apps\\Depot). Melde dich mit deinem Microsoft-Konto an.'}</p>
      <p class="leise klein">Die App sieht nur ihren eigenen Ordner, nicht das übrige OneDrive. Dein Passwort gibst du nur bei Microsoft ein.</p>
      <label style="display:flex;gap:8px;align-items:center;color:var(--text)"><input type="checkbox" id="merken" checked> Auf diesem Gerät angemeldet bleiben</label>
      <div class="zeile" style="margin-top:14px"><button class="haupt" id="anmelden">Anmelden</button>${Ablage.profile().some(p => p.quelle !== 'onedrive') ? '<button id="ohne">Ohne OneDrive weiter</button>' : (Ablage.profile().length ? '' : '<button id="ohneNeu" title="Die Daten liegen dann nur in diesem Browser. Später lassen sie sich in den Einstellungen nach OneDrive verschieben.">Ohne OneDrive anfangen</button>')}</div>
    </div></div>`;
    $('#anmelden').onclick = () => OneDrive.anmelden($('#merken').checked);
    if ($('#ohne')) $('#ohne').onclick = () => { const p = Ablage.profile().find(x => x.quelle !== 'onedrive'); Ablage.aktivieren(p.id); start(); };
    if ($('#ohneNeu')) $('#ohneNeu').onclick = () => startseite(false);
  }
  function startseite(weiterer) {
    $('#hauptnav').hidden = !weiterer;
    const test = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
    const od = Ablage.onedriveMoeglich() && OneDrive.angemeldet();
    inhalt().innerHTML = `<div class="start"><div class="karte">
      <h1>${weiterer ? 'Weiteren Datenbestand anlegen' : 'Willkommen'}</h1>
      <label for="nName">Name des Datenbestands</label>
      <input type="text" id="nName" value="" placeholder="z. B. Mein Depot">
      <p class="leise klein">Speicherort: <b>${od ? 'OneDrive (Apps\\Depot)' : 'nur dieser Browser'}</b></p>
      <div class="start-wege">
        <div><h3>Neu anfangen</h3><p class="leise">Leerer Datenbestand. Danach Depot anlegen und Käufe von Hand erfassen oder die PDFs deiner Bank einlesen (Consorsbank, Trade Republic, Smartbroker, Finvesto).</p>
          <button class="haupt" id="nLeer">Leer anfangen</button></div>
        <div><h3>Aus Portfolio Performance</h3><p class="leise">Alle Käufe, Verkäufe, Dividenden, Kurse und Klassifizierungen übernehmen. Die Datei wird nur gelesen, nie verändert.</p>
          <button id="nDatei">.portfolio-Datei wählen …</button></div>
      </div>
      ${weiterer ? '<div class="zeile" style="margin-top:14px"><button id="nAbbruch">Abbrechen</button></div>' : ''}
      ${test ? `<p class="leise klein" id="testDateien"></p>` : ''}
    </div></div>`;
    // Kursdienst: beim weiteren Bestand vom aktuellen übernehmen, sonst leer (eigener Dienst in den Einstellungen)
    const kursdienst = () => ({ einstellungen: { kursdienst: weiterer && Z.daten ? { adresse: window.KURSDIENST || '', schluessel: window.KURSDIENST_SCHLUESSEL || '' } : { adresse: '', schluessel: '' } } });
    const anlegen = async (bytes, datei) => {
      const d = { ...await PP.uebernehmen(bytes, datei), ...kursdienst() };
      const name = $('#nName').value.trim() || datei.replace(/\.portfolio$/, '');
      meldung('Wird gespeichert …');
      await Ablage.neu(name, d, od ? 'onedrive' : 'browser'); meldung(`„${name}“ angelegt: ${d.buchungen.length} Buchungen.`); start();
    };
    $('#nDatei').onclick = () => dateiWaehlen(anlegen);
    $('#nLeer').onclick = async () => {
      const name = $('#nName').value.trim();
      if (!name) { $('#nName').focus(); meldung('Bitte zuerst einen Namen eingeben.'); return; }
      const d = { format: 'depot-app', version: 1, waehrung: 'EUR', herkunft: { art: 'Neu angelegt', uebernommen: new Date().toISOString() },
        wertpapiere: [], konten: [], depots: [], buchungen: [], sparplaene: [], kurse: {}, klassifizierungen: [klassifizierungNeu('Anlagekategorien')], ...kursdienst() };
      $('#nLeer').disabled = true;
      try { await Ablage.neu(name, d, od ? 'onedrive' : 'browser'); meldung(`„${name}“ angelegt.`); await start(); location.hash = '#uebersicht'; }
      catch (e) { $('#nLeer').disabled = false; fehlerZeigen(e); }
    };
    if ($('#nAbbruch')) $('#nAbbruch').onclick = () => zeigen();
    // Testbetrieb (nur am PC mit Testserver -Testdaten): Portfolio-Performance-Dateien direkt übernehmen
    if (test) fetch('/_pp/').then(r => r.ok ? r.json() : []).then(l => {
      if (!l.length) return;
      $('#testDateien').innerHTML = 'Testbetrieb auf diesem PC: ' + l.map(n => `<button data-test="${esc(n)}">${esc(n)}</button>`).join(' ') + ' direkt übernehmen';
      document.querySelectorAll('[data-test]').forEach(b => b.onclick = async () => {
        const n = b.dataset.test;
        try { await anlegen(new Uint8Array(await (await fetch('/_pp/' + encodeURIComponent(n))).arrayBuffer()), n); } catch (e) { alert(e.message); }
      });
    }).catch(() => {});
  }

  function kopfZeigen() {
    const l = Ablage.profile(), w = $('#profilWahl');
    w.hidden = l.length < 1;
    w.innerHTML = l.map(p => `<option value="${p.id}" ${Z.profil && p.id === Z.profil.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
    w.onchange = () => { Ablage.aktivieren(w.value); Z.depot = ''; start(); };
    const s = $('#dateistatus');
    if (!Z.profil) { s.textContent = ''; return; }
    s.textContent = Z.profil.quelle === 'onedrive' ? (Z.offline ? 'offline' : 'OneDrive') : 'nur Browser';
    s.className = 'dateistatus' + (Z.offline ? ' offline' : '');
  }

  // ---------- Kurse aktualisieren ----------
  const imBestand = () => [...new Set(R.durchrechnen(Z.daten, new Date().toISOString().slice(0, 10)).lose.map(p => p.wp))];
  function kursZeitZeigen() {
    const k = $('#kursKnopf'); k.hidden = !(Z.daten && Kurse.eingerichtet());
    const s = Z.daten && Z.daten.kurseNeu && Z.daten.kurseNeu.stand;
    $('#kursZeit').textContent = s ? new Date(s).toLocaleString('de-DE', new Date(s).toDateString() === new Date().toDateString() ? { timeStyle: 'short' } : { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'Kurse';
  }
  let kurseLaufen = false;
  async function kurseAktualisieren(still) {
    if (kurseLaufen || !Z.daten || !Kurse.eingerichtet()) return;
    kurseLaufen = true; $('#kursKnopf').classList.add('laeuft');
    const profil = Z.profil, daten = Z.daten;
    try {
      const e = await Kurse.aktualisieren(daten, imBestand());
      if (profil !== Z.profil || daten !== Z.daten) return;   // inzwischen anderer Bestand/neuer Stand geladen
      if (e.punkte > 4000) await Ablage.speichern(profil, Z.daten, { kurse: true });   // großer Kursverlauf neu, kurse-neu.json leeren
      else {
        if (e.gelernt) await Ablage.speichern(profil, Z.daten);                         // neu gefundene Kürzel merken
        await Ablage.kurseNeuSpeichern(profil, Z.daten.kurseNeu);
      }
      Z.stichtag = R.stichtag(Z.daten);
      zeigen();
      if (!still || e.fehlen.length) meldung(`Kurse aktualisiert (${e.geholt} Wertpapiere)` + (e.fehlen.length ? ` – ohne Kurs: ${e.fehlen.join(', ')}` : ''));
    } catch (x) {
      console.error(x);
      if (x.name === 'KonfliktFehler') { meldung('Ein anderes Gerät hat gespeichert – neuer Stand wird geladen.'); start(); }
      else if (!still || x.name !== 'NetzFehler') meldung(x.message);
    } finally { kurseLaufen = false; $('#kursKnopf').classList.remove('laeuft'); kursZeitZeigen(); }
  }
  $('#kursKnopf').onclick = () => kurseAktualisieren(false);
  /**
   * Tagesveränderung je Wertpapier: { wp: { kurs, vortag } } – nur mit Kurs vom laufenden Handelstag und gegen denselben Schlusskurs
   *  wie „1 T“, damit beide gleich sind (an Feiertagen und am Wochenende ruhen einzelne Börsen, Gold oder Krypto laufen weiter).
   */
  function heute() {
    const a = Z.daten.kurseNeu && Z.daten.kurseNeu.aktuell; if (!a || !Object.keys(a).length) return null;
    const von = handelstag(Z.stichtag), r = {};
    for (const wp in a) {
      const k = Z.daten.kurse[wp]; if (!k || !k.d.length || k.d[k.d.length - 1] < R.epoch(von)) continue;
      const v = R.kursAm(Z.daten, wp, R.plusTage(von, -1)), j = R.kursAm(Z.daten, wp, Z.stichtag);
      if (v && v.kurs && j) r[wp] = { ...a[wp], kurs: j.kurs, vortag: v.kurs };
    }
    return r;
  }
  /** Wie heute(), aber je Wertpapier sein eigener letzter Handelstag (Einzelansicht) */
  function heuteAlle() {
    const a = Z.daten.kurseNeu && Z.daten.kurseNeu.aktuell;
    if (!a) return null;
    const r = {};
    for (const wp in a) if (a[wp].vortag && a[wp].zeit && Date.now() - Date.parse(a[wp].zeit) < 5 * 86400000) r[wp] = a[wp];
    return Object.keys(r).length ? r : null;
  }

  // ---------- Steuerung ----------
  function zeigen() {
    if (!Z.daten) return;
    const [ansicht, arg] = (location.hash.slice(1) || 'uebersicht').split('/');
    document.querySelectorAll('#hauptnav a').forEach(a => a.classList.toggle('aktiv', a.dataset.ansicht === (ansicht === 'wp' ? 'bestaende' : ansicht)));
    const y = window.scrollY;
    try {
      switch (ansicht) {
        case 'performance': performance(); break;
        case 'bestaende': case 'wertpapiere': bestaende(); break;
        case 'posten': posten(arg); break;
        case 'wp': wertpapier(arg); break;
        case 'buchungen': buchungen(); break;
        case 'klassen': klassen(arg); break;
        case 'einstellungen': einstellungen(); break;
        case 'import': importAnsicht(); break;
        case 'watchlist': WatchlistAnsicht.zeigen(arg, { Z, esc, meldung, fehlerZeigen, inhalt, neueId, diagramm }); break;
        case 'elliott': ElliottAnsicht.zeigen(arg, { Z, esc, meldung, fehlerZeigen, inhalt, neueId }); break;
        default: uebersicht();
      }
    } catch (e) { console.error(e); inhalt().innerHTML = `<p class="warnung">Fehler: ${esc(e.message)}</p>`; }
    if (zeigen.gleicheSeite) window.scrollTo(0, y);
  }
  /** Kursdienst des Datenbestands: eigene Adresse und Schlüssel; ältere Bestände ohne Einstellung nutzen die Vorgabe */
  function kursdienstSetzen(d) {
    const kd = d && d.einstellungen && d.einstellungen.kursdienst;
    window.KURSDIENST = kd ? (kd.adresse || '') : (window.KURSDIENST_VORGABE || '');
    window.KURSDIENST_SCHLUESSEL = kd ? (kd.schluessel || '') : '';
  }
  function datenSetzen(d) {
    // Einlieferung/Auslieferung (aus Portfolio Performance) heißen in der App Kauf/Verkauf – gerechnet wird ohnehin gleich
    for (const b of d.buchungen || []) { if (b.art === 'einlieferung') b.art = 'kauf'; else if (b.art === 'auslieferung') b.art = 'verkauf'; }
    Z.daten = d;
    kursdienstSetzen(d);
    Z.wpCache = new Map(d.wertpapiere.map(w => [w.id, w]));
    Z.stichtag = R.stichtag(d);
    if (Z.depot && !d.depots.some(x => x.id === Z.depot)) Z.depot = '';
    kursZeitZeigen();
  }
  /** beim Öffnen automatisch, wenn der letzte Abruf älter als 15 Minuten ist */
  function kurseWennAlt() {
    const s = Z.daten && Z.daten.kurseNeu && Z.daten.kurseNeu.stand;
    if (Z.daten && Kurse.eingerichtet() && !Z.offline && (!s || Date.now() - Date.parse(s) > 15 * 60000)) kurseAktualisieren(true);
  }
  let startNr = 0;
  async function start() {
    const nr = ++startNr;
    Z.profil = Ablage.aktiv(); Z.offline = false; Z.daten = null;
    kopfZeigen(); kursZeitZeigen();
    if (!Z.profil) {
      if (Ablage.onedriveMoeglich() && !OneDrive.angemeldet()) { anmeldeseite('Melde dich an, um deine Depotdaten aus dem OneDrive zu laden – oder um einen neuen Datenbestand dort anzulegen.'); return; }
      if (Ablage.onedriveMoeglich() && !start.gesucht) {
        start.gesucht = true; inhalt().innerHTML = '<p class="laden">Suche Datenbestände im OneDrive …</p>';
        try { if (await Ablage.verbinden()) return start(); } catch (e) { /* dann eben neu anlegen */ }
      }
      startseite(false); return;
    }
    if (Z.profil.quelle === 'onedrive' && !OneDrive.angemeldet()) { anmeldeseite(); return; }
    // erst die Kopie in diesem Browser zeigen, dann im Hintergrund nach neuem Stand im OneDrive schauen
    const kopie = await Ablage.ausCache(Z.profil);
    if (kopie && kopie.wertpapiere) { datenSetzen(kopie); $('#hauptnav').hidden = false; zeigen(); }
    else inhalt().innerHTML = '<p class="laden">Wird aus OneDrive geladen …</p>';
    try {
      const r = await Ablage.laden(Z.profil);
      if (nr !== startNr) return;
      Z.offline = !!r.offline; kopfZeigen();
      if (r.neu || !Z.daten) { datenSetzen(r.daten); $('#hauptnav').hidden = false; zeigen(); if (kopie && r.neu) meldung('Neuer Stand aus OneDrive geladen.'); }
      if (!(await geteiltEinlesen())) kurseWennAlt();
    } catch (e) {
      if (nr !== startNr) return;
      if (e.name === 'AnmeldungFehler') { anmeldeseite('Die Anmeldung ist abgelaufen. Bitte erneut anmelden.'); return; }
      if (e.name === 'KeineDatei' && !Z.daten) { startseite(false); return; }
      if (Z.daten) meldung(e.message); else inhalt().innerHTML = `<p class="warnung">${esc(e.message)}</p>`;
    }
  }
  // Zurück zur App, wenn sie wieder in den Vordergrund kommt (Handy): neuer Stand?
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Z.profil && Z.profil.quelle === 'onedrive' && Z.daten && Date.now() - (start.letzt || 0) > 60000) { start.letzt = Date.now(); start(); }
  });
  // ---------- Handy-Hilfen ----------
  /** Knopfleisten (Zeitraum, Filter, Ansicht …) bekommen ein Aufklappmenü; per CSS nur am Handy sichtbar, dort ohne Knöpfe */
  function knopfMenues(wurzel) {
    wurzel.querySelectorAll('.zeitwahl:not(.mini):not(.mehrfach):not([data-menue])').forEach(leiste => {
      const knoepfe = [...leiste.querySelectorAll(':scope > button')];
      if (knoepfe.length < 2) return;
      leiste.dataset.menue = '1';
      const marke = leiste.querySelector(':scope > span.leise.klein:first-child');
      if (marke) marke.classList.add('menue-marke');
      // eigenes kompaktes Menü (statt der großen Android-Auswahlliste): Knopf mit aktuellem Wert, darunter ein Raster
      const aktiv = knoepfe.findIndex(b => b.classList.contains('aktiv'));
      const text = b => b.textContent.replace(/\s+/g, ' ').trim();
      const box = document.createElement('span'); box.className = 'handy-menue';
      const k = document.createElement('button'); k.type = 'button'; k.className = 'hmenue-knopf';
      k.textContent = (marke ? marke.textContent + ': ' : '') + (aktiv < 0 ? '–' : text(knoepfe[aktiv])) + ' ▾';
      const liste = document.createElement('div'); liste.className = 'hmenue-liste'; liste.hidden = true;
      if (knoepfe.length > 6) liste.classList.add('raster');
      knoepfe.forEach((b, i) => { const x = document.createElement('button'); x.type = 'button'; x.textContent = text(b); if (i === aktiv) x.className = 'aktiv';
        x.onclick = e => { e.stopPropagation(); liste.hidden = true; b.click(); }; liste.append(x); });
      k.onclick = e => { e.stopPropagation(); const zu = liste.hidden; document.querySelectorAll('.hmenue-liste').forEach(l => l.hidden = true); liste.hidden = !zu; };
      box.append(k, liste);
      leiste.prepend(box);
    });
    // Ring: Antippen (oder Maus darüber) zeigt Name, Betrag und Anteil in der Mitte
    wurzel.querySelectorAll('svg.dash-ring:not([data-tipp])').forEach(svg => {
      svg.dataset.tipp = '1';
      const t1 = svg.querySelector('.ring-wert'), t2 = svg.querySelector('.ring-unter'), alt = [t1.textContent, t2.textContent];
      const zeige = p => { if (!p) { t1.textContent = alt[0]; t2.textContent = alt[1]; svg.querySelectorAll('path').forEach(x => x.style.opacity = ''); return; }
        t1.textContent = p.dataset.proz; t2.textContent = p.dataset.name; svg.querySelectorAll('path').forEach(x => x.style.opacity = x === p ? '' : '.45'); };
      svg.querySelectorAll('path[data-name]').forEach(p => { p.onmouseenter = () => zeige(p); p.onclick = e => { e.stopPropagation(); zeige(svg.dataset.wahl === p.dataset.name ? null : p); svg.dataset.wahl = svg.dataset.wahl === p.dataset.name ? '' : p.dataset.name; }; });
      svg.onmouseleave = () => { if (!svg.dataset.wahl) zeige(null); };
      svg.onclick = () => { svg.dataset.wahl = ''; zeige(null); };
    });
  }
  new MutationObserver(() => knopfMenues(document)).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('click', e => { if (!e.target.closest('.handy-menue')) document.querySelectorAll('.hmenue-liste').forEach(l => l.hidden = true); });
  /** Langes Drücken (Touch) zeigt die Erklärung (title) eines Wertes als kleines Fenster */
  (() => {
    let timer = null, start = null, gezeigt = false;
    const blase = document.createElement('div'); blase.className = 'tipp-blase'; blase.hidden = true;
    document.addEventListener('DOMContentLoaded', () => document.body.appendChild(blase)); if (document.body) document.body.appendChild(blase);
    const textVon = el => {
      for (let e = el; e && e !== document.body; e = e.parentElement || e.parentNode) {
        if (e.getAttribute && e.getAttribute('title')) return e.getAttribute('title');
        const t = e.querySelector && e.namespaceURI === 'http://www.w3.org/2000/svg' && e.querySelector(':scope > title'); if (t) return t.textContent;
      }
      return '';
    };
    const zu = () => { blase.hidden = true; };
    addEventListener('touchstart', e => {
      if (!blase.hidden && !blase.contains(e.target)) zu();
      const t = e.touches[0], text = textVon(e.target); gezeigt = false;
      if (!text || e.touches.length > 1) return;
      start = { x: t.clientX, y: t.clientY };
      timer = setTimeout(() => {
        gezeigt = true; blase.textContent = text; blase.hidden = false;
        const b = blase.getBoundingClientRect();
        blase.style.left = Math.max(8, Math.min(start.x - b.width / 2, innerWidth - b.width - 8)) + 'px';
        blase.style.top = (start.y - b.height - 16 > 8 ? start.y - b.height - 16 : Math.min(start.y + 24, innerHeight - b.height - 8)) + 'px';
        if (navigator.vibrate) navigator.vibrate(15);
      }, 500);
    }, { passive: true });
    addEventListener('touchmove', e => { const t = e.touches[0]; if (timer && start && Math.hypot(t.clientX - start.x, t.clientY - start.y) > 10) { clearTimeout(timer); timer = null; } }, { passive: true });
    addEventListener('touchend', () => { clearTimeout(timer); timer = null; }, { passive: true });
    // nach dem Zeigen keinen Klick und kein Kontextmenü auslösen
    addEventListener('click', e => { if (gezeigt) { e.preventDefault(); e.stopPropagation(); gezeigt = false; } }, true);
    addEventListener('contextmenu', e => { if (gezeigt || timer) e.preventDefault(); }, true);
    addEventListener('scroll', zu, true);
  })();

  zeigen.gleicheSeite = true;
  window.addEventListener('hashchange', () => { zeigen.gleicheSeite = false; zeigen(); zeigen.gleicheSeite = true; window.scrollTo(0, 0); });
  (async () => {
    if (Ablage.onedriveMoeglich()) {
      const r = await OneDrive.rueckkehr();
      if (r === 'fenster') { inhalt().innerHTML = '<p class="laden">Angemeldet – dieses Fenster schließt sich.</p>'; return; }
      if (r === 'seite') { const n = await Ablage.verbinden(); if (n && !localStorage.getItem('depot.aktiv')) Ablage.aktivieren(Ablage.profile()[0].id); }
    }
    start.letzt = Date.now();
    await start();
  })().catch(e => { inhalt().innerHTML = `<p class="warnung">Fehler beim Laden: ${esc(e.message)}</p>`; });
})();
