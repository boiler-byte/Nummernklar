'use strict';
(() => {
  const status = document.getElementById('pwaStatus');
  const install = document.getElementById('pwaInstall');
  const update = document.getElementById('pwaUpdate');
  let prompt = null;
  let offlineReady = false;
  let waiting = null;
  let applyingUpdate = false;
  const standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  function showState() {
    install.hidden = !prompt || standalone();
    if (offlineReady) status.textContent = navigator.onLine === false ? 'Offline · OCR ist verfügbar' : 'Offline bereit · OCR-Dateien gespeichert';
  }
  window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); prompt = event; showState(); });
  window.addEventListener('appinstalled', () => { prompt = null; showState(); });
  window.addEventListener('online', showState);
  window.addEventListener('offline', showState);
  install.addEventListener('click', async () => {
    if (!prompt) return;
    const current = prompt; prompt = null; install.hidden = true;
    try { await current.prompt(); await current.userChoice; }
    catch { status.textContent = 'Installation über das App-Menü deines Browsers versuchen.'; }
  });
  update.addEventListener('click', () => {
    if (!waiting || !window.confirm('Update laden? Das aktuelle Bild und die Ergebnisliste gehen beim Neuladen verloren.')) return;
    applyingUpdate = true;
    waiting.postMessage({ type: 'ACTIVATE_UPDATE' });
  });
  if (!('serviceWorker' in navigator) || !window.isSecureContext || location.protocol === 'file:') {
    status.textContent = 'Für Installation und Offline-Nutzung über HTTPS oder den lokalen Starter öffnen.';
    return;
  }
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (applyingUpdate) location.reload(); });
  function offerUpdate(registration) {
    if (registration.waiting && navigator.serviceWorker.controller) {
      waiting = registration.waiting; update.hidden = false;
    }
  }
  navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' }).then(registration => {
    offerUpdate(registration);
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing;
      if (worker) worker.addEventListener('statechange', () => { if (worker.state === 'installed') offerUpdate(registration); });
    });
    return navigator.serviceWorker.ready;
  }).then(() => { offlineReady = true; showState(); }).catch(error => {
    status.textContent = 'Offline-Speicherung nicht verfügbar. Die OCR kann bei geladenen Dateien weiter genutzt werden.';
    console.error('[Nummernklar PWA]', error);
  });
})();
