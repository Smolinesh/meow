const P=require('../period.js'),assert=require('assert');
let ok=0;const t=(n,f)=>{f();ok++;console.log('✓',n)};
const now=new Date(2026,11,5,12); // субота
const r=p=>P.periodRange(p,now);
const month=o=>({...P.newPeriod('month'),offset:o});
const to=(type,p)=>P.periodAt(type,P.anchorDate(p,now),now);
t('from October the week button opens the first week of October',()=>{const oct=month(-2);assert.equal(r(oct).label,'Жовтень 2026');const w=to('week',oct);assert.equal(r(w).label,'28 вересня - 4 жовтня');
 assert.equal(r(to('month',w)).label,'Жовтень 2026');assert.equal(r(to('week',month(-1))).label,'26 жовтня - 1 листопада')});
t('from the current period the buttons give the current week, month, year',()=>{assert.equal(r(to('week',month(0))).label,'30 листопада - 6 грудня');assert.equal(to('month',to('week',month(0))).offset,0);assert.equal(r(to('year',month(0))).label,'2026 рік');assert.equal(to('week',P.newPeriod('all')).offset,0)});
t('years, past days and ranges anchor at their start',()=>{const y={...P.newPeriod('year'),offset:-1};assert.equal(r(to('month',y)).label,'Січень 2025');assert.equal(r(to('week',y)).label,'30 грудня - 5 січня 2025');
 assert.equal(r(to('month',{...P.newPeriod('day'),day:'2026-08-14'})).label,'Серпень 2026');assert.equal(r(to('month',{...P.newPeriod('custom'),from:'2026-03-10',to:'2026-04-02'})).label,'Березень 2026')});
t('never the future',()=>{assert.equal(P.periodAt('month',new Date(2027,3,1),now).offset,0);assert(!P.canGoForward(month(0),now));assert(P.canGoForward(month(-1),now));assert(!P.canGoForward(P.newPeriod('all'),now));
 const d={...P.newPeriod('day'),day:'2026-12-04'};assert(P.canGoForward(d,now));assert(!P.canGoForward({...d,offset:1},now));assert.equal(P.isoDay(r({...d,offset:9}).start),'2026-12-05');
 assert.equal(r({...P.newPeriod('custom'),from:'2027-01-01',to:'2026-11-01'}).label,'1.11.26 - 5.12.26')});
t('weeks of a month start on Monday and cover it',()=>{const w=P.weeksOfMonth(2026,9);assert.equal(w.length,5);assert.equal(P.isoDay(w[0][0]),'2026-09-28');assert.equal(P.isoDay(w[4][6]),'2026-11-01');assert.equal(P.weeksOfMonth(2026,1).length,5);assert.equal(P.weeksOfMonth(2021,1).length,4)});
t('week offsets survive daylight saving',()=>{for(let i=-60;i<=0;i++){const s=r({...P.newPeriod('week'),offset:i}).start;assert.equal(P.periodAt('week',s,now).offset,i);assert.equal(s.getDay(),1)}});
console.log(ok,'period tests passed');
