const s=require('./server.js'),assert=require('assert'),p=require('../pko.js');
const T=s.props.APP_TOKEN, call=o=>s.post(JSON.stringify({token:T,...o})), tx=()=>s.sheets.Transactions.rows;
let ok=0; const t=(name,fn)=>{s.reset();s.sheets.Transactions.rows.slice(1).forEach(r=>{r[1]=new Date(2026,10,1)});fn();ok++;console.log('✓',name)};
// Вигадана виписка в тому самому форматі, що й у PKO (windows-1250, неповний порядок рядків)
const head='"Data operacji","Data waluty","Typ transakcji","Kwota","Waluta","Saldo po transakcji","Opis transakcji","","","",""';
const L=(...c)=>c.concat(Array(11-c.length).fill('')).map(x=>'"'+x+'"').join(',');
const card=(booked,done,amt,saldo,shop)=>L(booked,done,'Płatność kartą',amt,'PLN',saldo,'Tytuł:  000000000 74838496338000000000000  ','Lokalizacja: Adres: '+shop+' Miasto: KRAKOW Kraj: POLSKA','Data wykonania operacji: '+done,'Oryginalna kwota operacji: '+amt.slice(1),'Numer karty: 400000******0000');
const file=[head,
 L('2026-12-05','2026-12-03','Autooszczędzanie','-0.93','PLN','+8903.10','AUTOOSZCZĘDZANIE-PRZELEW'),
 L('','2026-12-04','Blokada','-29.82','PLN','W rozliczeniu','Tytuł: P000000000000000000  ','Lokalizacja: Adres: JMP S.A. BIEDRONKA 645 Miasto: KRAKOW Kraj: POLSKA'),
 L('2026-12-04','2026-12-04','Przelew na konto','+4700.00','PLN','+8942.10','Rachunek nadawcy: 00 1111 2222 3333 4444 5555 6666','Nazwa nadawcy: ACME SP. Z O.O.','Adres nadawcy: UL. TESTOWA 1','Tytuł: wynagrodzenie UOP za 11/2026'),
 L('2026-12-04','2026-12-02','Autooszczędzanie','-0.43','PLN','+4242.10','AUTOOSZCZĘDZANIE-PRZELEW'),
 card('2026-12-05','2026-12-03','-38.07','+8904.03','LIDL CZERWONE MAKI'),
 L('2026-12-03','2026-12-01','Autooszczędzanie','-0.02','PLN','+4271.10','AUTOOSZCZĘDZANIE-PRZELEW'),
 L('2026-12-02','2026-12-02','Przelew z rachunku','-1570.00','PLN','+4321.10','Rachunek odbiorcy: 99 1111 2222 3333 4444 5555 6666','Nazwa odbiorcy: JAN TESTOWY','Tytuł: CZYNSZ ZA POKOJ ZA GRUDZIEŃ','Referencje własne zleceniodawcy: 123456789012'),
 card('2026-12-04','2026-12-02','-28.57','+4242.53','JMP S.A. BIEDRONKA 6450'),
 L('2026-12-02','2026-11-30','Autooszczędzanie','-0.55','PLN','+5891.10','AUTOOSZCZĘDZANIE-PRZELEW'),
 card('2026-12-03','2026-12-01','-49.98','+4271.12','ROSSMANN 43'),
 L('2026-12-01','2026-12-01','Wypłata w bankomacie','-100.00','PLN','+5891.65','Lokalizacja: Adres: BANKOMAT 1 Miasto: KRAKOW Kraj: POLSKA'),
].join('\r\n')+'\r\n';
const cp1250=str=>{const dec=new TextDecoder('windows-1250');const map={};for(let i=0;i<256;i++)map[dec.decode(new Uint8Array([i]))]=i;return Uint8Array.from([...str],c=>{assert(c in map,c);return map[c]})};
const rows=()=>p.parseStatement(p.decodeStatement(cp1250(file).buffer));
const preview=()=>call({action:'pkoPreview',rows:rows()});
const importAll=(extra={})=>{const pv=preview();return call({action:'pkoImport',rows:rows(),selected:pv.items.filter(i=>i.status==='new'&&!i.autosave).map(i=>i.key),autosave:true,...extra})};
t('parser: encoding, shop names, no account numbers, closing balance',()=>{const r=rows();assert.equal(r.length,11);assert.equal(r[0].type,'Autooszczędzanie');assert.equal(r[4].merchant,'LIDL CZERWONE MAKI');assert.equal(r[4].title,'');assert.equal(r[4].done,'2026-12-03');assert.equal(r[6].party,'JAN TESTOWY');assert(!JSON.stringify(r).match(/1111|400000|TESTOWA|123456789012|74838496/));assert.deepEqual(p.closingBalance(r),{saldo:8903.1,date:'2026-12-05'})});
t('parser: utf-8, semicolons, rejects other files',()=>{const alt=head.replace(/","/g,'";"')+'\n"2026-12-01";"2026-12-01";"X";"-1,50";"PLN";"+2,00";"Tytuł: ok; ""q""";"";"";"";""';const r=p.parseStatement(p.decodeStatement(new TextEncoder().encode('﻿'+alt).buffer));assert.deepEqual([r[0].amount,r[0].saldo,r[0].title],[-1.5,2,'ok; "q"']);assert.throws(()=>p.parseStatement('a,b\n1,2'))});
t('preview: types, categories, pending; writes nothing',()=>{const before=tx().length;const pv=preview();assert.equal(pv.status,'success',pv.message);assert.equal(tx().length,before);assert(!s.sheets.BankImports);const by=d=>pv.items.find(i=>i.description.includes(d));
 assert.deepEqual([by('LIDL').category,by('LIDL').date,by('LIDL').status],['Їжа: Магазини','2026-12-03','new']);assert.equal(by('ROSSMANN').category,'Догляд: Косметика');assert.equal(by('CZYNSZ').category,'Житло: Оренда');assert.equal(by('wynagrodzenie').category,'Зарплата');assert.equal(by('BIEDRONKA 645').status,'pending');
 assert.deepEqual([by('BANKOMAT').type,by('BANKOMAT').accountTo],['Transfer','Готівка']);assert.equal(pv.items.filter(i=>i.autosave).length,4)});
