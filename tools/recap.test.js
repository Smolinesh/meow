const R=require('../recap.js'),assert=require('assert');
let ok=0;const t=(n,f)=>{f();ok++;console.log('✓',n)};
const parent=c=>String(c).split(':')[0].trim();
const tx=(category,amount)=>({category,amount});
t('change against the month before; none without a base',()=>{assert.equal(R.recapChange(110,100),0.1);assert.equal(R.recapChange(50,100),-0.5);assert.equal(R.recapChange(50,0),null)});
t('top categories merge subcategories, sort by size, compare with before',()=>{
 const cur=[tx('Їжа: Магазини',300),tx('Їжа: Ресторани',100),tx('Житло: Оренда',1200),tx('Інше',50),tx('Підписки',70)];
 const before=[tx('Їжа: Магазини',200),tx('Житло: Оренда',1200)];
 const top=R.recapCategories(cur,before,parent);
 assert.deepEqual(top.map(c=>c.name),['Житло','Їжа','Підписки']);
 assert.equal(top[0].change,0);assert.equal(top[1].value,400);assert.equal(top[1].change,1);assert.equal(top[2].change,null)});
t('spending recap: totals, change, what is left',()=>{
 const r=R.recapSpending({spent:[tx('Їжа',400),tx('Житло',600)],prevSpent:[tx('Їжа',1250)],income:[tx('Зарплата',3000)]},parent);
 assert.equal(r.total,1000);assert.equal(r.before,1250);assert.equal(r.change,-0.2);assert.equal(r.earned,3000);assert.equal(r.left,2000);assert.equal(r.categories.length,2)});
t('50/30/20, savings rate and fixed costs follow the chosen categories',()=>{
 const spent=[tx('Житло: Оренда',1500),tx('Житло: Побут',300),tx('Їжа: Магазини',880),tx('Їжа: Ресторани',270),tx('Транспорт: Громадський',100),tx('Транспорт: Таксі',220),tx('Підписки: Зв\'язок',40),tx('Підписки',170),tx('Розваги',450)];
 const r=R.recapSpending({spent,prevSpent:[],income:[tx('Зарплата',9800)],days:30},parent);
 assert.equal(r.total,3930);assert.equal(r.needs,1500+300+880+100+40);assert.equal(r.wants,3930-2820);
 assert.equal(r.fixed,1500+100+40);assert.equal(r.variable,3930-1640);assert.equal(Math.round(r.perDay),Math.round(2290/30));
 assert(Math.abs(r.rate-(9800-3930)/9800)<1e-9);assert(Math.abs(r.needsShare-2820/9800)<1e-9);assert.equal(r.saved,5870);
 const none=R.recapSpending({spent,prevSpent:[],income:[],days:30},parent);assert.equal(none.rate,null);assert.equal(none.needsShare,null);assert.equal(none.left,-3930)});
t('empty month does not break',()=>{const r=R.recapSpending({spent:[],prevSpent:[],income:[]},parent);assert.equal(r.total,0);assert.equal(r.change,null);assert.deepEqual(r.categories,[])});
t('invested: only inside the month, withdrawals subtract, met against the need',()=>{
 const flows=[{date:'2026-10-31',usd:999},{date:'2026-11-03',usd:500},{date:'2026-11-20',usd:-100},{date:'2026-12-01',usd:70}];
 assert.deepEqual(R.recapInvested(flows,'2026-11-01','2026-11-30',350),{usd:400,need:350,met:true});
 assert.equal(R.recapInvested(flows,'2026-11-01','2026-11-30',450).met,false);
 assert.equal(R.recapInvested(flows,'2026-11-01','2026-11-30').met,null)});
console.log(ok+' passed');
