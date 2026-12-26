/*
 * Elliott-Wellen – Rechenkern (Stufe 2: die App zählt selbst, prüft und rechnet; eigene Zählungen bleiben möglich).
 *  - Wellengrade und Beschriftung, Muster (Impuls, Diagonalen, ZigZag, Flat, Kombinationen, Dreieck)
 *  - Regelprüfung einer Zählung: harte Regeln (Verstoß = Zählung ungültig) und Richtwerte (übliche Fibonacci-Bereiche)
 *  - Zielzone der nächsten Welle, Invalidierung, Einstieg/Stopp, Kursziele, Projektion
 *  - Kerzen je Zeitebene, Wendepunkte (ZigZag-Filter), MACD, RSI, Divergenzen
 *  Alle Fibonacci-Rechnungen wahlweise logarithmisch. Die Ergebnisse sind Hinweise nach der Methode, keine Empfehlung.
 */
(function (global) {
  'use strict';

  // ---------- Wellengrade ----------
  const ROM = ['', 'I', 'II', 'III', 'IV', 'V'];
  const GRADE = [
    { name: 'Grand Supercycle', k: '[]', z: 'R', b: 'k', farbe: '#ff8a65' },
    { name: 'Supercycle', k: '()', z: 'R', b: 'k', farbe: '#fff176' },
    { name: 'Cycle', k: '', z: 'R', b: 'k', farbe: '#ce93d8' },
    { name: 'Primary', k: '[]', z: 'N', b: 'G', farbe: '#64b5f6' },
    { name: 'Intermediate', k: '()', z: 'N', b: 'G', farbe: '#ffb74d' },
    { name: 'Minor', k: '', z: 'N', b: 'G', farbe: '#81c784' },
    { name: 'Minute', k: '[]', z: 'r', b: 'k', farbe: '#f06292' },
    { name: 'Minuette', k: '()', z: 'r', b: 'k', farbe: '#4dd0e1' },
    { name: 'Sub-Minuette', k: '', z: 'r', b: 'k', farbe: '#bcaaa4' }
  ];
  const MUSTER = {
    impuls: { name: 'Impuls (1-2-3-4-5)', wellen: 5, zahl: true },
    diag_f: { name: 'Führende Diagonale (in Welle 1)', wellen: 5, zahl: true },
    diag_e: { name: 'Beendende Diagonale (in Welle 5 oder C)', wellen: 5, zahl: true },
    zigzag: { name: 'ZigZag (A-B-C, 5-3-5)', wellen: 3, b: 'ABC' },
    flat: { name: 'Flat (A-B-C, 3-3-5)', wellen: 3, b: 'ABC' },
    wxy: { name: 'Doppelte Korrektur (W-X-Y)', wellen: 3, b: 'WXY' },
    wxyxz: { name: 'Dreifache Korrektur (W-X-Y-X-Z)', wellen: 5, b: 'WXYXZ' },
    dreieck: { name: 'Dreieck (A-B-C-D-E)', wellen: 5, b: 'ABCDE' }
  };
  /** Beschriftung der Welle i (1 …) eines Musters im Grad g */
  function etikett(g, muster, i) {
    const G = GRADE[g] || GRADE[5], M = MUSTER[muster];
    let s;
    if (M.zahl) s = G.z === 'N' ? String(i) : G.z === 'R' ? ROM[i] : ROM[i].toLowerCase();
    else { s = M.b[i - 1] || '?'; if (G.b === 'k') s = s.toLowerCase(); }
    return G.k ? G.k[0] + s + G.k[1] : s;
  }

  // ---------- Rechnen auf einer Zählung ----------
  /** Messwerkzeug: Preise P[0..], linear oder logarithmisch; null0 = Start bei Preis 0 (erster Zyklus) */
  function werkzeug(z, log) {
    const P = z.punkte.map((q, i) => (i === 0 && z.null0 ? 0 : q.p));
    const lg = !!log && P.every(p => p > 0);
    const f = v => (lg ? Math.log(v) : v), fi = v => (lg ? Math.exp(v) : v);
    const L = (i, j) => f(P[j]) - f(P[i]);
    const q = (i, j, k, l) => Math.abs(L(i, j)) / (Math.abs(L(k, l)) || 1e-12);
    return {
      P, lg, L, q, f, fi,
      ret: (s, e, r) => fi(f(P[e]) - r * (f(P[e]) - f(P[s]))),      // Rücklauf der Bewegung s→e um r
      exp: (a, b, c, r) => fi(f(P[c]) + r * (f(P[b]) - f(P[a])))     // Länge a→b mal r, angesetzt an c
    };
  }
  const pz = v => (v * 100).toFixed(1).replace('.', ',') + ' %';
  const bereichText = (lo, hi) => lo === hi ? pz(lo) : pz(lo) + ' – ' + pz(hi);

  /** Regeln einer Zählung. Ergebnis: [{stufe:'hart'|'richt'|'info', ok, text, tipp}] */
  function regeln(z, log) {
    const W = werkzeug(z, log), { P, L, q } = W, m = P.length, M = MUSTER[z.muster], r = [];
    if (m < 2) return r;
    const d = Math.sign(L(0, 1)) || 1;
    const lab = i => etikett(z.grad, z.muster, i);
    const hart = (ok, text, tipp) => r.push({ stufe: 'hart', ok: !!ok, text, tipp });
    const info = (text, tipp) => r.push({ stufe: 'info', ok: true, text, tipp });
    const richt = (name, wert, lo, hi, tipp) => r.push({ stufe: 'richt', ok: wert >= lo - 1e-9 && wert <= hi + 1e-9,
      text: `${name}: ${pz(wert)} (üblich ${bereichText(lo, hi)})`, tipp, wert, lo, hi });
    // Richtung: Wellen wechseln sich ab
    for (let k = 1; k < m; k++) {
      const soll = k % 2 ? d : -d;
      if (Math.sign(L(k - 1, k)) !== soll) hart(false, `Welle ${lab(k)} läuft in die falsche Richtung`, 'Die Wellen eines Musters wechseln sich in der Richtung ab.');
    }
    const ab = k => (d > 0 ? 'unter' : 'über');
    if (z.muster === 'impuls' || z.muster === 'diag_f' || z.muster === 'diag_e') {
      const diag = z.muster !== 'impuls', fuehr = z.muster === 'diag_f';
      if (m >= 3) {
        hart(z.null0 || d * (P[2] - P[0]) > 0, `Welle ${lab(2)} fällt nicht ${ab()} den Start von Welle ${lab(1)}`, 'Eine Welle 2 nimmt höchstens 99,99 % der Welle 1 zurück. Ausnahme: erster Zyklus nach dem Börsengang (Haken „Start bei 0“).');
        richt(`Rücklauf ${lab(2)}`, q(1, 2, 0, 1), 0.5, 0.786, `Wie weit Welle ${lab(2)} die Welle ${lab(1)} zurückgenommen hat. Häufig 61,8–78,6 %.`);
      }
      if (m >= 4) {
        hart(d * (P[3] - P[1]) > 0, `Welle ${lab(3)} übertrifft das Ende von Welle ${lab(1)}`, 'Welle 3 muss über das Hoch (bzw. unter das Tief) von Welle 1 hinauslaufen.');
        if (!diag) {
          hart(q(2, 3, 0, 1) >= 1 - 1e-9, `Welle ${lab(3)} ist mindestens so lang wie Welle ${lab(1)}`, 'Im klassischen Impuls erreicht Welle 3 mindestens 100 % der Welle 1.');
          richt(`Länge ${lab(3)} zu ${lab(1)}`, q(2, 3, 0, 1), 1.618, 2.618, 'Expansion: Länge der Welle 3 im Verhältnis zur Welle 1. Häufig 161,8–223,6 %; verlängerte Wellen 3 laufen bis 261,8–361,8 % und weiter.');
        } else richt(`Länge ${lab(3)} zu ${lab(1)}`, q(2, 3, 0, 1), fuehr ? 0.618 : 0.5, fuehr ? 0.786 : 1.0, 'In Diagonalen ist Welle 3 meist kürzer als Welle 1. Häufig 61,8 %.');
      }
      if (m >= 5) {
        if (!diag) {
          hart(d * (P[4] - P[1]) > 0, `Welle ${lab(4)} bleibt außerhalb des Bereichs von Welle ${lab(1)}`, 'Im Impuls darf Welle 4 nicht in den Kursbereich der Welle 1 eintauchen (Aufwärts: Tief 4 über Hoch 1).');
          richt(`Rücklauf ${lab(4)}`, q(3, 4, 2, 3), 0.236, 0.5, 'Wie weit Welle 4 die Welle 3 zurückgenommen hat. Häufig 38,2–50 %.');
          if (q(3, 4, 2, 3) > 0.5) info(`Welle ${lab(4)} korrigiert mehr als 50 % – Welle ${lab(5)} fällt dann oft kurz aus`, 'Tiefe Wellen 4 erhöhen die Gefahr einer verkürzten Welle 5.');
        } else {
          hart(d * (P[4] - P[1]) < 0, `Welle ${lab(4)} taucht in den Bereich von Welle ${lab(1)} ein`, 'In einer Diagonale muss Welle 4 den Kursbereich der Welle 1 berühren bzw. schneiden.');
          richt(`Rücklauf ${lab(4)}`, q(3, 4, 2, 3), 0.5, 0.786, 'In Diagonalen korrigiert Welle 4 meist 50–78,6 % der Welle 3, häufig 61,8 %.');
        }
      }
      if (m >= 6) {
        const l1 = Math.abs(L(0, 1)), l3 = Math.abs(L(2, 3)), l5 = Math.abs(L(4, 5));
        hart(!(l3 < l1 && l3 < l5), `Welle ${lab(3)} ist nicht die kürzeste der Wellen ${lab(1)}, ${lab(3)}, ${lab(5)}`, 'Grundregel: Welle 3 ist nie die kürzeste Impulswelle.');
        if (!diag) {
          const e5 = q(4, 5, 0, 3);
          richt(`Welle ${lab(5)} (gemessen an Start ${lab(1)} bis Ende ${lab(3)})`, e5, 0.382, 0.618, 'Expansion der Welle 5 über die Strecke Start 1 → Ende 3, angesetzt am Ende von Welle 4. Häufigstes Ziel 61,8 %; verlängerte Wellen 5 erreichen 100 % und mehr.');
          if (d * (P[5] - P[3]) <= 0) info(`Welle ${lab(5)} erreicht das Extrem von Welle ${lab(3)} nicht (verkürzte Welle 5)`, 'Kommt selten vor, meist nach starken Nachrichten.');
        } else {
          hart(fuehr ? l5 <= l3 : l5 < l3, `Welle ${lab(5)} ist kürzer als Welle ${lab(3)}`, 'In einer (kontrahierenden) Diagonale bleibt Welle 5 kürzer als Welle 3.');
          richt(`Länge ${lab(5)} zu ${lab(3)}`, l5 / (l3 || 1e-12), 0.618, fuehr ? 0.887 : 0.9999, 'Häufig 61,8 %.');
          if (fuehr) hart(l1 >= l3 && l1 >= l5, `Welle ${lab(1)} ist die längste Welle der Diagonale`, 'In der führenden Diagonale ist Welle 1 die längste, die folgenden werden kürzer.');
          else if (!(l1 >= l3 && l3 >= l5)) info('Die Wellen 1, 3, 5 werden nicht der Reihe nach kürzer', 'In beendenden Diagonalen ist Welle 1 meist die längste.');
        }
      }
    } else if (z.muster === 'zigzag' || z.muster === 'flat') {
      const flat = z.muster === 'flat';
      if (m >= 3) {
        const rb = q(1, 2, 0, 1);
        if (!flat) {
          hart(rb < 1, `Welle ${lab(2)} bleibt unter 100 % von Welle ${lab(1)}`, 'Läuft B über den Start von A hinaus, ist es kein ZigZag (eher ein Flat).');
          richt(`Rücklauf ${lab(2)}`, rb, 0.382, 0.786, 'Welle B im ZigZag: häufig 61,8 % der Welle A, bei sehr schwankenden Werten bis 88,7 %.');
        } else {
          hart(rb >= 0.887 - 1e-9, `Welle ${lab(2)} erreicht mindestens 88,7 % von Welle ${lab(1)}`, 'Im Flat muss Welle B mindestens 88,7 % der Welle A zurücklaufen.');
          hart(rb <= 1.618 + 1e-9, `Welle ${lab(2)} bleibt unter 161,8 % von Welle ${lab(1)}`, 'Läuft B über 161,8 % hinaus, ist das Flat hinfällig – dann eher eine neue Impulswelle prüfen.');
          richt(`Rücklauf ${lab(2)}`, rb, 0.887, 1.382, 'Welle B im Flat: häufig 138,2 % der Welle A (überschießende B-Welle).');
        }
      }
      if (m >= 4) {
        richt(`Länge ${lab(3)} zu ${lab(1)}`, q(2, 3, 0, 1), 0.618, flat ? 2.618 : 1.618, 'Welle C im Verhältnis zu Welle A, angesetzt am Ende von B. Häufigstes Ziel 100 %.');
        const ueber = d * (P[3] - P[1]) > 0;
        if (flat) info(q(1, 2, 0, 1) < 1 ? 'Form: Regular Flat' : ueber ? 'Form: Expanded Flat (häufigste Form)' : 'Form: Running Flat (selten, in starken Trends)', 'Regular: B etwa bei 100 %. Expanded: B über den Start von A, C über das Ende von A hinaus. Running: B darüber, C erreicht das Ende von A nicht.');
        else if (!ueber) info(`Welle ${lab(3)} erreicht das Ende von Welle ${lab(1)} nicht (verkürzte C-Welle)`, 'Kommt vor, ist aber die Ausnahme.');
      }
    } else if (z.muster === 'wxy' || z.muster === 'wxyxz') {
      if (m >= 3) {
        hart(q(1, 2, 0, 1) <= 0.887 + 1e-9, `Welle ${lab(2)} bleibt bei höchstens 88,7 % von Welle ${lab(1)}`, 'Welle X nimmt höchstens 88,7 % der Welle W zurück. Ein überschießendes X wird hier bewusst nicht zugelassen.');
        richt(`Rücklauf ${lab(2)}`, q(1, 2, 0, 1), 0.382, 0.887, 'Welle X: häufig 61,8 % der Welle W.');
      }
      if (m >= 4) richt(`Länge ${lab(3)} zu ${lab(1)}`, q(2, 3, 0, 1), 0.618, 1.618, 'Welle Y im Verhältnis zu W, angesetzt am Ende von X. Häufig 100 %; bei sehr schwankenden Werten bis 261,8 %.');
      if (m >= 5) {
        hart(q(3, 4, 2, 3) <= 0.887 + 1e-9, `Welle ${lab(4)} bleibt bei höchstens 88,7 % von Welle ${lab(3)}`, 'Auch das zweite X nimmt höchstens 88,7 % der vorigen Welle zurück.');
        richt(`Rücklauf ${lab(4)}`, q(3, 4, 2, 3), 0.382, 0.887, 'Häufig 61,8 %.');
      }
      if (m >= 6) richt(`Welle ${lab(5)} (gemessen an Start ${lab(1)} bis Ende ${lab(3)})`, q(4, 5, 0, 3), 0.618, 1.618, 'Welle Z: Strecke Start W → Ende Y, angesetzt am Ende des zweiten X. Häufig 61,8–100 %.');
    } else if (z.muster === 'dreieck') {
      if (m >= 3) {
        const expand = q(1, 2, 0, 1) > 1;
        info(expand ? 'Form: expandierendes Dreieck (sehr selten)' : 'Form: kontrahierendes Dreieck', 'Kontrahierend: die Wellen werden kürzer, die Begrenzungslinien laufen zusammen. Expandierend: sie werden länger.');
        for (let k = 2; k < m; k++) {
          const v = q(k - 1, k, k - 2, k - 1);
          if (expand) { hart(v >= 1 - 1e-9, `Welle ${lab(k)} ist länger als Welle ${lab(k - 1)}`, 'Im expandierenden Dreieck erreicht jede Welle 100–261,8 % der vorigen.'); richt(`Länge ${lab(k)} zu ${lab(k - 1)}`, v, 1, 2.618); }
          else {
            hart(v >= 0.236 - 1e-9 && v <= 1 + 1e-9, `Welle ${lab(k)} liegt bei 23,6–100 % von Welle ${lab(k - 1)}`, 'Im kontrahierenden Dreieck erreicht jede Welle mindestens 23,6 % der vorigen und wird nicht länger.');
            richt(`Länge ${lab(k)} zu ${lab(k - 1)}`, v, 0.236, 0.887);
          }
        }
        if (!expand && m >= 4) {
          const la = Math.abs(L(0, 1));
          hart([2, 3, 4, 5].filter(k => k < m).every(k => Math.abs(L(k - 1, k)) <= la), `Welle ${lab(1)} ist die längste Welle des Dreiecks`, 'Im kontrahierenden Dreieck ist Welle A die längste.');
        }
      }
    }
    if (m - 1 > M.wellen) hart(false, `Zu viele Punkte: das Muster hat nur ${M.wellen} Wellen`);
    return r;
  }

  /**
   * Zielbereich der nächsten Welle (Tabelle der üblichen Fibonacci-Bereiche).
   *  Ergebnis: { art:'ret'|'exp', idx:[…], bereich:[lo,hi], kern:[lo,hi], stufen:[…], inv:{punkt|r, text} } oder null
   */
  function regelNaechste(muster, m) {
    const R = (s, e, bereich, kern, stufen, inv) => ({ art: 'ret', idx: [s, e], bereich, kern, stufen, inv });
    const E = (a, b, c, bereich, kern, stufen, inv) => ({ art: 'exp', idx: [a, b, c], bereich, kern, stufen, inv });
    const P = (i, text) => ({ punkt: i, text });
    // Nach abgeschlossener A-B-C-Korrektur: der übergeordnete Trend setzt sich fort, zuerst zurück zum Start von A
    const NACH_KORR = R(0, 3, [0.618, 1], [0.786, 1], [0.382, 0.618, 0.786, 1, 1.272, 1.618], P(3, 'Ende von C'));
    switch (muster) {
      case 'impuls':
        if (m === 2) return R(0, 1, [0.5, 0.786], [0.618, 0.786], [0.382, 0.5, 0.618, 0.786, 0.887], P(0, 'Start von Welle 1'));
        if (m === 3) return E(0, 1, 2, [1.618, 2.618], [1.618, 2.236], [1, 1.618, 2, 2.236, 2.618, 3.618], P(0, 'Start von Welle 1'));
        if (m === 4) return R(2, 3, [0.236, 0.5], [0.382, 0.5], [0.236, 0.382, 0.5, 0.618], P(1, 'Ende von Welle 1'));
        if (m === 5) return E(0, 3, 4, [0.382, 0.618], [0.618, 0.618], [0.382, 0.618, 1, 1.618], P(1, 'Ende von Welle 1'));
        if (m === 6) return R(0, 5, [0.382, 0.5], [0.382, 0.5], [0.236, 0.382, 0.5, 0.618, 0.786], P(5, 'Ende von Welle 5'));
        return null;
      case 'diag_f': case 'diag_e': {
        const f = muster === 'diag_f';
        if (m === 2) return R(0, 1, [0.5, 0.786], [0.618, 0.618], [0.5, 0.618, 0.786], P(0, 'Start von Welle 1'));
        if (m === 3) return E(0, 1, 2, f ? [0.618, 0.786] : [0.5, 1.0], [0.618, 0.618], [0.5, 0.618, 0.786, 1], P(0, 'Start von Welle 1'));
        if (m === 4) return R(2, 3, [0.5, 0.786], [0.618, 0.618], [0.5, 0.618, 0.786], P(2, 'Ende von Welle 2'));
        if (m === 5) return E(2, 3, 4, f ? [0.618, 0.887] : [0.618, 0.9999], [0.618, 0.618], [0.618, 0.786, 0.887], { r: 1, text: 'Welle 5 länger als Welle 3' });
        if (m === 6) return R(0, 5, [0.382, 0.5], [0.382, 0.5], [0.382, 0.5, 0.618, 1], P(5, 'Ende von Welle 5'));
        return null;
      }
      case 'zigzag':
        if (m === 2) return R(0, 1, [0.382, 0.786], [0.618, 0.618], [0.382, 0.5, 0.618, 0.786, 0.887], P(0, 'Start von A'));
        if (m === 3) return E(0, 1, 2, [0.618, 1.618], [1, 1], [0.618, 1, 1.382, 1.618], P(2, 'Ende von B'));
        if (m === 4) return NACH_KORR;
        return null;
      case 'flat':
        if (m === 2) return R(0, 1, [0.887, 1.382], [1.382, 1.382], [0.887, 1, 1.236, 1.382, 1.618], { r: 1.618, text: '161,8 % von A' });
        if (m === 3) return E(0, 1, 2, [0.618, 1.618], [1, 1.272], [0.618, 1, 1.272, 1.618, 2.618], P(2, 'Ende von B'));
        if (m === 4) return NACH_KORR;
        return null;
      case 'wxy': case 'wxyxz':
        if (m === 2) return R(0, 1, [0.382, 0.887], [0.618, 0.618], [0.382, 0.5, 0.618, 0.786, 0.887], { r: 0.887, text: '88,7 % von W' });
        if (m === 3) return E(0, 1, 2, [0.618, 1.618], [1, 1], [0.618, 1, 1.618, 2.618], P(2, 'Ende von X'));
        if (muster === 'wxyxz' && m === 4) return R(2, 3, [0.382, 0.887], [0.618, 0.618], [0.382, 0.5, 0.618, 0.786, 0.887], { r: 0.887, text: '88,7 % von Y' });
        if (muster === 'wxyxz' && m === 5) return E(0, 3, 4, [0.618, 1.618], [0.618, 1], [0.618, 1, 1.618], P(4, 'Ende des zweiten X'));
        return null;
      case 'dreieck':
        if (m >= 2 && m <= 5) return R(m - 2, m - 1, [0.236, 0.887], [0.618, 0.786], [0.236, 0.382, 0.5, 0.618, 0.786, 0.887], P(m - 2, 'Start der vorigen Welle'));
        return null;
    }
    return null;
  }

  /**
   * Nächste Welle einer Zählung: Zone, Invalidierung, Einstieg/Stopp, Kursziele.
   *  Ergebnis null oder { welle, richtung, zone:[u,o], kern:[u,o], stufen:[{r,preis}], inv:{preis,text}, seite:'kauf'|'verkauf', einstieg, stopp, t0 }
   */
  function naechste(z, log) {
    const m = z.punkte.length;
    const n = regelNaechste(z.muster, m);
    if (!n || m < 2) return null;
    const W = werkzeug(z, log);
    if (!W.lg && z.punkte.every(q => q.p > 0)) {   // Kurse unter null gibt es nicht: diese Zählung dann in Prozent rechnen
      const pr = r => n.art === 'ret' ? W.ret(n.idx[0], n.idx[1], r) : W.exp(n.idx[0], n.idx[1], n.idx[2], r);
      if ([...n.bereich, ...(n.inv.r ? [n.inv.r] : [])].some(r => pr(r) <= 0)) return naechste({ ...z, null0: false }, true);
    }
    const preis = r => n.art === 'ret' ? W.ret(n.idx[0], n.idx[1], r) : W.exp(n.idx[0], n.idx[1], n.idx[2], r);
    const sortiert = (a, b) => [Math.min(a, b), Math.max(a, b)];
    const zone = sortiert(preis(n.bereich[0]), preis(n.bereich[1])), kern = sortiert(preis(n.kern[0]), preis(n.kern[1]));
    const letzt = W.P[m - 1], mitte = (kern[0] + kern[1]) / 2;
    const richtung = Math.sign(mitte - letzt) || 1;
    const inv = n.inv.punkt != null ? { preis: W.P[n.inv.punkt], text: n.inv.text } : { preis: preis(n.inv.r), text: n.inv.text };
    const seite = richtung < 0 ? 'kauf' : 'verkauf';
    const M = MUSTER[z.muster];
    const welle = m - 1 < M.wellen ? etikett(z.grad, z.muster, m) : (M.zahl ? 'Korrektur danach' : 'Bewegung danach');
    // Dauer der nächsten Welle grob schätzen (für die Projektion): wie die Bezugsbewegung
    const tt = z.punkte.map(p => p.t);
    const dauer = n.art === 'ret' ? (tt[n.idx[1]] - tt[n.idx[0]]) * 0.618 : (tt[n.idx[1]] - tt[n.idx[0]]);
    return {
      welle, richtung, zone, kern, mitte, inv, seite,
      stufen: n.stufen.map(r => ({ r, preis: preis(r) })).filter(x => x.preis > 0),
      einstieg: seite === 'kauf' ? zone[1] : zone[0],
      stopp: seite === 'kauf' ? zone[0] * 0.99 : zone[1] * 1.01,
      art: n.art, bereich: n.bereich, kernR: n.kern,
      t0: tt[m - 1], dauer: Math.max(5, Math.abs(dauer))
    };
  }

  /** Projektion: zwei Schritte voraus (Mitte des Kernbereichs), für den Pfeilpfad */
  function projektion(z, log) {
    const pfad = [{ t: z.punkte[z.punkte.length - 1].t, p: z.punkte[z.punkte.length - 1].p }];
    let zz = z;
    for (let s = 0; s < 2; s++) {
      const n = naechste(zz, log);
      if (!n || zz.punkte.length - 1 >= MUSTER[zz.muster].wellen) break;
      const t = pfad[pfad.length - 1].t + n.dauer;
      pfad.push({ t, p: n.mitte });
      zz = { ...zz, punkte: [...zz.punkte, { t, p: n.mitte }] };
    }
    return pfad;
  }

  // ---------- Kursreihen ----------
  /** Tageskurse {t:[Tag seit 1970], c:[], h?:[], l?:[]} zu Kerzen je Zeitebene ('T','W','M'): [{t, h, l, c}] */
  function kerzen(reihe, ebene) {
    const r = [];
    const schluessel = t => ebene === 'W' ? t - ((t + 3) % 7) : ebene === 'M' ? new Date(t * 864e5).toISOString().slice(0, 7) : t;   // Woche ab Montag (1.1.1970 war Donnerstag)
    let k = null, kk = null;
    for (let i = 0; i < reihe.t.length; i++) {
      const s = schluessel(reihe.t[i]), c = reihe.c[i];
      if (c == null || !isFinite(c)) continue;
      const h = reihe.h && isFinite(reihe.h[i]) ? Math.max(reihe.h[i], c) : c, l = reihe.l && isFinite(reihe.l[i]) && reihe.l[i] > 0 ? Math.min(reihe.l[i], c) : c;
      if (s !== kk) { k = { t: reihe.t[i], h, l, c }; r.push(k); kk = s; }
      else { k.t = reihe.t[i]; k.h = Math.max(k.h, h); k.l = Math.min(k.l, l); k.c = c; }
    }
    return r;
  }

  /** Wendepunkte mit Mindestbewegung pct (z. B. 0.1 = 10 %): [{i, t, p, typ:'H'|'T', offen}] */
  function wendepunkte(k, pct) {
    if (k.length < 3) return [];
    const r = [];
    let typ = null, ei = 0, hi = 0, lo = 0;
    for (let i = 1; i < k.length; i++) {
      if (typ === null) {
        if (k[i].h > k[hi].h) hi = i;
        if (k[i].l < k[lo].l) lo = i;
        if (k[hi].h >= k[lo].l * (1 + pct) && hi > lo) { r.push({ i: lo, t: k[lo].t, p: k[lo].l, typ: 'T' }); typ = 'H'; ei = hi; }
        else if (k[lo].l <= k[hi].h / (1 + pct) && lo > hi) { r.push({ i: hi, t: k[hi].t, p: k[hi].h, typ: 'H' }); typ = 'T'; ei = lo; }
        continue;
      }
      if (typ === 'H') {
        if (k[i].h >= k[ei].h) ei = i;
        else if (k[i].l <= k[ei].h / (1 + pct)) { r.push({ i: ei, t: k[ei].t, p: k[ei].h, typ: 'H' }); typ = 'T'; ei = i; }
      } else {
        if (k[i].l <= k[ei].l) ei = i;
        else if (k[i].h >= k[ei].l * (1 + pct)) { r.push({ i: ei, t: k[ei].t, p: k[ei].l, typ: 'T' }); typ = 'H'; ei = i; }
      }
    }
    if (typ) r.push({ i: ei, t: k[ei].t, p: typ === 'H' ? k[ei].h : k[ei].l, typ, offen: true });
    return r;
  }

  // ---------- Indikatoren ----------
  function ema(werte, n) {
    const a = 2 / (n + 1), r = new Array(werte.length).fill(null);
    let e = null;
    for (let i = 0; i < werte.length; i++) {
      const v = werte[i]; if (v == null) continue;
      e = e == null ? v : e + a * (v - e); r[i] = e;
    }
    return r;
  }
  function macd(c, f = 12, s = 26, sig = 9) {
    const ef = ema(c, f), es = ema(c, s);
    const linie = c.map((_, i) => (i >= s - 1 ? ef[i] - es[i] : null));
    const start = linie.findIndex(v => v != null);
    const sg = start < 0 ? linie.map(() => null) : [...new Array(start).fill(null), ...ema(linie.slice(start), sig)];
    return { linie, signal: sg, hist: linie.map((v, i) => (v == null || sg[i] == null ? null : v - sg[i])) };
  }
  function rsi(c, n = 14) {
    const r = new Array(c.length).fill(null);
    let auf = 0, ab = 0;
    for (let i = 1; i < c.length; i++) {
      const d = c[i] - c[i - 1], u = Math.max(d, 0), o = Math.max(-d, 0);
      if (i <= n) { auf += u / n; ab += o / n; if (i === n) r[i] = ab === 0 ? 100 : 100 - 100 / (1 + auf / ab); continue; }
      auf = (auf * (n - 1) + u) / n; ab = (ab * (n - 1) + o) / n;
      r[i] = ab === 0 ? 100 : 100 - 100 / (1 + auf / ab);
    }
    return r;
  }
  /** Divergenzen an den letzten beiden Hochs bzw. Tiefs: [{art:'baerisch'|'bullisch', ind, a, b}] (a, b = Wendepunkte) */
  function divergenzen(wp, ind, name) {
    const r = [], fest = wp.filter(x => ind[x.i] != null);
    for (const typ of ['H', 'T']) {
      const l = fest.filter(x => x.typ === typ).slice(-2);
      if (l.length < 2) continue;
      const [a, b] = l;
      if (typ === 'H' && b.p > a.p && ind[b.i] < ind[a.i]) r.push({ art: 'baerisch', ind: name, a, b });
      if (typ === 'T' && b.p < a.p && ind[b.i] > ind[a.i]) r.push({ art: 'bullisch', ind: name, a, b });
    }
    return r;
  }

  // ---------- Automatische Zählung (Stufe 2) ----------
  /*
   * Die App sucht selbst nach Zählungen, die beim aktuellen Kurs enden:
   *  1. Wendepunkte in mehreren Größen (feine bis grobe Filter) bestimmen.
   *  2. Rückwärts vom letzten (bzw. vorletzten) Wendepunkt alle Folgen von 3–6 Punkten bilden,
   *     bei denen jeder Punkt das Extrem zwischen seinen Nachbarn ist.
   *  3. Jede Folge als Impuls, beendende Diagonale, ZigZag oder Flat prüfen: harte Regeln müssen halten,
   *     die laufende Welle darf ihre Grenze (z. B. Start von Welle 1) noch nicht verletzt haben.
   *  4. Bewerten: Nähe zu den üblichen Fibonacci-Verhältnissen, Vollständigkeit des Musters,
   *     Größe (Zeit und Kursspanne), stimmige Wellendauern. Beste = Primär, eine andere = Alternativ.
   */
  const VORRANG = { impuls: { 6: 1, 5: 0.95, 4: 0.9, 3: 0.65 }, diag_e: { 6: 0.62 }, zigzag: { 4: 0.85, 3: 0.62 }, flat: { 4: 0.74, 3: 0.52 } };
  function gradFuer(tage) {
    const j = tage / 365.25;
    return j >= 25 ? 1 : j >= 8 ? 2 : j >= 2.5 ? 3 : j >= 0.75 ? 4 : j >= 0.2 ? 5 : j >= 0.05 ? 6 : 7;
  }
  /** Spannen-Extrem in O(1) (Sparse Table) */
  function spannen(werte, fn) {
    const T = [werte.slice()];
    for (let s = 1; (1 << s) <= werte.length; s++) {
      const v = T[s - 1], h = 1 << (s - 1), n = [];
      for (let i = 0; i + (1 << s) <= werte.length; i++) n.push(fn(v[i], v[i + h]));
      T.push(n);
    }
    return (a, b) => { if (a > b) return null; const s = 31 - Math.clz32(b - a + 1); return fn(T[s][a], T[s][b - (1 << s) + 1]); };
  }
  function richtNote(r) {
    const xs = r.filter(x => x.stufe === 'richt');
    if (!xs.length) return 0.55;
    return xs.reduce((s, x) => {
      if (x.ok) return s + 1;
      const d = x.wert < x.lo ? Math.log(x.lo / Math.max(x.wert, 1e-6)) : Math.log(x.wert / x.hi);
      return s + Math.exp(-d / 0.3);
    }, 0) / xs.length;
  }
  /** Wellen eines Musters dauern ähnlich lange: keine Welle viel kürzer oder viel länger als die übrigen */
  function zeitNote(t) {
    const D = t.slice(1).map((v, i) => Math.max(1, v - t[i])), s = D.slice().sort((a, b) => a - b), med = s[s.length >> 1];
    return D.reduce((a, d) => { const r = d / med; return a + (r < 0.2 ? r / 0.2 : r > 5 ? 5 / r : 1); }, 0) / D.length;
  }
  function zeitOk(t) {
    const D = t.slice(1).map((v, i) => Math.max(1, v - t[i])), s = D.slice().sort((a, b) => a - b), med = s[s.length >> 1];
    return D.every(d => d <= 6 * med && d >= med / 6);
  }
  /** Darf die laufende Welle (Extrem x nach dem letzten Punkt) noch zur Zählung passen? */
  function offenOk(muster, P, x, log) {
    const n = P.length, d = Math.sign(P[1] - P[0]) || 1;
    if (muster === 'impuls' || muster === 'diag_e') {
      if (n === 2 || n === 6) return d * (x - P[0]) > 0;        // Welle 2 bzw. Korrektur danach: nicht unter den Start
      if (n === 4 && muster === 'impuls') return d * (x - P[1]) > 0;   // Welle 4 nicht in Welle 1
      return true;
    }
    if (muster === 'zigzag' && n === 2) return d * (x - P[0]) > 0;
    if (muster === 'flat' && n === 2) { const f = v => (log ? Math.log(v) : v); return Math.abs(f(x) - f(P[1])) <= 1.618 * Math.abs(f(P[1]) - f(P[0])); }
    return true;
  }

  /**
   * Automatische Zählungen für Kerzen k (ab tStart). Ergebnis: [{muster, grad, punkte, alt, prozent, note, auto:true}]
   * (höchstens zwei: Primär und Alternativ) – leer, wenn nichts Stimmiges gefunden wird.
   */
  function autoZaehlen(kAlle, log, opt = {}) {
    const i0 = Math.max(0, kAlle.findIndex(x => x.t >= (opt.tStart ?? -Infinity)));
    const k = kAlle.slice(i0);
    if (k.length < 25) return [];
    const ende = k.length - 1, gesamtT = k[ende].t - k[0].t;
    const lg = !!log && k.every(x => x.l > 0), f = v => (lg ? Math.log(v) : v);
    const hiIn = spannen(k.map(x => x.h), Math.max), loIn = spannen(k.map(x => x.l), Math.min);
    const gesamtP = f(hiIn(0, ende)) - f(loIn(0, ende)) || 1;
    const idxZeit = t => { let a = 0, b = ende; while (a < b) { const m = (a + b) >> 1; if (k[m].t < t) a = m + 1; else b = m; } return a; };
    const eps = 1e-9, kand = new Map();

    for (const pct of [0.04, 0.06, 0.09, 0.13, 0.19, 0.27, 0.38, 0.55]) {
      let wp = wendepunkte(k, pct);
      if (wp.length < 4) continue;
      if (wp.length > 40) wp = wp.slice(-40);
      const N = wp.length;
      const extremOk = (j, links, rechtsI) => wp[j].typ === 'H' ? hiIn(links, rechtsI) <= wp[j].p + eps : loIn(links, rechtsI) >= wp[j].p - eps;

      const bewerten = seq => {
        const n = seq.length, pts = seq.map(i => ({ t: wp[i].t, p: wp[i].p, typ: wp[i].typ })), P = pts.map(q => q.p);
        const d = Math.sign(P[1] - P[0]) || 1, span = pts[n - 1].t - pts[0].t;
        if (span <= 0) return;
        // Mindestgröße: jede Welle mindestens 2 Kerzen, das Muster mindestens 15 (bei kurzen Reihen weniger)
        for (let j = 1; j < n; j++) if (wp[seq[j]].i - wp[seq[j - 1]].i < 2) return;
        if (wp[seq[n - 1]].i - wp[seq[0]].i < Math.min(15, ende / 4)) return;
        const naechsteRichtung = n % 2 === 1 ? d : -d, li = wp[seq[n - 1]].i;
        const x = li < ende ? (naechsteRichtung > 0 ? hiIn(li + 1, ende) : loIn(li + 1, ende)) : P[n - 1];
        for (const muster of Object.keys(VORRANG)) {
          const b = VORRANG[muster][n]; if (!b) continue;
          // Start: Extrem auch ein Stück vor der Zählung (Impuls: halbe Länge, Korrektur: ganze Länge davor)
          const vor = idxZeit(pts[0].t - span * (muster === 'impuls' || muster === 'diag_e' ? 0.5 : 1));
          const sI = wp[seq[0]].i, s1 = wp[seq[1]].i;
          if (d > 0 ? loIn(vor, s1) < P[0] - eps : hiIn(vor, s1) > P[0] + eps) continue;
          if (!offenOk(muster, P, x, lg)) continue;
          // Korrekturen brauchen eine vorausgehende größere Bewegung, die sie nur teilweise zurücknehmen
          let kontext = 1;
          if (muster === 'zigzag' || muster === 'flat') {
            if (pts[0].t - span < k[0].t) continue;
            const w0 = idxZeit(pts[0].t - 2 * span);
            const vorExt = d < 0 ? loIn(w0, sI) : hiIn(w0, sI);
            const vorAmp = Math.abs(f(P[0]) - f(vorExt));
            const korrAmp = Math.abs(f(P[0]) - f(d < 0 ? Math.min(...P, x) : Math.max(...P, x)));
            if (!vorAmp || korrAmp > vorAmp) continue;
            const rr = korrAmp / vorAmp;
            kontext = rr >= 0.236 && rr <= 0.786 ? 1 : rr < 0.236 ? rr / 0.236 : (1 - rr) / 0.214;
          }
          const z = { muster, grad: gradFuer(span), punkte: pts };
          const r = regeln(z, lg);
          if (r.some(q => q.stufe === 'hart' && !q.ok)) continue;
          // Automatik: Verhältnisse dürfen nicht weit außerhalb des Üblichen liegen, Wellendauern nicht extrem ungleich
          if (r.some(q => q.stufe === 'richt' && (q.wert < q.lo * 0.5 || q.wert > q.hi * 1.62))) continue;
          if (!zeitOk(pts.map(q => q.t))) continue;
          // Läuft die nächste Welle schon deutlich über ihre Zielzone hinaus, ist die Zählung überholt
          const nx = naechste(z, lg);
          if (nx && li < ende) {
            const fern = nx.richtung > 0 ? nx.zone[1] : nx.zone[0], breite = Math.abs(f(nx.zone[1]) - f(nx.zone[0]));
            if (nx.richtung * (x - fern) > 0 && Math.abs(f(x) - f(fern)) > 0.5 * breite) continue;
          }
          const amp = Math.abs(f(Math.max(...P)) - f(Math.min(...P))) / gesamtP;
          const groesse = 0.5 * Math.sqrt(Math.min(1, span / (gesamtT || 1))) + 0.5 * Math.sqrt(Math.min(1, amp));
          const note = (0.33 * richtNote(r) + 0.2 * b + 0.3 * groesse + 0.17 * zeitNote(pts.map(q => q.t))) * (0.75 + 0.25 * kontext);
          const key = muster + ':' + pts.map(q => q.t).join(',');
          if (!kand.has(key) || kand.get(key).note < note) kand.set(key, { muster, grad: z.grad, punkte: pts, note, richtung: naechsteRichtung, sI });
        }
      };
      const seq = [];
      const rueck = () => {
        if (seq.length >= 3) bewerten(seq);
        if (seq.length === 6) return;
        const j = seq[0], rechtsI = seq.length > 1 ? wp[seq[1]].i : ende;
        for (let i = j - 1; i >= 0; i--) {
          if (wp[i].typ === wp[j].typ) continue;
          if (!extremOk(j, wp[i].i, rechtsI)) break;   // weiter zurück wird es nur schlimmer
          seq.unshift(i); rueck(); seq.shift();
        }
      };
      for (const A of [N - 1, N - 2]) { if (A < 2) continue; if (!extremOk(A, wp[A].i, ende)) continue; seq.length = 0; seq.push(A); rueck(); }
    }

    const liste = [...kand.values()].sort((a, b) => b.note - a.note);
    if (!liste.length) return [];
    const p = liste[0];
    const gleich = (a, b) => a.muster === b.muster && a.punkte.length === b.punkte.length && a.punkte.slice(-2).every((q, i) => q.t === b.punkte.slice(-2)[i].t);
    const andere = liste.filter(c => !gleich(c, p));
    const alt = andere.find(c => c.richtung !== p.richtung && c.note >= 0.8 * p.note) || andere[0];
    const pr = alt ? Math.max(55, Math.min(80, Math.round(p.note / (p.note + alt.note) * 100 / 5) * 5 + 5)) : 75;
    const r = [{ muster: p.muster, grad: p.grad, punkte: p.punkte, alt: false, prozent: pr, note: p.note, auto: true }];
    if (alt) r.push({ muster: alt.muster, grad: alt.grad, punkte: alt.punkte, alt: true, prozent: 100 - pr, note: alt.note, auto: true });
    return r;
  }

  /**
   * Lage des Kurses zur Zielzone: { lage: 'in'|'weg'|'vorbei', text, weit }.
   *  weit = die nächste Zonenkante liegt mehr als ein Drittel unter bzw. die Hälfte über dem Kurs
   */
  function abstand(n, kurs) {
    const kauf = n.seite === 'kauf', nah = kauf ? n.zone[1] : n.zone[0], fern = kauf ? n.zone[0] : n.zone[1];
    if (kurs >= n.zone[0] && kurs <= n.zone[1]) return { lage: 'in', weit: false, text: 'Der Kurs liegt schon in der Zone.' };
    if (kauf ? kurs < fern : kurs > fern) return { lage: 'vorbei', weit: false, text: `Der Kurs ist schon ${kauf ? 'unter' : 'über'} der Zone.` };
    const q = v => Math.round(Math.abs(v / kurs - 1) * 100), a = q(nah), b = q(Math.max(fern, 0));
    return { lage: 'weg', weit: nah <= 0 || Math.abs(Math.log(nah / kurs)) > 0.4, text: `${a === b ? 'rund ' + a : a + ' bis ' + b} % ${kauf ? 'unter' : 'über'} dem heutigen Kurs` };
  }

  /**
   * Chance in Prozent (auf 5 gerundet), dass der Kurs die Zielzone erreicht, bevor die Zählung ungültig wird.
   *  Folgt allein aus den Abständen: je näher die Zone und je weiter die Ungültig-Marke, desto höher.
   *  Rücktest Dezember 2026 an 86 Aktien: auf etwa 5 Punkte genau. Die Zählung selbst verbesserte die Vorhersage nicht.
   *  null, wenn der Kurs schon in oder hinter der Zone liegt oder die Marke bereits verletzt ist.
   */
  function chance(n, kurs) {
    if (!n || !(kurs > 0) || !(n.inv.preis > 0)) return null;
    const nah = n.richtung > 0 ? n.zone[0] : n.zone[1];
    if (!(nah > 0) || (nah - kurs) * n.richtung <= 0 || (kurs - n.inv.preis) * n.richtung <= 0) return null;
    const a = Math.abs(Math.log(kurs / n.inv.preis)), b = Math.abs(Math.log(nah / kurs));
    return Math.max(5, Math.min(95, Math.round(a / (a + b) * 20) * 5));
  }

  /** Klartext zu einer Zählung für Einsteiger: [{art:'lage'|'erwartung'|'ungueltig'|'kurs', text}] */
  function klartext(z, log, kurs, fmt = v => String(v)) {
    const n = naechste(z, log), m = z.punkte.length, M = MUSTER[z.muster], P = z.punkte.map(q => q.p);
    const d = Math.sign(P[1] - P[0]) || 1, voll = m - 1 >= M.wellen, lab = i => etikett(z.grad, z.muster, i);
    const art = M.zahl ? (d > 0 ? 'Aufwärtsbewegung in fünf Wellen (Impuls)' : 'Abwärtsbewegung in fünf Wellen (Impuls)')
      : (d < 0 ? 'Korrektur nach unten in drei Wellen (A-B-C)' : 'Gegenbewegung nach oben in drei Wellen (A-B-C)');
    const r = [];
    r.push({ art: 'lage', text: voll ? `Die ${art} ist nach dieser Zählung abgeschlossen – zuletzt endete Welle ${lab(m - 1)}.${M.zahl ? '' : ' Danach setzt sich nach der Methode die vorherige größere Bewegung fort.'}`
      : `Der Wert steckt in einer ${art}. Zuletzt endete Welle ${lab(m - 1)}, jetzt läuft Welle ${lab(m)}.` });
    if (n) {
      const F0 = fmt(n.zone[0]), F1 = fmt(n.zone[1]), ab = kurs != null ? abstand(n, kurs) : null, weit = !!(ab && ab.weit);
      const lage = ab ? ab.lage : 'weg', weg = n.seite === 'kauf' ? 'Rückgang' : 'Anstieg', name = n.seite === 'kauf' ? 'Kaufzone' : 'Verkaufszone';
      r.push({ art: 'erwartung', lage, seite: n.seite, richtung: n.richtung, zone: n.zone, text: lage === 'in'
        ? `Der Kurs ist in der Zielzone ${F0} – ${F1} (${name}) angekommen. ${n.seite === 'kauf' ? 'Hier sollte nach der Methode der Rückgang enden und der nächste Anstieg beginnen.' : 'Hier sollte nach der Methode der Anstieg enden und ein Rückschlag folgen.'}`
        : lage === 'vorbei' ? `Der erwartete ${weg} ist schon durch die Zielzone ${F0} – ${F1} (${name}) hindurchgelaufen, ohne dort zu drehen. Die Zählung ist damit fraglich.`
        : n.seite === 'kauf'
        ? `Nach der Methode folgt ein Rückgang bis in die Zone ${F0} – ${F1}${weit ? '.' : ' (Kaufzone). Dort sollte dann der nächste Anstieg beginnen.'}`
        : `Nach der Methode folgt ein Anstieg bis in die Zone ${F0} – ${F1}${weit ? '.' : ' (Verkaufszone). Dort ist dann mit einem Rückschlag zu rechnen.'}` });
      if (lage === 'weg' && ab) r.push({ art: 'kurs', lage, text: `Die Zone liegt ${ab.text}.` });
      const ch = chance(n, kurs);
      if (ch != null) r.push({ art: 'chance', wert: ch, text: `Chance, dass der Kurs die Zone erreicht, bevor diese Sicht falsch ist: rund ${ch} %.` });
      if (weit) r.push({ art: 'weit', text: 'Achtung, die Zone ist sehr weit weg. Sie ist ein Rechenergebnis für ein mögliches Szenario über lange Zeit, kein Kauf- oder Verkaufsziel für heute.' });
      const unten = kurs != null ? n.inv.preis < kurs : n.richtung < 0;
      r.push({ art: 'ungueltig', preis: n.inv.preis, unten, text: `Diese Sicht ist falsch, wenn der Kurs ${unten ? 'unter' : 'über'} ${fmt(n.inv.preis)} ${unten ? 'fällt' : 'steigt'} (${n.inv.text}).` });
      if (wackelig(n, kurs)) r.push({ art: 'weit', text: 'Sehr unsicher: Diese Marke liegt direkt am heutigen Kurs. Schon eine normale Tagesbewegung kann die Zählung umwerfen.' });
    }
    return r;
  }
  /** Ungültig-Marke näher als 2 % am Kurs: schon eine normale Tagesbewegung kann die Zählung kippen */
  const wackelig = (n, kurs) => !!n && kurs != null && Math.abs(n.inv.preis / kurs - 1) < 0.02;

  global.Elliott = { GRADE, MUSTER, etikett, werkzeug, regeln, naechste, projektion, kerzen, wendepunkte, ema, macd, rsi, divergenzen, pz, autoZaehlen, abstand, chance, wackelig, klartext, gradFuer };
})(window);
