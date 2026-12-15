import json
import urllib, urllib.request
from playwright.sync_api import sync_playwright
exec(open('e2e.py').read().split('def done(n)')[0].split('from playwright.sync_api import sync_playwright')[1])
with sync_playwright() as p:
    b=p.chromium.launch(); c=b.new_context(viewport={'width':390,'height':844},service_workers='block',timezone_id='Europe/Warsaw'); pg=c.new_page()
    errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
    c.route('https://script.google.com/**',api)
    c.route('https://cdn.jsdelivr.net/**',lambda r:r.fulfill(content_type='text/javascript',body=chart,headers={'access-control-allow-origin':'*'}))
    pg.goto(BASE); pg.fill('#setup-token',state()['token']); pg.fill('#setup-pin','7391'); pg.click('#btn-setup'); pg.wait_for_selector('#nav-overview'); pg.wait_for_timeout(1500)
    pg.evaluate("""()=>{ const base=state.transactions.slice(); const out=[];
      for(let i=0;i<25;i++){ const d=new Date(2026,11,12-Math.floor(i/3)); out.push({id:'m'+i,date:d.toISOString().slice(0,10).split('-').reverse().join('.')+' 12:00:00',type:'Expense',amount:String(10+i),accountFrom:'PKO',accountTo:'',category:'Їжа: Магазини',description:'T'+i}); }
      state.transactions=out; listPages.clear(); renderTransactions(); }""")
    n=lambda: len(pg.query_selector_all('#transactions-container [data-tx]'))
    print('first', n(), pg.inner_text('#transactions-container [data-more]'))
    pg.click('#transactions-container [data-more]'); print('after 1', n(), pg.inner_text('#transactions-container [data-more]'))
    pg.click('#transactions-container [data-more]'); print('after 2', n(), pg.query_selector('#transactions-container [data-more]'))
    print(errs); b.close()
