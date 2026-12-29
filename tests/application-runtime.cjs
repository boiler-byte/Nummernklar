// Application integration in a minimal DOM adapter, with a native canvas and
// the actual shipped browser OCR bundles. This is not a real browser UI test.
// It verifies image decoding -> app preprocessing -> PNG -> worker -> results,
// and file:// startup diagnostics, without network access or browser automation.
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const assert = require('node:assert/strict');
const {common, WorkerAdapter, root, origin} = require('./browser-build.cjs');
const graphics = require(process.env.OCR_CANVAS || '@napi-rs/canvas');

class Element {
  constructor(tag = 'div') { this.tagName = tag.toUpperCase(); this.children = []; this.events = {}; this.style = {}; this.dataset = {}; this.checked = false; this.hidden = false; this.value = ''; this.disabled = false; this.textContent = ''; this.attributes = {}; this.nodes = {}; const classes = new Set(); this.classList = { add: c => classes.add(c), remove: c => classes.delete(c), toggle: (c, flag) => {if(flag) classes.add(c); else classes.delete(c);} }; }
  setAttribute(name, value) { this.attributes[name] = value; }
  addEventListener(name, fn) { (this.events[name] ||= []).push(fn); }
  querySelector(name) { return this.nodes[name] ||= new Element(name); }
  querySelectorAll() { return []; }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  focus() {} remove() {} click() {} select() {}
}
class Canvas extends Element {
  constructor() { super('canvas'); this.native = graphics.createCanvas(1,1); }
  set width(value) { this.native.width = value; } get width() { return this.native.width; }
  set height(value) { this.native.height = value; } get height() { return this.native.height; }
  getContext() {
    const native = this.native.getContext('2d');
    return new Proxy(native, {
      get(target, name) { if (name === 'drawImage') return (image, ...args) => target.drawImage(image.native || image, ...args); const value = target[name]; return typeof value === 'function' ? value.bind(target) : value; },
      set(target, name, value) { target[name] = value; return true; }
    });
  }
  toDataURL(...args) { return this.native.toDataURL(...args); }
  toBlob(callback) { callback(new Blob([this.native.toBuffer('image/png')], {type:'image/png'})); }
}
async function setup(protocol='https:', simulatedWorkerError=null) {
  const nodes = {};
  const html = fs.readFileSync(path.join(root,'index.html'),'utf8');
  for (const match of html.matchAll(/<([a-z]+)[^>]*\bid="([^"]+)"[^>]*>/g)) { const el = match[1] === 'canvas' ? new Canvas() : new Element(match[1]); el.hidden = /\bhidden\b/.test(match[0]); nodes[match[2]] = el; }
  nodes.enhance.checked = true; nodes.dedupe.checked = true; nodes.maxLength.value = '20';
  const modes = ['all','imei','rfid','serial'].map(mode=>{const el=new Element('button');el.dataset.mode=mode;return el;});
  const document = {baseURI: protocol === 'file:' ? 'file:///Nummernklar/dist/index.html' : origin,
    getElementById: id => {assert.ok(nodes[id], `Missing element ${id}`);return nodes[id];},
    querySelectorAll: selector => selector === '[data-mode]' ? modes : [],
    createElement: tag => tag === 'canvas' ? new Canvas() : new Element(tag),
    addEventListener() {}, body: new Element('body'),
  };
  const blobs = new Map(); let blobId = 0;
  class LocalURL extends URL {
    static createObjectURL(blob) { const url='blob:fixture-'+blobId++;blobs.set(url,blob);return url; }
    static revokeObjectURL(url) {blobs.delete(url);}
  }
  class Image {
    set src(value) { blobs.get(value).arrayBuffer().then(data=>graphics.loadImage(Buffer.from(data))).then(image=>{this.native=image;this.width=this.naturalWidth=image.width;this.height=this.naturalHeight=image.height;this.onload();},error=>this.onerror(error)); }
  }
  const timers = new Set();
  let workerStarts = 0;
  class CountedWorker extends WorkerAdapter { constructor(...args) {super(...args);workerStarts++;} }
  const sandbox = { ...common, URL: LocalURL, Worker: CountedWorker, document, Image, HTMLElement: Element,
    navigator: {platform:'test'}, location:{href:document.baseURI,protocol},
    FileReader: class { readAsArrayBuffer(blob) {blob.arrayBuffer().then(data=>{this.result=data;this.onload();});} },
    setTimeout: (callback,ms)=>{ const timer=setTimeout(callback,ms);timers.add(timer);return timer; },
    clearTimeout: timer=>{clearTimeout(timer);timers.delete(timer);},
  };
  sandbox.self=sandbox; sandbox.window=sandbox;
  const context=vm.createContext(sandbox);
  for(const name of ['vendor/tesseract.min.js','engine.js']) vm.runInContext(fs.readFileSync(path.join(root,name),'utf8'),context,{filename:name});
  if (simulatedWorkerError) sandbox.Tesseract.createWorker = async()=>{throw new Error(simulatedWorkerError);};
  vm.runInContext(fs.readFileSync(path.join(root,'app.js'),'utf8'),context,{filename:'app.js'});
  return {nodes,modes,get workerStarts(){return workerStarts;},dispose:()=>{for(const t of timers) clearTimeout(t);},load:async file=>{
    const type=file.endsWith('.webp')?'image/webp':'image/png';
    const input=new File([fs.readFileSync(file)],path.basename(file),{type});
    await nodes.fileInput.events.change[0]({target:{files:[input]}});
    const start=Date.now();
    while(!nodes.processing.hidden){assert.ok(Date.now()-start<60000,'App recognition timed out');await new Promise(r=>setTimeout(r,25));}
  }};
}
async function main(){
  let app = await setup('file:');
  assert.equal(app.nodes.ocrError.hidden,false);assert.match(app.nodes.ocrErrorMessage.textContent,/Starten.bat/);app.dispose();
  console.log('PASS app: file:// shows a startup instruction before any image is rejected');
  app = await setup('https:','OCR-ASSET-MISSING-TEST');
  try {
    await app.load(path.join(__dirname,'fixtures/identifiers.png'));
    assert.equal(app.nodes.ocrError.hidden,false);assert.match(app.nodes.ocrErrorDetails.textContent,/OCR-ASSET-MISSING-TEST/);assert.match(app.nodes.ocrErrorTitle.textContent,/gestartet/);assert.doesNotMatch(app.nodes.ocrErrorMessage.textContent,/gut lesbares Bild/);
  } finally {app.dispose();}
  console.log('PASS app: worker startup failure preserves the real diagnostic');
  app = await setup();
  try {
    await app.load(path.join(__dirname,'fixtures/identifiers.png'));
    assert.equal(app.nodes.ocrError.hidden,true,app.nodes.ocrErrorDetails.textContent);
    assert.ok(Number(app.nodes.resultCount.textContent)>0);
    assert.ok(app.nodes.resultsList.children.some(row=>row.children[2].children[0].value==='00001234567890123456'));
    console.log('PASS app: complete image-to-result pipeline preserves 20-digit values');
    const fixtures = process.argv.slice(2);
    for (let i=0;i<fixtures.length;i++) {
      const grouped=fixtures[i]==='--grouped';
      const fixture=grouped?fixtures[++i]:fixtures[i];
      app.nodes.joinDigitGroups.checked=false;
      await app.load(fixture);
      assert.equal(app.nodes.ocrError.hidden,true,app.nodes.ocrErrorDetails.textContent);
      const values=app.nodes.resultsList.children.map(row=>row.children[2].children[0].value);
      console.log(JSON.stringify({fixture:path.basename(fixture),count:values.length,values}));
      if (grouped) {
        const workerCount=app.workerStarts;
        app.nodes.joinDigitGroups.checked=true;
        app.nodes.joinDigitGroups.events.change[0]();
        const joined=app.nodes.resultsList.children.map(row=>row.children[2].children[0].value);
        console.log(JSON.stringify({groupedFixture:path.basename(fixture),count:joined.length,values:joined}));
        // The bottom of the supplied screenshot is blurred and clipped. Test
        // the legible rows without inferring missing values from a sequence.
        assert.deepEqual(joined.slice(0,9),Array.from({length:9},(_,n)=>String(624403-n)));
        assert.ok(joined.every(value=>/^\d{6}$/.test(value)));
        assert.equal(app.workerStarts,workerCount,'Toggling the setting must reuse existing OCR data');
        app.nodes.joinDigitGroups.checked=false;
        app.nodes.joinDigitGroups.events.change[0]();
        assert.deepEqual(app.nodes.resultsList.children.map(row=>row.children[2].children[0].value),values);
        console.log('PASS app: grouped screenshot gives one identifier per row; live toggle restores the original split results');
      } else {
        assert.ok(values.includes('99920899'),'Expected exact numeric identifier from customer screenshot');
        assert.ok(values.includes('0402702acb4881'),'Expected exact RFID identifier from customer screenshot');
      }
    }
    await app.nodes.removeBtn.events.click[0]();
  } finally {app.dispose();}
}
main().catch(error=>{console.error(error?.message||String(error));process.exitCode=1;});
