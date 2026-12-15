import json, urllib.request
from playwright.sync_api import sync_playwright
exec(open('e2e.py').read().split('def done(n)')[0].split('from playwright.sync_api import sync_playwright')[1])
for THEME in ['dark','light']:
  with sync_playwright() as p:
    b=p.chromium.launch(); c=b.new_context(viewport={'width':390,'height':844},device_scale_factor=2,service_workers='block',timezone_id='Europe/Warsaw',has_touch=True,color_scheme='dark'); pg=c.new_page()
    errs=[]; pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('dialog',lambda d:d.accept())
    c.route('https://script.google.com/**',api)
    c.route('https://cdn.jsdelivr.net/**',lambda r:r.fulfill(content_type='text/javascript',body=chart,headers={'access-control-allow-origin':'*'}))
    pg.add_init_script("localStorage.setItem('ft.theme','"+THEME+"')")
    pg.goto(BASE); pg.fill('#setup-token',state()['token']); pg.fill('#setup-pin','7391'); pg.click('#btn-setup'); pg.wait_for_selector('#nav-overview'); pg.wait_for_timeout(1500)
    pg.click('#nav-invest'); pg.wait_for_timeout(1500)
    pg.evaluate("""()=>{
      const A=(id,name,cls,section,v,symbol='')=>({id,name,cls,section,valueUSD:v,symbol,currency:'USD',qty:1,average:1,archived:false});
      const d=capUi.data;
      d.assets=[A('a1','BTC','crypto','crypto',3900,'CURRENCY:BTCUSD'),A('a2','ETH','crypto','crypto',2100,'CURRENCY:ETHUSD'),A('a3','SOL','crypto','crypto',1900,'CURRENCY:SOLUSD'),
        A('a4','VTI','etf','stocks',2400),A('a5','QQQ','etf','stocks',1300),A('a6','AAPL','stock','stocks',1000),A('a7','MSFT','stock','stocks',880)];
      d.sections.crypto={...d.sections.crypto,used:true,valueUSD:7900,cashUSD:0}; d.sections.stocks={...d.sections.stocks,used:true,valueUSD:5580,cashUSD:0};
      d.totals.netUSD=13480;
      d.settings.goals=[{title:'Головна ціль',usd:50000,deadline:'2029-12-31',monthly:1200},{title:'Далі',usd:200000,deadline:'',monthly:0}];
      window.periodResult=()=>({kind:'all',result:412,percent:0.032,value:13480});
      const m=new Date().toISOString().slice(0,8);
      window.contributions=()=>[{date:m+'02',usd:950},{date:'2026-11-05',usd:1300},{date:'2026-10-05',usd:1200},{date:'2026-09-05',usd:1000}];
      invUi.stage=null; renderInvest();
    }""")
    pg.wait_for_timeout(500)
    def shot(name,h=1500):
        pg.set_viewport_size({'width':390,'height':h}); pg.wait_for_timeout(300); pg.screenshot(path=f'capth_{THEME}_{name}.png'); pg.set_viewport_size({'width':390,'height':844}); pg.wait_for_timeout(200)
    shot('stage2',1300)
    pg.click('[data-inv-action=legend]'); pg.wait_for_timeout(200); shot('legend',1000); pg.click('[data-inv-action=legend]')
    pg.click('#nav-inv-crypto'); pg.wait_for_timeout(800); shot('crypto',1100)
    pg.click('#nav-inv-stocks'); pg.wait_for_timeout(800); shot('stocks',1100)
    pg.click('#nav-inv-cushion'); pg.wait_for_timeout(800); shot('cushion',900)
    print(THEME, errs); b.close()
