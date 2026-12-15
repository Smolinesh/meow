import urllib, urllib.request
import json
from playwright.sync_api import sync_playwright
exec(open('e2e.py').read().split('def done(n)')[0].split('from playwright.sync_api import sync_playwright')[1])
with sync_playwright() as p:
    b=p.chromium.launch(); c=b.new_context(viewport={'width':390,'height':844},service_workers='block',timezone_id='Europe/Warsaw',has_touch=True); pg=c.new_page()
    errs=[]; pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('dialog',lambda d:d.accept())
    c.route('https://script.google.com/**',api)
    c.route('https://cdn.jsdelivr.net/**',lambda r:r.fulfill(content_type='text/javascript',body=chart,headers={'access-control-allow-origin':'*'}))
    pg.add_init_script("""
      window.__calls=[]; const of=window.fetch.bind(window);
      window.fetch=async (u,o)=>{ const s=String(u&&u.url||u); if(s.includes('script.google.com')){ let a=''; try{a=JSON.parse(o.body).action}catch(e){}; window.__calls.push([Math.round(performance.now()),a]); await new Promise(r=>setTimeout(r,900)); } return of(u,o); };
    """)
    t0=0
    pg.goto(BASE); pg.fill('#setup-token',state()['token']); pg.fill('#setup-pin','7391'); pg.click('#btn-setup'); pg.wait_for_selector('#nav-overview')
    pg.evaluate("window.__t0=performance.now()")
    pg.wait_for_timeout(4500)
    print('startup calls', pg.evaluate("window.__calls.map(c=>[c[0]-window.__t0|0,c[1]])"))
    pg.evaluate("window.__calls.length=0")
    import time
    def tab(sel, wait_sel):
        pg.evaluate("window.__t0=performance.now()")
        t=time.time(); pg.click(sel)
        pg.wait_for_function("()=>!/Завантаж/.test(document.querySelector('#view-'+state.tab)?.innerText||'')",timeout=20000)
        print(sel, round((time.time()-t)*1000), 'ms')
    pg.click('#nav-invest'); 
    t=time.time()
    pg.wait_for_function("()=>!/Завантаж/.test(document.querySelector('#view-'+state.tab)?.innerText||'') && !!capUi.data",timeout=20000)
    print('open invest', round((time.time()-t)*1000),'ms')
    for s in ['#nav-inv-crypto','#nav-inv-stocks','#nav-inv-cushion','#nav-inv-capital']: tab(s,None)
    # open chart/stats screen
    t=time.time(); pg.click('[data-inv-action=chart]') if pg.query_selector('[data-inv-action=chart]') else None
    pg.wait_for_timeout(300)
    print('calls', pg.evaluate("window.__calls.map(c=>[c[0]-window.__t0|0,c[1]])"))
    print('errs',errs); b.close()
