// Exercise the actual shipped browser bundles as library code in isolated VM
// contexts. This is a protocol test, not a browser/UI test. All fetches are
// mapped to local files; network access is deliberately unavailable.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const root = path.resolve(process.env.OCR_DIST || path.join(__dirname, '..'));
const origin = 'https://ocr-test.invalid/';
function localPath(url) {
  const parsed = new URL(url, origin);
  assert.equal(parsed.origin, new URL(origin).origin, 'No external requests in bundle test');
  const result = path.resolve(root, '.' + decodeURIComponent(parsed.pathname));
  assert.ok(result.startsWith(root + path.sep));
  return result;
}
const common = {
  console, URL, Blob, File, TextDecoder, TextEncoder,
  Uint8Array, Uint8ClampedArray, Uint16Array, Uint32Array, Int8Array, Int16Array, Int32Array,
  Float32Array, Float64Array, ArrayBuffer, DataView, WebAssembly,
  setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask, performance,
  atob, btoa,
  fetch: async url => new Response(fs.readFileSync(localPath(url)), { headers: { 'Content-Type': String(url).endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream' } }),
};
class WorkerAdapter {
  constructor(url) {
    this.handlers = []; this.terminated = false;
    const sandbox = { ...common, location: { href: url }, WorkerGlobalScope: class WorkerGlobalScope {},
      addEventListener: (type, handler) => { if (type === 'message') this.handlers.push(handler); },
      postMessage: data => queueMicrotask(() => { if (!this.terminated) this.onmessage?.({ data }); }),
      XMLHttpRequest: class {
        open(method, url) { this.url = url; }
        send() { const b = fs.readFileSync(localPath(this.url)); this.response = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); this.status = 200; }
      },
    };
    sandbox.self = sandbox;
    this.context = vm.createContext(sandbox);
    sandbox.importScripts = url => vm.runInContext(fs.readFileSync(localPath(url), 'utf8'), this.context, { filename: localPath(url) });
    vm.runInContext(fs.readFileSync(localPath(url), 'utf8'), this.context, { filename: localPath(url) });
  }
  postMessage(data) {
    queueMicrotask(() => {
      if (this.terminated) return;
      try { for (const handle of this.handlers) handle({data}); }
      catch(error) { console.error('Browser worker exception:', error); this.onerror?.(error); }
    });
  }
  terminate() { this.terminated = true; }
}
async function main() {
  const sandbox = { ...common, Worker: WorkerAdapter, location: {href: origin} };
  sandbox.self = sandbox; sandbox.window = sandbox; sandbox.document = {};
  const context = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(root, 'vendor/tesseract.min.js'), 'utf8'), context);
  let worker;
  const errors = [];
  try {
    worker = await context.Tesseract.createWorker('eng', 1, {
      workerPath: origin + 'vendor/worker.min.js',
      corePath: origin + 'vendor/tesseract-core-lstm.js',
      langPath: origin + 'vendor/', gzip: false, workerBlobURL: false,
      logger: message => { if (message.progress === 0 || message.progress === 1) console.log(message.status, message.progress); },
      errorHandler: error => { errors.push(String(error)); console.error('Browser bundle rejected:', error); },
    }, {load_system_dawg:'0',load_freq_dawg:'0',load_punc_dawg:'0',load_number_dawg:'0'});
    await worker.setParameters({tessedit_char_whitelist:'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_ ',tessedit_pageseg_mode:'11',preserve_interword_spaces:'1',user_defined_dpi:'300'});
    for (const imagePath of process.argv.slice(2)) {
      const dataUrl = 'data:image/png;base64,' + fs.readFileSync(imagePath).toString('base64');
      const {data} = await worker.recognize(dataUrl, {}, {text:true,tsv:true});
      console.log(JSON.stringify({ file: path.basename(imagePath), text: data.text, tsvLength: data.tsv?.length }));
      assert.ok(data.tsv?.includes('\t'), 'Expected TSV output from the shipped browser worker');
    }
    assert.equal(errors.length, 0);
  } finally { if (worker) await worker.terminate(); }
}
module.exports = { common, WorkerAdapter, root, origin };
if (require.main === module) {
  const timeout = setTimeout(() => { console.error('Bundle test timed out'); process.exit(1); }, 60000);
  main().then(() => { clearTimeout(timeout); }, error => {clearTimeout(timeout);console.error(error?.message || String(error));process.exitCode=1;});
}
