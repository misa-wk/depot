/*
 * Datenbestände („Depot Michael“, „Depot Vater“) und wo sie liegen.
 *  Quelle „onedrive“: Unterordner im OneDrive-App-Ordner (Apps\Depot\<ordner>) mit
 *     depot.json  – Wertpapiere, Depots, Buchungen (klein, wird bei jeder Änderung gespeichert, mit Sicherungen)
 *     kurse.json  – Kursverlauf (groß, ändert sich nur bei Übernahme/Kursabruf)
 *  Quelle „browser“: nur in diesem Browser (solange OneDrive nicht eingerichtet ist).
 *  In beiden Fällen liegt eine Kopie in diesem Browser (IndexedDB): schneller Start, und unterwegs ohne Netz lesbar.
 */
(function (global) {
  'use strict';
  const S_PROFILE = 'depot.profile', S_AKTIV = 'depot.aktiv';
  const lesen = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } };
  const OD = () => global.OneDrive;
  const fehler = (name, text) => Object.assign(new Error(text), { name });

  let db = null;
  function oeffnen() {
    if (db) return Promise.resolve(db);
    return new Promise((ok, err) => {
      const r = indexedDB.open('depot-app', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('daten');
      r.onsuccess = () => { db = r.result; ok(db); };
      r.onerror = () => err(r.error);
    });
  }
  async function vorgang(art, fn) {
    const d = await oeffnen();
    return new Promise((ok, err) => {
      const t = d.transaction('daten', art), r = fn(t.objectStore('daten'));
      t.oncomplete = () => ok(r && r.result); t.onerror = () => err(t.error);
    });
  }
  const cacheLesen = id => vorgang('readonly', s => s.get(id));
  const cacheSchreiben = (id, c) => vorgang('readwrite', s => s.put(c, id));

  /** Gespeicherte Form: Kurse getrennt; alte Form (alles in einem) wird verstanden */
  const zerlegen = d => { const { kurse, kurseNeu, ...rest } = d; return { daten: rest, kurse: kurse || {} }; };
  /** Kursverlauf + neue Kurse seit dem letzten vollständigen Speichern (kurse-neu.json, klein) */
  function zusammen(c) {
    if (!c) return c;
    if (!c.daten) return c;
    const kurse = { ...(c.kurse || {}) };
    const neu = c.kurseNeu || null;
    if (neu && neu.punkte) for (const wp in neu.punkte) {
      const k = kurse[wp] ? { d: kurse[wp].d.slice(), c: kurse[wp].c.slice() } : { d: [], c: [] };
      const p = neu.punkte[wp];
      for (let i = 0; i < p.d.length; i++) punktSetzen(k, p.d[i], p.c[i]);
      kurse[wp] = k;
    }
    return { ...c.daten, kurse, kurseNeu: neu };
  }
  /** Kurs für einen Tag (epoch day) eintragen oder ersetzen, Reihenfolge bleibt erhalten */
  function punktSetzen(k, d, c) {
    let lo = 0, hi = k.d.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (k.d[m] < d) lo = m + 1; else hi = m; }
    if (k.d[lo] === d) k.c[lo] = c; else { k.d.splice(lo, 0, d); k.c.splice(lo, 0, c); }
  }
  const ordnerName = name => (name.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/^depot\s+/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'depot');

  const Ablage = {
    punktSetzen,
    onedriveMoeglich: () => !!(OD() && OD().eingerichtet()),
    profile: () => lesen(S_PROFILE, []),
    profileSetzen(l) { localStorage.setItem(S_PROFILE, JSON.stringify(l)); },
    aktiv() { const l = Ablage.profile(); return l.find(p => p.id === localStorage.getItem(S_AKTIV)) || l[0] || null; },
    aktivieren(id) { localStorage.setItem(S_AKTIV, id); },
    ortText(p) { return p && p.quelle === 'onedrive' ? 'OneDrive' : 'nur dieser Browser'; },

    /** Nach der OneDrive-Anmeldung: Datenbestände im App-Ordner als Profile übernehmen */
    async verbinden() {
      const da = Ablage.profile(), neu = [];
      for (const b of await OD().bestaende()) {
        if (da.some(p => p.quelle === 'onedrive' && p.ordner === b.ordner)) continue;
        const f = await OD().lesen(b.ordner + '/depot.json');
        let name = b.ordner; try { name = JSON.parse(f.text).name || name; } catch (e) { /* Name bleibt Ordner */ }
        neu.push({ id: 'p' + Date.now().toString(36) + neu.length, name, quelle: 'onedrive', ordner: b.ordner });
      }
      if (neu.length) Ablage.profileSetzen([...da, ...neu]);
      return neu.length;
    },

    /** Neuer Datenbestand */
    async neu(name, daten, quelle) {
      const id = 'p' + Date.now().toString(36);
      const p = { id, name, quelle };
      if (quelle === 'onedrive') {
        const vorhanden = (await OD().bestaende()).map(b => b.ordner);
        let o = ordnerName(name), n = 2; while (vorhanden.includes(o)) o = ordnerName(name) + '-' + n++;
        p.ordner = o;
      }
      Ablage.profileSetzen([...Ablage.profile(), p]);
      await Ablage.speichern(p, { ...daten, name }, { kurse: true, neu: true });
      Ablage.aktivieren(id);
      return id;
    },
    async umbenennen(p, name, daten) {
      Ablage.profileSetzen(Ablage.profile().map(x => x.id === p.id ? { ...x, name } : x));
      if (daten) await Ablage.speichern({ ...p, name }, { ...daten, name });
    },
    /** Nur von diesem Gerät entfernen – im OneDrive bleibt alles liegen */
    async entfernen(id) {
      await vorgang('readwrite', s => s.delete(id));
      Ablage.profileSetzen(Ablage.profile().filter(p => p.id !== id));
      const rest = Ablage.profile(); if (rest.length) Ablage.aktivieren(rest[0].id); else localStorage.removeItem(S_AKTIV);
    },

    /** Schnell: Kopie aus diesem Browser (oder null) */
    async ausCache(p) { return zusammen(await cacheLesen(p.id)); },

    /**
     * Aktueller Stand. Bei OneDrive werden nur geänderte Dateien geladen.
     * Ergebnis: { daten, neu: true wenn sich gegenüber der Kopie etwas geändert hat, offline: true wenn OneDrive nicht erreichbar war }
     */
    async laden(p) {
      const c = await cacheLesen(p.id);
      if (p.quelle !== 'onedrive') {
        if (!c) throw fehler('KeineDatei', 'Für diesen Datenbestand sind noch keine Daten vorhanden.');
        return { daten: zusammen(c), neu: false };
      }
      if (!OD().angemeldet()) throw fehler('AnmeldungFehler', 'Bitte bei OneDrive anmelden.');
      try {
        const cache = c && c.daten ? c : { stand: {} };
        const [sD, sK, sN] = await Promise.all([OD().stand(p.ordner + '/depot.json'), OD().stand(p.ordner + '/kurse.json'), OD().stand(p.ordner + '/kurse-neu.json')]);
        if (!sD) throw fehler('KeineDatei', `Im OneDrive fehlt „${p.ordner}/depot.json“.`);
        let neu = false;
        if (sD !== (cache.stand || {}).depot) { const f = await OD().lesen(p.ordner + '/depot.json'); cache.daten = JSON.parse(f.text); cache.stand = { ...cache.stand, depot: f.cTag }; neu = true; }
        if (sK && sK !== (cache.stand || {}).kurse) { const f = await OD().lesen(p.ordner + '/kurse.json'); cache.kurse = JSON.parse(f.text).kurse || {}; cache.stand = { ...cache.stand, kurse: f.cTag }; neu = true; }
        if (sN && sN !== (cache.stand || {}).kurseNeu) { const f = await OD().lesen(p.ordner + '/kurse-neu.json'); cache.kurseNeu = JSON.parse(f.text); cache.stand = { ...cache.stand, kurseNeu: f.cTag }; neu = true; }
        if (neu) await cacheSchreiben(p.id, cache);
        return { daten: zusammen(cache), neu };
      } catch (e) {
        if (e.name === 'NetzFehler' && c && c.daten) return { daten: zusammen(c), neu: false, offline: true };
        throw e;
      }
    },

    /**
     * Speichern. opt.kurse: auch die Kurse schreiben (nach Übernahme/Kursabruf). opt.neu: Datenbestand wird angelegt.
     * Bei OneDrive: vorher Sicherung der bisherigen depot.json; Konflikt, wenn ein anderes Gerät inzwischen gespeichert hat.
     */
    async speichern(p, daten, opt = {}) {
      const { daten: d, kurse } = zerlegen(daten);
      const c = (await cacheLesen(p.id)) || {};
      // nach vollständigem Schreiben der Kurse bleiben in kurse-neu.json nur die Tageswerte (für „Heute“)
      const leer = { stand: (daten.kurseNeu || {}).stand || new Date().toISOString(), punkte: {}, aktuell: (daten.kurseNeu || {}).aktuell || {} };
      const cache = { daten: d, kurse: opt.kurse || !c.kurse ? kurse : c.kurse, kurseNeu: opt.kurse ? leer : c.kurseNeu || null, stand: { ...(c.stand || {}) } };
      if (p.quelle === 'onedrive') {
        const text = JSON.stringify(d);
        if (!opt.neu && c.daten) await OD().sichern(p.ordner, JSON.stringify(c.daten));
        cache.stand.depot = await OD().schreiben(p.ordner + '/depot.json', text, opt.neu ? null : (c.stand || {}).depot);
        if (opt.kurse) {
          cache.stand.kurse = await OD().schreiben(p.ordner + '/kurse.json', JSON.stringify({ stand: new Date().toISOString(), kurse }));
          if (c.kurseNeu || (c.stand || {}).kurseNeu || daten.kurseNeu) cache.stand.kurseNeu = await OD().schreiben(p.ordner + '/kurse-neu.json', JSON.stringify(leer));
        }
      }
      await cacheSchreiben(p.id, cache);
    },

    /** Nur die neuen Kurse speichern (kleine Datei kurse-neu.json) – nach „Kurse aktualisieren“ */
    async kurseNeuSpeichern(p, kurseNeu) {
      const c = (await cacheLesen(p.id)) || {};
      c.kurseNeu = kurseNeu; c.stand = { ...(c.stand || {}) };
      if (p.quelle === 'onedrive') c.stand.kurseNeu = await OD().schreiben(p.ordner + '/kurse-neu.json', JSON.stringify(kurseNeu));
      await cacheSchreiben(p.id, c);
    },

    /** Datenbestand aus „nur dieser Browser“ nach OneDrive verschieben */
    async nachOneDrive(p) {
      const d = zusammen(await cacheLesen(p.id));
      const vorhanden = (await OD().bestaende()).map(b => b.ordner);
      let o = ordnerName(p.name), n = 2; while (vorhanden.includes(o)) o = ordnerName(p.name) + '-' + n++;
      const q = { ...p, quelle: 'onedrive', ordner: o };
      await cacheSchreiben(p.id, {});
      await Ablage.speichern(q, { ...d, name: p.name }, { kurse: true, neu: true });
      Ablage.profileSetzen(Ablage.profile().map(x => x.id === p.id ? q : x));
      return q;
    },

    /**
     * Elliott-Zählungen: eigene kleine Datei elliott.json im Ordner des Datenbestands (nicht in depot.json,
     * damit häufiges Zählen die Sicherungen von depot.json nicht verdrängt). Kopie im Browser unter „elliott:<id>“.
     */
    async elliottLaden(p) {
      const k = 'elliott:' + p.id, c = (await cacheLesen(k)) || null;
      if (p.quelle !== 'onedrive') return (c && c.daten) || {};
      try {
        const s = await OD().stand(p.ordner + '/elliott.json');
        if (c && 'stand' in c && c.stand === s) return c.daten || {};
        let daten = {};
        if (s) { const f = await OD().lesen(p.ordner + '/elliott.json'); daten = JSON.parse(f.text); await cacheSchreiben(k, { daten, stand: f.cTag }); }
        else await cacheSchreiben(k, { daten, stand: null });
        return daten;
      } catch (e) {
        if (e.name === 'NetzFehler' && c) return c.daten || {};
        throw e;
      }
    },
    async elliottSpeichern(p, daten) {
      const k = 'elliott:' + p.id, c = (await cacheLesen(k)) || {};
      let stand = c.stand;
      if (p.quelle === 'onedrive') stand = await OD().schreiben(p.ordner + '/elliott.json', JSON.stringify(daten), 'stand' in c ? c.stand : undefined);
      await cacheSchreiben(k, { daten, stand });
    },

    sicherungen: p => OD().sicherungen(p.ordner),
    async sicherungLaden(p, name) {
      const f = await OD().lesen(p.ordner + '/sicherungen/' + name);
      if (!f) throw new Error(`Die Sicherung „${name}“ gibt es nicht mehr.`);
      return JSON.parse(f.text);
    }
  };
  global.Ablage = Ablage;
})(window);
