/* Adresse des eigenen Kursdienstes (Cloudflare Worker, Quelltext in kursdienst\worker.js).
   Leer = am PC-Testserver den Nachbau unter /_kurse benutzen, online: Kursabruf nicht eingerichtet. */
(function () {
  const echt = 'https://kursdienst.misa-wk.workers.dev';
  const testserver = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && location.port === '8780';
  window.KURSDIENST = echt || (testserver ? '/_kurse' : '');
})();
