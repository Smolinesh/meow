const M=require('../invest-math.js'),P=require('../period.js'),assert=require('assert');
let ok=0;const t=(n,f)=>{f();ok++;console.log('✓',n)};
const now=new Date(2026,11,20,12);
const op=(date,kind,usd,o={})=>({date,kind,amountUSD:usd,assetId:'@crypto',flowUSD:kind==='deposit'?usd:kind==='withdraw'?-usd:0,recorded:date,quantity:0,account:'',...o});
const data={assets:[{id:'b',name:'BTC',section:'crypto',cls:'crypto',valueUSD:900,archived:false}],
 sections:{crypto:{valueUSD:1300,cashUSD:400,investedUSD:1200,baseUSD:500,depositedUSD:800,withdrawnUSD:100,baselineUSD:500},stocks:{valueUSD:0,cashUSD:0,investedUSD:0,baseUSD:0,depositedUSD:0,withdrawnUSD:0,baselineUSD:null}},
 ops:[op('2026-10-02','deposit',300),op('2026-12-08','deposit',500),op('2026-12-12','withdraw',100),op('2026-10-03','buy',200,{assetId:'b',quantity:2,flowUSD:0}),op('2026-12-09','buy',400,{assetId:'b',quantity:2,flowUSD:0}),op('2026-12-10','sell',200,{assetId:'b',quantity:1,flowUSD:0})],
 daily:[{date:'2026-12-05',cryptoUSD:800,stocksUSD:0,values:{b:[500,2]}},{date:'2026-12-09',cryptoUSD:1350,stocksUSD:0,values:{b:[1000,4]}},{date:'2026-12-19',cryptoUSD:1250,stocksUSD:0,values:{}}]};
const per=(type,offset=0)=>({...P.newPeriod(type),offset});
const res=(p)=>M.periodResult(data,['crypto'],p,P.periodRange(p,now),now);
t('all time: value against everything put in',()=>{const r=res(per('all'));assert.equal(r.result,100);assert(Math.abs(r.percent-100/1200)<1e-9);assert.deepEqual(M.periodMoney(data,['crypto'],per('all'),null),{deposited:1300,withdrawn:100})});
t('a top-up is not growth, a withdrawal is not a loss',()=>{const week=per('week',-1);assert.equal(P.periodRange(week,now).label,'7 - 13 грудня');const r=res(week);assert.equal(r.kind,'period');assert.equal(r.result,1350-800-500);assert.equal(r.partial,'');
 const m=res(per('month'));assert.equal(m.partial,'2026-12-05');assert.equal(m.result,1300-800-400);assert(Math.abs(m.percent-100/1300)<1e-9);assert.deepEqual(M.periodMoney(data,['crypto'],per('month'),P.periodRange(per('month'),now)),{deposited:500,withdrawn:100})});
t('no recorded values: says so instead of inventing a percent',()=>{assert.equal(res(per('month',-2)).kind,'none');assert.equal(res(per('month',-2)).since,'2026-12-05');assert.equal(res({...P.newPeriod('day'),day:'2026-12-05'}).kind,'none')});
t('invested line from operation dates, baseline from the start',()=>{assert.equal(M.investedAt(data,['crypto'],'2026-10-01'),500);assert.equal(M.investedAt(data,['crypto'],'2026-10-02'),800);assert.equal(M.investedAt(data,['crypto'],'2026-12-31'),1200);
 assert.equal(M.assetCostAt(data,'b','2026-10-03'),200);assert.equal(M.assetCostAt(data,'b','2026-12-09'),600);assert.equal(M.assetCostAt(data,'b','2026-12-31'),450);assert.equal(M.assetCostAt(data,'b','2026-01-01'),0)});
t('chart points: value only where recorded, today live, long ranges thinned',()=>{const p=per('month'),s=M.chartSeries(data,['crypto'],p,P.periodRange(p,now),{now});assert.equal(s.days.length,20);assert.equal(s.values.crypto[4],800);assert.equal(s.values.crypto[5],null);assert.equal(s.values.crypto[19],1300);assert.equal(s.invested[19],1200);
 const all=M.chartSeries(data,['crypto'],per('all'),P.periodRange(per('all'),now),{now});assert(all.days.length<=61&&all.days.length>30);assert.equal(all.days.at(-1),'2026-12-20');assert(all.values.crypto.filter(v=>v!==null).length>=3);
 const coin=M.chartSeries(data,['crypto'],p,P.periodRange(p,now),{now,assetId:'b'});assert.equal(coin.values.b[4],500);assert.equal(coin.values.b[19],900);assert.equal(coin.invested[19],450);
 const empty=M.chartSeries({...data,ops:[],daily:[]},['crypto'],per('all'),P.periodRange(per('all'),now),{now});assert.equal(empty.days.length,1)});
