/* Kursdienst (Cloudflare Worker, Quelltext in kursdienst/worker.js).
   Jeder Datenbestand hat seine eigene Adresse und seinen Zugangsschlüssel (Einstellungen → Kursdienst).
   VORGABE gilt nur für ältere Datenbestände, die noch keine eigene Einstellung haben. */
(function () {
  window.KURSDIENST_VORGABE = 'https://kursdienst.misa-wk.workers.dev';
  window.KURSDIENST = '';
  window.KURSDIENST_SCHLUESSEL = '';
})();
