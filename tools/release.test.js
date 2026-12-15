const assert=require('assert'),s=require('./server.js');
const T=s.props.APP_TOKEN, call=o=>s.post(JSON.stringify({token:T,...o})), tx=()=>s.sheets.Transactions.rows;
const ok_=r=>{assert.equal(r.status,'success',r.message);return r};
let ok=0; const t=(name,fn)=>{s.reset();s.cacheMap.clear();delete s.props.FX_LAST;fn();ok++;console.log('✓',name)};
t('list tells the app that bulk categorising exists; no plan data left',()=>{const r=ok_(call({action:'list'}));assert.equal(r.canBulk,true);assert(!r.plan);assert.equal(call({action:'saveRecurring'}).message,'invalid_request')});
t('backend: one category for several Inbox rows, amounts and other types untouched',()=>{
 tx().push(['m1',new Date(),'Expense',12,'Monobank','','Нерозподілене','Sklep A (-1 UAH)','auto'],['m2',new Date(),'Expense',0,'Monobank','','⚠️ Очікує конвертації','Sklep A (-2 UAH)',''],['m3',new Date(),'Income',5,'','Monobank','Нерозподілене','Sklep A','']);
 assert.equal(ok_(call({action:'categorizeMany',type:'Expense',category:'Їжа: Магазини',ids:['m1','m2','m3','nope']})).changed,2);
 const row=id=>tx().find(r=>r[0]===id);
 assert.deepEqual([row('m1')[6],row('m1')[3],row('m1')[8]],['Їжа: Магазини',12,'']);assert.equal(row('m2')[3],0);assert.equal(row('m3')[6],'Нерозподілене');
 assert.equal(call({action:'categorizeMany',type:'Transfer',category:'x',ids:['m1']}).message,'invalid_ids');
 assert.equal(call({action:'categorizeMany',type:'Expense',category:'x',ids:[]}).message,'invalid_ids');
});
t('quote in another currency is not used; London pence become pounds',()=>{
 s.quotes['LON:VWRA']=150;s.quotes['LON:VWRL']=11000;
 let i=0;const add=(name,symbol,currency)=>{const id=ok_(call({action:'saveAsset',clientId:'qasset'+(++i)+'xxxx',name,cls:'etf',currency,symbol,manualPrice:100})).id;ok_(call({action:'addAssetOp',clientId:'qoper'+i+'xxxxx',assetId:id,kind:'start',quantity:1,amount:100,date:'2026-12-01T12:00:00'}));return id};
 const wrong=add('a','LON:VWRA','EUR'),pence=add('b','LON:VWRL','GBP'),good=add('c','ETR:VWCE','EUR'),btc=add('d','CURRENCY:BTCUSD','USD');
 const r=ok_(call({action:'capital'})),f=id=>r.assets.find(a=>a.id===id);
 assert.deepEqual([f(wrong).price,f(wrong).priceSource,f(wrong).quoteMismatch],[100,'manual','USD']);
 assert.deepEqual([f(pence).price,f(pence).priceSource,f(pence).quoteMismatch],[110,'live','']);
 assert.equal(f(good).price,140);assert.equal(f(btc).price,100000);
});
console.log(ok,'passed');