t('import: rows added once, autosave becomes one transfer, balance follows',()=>{const before=tx().length,bal=preview().balance;const r=importAll();assert.equal(r.status,'success',r.message);assert.equal(r.added,7);assert.equal(tx().length,before+7);assert.equal(r.autosaved,1.93);
 const auto=tx().find(x=>String(x[0]).startsWith('pko-auto-'));assert.deepEqual(auto.slice(2,7),['Transfer',1.93,'PKO','Скарбничка','Переказ']);assert.equal(Math.round((r.balance-bal)*100),Math.round((4700-38.07-1570-28.57-49.98-100-1.93)*100));
 const again=preview();assert(again.items.every(i=>['imported','pending'].includes(i.status)),again.items.map(i=>i.status).join());const r2=importAll();assert.equal(r2.added,0);assert.equal(tx().length,before+7)});
t('existing manual rows are recognised (text dates too), one row explains one statement line',()=>{tx().push(['old-1','03.12.2026 00:00:00','Expense','38,07','PKO','','Їжа: Магазини','Lidl'],['old-2',new Date(2026,11,2),'Expense',28.57,'PKO','','Їжа: Магазини','Biedronka'],['old-3',new Date(2026,10,20),'Expense',49.98,'PKO','','Інше','далеко'],['old-4',new Date(2026,11,1),'Transfer',100,'PKO','Готівка','Переказ','']);
 const pv=preview();const st=d=>pv.items.find(i=>i.description.includes(d)).status;assert.deepEqual(['LIDL','6450','ROSSMANN','BANKOMAT'].map(st),['duplicate','duplicate','new','duplicate']);assert.equal(pv.items.find(i=>i.description.includes('LIDL')).match.id,'old-1');
 const before=tx().length;const r=importAll();assert.equal(r.linked,3);assert.equal(tx().length,before+4);assert(preview().items.every(i=>['imported','pending'].includes(i.status)))});
t('duplicate can be forced; deleted import is offered again only by choice',()=>{tx().push(['old-1',new Date(2026,11,3),'Expense',38.07,'PKO','','Інше','x']);let pv=preview();const lidl=pv.items.find(i=>i.description.includes('LIDL'));call({action:'pkoImport',rows:rows(),selected:[lidl.key],autosave:false});assert(tx().some(x=>x[0]==='pko-'+lidl.key));
 call({action:'delete',id:'pko-'+lidl.key});assert.equal(preview().items.find(i=>i.key===lidl.key).status,'removed');const r=call({action:'pkoImport',rows:rows(),selected:[lidl.key],autosave:false});assert.equal(r.added,1);assert.equal(preview().items.find(i=>i.key===lidl.key).status,'imported')});
t('autosave can be left out and imported later',()=>{importAll({autosave:false});assert.equal(preview().items.filter(i=>i.autosave&&i.status==='new').length,4);const r=importAll();assert.equal(r.added,1);assert.equal(r.autosaved,1.93)});
t('balance correction to the statement; refused for stale statement',()=>{const r=importAll({correctTo:8903.1});assert.equal(r.status,'success',r.message);assert.equal(r.balance,8903.1);assert.equal(tx().at(-1)[6],'Корекція');
 s.reset();tx().push(['new-1',new Date(2026,11,20),'Expense',1,'PKO','','Інше','later']);const before=tx().length;const bad=call({action:'pkoImport',rows:rows(),selected:[],autosave:false,correctTo:1});assert.equal(bad.message,'invalid_stale_statement');assert.equal(tx().length,before)});
t('bad input and no token write nothing',()=>{const before=tx().length;for(const bad of [{action:'pkoImport',rows:[]},{action:'pkoImport',rows:'x'},{action:'pkoPreview',rows:[{amount:'abc'}]},{action:'pkoImport',rows:[{amount:-1}]}])assert(call(bad).message.startsWith('invalid_'),JSON.stringify(bad));assert.equal(s.post(JSON.stringify({action:'pkoImport',rows:rows(),selected:[]})).message,'unauthorized');assert.equal(tx().length,before)});
t('formula-like shop names stay text',()=>{const r=[{booked:'2026-12-01',value:'2026-12-01',type:'Płatność kartą',amount:-5,currency:'PLN',saldo:1,merchant:'=HYPERLINK("x")'}];const pv=call({action:'pkoPreview',rows:r});call({action:'pkoImport',rows:r,selected:[pv.items[0].key]});assert.equal(s.formulas.length,0)});
console.log(ok,'pko tests passed');
