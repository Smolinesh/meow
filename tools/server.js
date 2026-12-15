// Мок Google Apps Script + локальний сервер для *.gs
const fs=require('fs'),vm=require('vm'),http=require('http'),crypto=require('crypto');
const R=require('path').join(__dirname,'..');
const formulas=[];
const cell=v=>{ if(typeof v==='string'){ if(v.startsWith("'")) return v.slice(1); if(v.startsWith('=')) formulas.push(v);} return v; };
class Sheet{constructor(r){this.rows=r;this.f={}}
 getDataRange(){return{getValues:()=>this.rows.length?this.rows.map(r=>r.slice()):[['']]}}
 getLastRow(){return this.rows.length}
 getRangeList(list){return{setValue:v=>list.forEach(a=>{const m=a.match(/^([A-Z])(\d+)$/);assert(m,'bad a1 '+a);const r=+m[2]-1,c=m[1].charCodeAt(0)-65;while(this.rows.length<=r)this.rows.push([]);this.rows[r][c]=cell(v)})}}
 appendRow(r){this.rows.push(r.map(cell))} deleteRow(n){this.rows.splice(n-1,1)}
 getRange(n,c,h=1,w=1){return{
  setValues:v=>{assert(v.length===h&&v.every(r=>r.length===w),'range size mismatch '+[h,w,v.length,v[0].length]);v.forEach((r,i)=>{while(this.rows.length<n+i)this.rows.push([]);this.rows[n-1+i].splice(c-1,r.length,...r.map(cell))})},
  getValue:()=>(this.rows[n-1]||[])[c-1],
  getValues:()=>Array.from({length:h},(_,i)=>Array.from({length:w},(_,j)=>(this.rows[n-1+i]||[])[c-1+j]??'')),
  setFormula:f=>{this.f[n+':'+c]=f;this.rows[n-1][c-1]=priceOf(f)}}}}
