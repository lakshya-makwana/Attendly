import test from 'node:test';
import assert from 'node:assert/strict';
import {purchasePreview,indianBusinessDate,cents,decimalMoney} from './materials.js';
import {materialReportSections,safeExcelText} from './materialReportData.js';
import {generateMaterialsDocumentHtml,PRINTABLE_DOCUMENT_CSP} from './printableDocument.js';
import {createMaterialRequestSession} from './materialRequestSession.js';
import {exportMaterialExcel,exportMaterialPdf} from './materialReportExports.js';
import * as XLSX from 'xlsx';

test('exact four-place quantity/rate multiplication and half-up money rounding',()=>{
  const r=purchasePreview({items:[{quantity:'1.005',rate:'1'},{quantity:'2.0001',rate:'10.1234'}],transport:'10',other:'5',discount:'1',initial_payment:'10'});
  assert.deepEqual(r,{items:['1.01','20.25'],subtotal:'21.26',total:'35.26',pending:'25.26'});
  assert.equal(decimalMoney(cents('9999999999.99')),'9999999999.99');
  assert.throws(()=>cents('NaN'));assert.throws(()=>cents('-1'));assert.throws(()=>cents('1.001'));
});
test('new material dates follow India even while browser/server is in UTC',()=>{
  assert.equal(indianBusinessDate(new Date('2026-12-31T20:00:00Z')),'2027-01-01');
});
const fixture={start:'2026-10-01',end:'2026-10-31',opening_outstanding:'50',material_expenses:'355',payments_made:'100',paid:'100',closing_outstanding:'305',current_outstanding:'305',
  events:[],payments:[],allocations:[],purchases:[{date:'2026-10-01',invoice:'=1+1',site:'<script>alert(1)</script>',vendor:'Shree',transport:'10',other:'0',discount:'5',total:'355',paid:'100',pending:'255',items:[{category_name:'Cement',quantity:'2',unit:'Bags',rate:'100',cost:'200'},{category_name:'Sand',quantity:'3',unit:'Brass',rate:'50',cost:'150'}]}]};
test('invoice charges, purchase totals, paid/pending appear only once across item rows',()=>{
  const rows=materialReportSections(fixture)[2].rows;
  assert.equal(rows.length,2);assert.equal(rows.reduce((sum,r)=>sum+Number(r[12]||0),0),355);
  assert.equal(rows.reduce((sum,r)=>sum+Number(r[9]||0),0),10);
  assert.equal(rows[1][12],'');
  assert.equal(rows.reduce((sum,r)=>sum+Number(r[16]||0),0),355);
});
test('cancelled invoice original amounts are retained but its expense contribution is zero',()=>{
  const data={...fixture,purchases:fixture.purchases.map(p=>({...p,cancelled_on:'2026-10-02',correction_reason:'Wrong invoice',expense_in_period:'0'}))};
  const rows=materialReportSections(data)[2].rows;
  assert.equal(rows[0][12],355);assert.equal(rows.reduce((sum,r)=>sum+Number(r[16]||0),0),0);
});
test('Excel text cannot become a formula and numeric values remain numeric',()=>{
  for(const value of ['=SUM(A1:A2)',' +cmd','-1+2','@SUM(A1)','\t=1+1','\u0000 =1+1'])assert.ok(safeExcelText(value).startsWith("'"));
  assert.equal(safeExcelText('Shree Traders'),'Shree Traders');
  assert.equal(typeof materialReportSections(fixture)[2].rows[0][12],'number');
});
test('printable materials report escapes all dynamic HTML and uses the existing CSP script',()=>{
  const html=generateMaterialsDocumentHtml({title:'<img src=x onerror=alert(1)>',subtitle:'"quoted"',sections:materialReportSections(fixture)});
  assert.ok(!html.includes('<img src=x'));assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(html.includes('&lt;script&gt;'));assert.ok(html.includes(PRINTABLE_DOCUMENT_CSP));
});
test('lost responses retry with the same key and post-commit refresh errors do not repeat writes',async()=>{
  let keys=0,calls=0,first=true;
  const session=createMaterialRequestSession(()=>String(++keys));
  const send=async key=>{calls++;if(first){first=false;throw new Error('connection lost');}return {id:1,key};};
  await assert.rejects(session.submit('purchase-a',send));assert.equal(session.saved,false);
  const result=await session.submit('purchase-a',send);assert.equal(result.key,'1');assert.equal(session.saved,true);
  // The UI's refresh callback fails after this committed response. A retry must only refresh.
  const retried=await session.submit('purchase-a',send);assert.deepEqual(retried,result);assert.equal(calls,2);
  await session.submit('purchase-b',send);assert.equal(keys,2);assert.equal(calls,3);
});
test('concurrent form requests share one pending request',async()=>{
  let calls=0;const session=createMaterialRequestSession(()=> 'local-key');
  const send=async()=>{calls++;await Promise.resolve();return {id:1};};
  const result=await Promise.all([session.submit('same',send),session.submit('same',send)]);
  assert.equal(calls,1);assert.deepEqual(result[0],result[1]);
});
const capture=async task=>{
  let blob;const previous={document:globalThis.document,create:URL.createObjectURL,revoke:URL.revokeObjectURL};
  globalThis.document={createElement:()=>({click(){}}),body:{appendChild(){},removeChild(){}}};
  URL.createObjectURL=b=>{blob=b;return 'blob:test';};URL.revokeObjectURL=()=>{};
  try{await task();}finally{globalThis.document=previous.document;URL.createObjectURL=previous.create;URL.revokeObjectURL=previous.revoke;}
  assert.ok(blob);return blob;
};
test('actual Materials Excel contains numeric invoice totals once and no formula cells',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const blob=await capture(()=>exportMaterialExcel(fixture,'Materials test'));
  const wb=XLSX.read(new Uint8Array(await blob.arrayBuffer()),{type:'array'});
  const rows=XLSX.utils.sheet_to_json(wb.Sheets['Report 3'],{header:1});
  assert.equal(rows.slice(2).reduce((sum,r)=>sum+Number(r[12]||0),0),355);
  assert.equal(rows[2][1],"'=1+1");
  for(const sheet of Object.values(wb.Sheets))for(const [key,cell]of Object.entries(sheet))if(!key.startsWith('!'))assert.ok(!cell.f);
});
test('actual Materials PDF contains authoritative totals and both items',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const blob=await capture(()=>exportMaterialPdf(fixture,'Materials test'));
  const source=await blob.text();
  for(const value of ['Cement','Sand','355','305','100'])assert.ok(source.includes(value),value);
  assert.equal(blob.type,'application/pdf');
});
test('ledger and payment allocations show material names and quantities cleanly without trailing colons',()=>{
  const data={...fixture,events:[{date:'2026-10-01',kind:'Purchase',id:11,vendor:'Shree',site:'Site A',debit:'355',credit:'0',balance:'355',notes:'',reason:null}],
    purchases:fixture.purchases.map(p=>({...p,id:11})),
    allocations:[{payment_id:1,site_id:2,purchase_id:11,opening_id:null,amount:'100'},{payment_id:2,site_id:2,purchase_id:9,opening_id:null,amount:'50'}]};
  const sections=materialReportSections(data);
  assert.equal(sections[1].rows[0][3],'Cement · 2 Bags; Sand · 3 Brass');
  assert.equal(sections[4].rows[0][2],'Purchase #11: Cement · 2 Bags; Sand · 3 Brass');
  assert.equal(sections[4].rows[1][2],'Purchase #9');
});
