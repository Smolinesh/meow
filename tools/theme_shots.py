import json, urllib.request, sys
import json
from playwright.sync_api import sync_playwright
exec(open('e2e.py').read().split('def done(n)')[0].split('from playwright.sync_api import sync_playwright')[1])
def run(theme):
    with sync_playwright() as p:
        b=p.chromium.launch(); c=b.new_context(viewport={'width':390,'height':844},device_scale_factor=2,service_workers='block',timezone_id='Europe/Warsaw',has_touch=True,color_scheme='dark' if theme!='auto-light' else 'light'); pg=c.new_page()
        errs=[]; pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('dialog',lambda d:d.accept())
        c.route('https://script.google.com/**',api)
        c.route('https://cdn.jsdelivr.net/**',lambda r:r.fulfill(content_type='text/javascript',body=chart,headers={'access-control-allow-origin':'*'}))
        pg.clock.set_fixed_time('2026-12-05T10:00:00')
        pg.add_init_script("if('%s'!=='auto-light') localStorage.setItem('ft.theme','%s')"%(theme,theme if theme in('light','dark') else 'dark'))
        pg.goto(BASE); pg.fill('#setup-token',state()['token']); pg.fill('#setup-pin','7391'); pg.click('#btn-setup'); pg.wait_for_selector('#nav-overview'); pg.wait_for_timeout(1500)
        print(theme, pg.evaluate("[document.documentElement.dataset.theme, window.IS_LIGHT, getComputedStyle(document.body).backgroundColor]"))
        pg.evaluate("""()=>{
          const T=(id,date,type,amount,category)=>({id,date,type,amount,accountFrom:'PKO',accountTo:'',category,description:'Тест'});
          state.transactions=[T('1','2026-12-03T10:00:00','Expense',1200,'Житло: Оренда'),T('2','2026-12-04T10:00:00','Expense',640,'Їжа: Магазини'),T('3','2026-12-04T12:00:00','Expense',86.83,'Підписки'),T('4','2026-12-01T10:00:00','Income',5000,'Зарплата'),T('5','2026-11-20T10:00:00','Expense',210,'Розваги: Ігри')];
          renderTransactions();
        }""")
        pg.wait_for_timeout(400); pg.screenshot(path=f'th_{theme}_1overview.png')
        pg.click('#nav-analytics'); pg.wait_for_timeout(800); pg.screenshot(path=f'th_{theme}_2stats.png')
        pg.click('#nav-achievements'); pg.wait_for_timeout(800); pg.screenshot(path=f'th_{theme}_3ach.png')
        pg.click('#nav-overview'); pg.click('#btn-add-modal'); pg.wait_for_timeout(500); pg.screenshot(path=f'th_{theme}_4form.png'); pg.evaluate("closeTxModal()"); pg.wait_for_timeout(200)
        pg.click('#btn-gear'); pg.wait_for_timeout(500); pg.screenshot(path=f'th_{theme}_5settings.png')
        pg.click('#btn-to-expenses') if pg.is_visible('#btn-to-expenses') else None
        pg.evaluate("switchTab('overview')")
        pg.evaluate("""()=>{ openInvest('inv-capital') }""") if False else None
        print(errs); b.close()

for t in sys.argv[1:]: run(t)
