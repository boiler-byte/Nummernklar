'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const icon = name => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
  const state = { mode: 'all', image: null, name: '', crop: null, cropMode: false, results: [], tsv: '', transform: null, busy: false, request: 0, worker: null, workerPromise: null, rejectInit: null, timer: null, dragDepth: 0, highlightTimer: null, elapsed: 0, maxLength: 20 };
  const canvas = $('imageCanvas');
  let toastTimer;
  function notify(message, error = false) {
    clearTimeout(toastTimer);
    $('toast').textContent = message;
    $('toast').classList.toggle('error', error);
    $('toast').hidden = false;
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, error ? 8000 : 4000);
  }
  function reportFailure(error, stage) {
    const raw = typeof error === 'string' ? error : error?.message || String(error);
    let title = 'Technischer Fehler bei der Erkennung';
    let message = 'Die OCR konnte nicht abgeschlossen werden. Das ist keine Bewertung der Bildqualität. Die technischen Details unten zeigen den tatsächlichen Fehler.';
    if (location.protocol === 'file:') {
      title = 'Bitte über den lokalen Starter öffnen';
      message = 'Diese Seite wurde direkt als Datei geöffnet. Dabei blockiert der Browser den OCR-Worker. Schließe diesen Tab, entpacke die ZIP vollständig und starte Starten.bat (Windows) oder python3 start.py. Nutze anschließend die angezeigte Adresse http://127.0.0.1:… im Browser.';
    } else if (stage === 'Start') {
      title = 'Die OCR konnte nicht gestartet werden';
      message = 'Der Browser konnte die OCR-Dateien nicht laden oder ausführen. Bitte die ZIP vollständig entpacken und über Starten.bat oder start.py starten. Prüfe unten die konkrete Ursache; ein kleineres Bild behebt keinen Startfehler.';
    } else if (stage === 'Bildvorbereitung') {
      title = 'Das Bild konnte nicht für die OCR aufbereitet werden';
      message = 'Beim Umwandeln der Bilddaten ist ein technischer Fehler aufgetreten. Versuche die Scan-Optimierung auszuschalten. Die genaue Ursache steht in den Fehlerdetails.';
    }
    $('ocrErrorTitle').textContent = title;
    $('ocrErrorMessage').textContent = message;
    $('ocrErrorDetails').textContent = `Nummernklar 2.0\nSchritt: ${stage}\nProtokoll: ${location.protocol}\nWorker: ${typeof Worker !== 'undefined'}\nWebAssembly: ${typeof WebAssembly !== 'undefined'}\nFehler: ${raw.slice(0, 2000)}`;
    $('ocrError').hidden = false;
    console.error(`[Nummernklar: ${stage}]`, error);
  }
  function runtimeReady() {
    let error = null;
    if (location.protocol === 'file:') error = new Error('Direktes Öffnen über file:// unterstützt keine OCR-Worker.');
    else if (!['http:', 'https:'].includes(location.protocol)) error = new Error('Bitte über eine HTTP- oder HTTPS-Adresse öffnen.');
    else if (typeof Worker === 'undefined') error = new Error('Dieser Browser unterstützt keine Web Worker.');
    else if (typeof WebAssembly === 'undefined') error = new Error('WebAssembly ist in diesem Browser nicht verfügbar oder gesperrt.');
    else if (!window.Tesseract) error = new Error('vendor/tesseract.min.js fehlt oder wurde vom Browser blockiert.');
    if (error) { reportFailure(error, 'Start'); return false; }
    return true;
  }
  function getOptions() {
    return { mode: state.mode, maxLength: state.mode === 'imei' ? 15 : state.maxLength, digitsOnly: $('digitsOnly').checked, dedupe: $('dedupe').checked, joinDigitGroups: $('joinDigitGroups').checked };
  }
  function setBusy(busy) {
    state.busy = busy;
    $('processing').hidden = !busy;
    $('rerunBtn').disabled = busy || !state.image;
    $('rotateBtn').disabled = busy;
    $('cropBtn').disabled = busy;
    $('resetCropBtn').disabled = busy;
    $('maxLength').disabled = busy || state.mode === 'imei';
    document.querySelectorAll('[data-mode]').forEach(button => { button.disabled = busy; });
    $('enhance').disabled = busy;
    $('resultsEmpty').classList.toggle('recognizing', busy);
    if (busy) {
      $('progressBar').style.width = '2%';
      $('progressText').textContent = state.worker ? 'Bild wird vorbereitet …' : 'OCR wird geladen … beim ersten Mal dauert es etwas länger.';
      $('resultSummary').textContent = 'Erkennung läuft …';
      if (!state.results.length) {
        $('resultsEmpty').querySelector('h3').textContent = 'Wir lesen dein Bild.';
        $('resultsEmpty').querySelector('p').textContent = 'Die Erkennung läuft lokal in deinem Browser.';
      }
    }
    updateSelection();
  }
  function clearResults() {
    state.results = []; state.tsv = ''; state.transform = null;
    $('resultsList').replaceChildren(); $('resultsList').hidden = true;
    $('resultsEmpty').hidden = false; $('selectionBar').hidden = true;
    $('resultCount').textContent = '0';
    $('resultSummary').textContent = 'Deine Ergebnisse erscheinen hier';
    $('resultsEmpty').querySelector('h3').textContent = 'Gleich wird’s übersichtlich.';
    $('resultsEmpty').querySelector('p').innerHTML = 'Füge ein Bild ein. Wir machen daraus<br>eine Liste zum Kopieren und Weiterarbeiten.';
    $('resultFootnote').textContent = 'Eine Nummer pro Zeile. Direkt in Excel einfügbar.';
    updateSelection();
  }
  function errorMessage() {
    $('resultsEmpty').hidden = false;
    $('resultsEmpty').querySelector('h3').textContent = 'Die Erkennung wurde unterbrochen.';
    $('resultsEmpty').querySelector('p').textContent = 'Bitte erneut erkennen oder ein anderes Bild einfügen.';
    $('resultSummary').textContent = 'Keine abgeschlossene Erkennung';
  }
  async function stopRecognition() {
    clearTimeout(state.timer); state.timer = null;
    state.request++;
    if (state.rejectInit) { state.rejectInit(new Error('cancelled')); state.rejectInit = null; }
    const worker = state.worker;
    state.worker = null;
    const pending = state.workerPromise; state.workerPromise = null;
    if (worker) await worker.terminate().catch(() => {});
    else if (pending) pending.then(w => w.terminate()).catch(() => {});
    setBusy(false);
  }
  async function getWorker() {
    if (state.worker) return state.worker;
    if (!window.Tesseract) throw new Error('Das OCR-Modul konnte nicht geladen werden. Bitte die Seite neu laden.');
    if (!runtimeReady()) throw new Error('OCR-Laufzeit nicht verfügbar. Siehe Start-Hinweis.');
    const base = new URL('vendor/', document.baseURI).href;
    const request = state.request;
    let rejectInitialization;
    const failure = new Promise((resolve, reject) => { rejectInitialization = reject; });
    state.rejectInit = rejectInitialization;
    const timeout = setTimeout(() => rejectInitialization(new Error('Zeitüberschreitung beim Laden der lokalen OCR-Dateien (90 Sekunden).')), 90000);
    state.workerPromise = Tesseract.createWorker('eng', 1, {
      workerPath: base + 'worker.min.js',
      corePath: base + 'tesseract-core-lstm.js',
      langPath: base, gzip: false, workerBlobURL: false,
      cacheMethod: 'none',
      logger(message) {
        if (!state.busy) return;
        const progress = message.status === 'recognizing text' ? 20 + message.progress * 76 : 5 + message.progress * 13;
        $('progressBar').style.width = `${Math.max(3, progress)}%`;
        $('progressText').textContent = message.status === 'recognizing text' ? `Kennungen werden erkannt … ${Math.round(message.progress * 100)} %` : 'OCR wird vorbereitet …';
      },
      errorHandler(error) { if (state.rejectInit === rejectInitialization) rejectInitialization(new Error(String(error))); }
    }, { load_system_dawg: '0', load_freq_dawg: '0', load_punc_dawg: '0', load_number_dawg: '0' });
    let worker;
    try { worker = await Promise.race([state.workerPromise, failure]); }
    finally { clearTimeout(timeout); if (state.rejectInit === rejectInitialization) state.rejectInit = null; }
    if (request !== state.request) { await worker.terminate(); throw new Error('cancelled'); }
    state.worker = worker; state.workerPromise = null;
    return worker;
  }
  function prepareImage() {
    const region = state.crop || { x: 0, y: 0, width: state.image.width, height: state.image.height };
    const scale = Math.min($('enhance').checked ? 2 : 1, 4600 / Math.max(region.width, region.height), Math.sqrt(14000000 / (region.width * region.height)));
    const padding = 24;
    const result = document.createElement('canvas');
    result.width = Math.ceil(region.width * scale) + padding * 2;
    result.height = Math.ceil(region.height * scale) + padding * 2;
    const ctx = result.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, result.width, result.height);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(state.image, region.x, region.y, region.width, region.height, padding, padding, region.width * scale, region.height * scale);
    if ($('enhance').checked) {
      const imageData = ctx.getImageData(0, 0, result.width, result.height);
      const pixels = imageData.data;
      let total = 0; let samples = 0;
      for (let i = 0; i < pixels.length; i += 64) { total += pixels[i] * .299 + pixels[i + 1] * .587 + pixels[i + 2] * .114; samples++; }
      const invert = total / samples < 115;
      for (let i = 0; i < pixels.length; i += 4) {
        let gray = pixels[i] * .299 + pixels[i + 1] * .587 + pixels[i + 2] * .114;
        if (invert) gray = 255 - gray;
        gray = Math.max(0, Math.min(255, (gray - 128) * 1.2 + 145));
        pixels[i] = pixels[i + 1] = pixels[i + 2] = gray;
      }
      ctx.putImageData(imageData, 0, 0);
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, result.width, padding); ctx.fillRect(0, result.height - padding, result.width, padding);
      ctx.fillRect(0, 0, padding, result.height); ctx.fillRect(result.width - padding, 0, padding, result.height);
    }
    return { canvas: result, transform: { scale, padding, region } };
  }
  async function recognize() {
    if (!state.image || state.busy) return;
    if (!runtimeReady()) return;
    $('ocrError').hidden = true;
    state.cropMode = false; $('canvasWrap').classList.remove('cropping'); $('cropBtn').setAttribute('aria-pressed', 'false');
    clearResults();
    const request = ++state.request;
    const start = performance.now();
    setBusy(true);
    let stage = 'Start';
    try {
      const worker = await getWorker();
      if (request !== state.request) return;
      stage = 'Bildvorbereitung';
      const prepared = prepareImage();
      state.transform = prepared.transform;
      // Use one explicit PNG input path for every browser. This avoids
      // differences in canvas/Blob/FileReader handling inside OCR libraries.
      const input = prepared.canvas.toDataURL('image/png');
      stage = 'OCR-Konfiguration';
      await worker.setParameters({
        tessedit_char_whitelist: state.mode === 'imei' ? '0123456789 ' : 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_ ',
        tessedit_pageseg_mode: '11',
        preserve_interword_spaces: '1',
        user_defined_dpi: '300'
      });
      stage = 'Texterkennung';
      const { data } = await worker.recognize(input, {}, { text: true, tsv: true });
      if (request !== state.request) return;
      stage = 'Ergebnisauswertung';
      state.tsv = data.tsv; state.elapsed = ((performance.now() - start) / 1000).toFixed(1).replace('.', ',');
      setBusy(false);
      renderResults();
    } catch (error) {
      if (request !== state.request) return;
      if (state.worker) { await state.worker.terminate().catch(() => {}); }
      state.worker = null; state.workerPromise = null;
      setBusy(false); clearResults(); errorMessage();
      reportFailure(error, stage);
    }
  }
  function renderResults() {
    const parsed = NumberOCR.extract(state.tsv, getOptions());
    state.results = parsed.results;
    $('resultCount').textContent = String(state.results.length);
    $('resultsList').replaceChildren();
    const has = state.results.length > 0;
    $('resultsEmpty').hidden = has; $('resultsList').hidden = !has; $('selectionBar').hidden = !has;
    if (!has) {
      $('resultsEmpty').querySelector('h3').textContent = 'Keine passenden Kennungen gefunden.';
      $('resultsEmpty').querySelector('p').textContent = 'Versuche einen engeren Bildausschnitt, ein anderes Format oder eine höhere Bildauflösung.';
    }
    $('resultSummary').textContent = has ? `${state.results.length} ${state.results.length === 1 ? 'Kennung erkannt' : 'Kennungen erkannt'} · ${state.elapsed} s` : 'Keine Treffer für diese Einstellungen';
    let hint = [];
    if (parsed.duplicates) hint.push(`${parsed.duplicates} ${parsed.duplicates === 1 ? 'Duplikat ausgeblendet' : 'Duplikate ausgeblendet'}`);
    if (parsed.rejectedLength) hint.push(`${parsed.rejectedLength} ${parsed.rejectedLength === 1 ? 'Kennung zu lang' : 'Kennungen zu lang'}`);
    const uncertain = state.results.filter(r => r.confidence < 85 || r.imeiValid === false).length;
    if (uncertain) hint.push(`${uncertain} bitte besonders prüfen`);
    $('resultFootnote').textContent = hint.length ? hint.join(' · ') : 'Mit dem Original vergleichen. Zum Korrigieren ins Textfeld klicken.';
    for (const row of state.results) addRow(row);
    updateSelection();
  }
  function rowStatus(row) {
    const validation = NumberOCR.validate(row.value, state.mode, getOptions().maxLength);
    if (validation) return { text: validation, css: 'error', invalid: true };
    row.type = NumberOCR.classify(row.value, state.mode);
    row.imeiValid = row.type === 'IMEI' ? NumberOCR.luhn(row.value) : null;
    let text = row.type;
    if (row.imeiValid === true) text += ' · Prüfziffer stimmt';
    else if (row.imeiValid === false) text += ' · Prüfziffer abweichend';
    else if (!row.edited && row.confidence < 85) text += ' · Bitte prüfen';
    if (row.grouped) text += ' · Zifferngruppen verbunden';
    if (row.occurrences > 1) text += ` · ${row.occurrences}×`;
    if (row.edited) text += ' · Bearbeitet';
    return { text, css: row.imeiValid === false || (!row.edited && row.confidence < 85) ? 'warning' : '', invalid: false };
  }
  function addRow(row) {
    const element = document.createElement('div'); element.className = 'result-row'; element.dataset.id = row.id;
    const checkbox = document.createElement('input'); checkbox.type = 'checkbox'; checkbox.checked = row.selected; checkbox.setAttribute('aria-label', `Kennung ${row.id + 1} auswählen`);
    checkbox.addEventListener('change', () => { row.selected = checkbox.checked; updateSelection(); });
    const number = document.createElement('span'); number.className = 'row-number'; number.textContent = String(row.id + 1).padStart(2, '0');
    const main = document.createElement('div'); main.className = 'row-main';
    const input = document.createElement('input'); input.type = 'text'; input.value = row.value; input.className = 'value-input'; input.spellcheck = false; input.autocomplete = 'off'; input.setAttribute('aria-label', `Kennung ${row.id + 1} bearbeiten`); input.title = `OCR-Original: ${row.original}`;
    const detail = document.createElement('div'); detail.className = 'row-detail';
    const detailText = document.createElement('span'); detail.append(detailText);
    function refreshStatus() {
      const status = rowStatus(row); detailText.textContent = status.text; detailText.className = status.css;
      element.classList.toggle('invalid', status.invalid); input.setAttribute('aria-invalid', String(status.invalid));
    }
    input.addEventListener('input', () => { row.value = input.value; row.edited = true; refreshStatus(); updateSelection(); });
    input.addEventListener('focus', () => highlight(row));
    main.append(input, detail);
    const copy = document.createElement('button'); copy.className = 'icon-button'; copy.title = 'Diese Kennung kopieren'; copy.setAttribute('aria-label', `Kennung ${row.id + 1} kopieren`); copy.innerHTML = icon('copy');
    copy.addEventListener('click', () => { if (NumberOCR.validate(row.value, state.mode, getOptions().maxLength)) notify('Bitte zuerst die markierte Kennung korrigieren.', true); else copyValues([row.value]); });
    element.addEventListener('click', event => { if (event.target !== checkbox) highlight(row); });
    element.append(checkbox, number, main, copy); $('resultsList').append(element); refreshStatus();
  }
  function getSelected() { return state.results.filter(r => r.selected); }
  function updateSelection() {
    const selected = getSelected();
    const hasInvalid = selected.some(row => !!NumberOCR.validate(row.value, state.mode, getOptions().maxLength));
    $('copyBtn').disabled = state.busy || !selected.length || hasInvalid;
    $('exportBtn').disabled = state.busy || !selected.length || hasInvalid;
    $('selectedCount').textContent = `${selected.length} von ${state.results.length} ausgewählt`;
    $('selectAll').checked = state.results.length > 0 && selected.length === state.results.length;
    $('selectAll').indeterminate = selected.length > 0 && selected.length < state.results.length;
    $('copyBtn').title = hasInvalid ? 'Bitte ungültige Kennungen korrigieren oder abwählen.' : 'Ausgewählte Kennungen kopieren';
  }
  async function copyValues(values) {
    const text = values.join('\n');
    try {
      if (!navigator.clipboard || !window.isSecureContext) throw new Error('fallback');
      await navigator.clipboard.writeText(text);
    } catch {
      const area = document.createElement('textarea'); area.value = text;
      area.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0';
      document.body.append(area); area.select();
      const ok = document.execCommand('copy'); area.remove();
      if (!ok) { notify('Kopieren wurde vom Browser blockiert. Nutze bitte den Export.', true); return; }
    }
    notify(`${values.length} ${values.length === 1 ? 'Kennung kopiert.' : 'Kennungen kopiert.'} In Excel die Zielspalte vor dem Einfügen als „Text“ formatieren.`);
  }
  function exportValues() {
    const values = getSelected().map(row => row.value);
    if (!values.length) return;
    const blob = new Blob([NumberOCR.excelXML(values)], { type: 'application/vnd.ms-excel;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a'); link.href = url; link.download = 'Kennungen.xml';
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    notify('Excel-Datei mit Textzellen exportiert. Führende Nullen bleiben erhalten.');
  }
  function drawImage() {
    canvas.width = state.image.width; canvas.height = state.image.height;
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(state.image, 0, 0);
  }
  async function loadFile(file) {
    if (!file) return;
    if (!runtimeReady()) return;
    if (!/^image\/(png|jpeg|webp|bmp|x-ms-bmp)$/.test(file.type)) { notify('Bitte eine PNG-, JPG-, WEBP- oder BMP-Bilddatei verwenden.', true); return; }
    if (file.size > 20 * 1024 * 1024) { notify('Das Bild ist größer als 20 MB. Bitte eine kleinere Datei verwenden.', true); return; }
    const stopping = stopRecognition();
    const request = state.request;
    await stopping;
    if (request !== state.request) return;
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = url; });
      if (request !== state.request) return;
      if (image.width * image.height > 45000000 || image.width > 18000 || image.height > 18000) { notify('Dieses Bild ist zu groß. Bitte auf maximal 45 Megapixel verkleinern.', true); return; }
      const source = document.createElement('canvas'); source.width = image.naturalWidth; source.height = image.naturalHeight;
      const ctx = source.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, source.width, source.height); ctx.drawImage(image, 0, 0);
      state.image = source; state.name = file.name || 'Zwischenablage.png'; state.crop = null; state.cropMode = false;
      clearResults(); $('cropRect').hidden = true; $('resetCropBtn').hidden = true;
      $('uploadEmpty').hidden = true; $('imageLoaded').hidden = false; $('dropzone').classList.add('has-image');
      $('fileName').textContent = state.name; $('fileName').title = state.name;
      drawImage(); recognize();
    } catch { if (request === state.request) notify('Die Bilddatei konnte nicht geöffnet werden. Bitte eine andere Datei wählen.', true); }
    finally { URL.revokeObjectURL(url); $('fileInput').value = ''; }
  }
  async function pasteFromClipboard() {
    if (!navigator.clipboard?.read) { notify('Hier bitte Strg+V (Mac: ⌘+V) verwenden oder eine Bilddatei auswählen.', true); return; }
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const type = item.types.find(t => /^image\/(png|jpeg|webp|bmp)$/.test(t));
        if (type) { const blob = await item.getType(type); loadFile(new File([blob], 'Zwischenablage.' + type.split('/')[1], { type })); return; }
      }
      notify('Kein Bild in der Zwischenablage. Bitte einen Screenshot oder ein Bild kopieren.', true);
    } catch { notify('Zugriff auf die Zwischenablage nicht möglich. Klicke ins Fenster und drücke Strg+V (Mac: ⌘+V).', true); }
  }
  async function removeImage() {
    await stopRecognition(); state.image = null; state.crop = null; state.cropMode = false;
    clearResults(); canvas.width = canvas.height = 1;
    $('uploadEmpty').hidden = false; $('imageLoaded').hidden = true; $('dropzone').classList.remove('has-image');
    $('cropRect').hidden = true; $('resetCropBtn').hidden = true; $('rerunBtn').disabled = true;
  }
  function positionRect(box, css = '') {
    const rect = $('cropRect');
    rect.className = 'crop-rectangle' + (css ? ' ' + css : '');
    rect.style.left = `${box.x / canvas.width * 100}%`; rect.style.top = `${box.y / canvas.height * 100}%`;
    rect.style.width = `${box.width / canvas.width * 100}%`; rect.style.height = `${box.height / canvas.height * 100}%`;
    rect.hidden = false;
  }
  function highlight(row) {
    if (!state.transform || !row.bbox || state.cropMode || state.busy) return;
    clearTimeout(state.highlightTimer);
    const { region, scale, padding } = state.transform;
    positionRect({ x: (row.bbox.x - padding) / scale + region.x, y: (row.bbox.y - padding) / scale + region.y, width: row.bbox.width / scale, height: row.bbox.height / scale }, 'highlight');
    state.highlightTimer = setTimeout(() => { if (state.crop) positionRect(state.crop); else $('cropRect').hidden = true; }, 2500);
  }
  function setCropMode() {
    state.cropMode = !state.cropMode;
    clearTimeout(state.highlightTimer);
    $('cropBtn').setAttribute('aria-pressed', String(state.cropMode)); $('canvasWrap').classList.toggle('cropping', state.cropMode);
    if (state.cropMode) notify('Im Bild den gewünschten Erkennungsbereich aufziehen.');
  }
  let cropStart = null;
  function point(event) {
    const bounds = canvas.getBoundingClientRect();
    return { x: Math.max(0, Math.min(canvas.width, (event.clientX - bounds.left) * canvas.width / bounds.width)), y: Math.max(0, Math.min(canvas.height, (event.clientY - bounds.top) * canvas.height / bounds.height)) };
  }
  function boxBetween(a, b) { return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) }; }
  canvas.addEventListener('pointerdown', event => { if (!state.cropMode || state.busy) return; event.preventDefault(); cropStart = point(event); canvas.setPointerCapture(event.pointerId); });
  canvas.addEventListener('pointermove', event => { if (cropStart) positionRect(boxBetween(cropStart, point(event))); });
  canvas.addEventListener('pointerup', event => {
    if (!cropStart) return;
    const box = boxBetween(cropStart, point(event)); cropStart = null;
    if (box.width < 12 || box.height < 12) { if (state.crop) positionRect(state.crop); else $('cropRect').hidden = true; return; }
    state.crop = box; $('resetCropBtn').hidden = false;
    recognize();
  });
  canvas.addEventListener('pointercancel', () => { cropStart = null; if (state.crop) positionRect(state.crop); else $('cropRect').hidden = true; });
  $('resetCropBtn').addEventListener('click', () => { state.crop = null; $('cropRect').hidden = true; $('resetCropBtn').hidden = true; recognize(); });
  $('rotateBtn').addEventListener('click', () => {
    if (!state.image || state.busy) return;
    const rotated = document.createElement('canvas'); rotated.width = state.image.height; rotated.height = state.image.width;
    const ctx = rotated.getContext('2d'); ctx.translate(0, rotated.height); ctx.rotate(-Math.PI / 2); ctx.drawImage(state.image, 0, 0);
    state.image = rotated; state.crop = null; $('cropRect').hidden = true; $('resetCropBtn').hidden = true;
    drawImage(); recognize();
  });
  function makeSample() {
    const sample = document.createElement('canvas'); sample.width = 1000; sample.height = 460;
    const ctx = sample.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, sample.width, sample.height);
    ctx.fillStyle = '#217346'; ctx.fillRect(0, 0, 1000, 48); ctx.font = '16px Arial'; ctx.fillStyle = '#fff'; ctx.fillText('Kundenbestand · Beispiel', 23, 30);
    ctx.fillStyle = '#f1f5f2'; ctx.fillRect(0, 48, 1000, 35); ctx.fillStyle = '#768278'; ctx.font = '14px Arial'; ['A', 'B', 'C'].forEach((v, i) => ctx.fillText(v, 155 + i * 320, 71));
    const values = [['IMEI', 'RFID', 'Seriennummer'], ['352099001761481', '04A7B2C901', 'SN-2026-0042'], ['490154203237518', '00F1A2B3C4', 'DEV_00127'], ['354809104578544', '04D8E9F012', 'AB-009821'], ['352099001761481', '00C4D5E6F7', '00001234567890123456']];
    ctx.strokeStyle = '#dce4dd'; ctx.lineWidth = 1;
    for (let col = 0; col <= 3; col++) { ctx.beginPath(); ctx.moveTo(20 + col * 320, 83); ctx.lineTo(20 + col * 320, 433); ctx.stroke(); }
    for (let row = 0; row <= 5; row++) { ctx.beginPath(); ctx.moveTo(20, 83 + row * 70); ctx.lineTo(980, 83 + row * 70); ctx.stroke(); }
    values.forEach((row, r) => row.forEach((value, c) => { ctx.fillStyle = r === 0 ? '#466b51' : '#263c2d'; ctx.font = `${r === 0 ? 'bold 19px Arial' : '21px monospace'}`; ctx.fillText(value, 34 + c * 320, 125 + r * 70); }));
    sample.toBlob(blob => { if (blob) loadFile(new File([blob], 'Beispiel-Kundenbestand.png', { type: 'image/png' })); });
  }
  $('sampleBtn').addEventListener('click', makeSample);
  $('chooseBtn').addEventListener('click', () => $('fileInput').click());
  $('replaceBtn').addEventListener('click', () => $('fileInput').click());
  $('fileInput').addEventListener('change', event => loadFile(event.target.files[0]));
  $('pasteBtn').addEventListener('click', pasteFromClipboard);
  $('removeBtn').addEventListener('click', removeImage);
  $('cancelBtn').addEventListener('click', async () => { await stopRecognition(); clearResults(); errorMessage(); notify('Erkennung abgebrochen. Du kannst sie erneut starten.'); });
  $('rerunBtn').addEventListener('click', recognize);
  $('cropBtn').addEventListener('click', setCropMode);
  $('copyBtn').addEventListener('click', () => copyValues(getSelected().map(row => row.value)));
  $('exportBtn').addEventListener('click', exportValues);
  $('selectAll').addEventListener('change', event => { state.results.forEach(row => { row.selected = event.target.checked; }); $('resultsList').querySelectorAll('input[type=checkbox]').forEach(input => { input.checked = event.target.checked; }); updateSelection(); });
  $('settingsBtn').addEventListener('click', () => { $('settingsPanel').hidden = !$('settingsPanel').hidden; $('settingsBtn').setAttribute('aria-expanded', String(!$('settingsPanel').hidden)); });
  document.querySelectorAll('[data-mode]').forEach(button => button.addEventListener('click', () => {
    if (state.busy || state.mode === button.dataset.mode) return;
    state.mode = button.dataset.mode;
    document.querySelectorAll('[data-mode]').forEach(b => { const active = b === button; b.classList.toggle('active', active); b.setAttribute('aria-pressed', String(active)); });
    $('maxLength').value = state.mode === 'imei' ? '15' : String(state.maxLength); $('maxLength').disabled = state.mode === 'imei';
    if (state.image) recognize();
  }));
  $('maxLength').addEventListener('change', () => {
    const value = Number($('maxLength').value);
    state.maxLength = Number.isFinite(value) ? Math.max(1, Math.min(20, Math.trunc(value))) : 20;
    $('maxLength').value = String(state.maxLength);
    if (state.tsv) renderResults();
  });
  ['dedupe', 'digitsOnly', 'joinDigitGroups'].forEach(id => $(id).addEventListener('change', () => { if (!state.busy && state.tsv) renderResults(); }));
  $('enhance').addEventListener('change', () => { if (state.image) recognize(); });
  document.addEventListener('paste', event => {
    const files = Array.from(event.clipboardData?.items || []).filter(item => item.kind === 'file' && item.type.startsWith('image/'));
    if (files.length) { event.preventDefault(); loadFile(files[0].getAsFile()); }
  });
  document.addEventListener('dragenter', event => { if (!Array.from(event.dataTransfer?.types || []).includes('Files')) return; event.preventDefault(); state.dragDepth++; $('dropOverlay').hidden = false; });
  document.addEventListener('dragover', event => { if (Array.from(event.dataTransfer?.types || []).includes('Files')) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; } });
  document.addEventListener('dragleave', () => { state.dragDepth = Math.max(0, state.dragDepth - 1); if (!state.dragDepth) $('dropOverlay').hidden = true; });
  document.addEventListener('drop', event => { if (!event.dataTransfer?.files.length) return; event.preventDefault(); state.dragDepth = 0; $('dropOverlay').hidden = true; if (event.dataTransfer.files.length > 1) notify('Es wird jeweils ein Bild verarbeitet. Das erste Bild wurde ausgewählt.'); loadFile(event.dataTransfer.files[0]); });
  document.addEventListener('dragend', () => { state.dragDepth = 0; $('dropOverlay').hidden = true; });
  $('helpBtn').addEventListener('click', () => $('helpDialog').showModal());
  $('navExtract').addEventListener('click', () => { if (state.image) $('sourceTitle').scrollIntoView({ behavior: 'smooth', block: 'center' }); else $('chooseBtn').focus(); });
  document.querySelectorAll('.close-dialog').forEach(button => button.addEventListener('click', () => button.closest('dialog').close()));
  document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('click', event => { if (event.target === dialog) { const box = dialog.getBoundingClientRect(); if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close(); } }));
  $('expandBtn').addEventListener('click', () => { if (state.image) { $('largeImage').src = state.image.toDataURL('image/png'); $('imageDialog').showModal(); } });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && state.cropMode) { state.cropMode = false; cropStart = null; $('cropBtn').setAttribute('aria-pressed', 'false'); $('canvasWrap').classList.remove('cropping'); if (state.crop) positionRect(state.crop); else $('cropRect').hidden = true; } });
  if (/Mac|iPhone|iPad/.test(navigator.platform)) $('macHint').textContent = '(Mac: ⌘ + V)';
  runtimeReady();
})();
