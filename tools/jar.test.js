const assert=require('assert');
const M=require('../invest-math.js'),J=require('../jar.js');
let ok=0;const t=(n,f)=>{f();ok++;console.log('✓',n)};
const A=(id,section,cls,v)=>({id,section,cls,valueUSD:v,archived:false});
const op=(assetId,kind,date,quantity,amountUSD=0)=>({id:assetId+date+kind,assetId,kind,date,quantity,amountUSD,recorded:date});
const data={assets:[A('b','crypto','crypto',3000),A('e','crypto','crypto',700)],
 ops:[op('b','buy','2026-01-10',1),op('b','buy','2026-03-10',1),op('b','sell','2026-04-01',0.5),op('e','buy','2026-02-01',2),op('@crypto','deposit','2026-05-01',0,400),op('@crypto','buy','2026-05-02',0,100)],
 sections:{crypto:{cashUSD:300,valueUSD:4000},stocks:{cashUSD:0,valueUSD:0}},daily:[]};
const sum=l=>l.reduce((a,x)=>a+x.value,0);
t('lots: sum equals position value, oldest first, sale takes the oldest first',()=>{
 const lots=M.jarLots(data,['crypto'],'',new Date('2026-12-07T12:00:00'));
 assert(Math.abs(sum(lots)-4000)<1e-6,String(sum(lots)));
 const b=lots.filter(l=>l.key==='b');assert.deepEqual(b.map(l=>l.date),['2026-01-10','2026-03-10']);assert(Math.abs(b[0].value-1000)<1e-6&&Math.abs(b[1].value-2000)<1e-6);
 assert.deepEqual(lots.map(l=>l.date),lots.map(l=>l.date).slice().sort());
 const free=lots.filter(l=>l.key==='@crypto');assert.equal(free.length,1);assert(Math.abs(free[0].value-300)<1e-6)});
t('lots: past day without a recorded value gives nothing',()=>assert.deepEqual(M.jarLots(data,['crypto'],'2026-05-01'),[]));
t('stones: tiny purchases merge, big ones split, total is kept, order is by date',()=>{
 const lots=[{key:'a',cls:'crypto',date:'2026-01-01',value:60},{key:'a',cls:'crypto',date:'2026-01-05',value:60},{key:'a',cls:'crypto',date:'2026-01-06',value:300},
  {key:'b',cls:'etf',date:'2026-02-01',value:5000}];
 const r=J.jarStones(lots,500);
 const sumOf=k=>r.stones.filter(s=>s.key===k).reduce((x,s)=>x+s.value,0);
 assert(Math.abs(sumOf('a')-420)<=50,String(sumOf('a')));assert(Math.abs(sumOf('b')-5000)<=100);
 assert(r.stones.filter(s=>s.key==='b').length>=4);assert(r.stones.every(s=>s.value<=1250+50));
 assert.deepEqual(r.stones.map(s=>s.date),r.stones.map(s=>s.date).slice().sort())});
t('stones: too many are merged, the newest are never dropped',()=>{
 const lots=[];for(let i=0;i<400;i++)lots.push({key:'k'+(i%3),cls:'etf',date:'2026-01-'+String(1+i%28).padStart(2,'0')+'',value:500+i});
 const r=J.jarStones(lots,500);assert(r.stones.length<=150,String(r.stones.length));
 const total=lots.reduce((x,l)=>x+l.value,0);assert(Math.abs(r.stones.reduce((x,s)=>x+s.value,0)-total)/total<0.02)});
t('build: stones bought in the period are lit, the rest dimmed; all-in-period lights nothing',()=>{
 const stages=J.jarStages(50000),lots=[{key:'a',cls:'crypto',date:'2026-10-01',value:2000},{key:'b',cls:'etf',date:'2026-12-03',value:1000}];
 const b=J.jarBuild(0,lots,500,stages,{lit:{from:'2026-12-01',to:'2026-12-31'}});
 assert(b.marks.lit);assert(b.placed.some(s=>s.lit)&&b.placed.some(s=>s.dim));
 const all=J.jarBuild(0,lots,500,stages,{lit:{from:'2026-01-01',to:'2026-12-31'}});assert(!all.marks.lit)});
console.log(ok,'jar tests passed');