t('shares include free cash',()=>{const a=M.allocation(data,['crypto','stocks']);assert.deepEqual(a.map(x=>x.name),['BTC','Вільні на біржі']);assert(Math.abs(a[0].share-900/1300)<1e-9)});
t('asset change: bought during the period is not growth; dividends stay in',()=>{
 const d={assets:[],ops:[{assetId:'b',kind:'buy',date:'2026-12-09',amountUSD:400},{assetId:'b',kind:'sell',date:'2026-12-10',amountUSD:200},{assetId:'b',kind:'income',date:'2026-12-11',amountUSD:5}],daily:data.daily};
 const a={id:'b',valueUSD:900,value:900,pnl:0,cost:900,realized:0};
 const r=M.assetPeriod(d,a,per('month'),P.periodRange(per('month'),now),now);assert.equal(r.result,900-500-400+200);assert(Math.abs(r.percent-200/900)<1e-9);
 assert.equal(M.assetPeriod(d,a,per('month',-2),P.periodRange(per('month',-2),now),now),null);
 const eur={id:'e',value:100,valueUSD:120,pnl:10,cost:90,realized:0};const all=M.assetPeriod(d,eur,per('all'),P.periodRange(per('all'),now),now);assert(Math.abs(all.result-12)<1e-9);assert(Math.abs(all.percent-12/108)<1e-9)});
t('goal plan: on track, behind, no plan, no date, done',()=>{
 const n=new Date(2026,11,20,12),flows=[{date:'2026-10-05',usd:1000},{date:'2026-11-05',usd:1000},{date:'2026-12-05',usd:800}];
 const base={usd:50000,deadline:'2030-12-20',monthly:1000};
 const ok=M.goalPlan({...base,monthly:900},3000,flows,n);assert.equal(ok.status,'behind');assert(ok.need>900&&ok.gap>0);assert.equal(ok.thisMonth,800);assert(ok.pace>600&&ok.pace<1100);assert.equal(M.goalPlan(base,3000,flows,n).status,'on');assert(ok.eta>'2030-12-20');
 const easy=M.goalPlan({...base,monthly:1500},3000,flows,n);assert.equal(easy.status,'ahead');
 const risk=M.goalPlan({...base,monthly:100},3000,flows,n);assert.equal(risk.status,'risk');
 assert.equal(M.goalPlan({...base,monthly:0},3000,flows,n).status,'noplan');assert.equal(M.goalPlan({...base,deadline:''},3000,flows,n).status,'nodate');
 assert.equal(M.goalPlan(base,60000,flows,n).status,'done');assert.equal(M.goalPlan({...base,deadline:'2026-01-01'},3000,flows,n).status,'overdue');
 assert.deepEqual([M.goalPlan(base,3000,[],n).pace,M.goalPlan(base,3000,[],n).eta],[0,''])});
t('shares at the end of a past day come from the recorded day values',()=>{const d={...data,daily:[{date:'2026-12-05',cryptoUSD:700,stocksUSD:0,values:{'@crypto':200,b:[500,2]}}]};const a=M.allocation(d,['crypto'],'2026-12-10');assert.deepEqual(a.map(x=>[x.name,x.value]),[['BTC',500],['Вільні на біржі',200]]);assert(Math.abs(a[0].share-500/700)<1e-9);assert.deepEqual(M.allocation(d,['crypto'],'2026-12-01'),[]);assert.equal(M.allocation(d,['crypto']).length,2)});
console.log(ok,'invest math tests passed');
{
const m=require('../invest-math.js');
const A=(id,section,cls,v,extra={})=>({id,section,cls,valueUSD:v,archived:false,...extra});
const data={assets:[A('a',  'crypto','crypto',1500),A('b','crypto','crypto',500),A('c','stocks','etf',0,{archived:true})],ops:[{assetId:'c',kind:'sell',date:'2026-12-03',amountUSD:300,recorded:'2026-12-03'}],
 sections:{crypto:{cashUSD:50,valueUSD:2050},stocks:{cashUSD:0,valueUSD:0}},
 daily:[{date:'2026-11-28',cryptoUSD:2000,stocksUSD:300,values:{a:[1000,1],b:[900,1],c:[300,1],'@crypto':0}}]};
const range={start:new Date('2026-12-01T00:00:00'),end:new Date('2026-12-31T23:59:59')};
const mv=m.periodMoves(data,['crypto','stocks'],{type:'month'},range,new Date('2026-12-07T12:00:00'));
const by=k=>mv.find(x=>x.key===k).delta;
require('assert').deepStrictEqual([by('a'),by('b'),by('c'),by('@crypto')],[500,-400,0,50]);
require('assert').strictEqual(m.periodMoves(data,['crypto'],{type:'all'},range),null);
console.log('✓ period moves: growth, loss, sale is not a loss, all-time has none');
}
