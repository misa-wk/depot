/*
 * Elliott-Wellen – Rechenkern (Stufe 1: der Nutzer zählt, die App prüft und rechnet).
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
      text: `${name}: ${pz(wert)} (üblich ${bereichText(lo, hi)})`, tipp });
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
    switch (muster) {
      case 'impuls':
        if (m === 2) return R(0, 1, [0.5, 0.786], [0.618, 0.786], [0.382, 0.5, 0.618, 0.786, 0.887], P(0, 'Start von Welle 1'));
        if (m === 3) return E(0, 1, 2, [1.618, 2.618], [1.618, 2.236], [1, 1.618, 2, 2.236, 2.618, 3.618], P(0, 'Start von Welle 1'));
        if (m === 4) return R(2, 3, [0.236, 0.5], [0.382, 0.5], [0.236, 0.382, 0.5, 0.618], P(1, 'Ende von Welle 1'));
        if (m === 5) return E(0, 3, 4, [0.382, 0.618], [0.618, 0.618], [0.382, 0.618, 1, 1.618], P(1, 'Ende von Welle 1'));
        if (m === 6) return R(0, 5, [0.382, 0.5], [0.382, 0.5], [0.236, 0.382, 0.5, 0.618], P(5, 'Ende von Welle 5'));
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
        return null;
      case 'flat':
        if (m === 2) return R(0, 1, [0.887, 1.382], [1.382, 1.382], [0.887, 1, 1.236, 1.382, 1.618], { r: 1.618, text: '161,8 % von A' });
        if (m === 3) return E(0, 1, 2, [0.618, 2.618], [1, 1], [0.618, 1, 1.618, 2.618], P(2, 'Ende von B'));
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
      stufen: n.stufen.map(r => ({ r, preis: preis(r) })),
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

  global.Elliott = { GRADE, MUSTER, etikett, werkzeug, regeln, naechste, projektion, kerzen, wendepunkte, ema, macd, rsi, divergenzen, pz };
})(window);