const assert=require('assert');
const quotes={'ETR:VWCE':140,'CURRENCY:BTCUSD':100000};
const currencies={'ETR:VWCE':'EUR','LON:VWRL':'GBX','LON:VWRA':'USD'};
const priceOf=f=>{const m=f.match(/GOOGLEFINANCE\("([^"]+)"(,"currency")?\)/);return (m&&(m[2]?currencies:quotes)[m[1]])??'#N/A'};
let sheets;
function reset(){const d=new Date(); sheets={Transactions:new Sheet([['ID','Date','Type','Amount','Account_From','Account_To','Category','Description'],
 ['seed-inc-1',d,'Income','1000.00','','PKO','Зарплата','Seed'],
 ['seed-exp-1',d,'Expense','100,50','PKO','','Здоров\'я: Аптека','<img src=x onerror="window.pwned=1">'],
 ['seed-food-1',d,'Expense','40','PKO','','Їжа: Магазини','Lidl'],['seed-food-2',d,'Expense','25','PKO','','Їжа: Ресторани','KFC'],['seed-bus-1',d,'Expense','7,5','PKO','','Трансп: Гром.','jakdojade.pl'],
 ['seed-mono-1',d,'Expense',0,'Monobank','','⚠️ Очікує конвертації','Test (-10 UAH)']]),
 Rules:new Sheet([['Keyword','Category'],['lidl','Їжа: Магазини'],['play','Підписки'],['jakdojade','Трансп: Гром.'],['uber','Трансп: Таксі']])};}
reset();
const props={}; const cacheMap=new Map(); const mono={calls:0,info:{accounts:[{id:'card1'}],jars:[{id:'jar1'}]}};
const nbp={code:200,calls:0,history:{},body:[{effectiveDate:'2026-12-04',rates:[{code:'USD',mid:4},{code:'EUR',mid:4.5},{code:'UAH',mid:0.09},{code:'GBP',mid:5.2},{code:'THB',mid:0.1}]}]};
const coin={code:200,calls:0,prices:{'BTC-USD':100000,'ETH-USD':3000,'SOL-USD':150}};
const fetch=url=>{if(url.includes('coinbase')){coin.calls++;const pair=url.split('/prices/')[1].split('/')[0];const price=coin.prices[pair];return{getResponseCode:()=>price?coin.code:404,getContentText:()=>JSON.stringify({data:{amount:String(price)}})}}
 const isNbp=url.includes('nbp.pl');if(isNbp)nbp.calls++;else mono.calls++;
 const range=url.match(/tables\/a\/(\d{4}-\d\d-\d\d)\/(\d{4}-\d\d-\d\d)/);const body=range?(nbp.history[range[2]]||nbp.body):nbp.body;
 return{getResponseCode:()=>isNbp?nbp.code:200,getContentText:()=>JSON.stringify(isNbp?body:mono.info)}};
const triggers=[];
const ctx={console:{error(){}},SpreadsheetApp:{getActiveSpreadsheet:()=>({getSheetByName:n=>sheets[n]||null,insertSheet:n=>sheets[n]=new Sheet([])}),flush(){}},
 PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k]||null,setProperty:(k,v)=>props[k]=v,deleteProperty:k=>delete props[k]})},
 ScriptApp:{getProjectTriggers:()=>triggers.slice(),deleteTrigger:t=>{triggers.splice(triggers.indexOf(t),1)},newTrigger:fn=>{const t={fn,getHandlerFunction:()=>fn};const b={timeBased:()=>b,everyDays:d=>{t.days=d;return b},atHour:h=>{t.hour=h;return b},create:()=>{triggers.push(t);return t}};return b}},
 LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},
 ContentService:{MimeType:{JSON:1},createTextOutput:s=>({s,setMimeType(){return this}})},
 Utilities:{getUuid:()=>crypto.randomUUID(),formatDate:d=>new Date(d-d.getTimezoneOffset()*6e4).toISOString().slice(0,19),
  DigestAlgorithm:{MD5:'md5'},Charset:{UTF_8:'utf8'},computeDigest:(a,s)=>Array.from(new Int8Array(crypto.createHash('md5').update(s,'utf8').digest()))},
 Session:{getScriptTimeZone:()=>'x'},Logger:{log(){}},UrlFetchApp:{fetch},
 CacheService:{getScriptCache:()=>({get:k=>cacheMap.get(k)||null,put:(k,v)=>cacheMap.set(k,v)})}};
vm.createContext(ctx); ctx.Date=Date;
const files=fs.readdirSync(R+'/backend').filter(f=>f.endsWith('.gs')).sort((a,b)=>(a==='Code.gs'?-1:b==='Code.gs'?1:a.localeCompare(b)));
// Apps Script ділить один глобальний простір між файлами
vm.runInContext(files.map(f=>fs.readFileSync(R+'/backend/'+f,'utf8')).join('\n'),ctx);
ctx.setupSecrets();
const post=(body,q={})=>JSON.parse(ctx.doPost({postData:{contents:body},parameter:q}).s);
module.exports={triggers,ctx,post,props,formulas,reset,mono,nbp,coin,quotes,currencies,cacheMap,Sheet,get sheets(){return sheets}};
const types={js:'text/javascript',json:'application/json',css:'text/css',png:'image/png',woff2:'font/woff2',svg:'image/svg+xml',html:'text/html; charset=utf-8'};
if(require.main===module) http.createServer((req,res)=>{let b=[];req.on('data',c=>b.push(c));req.on('end',()=>{
 const u=req.url.split('?')[0];
 if(u==='/api'){res.setHeader('content-type','application/json');return res.end(JSON.stringify(post(Buffer.concat(b).toString('utf8'))))}
 if(u==='/state')return res.end(JSON.stringify({token:props.APP_TOKEN,tx:sheets.Transactions.rows,formulas}));
 const f=R+(u==='/'?'/index.html':u); if(!fs.existsSync(f)){res.statusCode=404;return res.end()}
 res.setHeader('content-type',types[f.split('.').pop()]||types.html);res.end(fs.readFileSync(f));
});}).listen(8765);
