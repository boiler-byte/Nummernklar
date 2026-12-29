(function (root) {
  'use strict';
  const HEADERS = new Set(['imei', 'imeis', 'imei1', 'imei2', 'rfid', 'rfids', 'seriennummer', 'seriennummern', 'serial', 'serialnumber', 'nummer', 'nummern', 'kennung', 'kennungen', 'id', 'sn', 'nr', 'no', 'pos', 'position', 'artikel', 'artikelnummer', 'geraet', 'gerät', 'bezeichnung', 'status', 'bestand', 'liste']);
  const ALLOWED = /^[A-Za-z0-9_-]+$/;
  function luhn(value) {
    if (!/^\d{15}$/.test(value)) return false;
    let sum = 0;
    for (let i = 0; i < value.length; i++) {
      let n = value.charCodeAt(i) - 48;
      if (i % 2 === 1) { n *= 2; if (n > 9) n -= 9; }
      sum += n;
    }
    return sum % 10 === 0;
  }
  function validate(value, mode, maxLength) {
    if (!value) return 'Kennung fehlt';
    if (!ALLOWED.test(value)) return 'Nur A–Z, a–z, 0–9, - und _ erlaubt';
    if (!/[A-Za-z0-9]/.test(value)) return 'Mindestens ein Buchstabe oder eine Ziffer nötig';
    if (mode === 'imei' && !/^\d{15}$/.test(value)) return 'Eine IMEI hat genau 15 Ziffern';
    if (value.length > maxLength || value.length > 20) return `Maximal ${Math.min(maxLength, 20)} Zeichen erlaubt`;
    return '';
  }
  function classify(value, mode) {
    if (/^\d{15}$/.test(value)) return 'IMEI';
    if (mode === 'rfid') return 'RFID';
    if (mode === 'serial') return 'Seriennummer';
    // RFID encodings vary. Do not infer a chip type or validity from its text.
    return 'Kennung';
  }
  function cleanToken(text) {
    return text.trim().replace(/^[\[\](){},:;"'“”‘’«»]+|[\[\](){},:;.!?"'“”‘’«»]+$/g, '');
  }
  function parseTSV(tsv) {
    const lines = String(tsv || '').trim().split(/\r?\n/);
    const words = [];
    for (const line of lines.slice(1)) {
      const cols = line.split('\t');
      if (cols[0] !== '5' || cols.length < 12) continue;
      const text = cols.slice(11).join('\t').trim();
      if (!text) continue;
      words.push({ text, confidence: Number(cols[10]), key: cols.slice(1, 5).join('-'), bbox: { x: Number(cols[6]), y: Number(cols[7]), width: Number(cols[8]), height: Number(cols[9]) } });
    }
    return words;
  }
  function mergeBox(words) {
    const x = Math.min(...words.map(w => w.bbox.x));
    const y = Math.min(...words.map(w => w.bbox.y));
    return { x, y, width: Math.max(...words.map(w => w.bbox.x + w.bbox.width)) - x, height: Math.max(...words.map(w => w.bbox.y + w.bbox.height)) - y };
  }
  function visualLines(words) {
    // Sparse OCR can put adjacent digit groups in different text blocks. Use
    // their vertical positions to find physical rows without crossing rows.
    const sorted = [...words].sort((a, b) => {
      const page = Number(a.key.split('-')[0]) - Number(b.key.split('-')[0]);
      return page || (a.bbox.y + a.bbox.height / 2) - (b.bbox.y + b.bbox.height / 2) || a.bbox.x - b.bbox.x;
    });
    const rows = [];
    for (const word of sorted) {
      const center = word.bbox.y + word.bbox.height / 2;
      const page = word.key.split('-')[0];
      const last = rows[rows.length - 1];
      const reference = last?.words[0];
      const overlap = reference ? Math.min(word.bbox.y + word.bbox.height, reference.bbox.y + reference.bbox.height) - Math.max(word.bbox.y, reference.bbox.y) : 0;
      const smallerHeight = reference ? Math.min(word.bbox.height, reference.bbox.height) : 0;
      if (last && last.page === page && smallerHeight > 0 && overlap >= smallerHeight * .6 && Math.abs(center - last.center) <= smallerHeight * .4) {
        last.words.push(word);
      } else rows.push({ page, center, words: [word] });
    }
    return rows.map(row => row.words.sort((a, b) => a.bbox.x - b.bbox.x));
  }
  function extract(tsv, options = {}) {
    const { mode = 'all', maxLength = 20, digitsOnly = false, dedupe = true, joinDigitGroups = false } = options;
    const words = parseTSV(tsv);
    const byLine = new Map();
    words.forEach(word => { if (!byLine.has(word.key)) byLine.set(word.key, []); byLine.get(word.key).push(word); });
    const candidates = [];
    const lines = joinDigitGroups ? visualLines(words) : byLine.values();
    for (const line of lines) {
      // The opt-in mode treats each numeric image row as one identifier. The
      // existing IMEI-specific rule remains available with the option off.
      // Validate length after joining; never return fragments of a long ID.
      const nonHeaders = line.filter(w => !HEADERS.has(cleanToken(w.text).toLowerCase()));
      const numericGroups = nonHeaders.length > 1 && nonHeaders.every(w => /^\d+$/.test(w.text));
      const groupedIMEI = numericGroups && nonHeaders.map(w => w.text).join('').length === 15 && (mode === 'imei' || mode === 'all');
      const groupedRow = joinDigitGroups && nonHeaders.length > 0 && nonHeaders.every(w => /^\d+(?:[ \t\u00a0\u202f]+\d+)*$/.test(w.text)) && (nonHeaders.length > 1 || nonHeaders.some(w => /[ \t\u00a0\u202f]/.test(w.text)));
      if (groupedRow || groupedIMEI) {
        candidates.push({ text: nonHeaders.map(w => w.text.replace(/[ \t\u00a0\u202f]+/g, '')).join(''), original: nonHeaders.map(w => w.text).join(' '), confidence: Math.min(...nonHeaders.map(w => w.confidence)), bbox: mergeBox(nonHeaders), grouped: true });
      } else candidates.push(...line);
    }
    const results = []; let duplicates = 0; let rejectedLength = 0;
    const seen = new Map();
    for (const word of candidates) {
      const value = cleanToken(word.text);
      if (!value || HEADERS.has(value.toLowerCase()) || !ALLOWED.test(value) || !/[A-Za-z0-9]/.test(value)) continue;
      if (mode === 'imei' && !/^\d{15}$/.test(value)) continue;
      if (value.length > Math.min(maxLength, 20)) { rejectedLength++; continue; }
      if (digitsOnly && !/\d/.test(value)) continue;
      if (dedupe && seen.has(value)) { duplicates++; seen.get(value).occurrences++; continue; }
      const type = classify(value, mode);
      const entry = { id: results.length, value, original: word.original || word.text, confidence: word.confidence, bbox: word.bbox, type, grouped: !!word.grouped, imeiValid: type === 'IMEI' ? luhn(value) : null, selected: true, edited: false, occurrences: 1 };
      seen.set(value, entry); results.push(entry);
    }
    return { results, duplicates, rejectedLength };
  }
  function xmlEscape(text) {
    return String(text).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
  }
  function excelXML(values) {
    // SpreadsheetML text cells keep 20-digit identifiers, leading zeroes, and
    // values starting with '-' intact; no formulas are generated.
    return '<?xml version="1.0" encoding="UTF-8"?>\n<?mso-application progid="Excel.Sheet"?>\n' +
      '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Styles><Style ss:ID="Text"><NumberFormat ss:Format="@"/></Style></Styles><Worksheet ss:Name="Kennungen"><Table><Column ss:Width="210"/>' +
      values.map(value => '<Row><Cell ss:StyleID="Text"><Data ss:Type="String">' + xmlEscape(value) + '</Data></Cell></Row>').join('') +
      '</Table></Worksheet></Workbook>';
  }
  const api = { luhn, validate, classify, cleanToken, parseTSV, extract, excelXML };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NumberOCR = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
