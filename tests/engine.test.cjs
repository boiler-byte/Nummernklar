const { test } = require('node:test');
const assert = require('node:assert/strict');
const E = require('../engine.js');
function tsv(rows) {
  return 'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext\n' + rows.map((r, i) => `5\t${r.page ?? 1}\t${r.block ?? 1}\t1\t${r.line ?? i + 1}\t${i + 1}\t${r.x ?? 10}\t${r.y ?? 20 * i}\t${r.width ?? 100}\t${r.height ?? 18}\t${r.conf ?? 95}\t${r.text}`).join('\n');
}
test('validates full IMEIs including the Luhn check digit', () => {
  assert.equal(E.luhn('490154203237518'), true);
  assert.equal(E.luhn('352099001761481'), true);
  assert.equal(E.luhn('490154203237519'), false);
  assert.equal(E.luhn('49015420323751'), false);
  assert.equal(E.luhn('4901542032375180'), false);
});
test('preserves leading zeroes, case, hyphens, underscores and 20-digit values', () => {
  const expected = ['00001234567890123456', 'aBc-00_12', '-00123', 'ABC', '7'];
  const result = E.extract(tsv(expected.map(text => ({text}))));
  assert.deepEqual(result.results.map(r => r.value), expected);
});
test('never truncates or extracts a substring of overlong or malformed IDs', () => {
  const result = E.extract(tsv([{text:'123456789012345678901'}, {text:'ABC/123'}, {text:'A@B123'}, {text:'SN-123'}]));
  assert.deepEqual(result.results.map(r => r.value), ['SN-123']);
  assert.equal(result.rejectedLength, 1);
});
test('deduplicates exact case-sensitive values and retains their occurrence count', () => {
  const data = tsv([{text:'ABC-001'}, {text:'ABC-001'}, {text:'abc-001'}]);
  const result = E.extract(data);
  assert.equal(result.results.length, 2); assert.equal(result.duplicates, 1);
  assert.equal(result.results[0].occurrences, 2);
  assert.equal(E.extract(data, {dedupe:false}).results.length, 3);
});
test('IMEI mode keeps a failed checksum visible for human review', () => {
  const result = E.extract(tsv([{text:'490154203237518'}, {text:'490154203237519'}, {text:'00123'}, {text:'RFID-123'}]), {mode:'imei'});
  assert.equal(result.results.length, 2);
  assert.equal(result.results[1].imeiValid, false);
});
test('joins separated digit groups only for an entire line with exactly 15 digits', () => {
  const result = E.extract(tsv([{text:'35',line:1}, {text:'209900',line:1}, {text:'1761481',line:1}, {text:'490154203237518',line:2}, {text:'490154203237519',line:2}]), {mode:'imei'});
  assert.deepEqual(result.results.map(r => r.value), ['352099001761481', '490154203237518', '490154203237519']);
  assert.equal(result.results[0].grouped, true);
});
test('digit filter is optional and does not change recognized values', () => {
  const data = tsv([{text:'ABC'}, {text:'ABC1'}, {text:'Seriennummer'}]);
  assert.deepEqual(E.extract(data).results.map(r => r.value), ['ABC', 'ABC1']);
  assert.deepEqual(E.extract(data, {digitsOnly:true}).results.map(r => r.value), ['ABC1']);
});
test('invalid manual edits are rejected, without silently fixing the value', () => {
  assert.ok(E.validate('ABC 123', 'all', 20));
  assert.ok(E.validate('1'.repeat(21), 'all', 20));
  assert.ok(E.validate('ABC', 'imei', 15));
  assert.ok(E.validate('---', 'all', 20));
  assert.equal(E.validate('490154203237519', 'imei', 15), '');
});
test('Excel export stores identifiers as explicit strings, never numbers or formulas', () => {
  const xml = E.excelXML(['00001234567890123456', '-00123', 'ABC_001']);
  assert.match(xml, /ss:Type="String">00001234567890123456/);
  assert.match(xml, /ss:Type="String">-00123/);
  assert.doesNotMatch(xml, /Formula=|ss:Type="Number"/);
  assert.match(E.excelXML(['<x>&']), /&lt;x&gt;&amp;/);
});
test('optional digit grouping joins physical rows across separate OCR text blocks', () => {
  const data = tsv([
    {text:'624',x:10,y:10,width:30,height:14,block:1,line:1},
    {text:'624',x:10,y:45,width:30,height:14,block:1,line:2},
    {text:'403',x:50,y:11,width:30,height:14,block:2,line:1},
    {text:'402',x:50,y:45,width:30,height:14,block:2,line:2},
  ]);
  const off = E.extract(data);
  assert.deepEqual(off.results.map(r=>r.value), ['624','403','402']);
  const on = E.extract(data,{joinDigitGroups:true});
  assert.deepEqual(on.results.map(r=>r.value), ['624403','624402']);
  assert.equal(on.results[0].original,'624 403');
  assert.equal(on.results[0].grouped,true);
  assert.deepEqual(on.results[0].bbox,{x:10,y:10,width:70,height:15});
});
test('joined IDs preserve leading zeroes, obey the combined length and are never truncated', () => {
  const data = tsv([{text:'0000',x:10,y:10,width:40},{text:'1234567890123456',x:60,y:10,width:160}]);
  assert.deepEqual(E.extract(data,{joinDigitGroups:true}).results.map(r=>r.value), ['00001234567890123456']);
  assert.deepEqual(E.extract(data,{joinDigitGroups:true,maxLength:19}).results, []);
  const tooLong=E.extract(tsv([{text:'12345678901',x:10,y:10},{text:'1234567890',x:120,y:10}]),{joinDigitGroups:true});
  assert.equal(tooLong.results.length,0); assert.equal(tooLong.rejectedLength,1);
});
test('optional grouping never crosses image rows or pages and never joins letters', () => {
  const data = tsv([
    {text:'001',x:10,y:10,width:30}, {text:'002',x:50,y:35,width:30},
    {text:'003',x:90,y:35,width:30,page:2},
    {text:'SN_',x:10,y:70,width:30,page:2}, {text:'123',x:50,y:70,width:30,page:2},
  ]);
  assert.deepEqual(E.extract(data,{joinDigitGroups:true}).results.map(r=>r.value), ['001','002','003','SN_','123']);
});
test('grouping happens before duplicate suppression and keeps complete occurrences', () => {
  const data = tsv([
    {text:'624',x:10,y:10},{text:'403',x:120,y:10},
    {text:'624',x:10,y:40},{text:'403',x:120,y:40},
  ]);
  const result=E.extract(data,{joinDigitGroups:true});
  assert.deepEqual(result.results.map(r=>r.value), ['624403']);
  assert.equal(result.duplicates,1);assert.equal(result.results[0].occurrences,2);
});
test('optional grouping also removes ordinary or narrow spaces inside a single OCR word', () => {
  const data = tsv([{text:'624 403'}, {text:'000\u202f012'}]);
  assert.deepEqual(E.extract(data,{joinDigitGroups:true}).results.map(r=>r.value), ['624403','000012']);
  assert.deepEqual(E.extract(data).results, []);
});
