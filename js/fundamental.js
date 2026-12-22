/*
 * Unternehmenskennzahlen: Rohdaten des Kursdienstes aufbereiten, anzeigen und nach festen Schwellen einordnen.
 *  Der Fundamental-Check ist eine grobe Orientierung (Ampel je Kennzahl), keine Empfehlung. Er steht neben der
 *  Elliott-Zählung und verändert sie nicht: Die Wellenregeln kennen nur den Kurs.
 */
(function (global) {
  'use strict';
  const cache = new Map();   // Kürzel → { zeit, f }
  const FRISCH = 60 * 60000;
  const num = v => { if (v && typeof v === 'object') v = v.raw; return typeof v === 'number' && isFinite(v) ? v : null; };
  const nf = (v, s = 2) => new Intl.NumberFormat('de-DE', { minimumFractionDigits: s, maximumFractionDigits: s }).format(v);
  const proz = (v, vz) => v == null ? '–' : (vz && v > 0 ? '+' : '') + nf(v * 100, 1) + ' %';
  const zahl = (v, s) => v == null ? '–' : nf(v, s);
  const gross = (v, w) => {
    if (v == null) return '–';
    const a = Math.abs(v), [t, e] = a >= 1e12 ? [1e12, 'Bio.'] : a >= 1e9 ? [1e9, 'Mrd.'] : a >= 1e6 ? [1e6, 'Mio.'] : [1, ''];
    return nf(v / t, t === 1 ? 0 : 2) + (e ? ' ' + e : '') + (w ? ' ' + w : '');
  };
  const datum = s => s ? new Date(s * 1000).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '–';
  const SEKTOR = { 'Technology': 'Technologie', 'Financial Services': 'Finanzen', 'Healthcare': 'Gesundheit', 'Consumer Cyclical': 'Zyklischer Konsum', 'Consumer Defensive': 'Basiskonsum',
    'Industrials': 'Industrie', 'Energy': 'Energie', 'Utilities': 'Versorger', 'Basic Materials': 'Grundstoffe', 'Real Estate': 'Immobilien', 'Communication Services': 'Kommunikation' };

  function aufbereiten(r) {
    const p = r.price || {}, s = r.summaryDetail || {}, k = r.defaultKeyStatistics || {}, d = r.financialData || {}, a = r.assetProfile || {};
    const w = p.currency || s.currency || '', fw = d.financialCurrency || w;
    const e = (r.calendarEvents && r.calendarEvents.earnings) || {}, termine = (e.earningsDate || []).map(num).filter(Boolean);
    const jahre = ((r.earnings && r.earnings.financialsChart && r.earnings.financialsChart.yearly) || []).map(j => ({ jahr: num(j.date) || j.date, umsatz: num(j.revenue), gewinn: num(j.earnings) })).filter(j => j.umsatz != null);
    return {
      art: p.quoteType || '', name: p.longName || p.shortName || '', w, fw, sektor: SEKTOR[a.sector] || a.sector || '', bank: a.sector === 'Financial Services',
      marktkap: num(p.marketCap) ?? num(s.marketCap), kgv: num(s.trailingPE), kgvE: num(s.forwardPE) ?? num(k.forwardPE), kuv: num(s.priceToSalesTrailing12Months), kbv: num(k.priceToBook),
      eps: num(k.trailingEps), div: num(s.dividendYield), exTag: num(s.exDividendDate), beta: num(s.beta), hoch52: num(s.fiftyTwoWeekHigh), tief52: num(s.fiftyTwoWeekLow),
      umsatz: num(d.totalRevenue), wachstum: num(d.revenueGrowth), gewinnW: num(d.earningsGrowth), marge: num(d.profitMargins) ?? num(k.profitMargins), fcf: num(d.freeCashflow),
      schulden: num(d.debtToEquity), ekRendite: num(d.returnOnEquity), ziel: num(d.targetMeanPrice), zielTief: num(d.targetLowPrice), zielHoch: num(d.targetHighPrice), analysten: num(d.numberOfAnalystOpinions),
      termin: termine.find(t => t * 1000 > Date.now() - 864e5) || null, jahre
    };
  }
  const gemerkt = kuerzel => { const c = cache.get(kuerzel); return c && Date.now() - c.zeit < FRISCH ? c.f : null; };
  async function laden(kuerzel) {
    const g = gemerkt(kuerzel); if (g) return g;
    const f = aufbereiten(await global.Kurse.kennzahlen(kuerzel));
    cache.set(kuerzel, { zeit: Date.now(), f });
    return f;
  }

  /** Ampel je Kennzahl: note 1 = gut, 0 = mittel, -1 = schwach. Nur vorhandene Werte zählen. */
  function check(f) {
    if (f.art !== 'EQUITY') return { punkte: [], urteil: null };
    const P = [], pruefe = (name, wert, text, gut, schlecht, regel) => { if (wert != null) P.push({ name, text, note: gut(wert) ? 1 : schlecht(wert) ? -1 : 0, regel }); };
    pruefe('Umsatzwachstum', f.wachstum, proz(f.wachstum, true), v => v >= 0.05, v => v < 0, 'Letztes Quartal gegenüber dem Vorjahresquartal. Gut ab +5 %, schwach unter 0 %.');
    pruefe('Gewinnentwicklung', f.gewinnW, proz(f.gewinnW, true), v => v >= 0.05, v => v < 0, 'Gewinn des letzten Quartals gegenüber dem Vorjahresquartal. Gut ab +5 %, schwach unter 0 %.');
    pruefe('Nettomarge', f.marge, proz(f.marge), v => v >= 0.1, v => v < 0, 'Wie viel vom Umsatz als Gewinn übrig bleibt. Gut ab 10 %, schwach bei Verlust.');
    const kgv = f.kgvE != null && f.kgvE > 0 ? f.kgvE : f.kgv;
    if (kgv != null) pruefe('Bewertung (KGV)', kgv, zahl(kgv, 1), v => v > 0 && v <= 20, v => v <= 0 || v > 35, 'Kurs-Gewinn-Verhältnis, möglichst mit dem erwarteten Gewinn. Günstig bis 20, teuer über 35. Wachstumswerte liegen oft höher.');
    if (!f.bank) {
      pruefe('Verschuldung', f.schulden, zahl(f.schulden, 0) + ' %', v => v <= 100, v => v > 200, 'Schulden im Verhältnis zum Eigenkapital. Gut bis 100 %, hoch über 200 %. Bei Banken und Versicherern nicht aussagekräftig und weggelassen.');
      pruefe('Freier Cashflow', f.fcf, gross(f.fcf, f.fw), v => v > 0, v => v <= 0, 'Geld, das nach laufenden Ausgaben und Investitionen übrig bleibt. Gut, wenn positiv.');
    }
    if (P.length < 3) return { punkte: P, urteil: null };
    const m = P.reduce((s, x) => s + x.note, 0) / P.length;
    return { punkte: P, urteil: m >= 0.35 ? 'solide' : m <= -0.35 ? 'schwach' : 'gemischt' };
  }

  /** Kasten mit Ampeln; richtung (1/-1) der Elliott-Zählung ergibt den gemeinsamen Satz */
  function checkHtml(f, esc, richtung) {
    const c = check(f), F = { solide: 'plus', gemischt: 'fu-mittel', schwach: 'minus' };
    if (!c.punkte.length) return `<h3>Fundamental-Check</h3><p class="leise">${f.art && f.art !== 'EQUITY' ? 'Für ETFs, Rohstoffe, Indizes und Kryptowährungen gibt es keine Unternehmenszahlen – hier zählt nur der Chart.' : 'Für diesen Wert liegen keine Unternehmenszahlen vor.'}</p>`;
    let satz = '';
    if (c.urteil && richtung) {
      const auf = richtung > 0;
      satz = c.urteil === 'solide' ? (auf ? 'Beides passt zusammen: Die Zählung erwartet einen Anstieg, und die Geschäftszahlen sind solide.' : 'Zählung und Zahlen gehen auseinander: Der Chart lässt einen Rückgang erwarten, obwohl die Geschäftszahlen solide sind.')
        : c.urteil === 'schwach' ? (auf ? 'Zählung und Zahlen gehen auseinander: Die Zählung erwartet einen Anstieg, die Geschäftszahlen stützen ihn aber nicht.' : 'Beides mahnt zur Vorsicht: Die Zählung erwartet einen Rückgang, und die Geschäftszahlen sind schwach.')
          : `Die Zählung erwartet einen ${auf ? 'Anstieg' : 'Rückgang'}; die Geschäftszahlen sprechen weder klar dafür noch dagegen.`;
    }
    return `<h3>Fundamental-Check ${c.urteil ? `<span class="${F[c.urteil]}">${c.urteil}</span>` : '<span class="leise klein">zu wenige Zahlen für ein Gesamturteil</span>'}</h3>
      <div class="fu-ampeln">${c.punkte.map(p => `<span title="${esc(p.regel)}"><i class="${p.note > 0 ? 'gut' : p.note < 0 ? 'schlecht' : 'mittel'}">${p.note > 0 ? '✓' : p.note < 0 ? '✗' : '○'}</i> ${esc(p.name)} <b>${esc(p.text)}</b></span>`).join('')}</div>
      ${satz ? `<p>${esc(satz)}</p>` : ''}
      <p class="leise klein">Einordnung nach festen Schwellen (beim Darüberfahren sichtbar), ohne Branchenvergleich. Keine Anlageempfehlung.${richtung ? ' Die Wellenzählung selbst bleibt davon unberührt.' : ''}</p>`;
  }

  /** Alle Kennzahlen als Raster */
  function kennzahlenHtml(f, esc) {
    const z = [], neu = (t, w, tipp) => { if (w && w !== '–') z.push(`<div title="${esc(tipp)}"><span>${esc(t)}</span><b>${esc(w)}</b></div>`); };
    neu('Marktkapitalisierung', gross(f.marktkap, f.w), 'Börsenwert: Kurs mal Anzahl aller Aktien.');
    neu('KGV', f.art === 'EQUITY' && f.kgv == null && f.eps != null && f.eps <= 0 ? 'Verlust' : zahl(f.kgv, 1), 'Kurs-Gewinn-Verhältnis der letzten 12 Monate: wie viele Jahresgewinne die Aktie kostet.');
    neu('KGV erwartet', zahl(f.kgvE, 1), 'Kurs-Gewinn-Verhältnis mit dem Gewinn, den Analysten für das nächste Jahr schätzen.');
    neu('KUV', zahl(f.kuv, 2), 'Kurs-Umsatz-Verhältnis: Börsenwert geteilt durch den Jahresumsatz.');
    neu('KBV', zahl(f.kbv, 2), 'Kurs-Buchwert-Verhältnis: Börsenwert geteilt durch das Eigenkapital.');
    neu('Gewinn je Aktie', f.eps == null ? '–' : zahl(f.eps, 2) + ' ' + f.w, 'Gewinn der letzten 12 Monate je Aktie.');
    neu('Dividendenrendite', f.div ? proz(f.div) : f.art === 'EQUITY' ? 'keine' : '–', 'Jährliche Dividende im Verhältnis zum Kurs.');
    if (f.exTag * 1000 > Date.now() - 550 * 864e5) neu('Dividendenabschlag', datum(f.exTag), 'Letzter bekannter Ex-Tag: Wer die Aktie vor diesem Tag hatte, bekam die Dividende.');
    neu('Umsatz (12 Monate)', gross(f.umsatz, f.fw), 'Umsatz der letzten 12 Monate in der Währung der Bilanz.');
    neu('Umsatzwachstum', proz(f.wachstum, true), 'Letztes Quartal gegenüber dem Vorjahresquartal.');
    neu('Nettomarge', proz(f.marge), 'Wie viel vom Umsatz als Gewinn übrig bleibt.');
    neu('Eigenkapitalrendite', proz(f.ekRendite), 'Gewinn im Verhältnis zum Eigenkapital.');
    neu('Verschuldungsgrad', f.schulden == null ? '–' : zahl(f.schulden, 0) + ' %', 'Schulden im Verhältnis zum Eigenkapital.');
    neu('Freier Cashflow', gross(f.fcf, f.fw), 'Geld, das nach laufenden Ausgaben und Investitionen übrig bleibt (12 Monate).');
    neu('Beta', zahl(f.beta, 2), 'Schwankung im Vergleich zum Gesamtmarkt: über 1 = schwankt stärker, unter 1 = ruhiger.');
    neu('Nächste Zahlen', datum(f.termin), 'Voraussichtlicher Termin der nächsten Quartalszahlen.');
    neu('Kursziel Analysten', f.ziel == null ? '–' : `${zahl(f.ziel, 2)} ${f.w}`, `Durchschnitt der Kursziele von ${f.analysten || '?'} Analysten` + (f.zielTief != null ? ` (Spanne ${zahl(f.zielTief, 2)} – ${zahl(f.zielHoch, 2)})` : '') + '. Eine Schätzung, oft zu optimistisch.');
    return z.length ? `<div class="fu-raster">${z.join('')}</div>` : '<p class="leise">Für diesen Wert liegen keine Kennzahlen vor.</p>';
  }
  function jahreHtml(f, esc) {
    if (f.jahre.length < 2) return '';
    return `<table class="fu-jahre"><thead><tr><th>Jahr</th><th class="z">Umsatz</th><th class="z">Gewinn</th></tr></thead><tbody>${f.jahre.map(j => `<tr><td>${esc(j.jahr)}</td><td class="z">${gross(j.umsatz, f.fw)}</td><td class="z ${j.gewinn < 0 ? 'minus' : ''}">${gross(j.gewinn, f.fw)}</td></tr>`).join('')}</tbody></table>`;
  }

  global.Fundamental = { laden, gemerkt, aufbereiten, check, checkHtml, kennzahlenHtml, jahreHtml };
})(window);
