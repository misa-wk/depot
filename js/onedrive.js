/*
 * OneDrive-Zugriff ohne eigenen Server (übernommen aus der Verbrauchs-App, vereinfacht: eine Anmeldung für alle Datenbestände).
 *  - Anmeldung beim privaten Microsoft-Konto (OAuth 2.0, Authorization Code mit PKCE). Das Passwort sieht nur Microsoft.
 *  - Berechtigung „Files.ReadWrite.AppFolder“: nur der eigene App-Ordner (OneDrive\Apps\Depot), nicht das übrige OneDrive.
 *  - Je Datenbestand ein Unterordner (z. B. „michael“, „vater“) mit depot.json (Buchungen) und kurse.json (Kursverlauf).
 */
(function (global) {
  'use strict';
  const CFG = global.ONEDRIVE_CONFIG || {};
  const UMFANG = 'Files.ReadWrite.AppFolder offline_access';
  const S_TOKEN = 'depot.zugang', S_ANFRAGE = 'depot.anfrage', KANAL = 'depot-anmeldung';
  const ZIEL = location.origin + location.pathname.replace(/index\.html$/, '');

  const fehler = (name, text) => Object.assign(new Error(text), { name });
  const b64url = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const zufall = n => b64url(crypto.getRandomValues(new Uint8Array(n)));

  // ---------- Schlüssel ----------
  const tokenLesen = () => { try { return JSON.parse(localStorage.getItem(S_TOKEN) || sessionStorage.getItem(S_TOKEN)); } catch (e) { return null; } };
  function tokenSetzen(t, merken) {
    const wo = merken === undefined ? (localStorage.getItem(S_TOKEN) ? localStorage : sessionStorage) : (merken ? localStorage : sessionStorage);
    localStorage.removeItem(S_TOKEN); sessionStorage.removeItem(S_TOKEN);
    if (t) wo.setItem(S_TOKEN, JSON.stringify(t));
  }
  async function tokenHolen(felder, merken) {
    let r;
    try { r = await fetch(CFG.anmeldung + 'token', { method: 'POST', body: new URLSearchParams({ client_id: CFG.appId, scope: UMFANG, ...felder }) }); }
    catch (e) { throw fehler('NetzFehler', 'Keine Internetverbindung.'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      if (r.status >= 500 || r.status === 429) throw fehler('NetzFehler', 'Die Microsoft-Anmeldung ist gerade nicht erreichbar.');
      throw fehler('AnmeldungFehler', 'Die Anmeldung ist abgelaufen.');
    }
    const alt = tokenLesen() || {};
    tokenSetzen({ zugriff: j.access_token, bis: Date.now() + (j.expires_in - 120) * 1000, erneuern: j.refresh_token || alt.erneuern }, merken);
    return j.access_token;
  }
  let laufend = null;
  async function zugriff(erzwingen) {
    const t = tokenLesen();
    if (!t) throw fehler('AnmeldungFehler', 'Bitte anmelden.');
    if (!erzwingen && t.zugriff && t.bis > Date.now()) return t.zugriff;
    if (!t.erneuern) throw fehler('AnmeldungFehler', 'Die Anmeldung ist abgelaufen.');
    laufend = laufend || tokenHolen({ grant_type: 'refresh_token', refresh_token: t.erneuern }).finally(() => { laufend = null; });
    return laufend;
  }

  // ---------- Anmeldung ----------
  async function anfrage(art, merken) {
    const pruef = zufall(48), status = art + '.' + zufall(16);
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pruef));
    const adresse = CFG.anmeldung + 'authorize?' + new URLSearchParams({ client_id: CFG.appId, response_type: 'code', redirect_uri: ZIEL,
      response_mode: 'fragment', scope: UMFANG, state: status, code_challenge: b64url(hash), code_challenge_method: 'S256', prompt: 'select_account' });
    return { adresse, daten: { pruef, status, merken: !!merken } };
  }
  async function einloesen(antwort, a) {
    if (!a || antwort.get('state') !== a.status) throw fehler('AnmeldungFehler', 'Die Anmeldung passt nicht zu dieser Seite. Bitte noch einmal anmelden.');
    if (antwort.get('error')) throw fehler('AnmeldungFehler', antwort.get('error') === 'access_denied' ? 'Die Anmeldung wurde abgebrochen.' : 'Microsoft meldet: ' + (antwort.get('error_description') || antwort.get('error')));
    await tokenHolen({ grant_type: 'authorization_code', code: antwort.get('code'), redirect_uri: ZIEL, code_verifier: a.pruef }, a.merken);
  }
  async function anmelden(merken) {
    const a = await anfrage('seite', merken);
    sessionStorage.setItem(S_ANFRAGE, JSON.stringify(a.daten));
    location.assign(a.adresse);
  }
  /** Erneut anmelden in einem zweiten Fenster – die offene Seite bleibt stehen */
  function anmeldenImFenster() {
    const w = global.open('', '_blank');
    if (!w) return Promise.reject(fehler('AnmeldungFehler', 'Der Browser hat das Anmeldefenster blockiert. Bitte Fenster für diese Seite erlauben.'));
    return anfrage('fenster', !!localStorage.getItem(S_TOKEN)).then(a => new Promise((ok, err) => {
      const kanal = new BroadcastChannel(KANAL);
      const ende = setTimeout(() => { kanal.close(); err(fehler('AnmeldungFehler', 'Die Anmeldung wurde nicht abgeschlossen.')); }, 5 * 60000);
      kanal.onmessage = ev => {
        const antwort = new URLSearchParams(ev.data);
        if (antwort.get('state') !== a.daten.status) return;
        clearTimeout(ende); kanal.close();
        einloesen(antwort, a.daten).then(ok, err);
      };
      w.location.href = a.adresse;
    }));
  }
  /** Rückkehr von der Microsoft-Seite. Ergebnis: '' | 'fenster' | 'seite' */
  async function rueckkehr() {
    const antwort = new URLSearchParams(location.hash.slice(1));
    const status = antwort.get('state');
    if (!status || !(antwort.get('code') || antwort.get('error'))) return '';
    history.replaceState(null, '', ZIEL);
    if (status.startsWith('fenster.')) {
      const k = new BroadcastChannel(KANAL); k.postMessage(antwort.toString());
      setTimeout(() => { k.close(); global.close(); }, 300);
      return 'fenster';
    }
    let a = null; try { a = JSON.parse(sessionStorage.getItem(S_ANFRAGE)); } catch (e) { /* keine Anfrage */ }
    sessionStorage.removeItem(S_ANFRAGE);
    await einloesen(antwort, a);
    return 'seite';
  }

  // ---------- Dateien im App-Ordner ----------
  const pfad = p => ':/' + p.split('/').map(encodeURIComponent).join('/');
  async function graph(adresse, opt = {}, zweiterVersuch) {
    const schluessel = await zugriff(zweiterVersuch);
    let r;
    try { r = await fetch(adresse.startsWith('http') ? adresse : CFG.graph + adresse, { cache: 'no-store', ...opt, headers: { ...opt.headers, Authorization: 'Bearer ' + schluessel } }); }
    catch (e) { throw fehler('NetzFehler', 'OneDrive ist nicht erreichbar. Bitte die Internetverbindung prüfen.'); }
    if (r.status === 401 && !zweiterVersuch) return graph(adresse, opt, true);
    if (r.status === 401) throw fehler('AnmeldungFehler', 'Die Anmeldung ist abgelaufen.');
    return r;
  }
  const pruefen = (r, was) => { if (!r.ok) throw new Error(`${was} (OneDrive-Fehler ${r.status}).`); return r; };
  async function eintrag(p) {
    const r = await graph(pfad(p));
    if (r.status === 404) return null;
    return pruefen(r, `„${p}“ konnte nicht gelesen werden`).json();
  }
  async function inhalt(e) {
    let r;
    try { r = await fetch(e['@microsoft.graph.downloadUrl'], { cache: 'no-store' }); }
    catch (x) { throw fehler('NetzFehler', 'OneDrive ist nicht erreichbar. Bitte die Internetverbindung prüfen.'); }
    return pruefen(r, `„${e.name}“ konnte nicht geladen werden`);
  }
  async function hochladen(p, text, kopf = {}) {
    // bis 4 MB direkt, größere Dateien (Kurse) über eine Hochlade-Sitzung
    const bytes = new TextEncoder().encode(text);
    if (bytes.length < 4000000) return graph(pfad(p) + ':/content', { method: 'PUT', body: bytes, headers: { 'Content-Type': 'application/json', ...kopf } });
    const s = await graph(pfad(p) + ':/createUploadSession', { method: 'POST', headers: { 'Content-Type': 'application/json', ...kopf },
      body: JSON.stringify({ item: { '@microsoft.graph.conflictBehavior': 'replace' } }) });
    if (s.status === 412 || s.status === 409) return s;
    const url = (await pruefen(s, 'Hochladen nicht möglich').json()).uploadUrl;
    const STUECK = 3276800;   // Vielfaches von 320 KiB
    let r;
    for (let a = 0; a < bytes.length; a += STUECK) {
      const e = Math.min(a + STUECK, bytes.length);
      try { r = await fetch(url, { method: 'PUT', body: bytes.subarray(a, e), headers: { 'Content-Range': `bytes ${a}-${e - 1}/${bytes.length}` } }); }
      catch (x) { throw fehler('NetzFehler', 'OneDrive ist nicht erreichbar. Bitte die Internetverbindung prüfen.'); }
      if (!r.ok && r.status !== 202) return r;
    }
    return r;
  }
  async function liste(ordner) {
    const r = []; let adresse = (ordner ? pfad(ordner) + ':' : '') + '/children?$select=name,folder,file,cTag,eTag,lastModifiedDateTime&$top=200';
    while (adresse) {
      const a = await graph(adresse);
      if (a.status === 404) return [];
      const j = await pruefen(a, 'Der Ordner konnte nicht gelesen werden').json();
      r.push(...j.value); adresse = j['@odata.nextLink'] || null;
    }
    return r;
  }

  // ---------- Sicherungen: je Datenbestand die 10 neuesten Fassungen von depot.json ----------
  const ANZAHL_SICHERUNGEN = 10;
  const zeitstempel = () => { const d = new Date(), z = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}_${z(d.getHours())}-${z(d.getMinutes())}-${z(d.getSeconds())}`; };
  async function sicherungen(ordner) {
    return (await liste(ordner + '/sicherungen')).map(e => e.name).filter(n => /^depot_.*\.json$/.test(n)).sort().reverse();
  }
  async function sichern(ordner, text) {
    pruefen(await hochladen(`${ordner}/sicherungen/depot_${zeitstempel()}.json`, text), 'Die Sicherung konnte nicht angelegt werden');
    try { for (const n of (await sicherungen(ordner)).slice(ANZAHL_SICHERUNGEN)) await graph(pfad(`${ordner}/sicherungen/${n}`), { method: 'DELETE' }); } catch (x) { /* egal */ }
  }

  global.OneDrive = {
    eingerichtet: () => !!CFG.appId,
    angemeldet: () => !!tokenLesen(),
    anmelden, anmeldenImFenster, rueckkehr,
    abmelden() { tokenSetzen(null); },
    /** Unterordner mit depot.json: [{ ordner }] */
    async bestaende() {
      const ordner = (await liste('')).filter(e => e.folder).map(e => e.name);
      const r = [];
      for (const o of ordner) if (await eintrag(o + '/depot.json')) r.push({ ordner: o });
      return r;
    },
    /** Kennung (cTag) einer Datei, null wenn es sie nicht gibt */
    async stand(p) { const e = await eintrag(p); return e ? e.cTag : null; },
    /** Datei lesen: { text, cTag, eTag } oder null */
    async lesen(p) {
      const e = await eintrag(p);
      if (!e) return null;
      return { text: await (await inhalt(e)).text(), cTag: e.cTag, eTag: e.eTag, geaendert: e.lastModifiedDateTime };
    },
    /** Datei schreiben. erwartet: cTag, den die Datei noch haben muss (null = darf es noch nicht geben, undefined = egal) */
    async schreiben(p, text, erwartet) {
      const e = await eintrag(p);
      if (erwartet !== undefined && ((erwartet === null && e) || (erwartet !== null && (!e || e.cTag !== erwartet))))
        throw fehler('KonfliktFehler', 'Ein anderes Gerät hat inzwischen gespeichert.');
      const r = await hochladen(p, text, e && erwartet !== undefined ? { 'If-Match': e.eTag } : {});
      if (r.status === 412 || r.status === 409) throw fehler('KonfliktFehler', 'Ein anderes Gerät hat inzwischen gespeichert.');
      const j = await pruefen(r, 'Speichern fehlgeschlagen').json();
      return j.cTag;
    },
    sichern, sicherungen,
    /** Beleg (PDF) ablegen; gibt es den Namen schon, hängt OneDrive „ 1“ usw. an. Ergebnis: tatsächlicher Dateiname */
    async ablegen(p, bytes, typ = 'application/pdf') {
      const r = await graph(pfad(p) + ':/content?@microsoft.graph.conflictBehavior=rename', { method: 'PUT', body: bytes, headers: { 'Content-Type': typ } });
      return (await pruefen(r, `„${p.split('/').pop()}“ konnte nicht abgelegt werden`).json()).name;
    }
  };
})(window);
