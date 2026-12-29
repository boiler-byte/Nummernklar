const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'..');
function runtime(scope='https://example.test/ocr/') {
  const handlers={}, stores=new Map();let offline=false,skipped=0,claimed=0;
  const caches={
    open:async name=>{if(!stores.has(name))stores.set(name,new Map());const store=stores.get(name);return {put:async(k,v)=>store.set(String(k),v.clone()),match:async k=>store.get(String(k))?.clone()};},
    keys:async()=>[...stores.keys()],delete:async name=>stores.delete(name)
  };
  const ctx=vm.createContext({URL,Request,Response,caches,console,
    self:{registration:{scope},clients:{claim:async()=>{claimed++;}},skipWaiting:()=>{skipped++;},addEventListener:(name,fn)=>handlers[name]=fn},
    fetch:async request=>{if(offline)throw new Error('offline');const url=new URL(request.url);assert.ok(url.href.startsWith(scope));const local=path.join(root,url.pathname.slice(new URL(scope).pathname.length)||'index.html');return new Response(fs.readFileSync(local),{headers:{'content-type':local.endsWith('.html')?'text/html':'application/octet-stream'}});}
  });
  vm.runInContext(fs.readFileSync(path.join(root,'sw.js'),'utf8'),ctx);
  return {stores,caches,handlers,get skipped(){return skipped;},get claimed(){return claimed;},offline:()=>offline=true,
    run:async type=>{let done;handlers[type]({waitUntil:p=>done=p});await done;},
    get:async(url,method='GET')=>{let response;handlers.fetch({request:new Request(url,{method}),respondWith:p=>response=p});return response?await response:undefined;}
  };
}
test('manifest icons and every precached asset exist at the root',async()=>{
  const manifest=JSON.parse(fs.readFileSync(path.join(root,'manifest.webmanifest')));
  assert.equal(manifest.display,'standalone');assert.equal(manifest.start_url,'./');
  for(const size of ['192x192','512x512'])assert.ok(manifest.icons.some(i=>i.sizes===size));
  for(const icon of manifest.icons){const bytes=fs.readFileSync(path.join(root,icon.src));assert.equal(bytes.toString('hex',1,4),'504e47');}
  const r=runtime();await r.run('install');assert.equal(r.skipped,0);
  const cached=[...r.stores.values()][0];
  for(const name of ['vendor/eng.traineddata','vendor/tesseract-core-lstm.wasm','vendor/worker.min.js','app.js'])assert.ok([...cached.keys()].some(k=>k.endsWith(name)));
});
test('full app and OCR files work offline in a subdirectory and with query strings',async()=>{
  const r=runtime();await r.run('install');await r.run('activate');r.offline();
  assert.equal(r.claimed,1);
  for(const name of ['','index.html','app.js','engine.js','pwa.js','vendor/eng.traineddata','vendor/tesseract-core-lstm.wasm','vendor/worker.min.js']){
    const response=await r.get('https://example.test/ocr/'+name+'?test=1');
    assert.ok(response?.ok,name);assert.ok((await response.arrayBuffer()).byteLength>0,name);
  }
});
test('never intercept customer files, remote requests or posts; cleanup is scope-specific',async()=>{
  const r=runtime();await r.run('install');
  await r.caches.open('another-app-cache');await r.caches.open('nummernklar-'+encodeURIComponent('https://example.test/other/')+'-1');
  await r.caches.open('nummernklar-'+encodeURIComponent('https://example.test/ocr/')+'-old');
  await r.run('activate');
  assert.ok(r.stores.has('another-app-cache'));assert.ok([...r.stores.keys()].some(k=>k.includes(encodeURIComponent('/other/'))));
  assert.ok(![...r.stores.keys()].some(k=>k.endsWith('-old')));
  assert.equal(await r.get('https://example.test/ocr/customer.png'),undefined);
  assert.equal(await r.get('https://elsewhere.test/app.js'),undefined);
  assert.equal(await r.get('https://example.test/ocr/index.html','POST'),undefined);
  r.handlers.message({data:{type:'ACTIVATE_UPDATE'}});assert.equal(r.skipped,1);
});
