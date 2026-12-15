import json, urllib.request
from datetime import datetime, timezone
from zoneinfo import ZoneInfo
from playwright.sync_api import sync_playwright
from playwright.sync_api import Page
import re
_inner=Page.inner_text
def plain_numbers(self,*a,**k):
    t=_inner(self,*a,**k); t=re.sub(r'(?<=\d)\xa0(?=\d{3})','',t); return re.sub(r'(?<=\d),(?=\d\d(?!\d))','.',t)
Page.inner_text=plain_numbers
BASE='http://localhost:8765'
state=lambda: json.load(urllib.request.urlopen(BASE+'/state'))
css=open('../styles.css').read(); chart=open('node_modules/chart.js/dist/chart.umd.js','rb').read()
net={'down':False,'failAfter':None,'n':0}
def api(route):
    body=route.request.post_data
    if '"action":"list"' not in body:
        net['n']+=1
        if net['failAfter'] is not None and net['n']>net['failAfter']: return route.abort()
    if net['down']: return route.abort()
    r=urllib.request.urlopen(BASE+'/api',data=body.encode()).read()
    route.fulfill(status=200,content_type='application/json',body=r,headers={'access-control-allow-origin':'*'})
def done(n): print('✓',n)
def choose(pg,field,value): pg.click(f'[data-choose="{field}"][data-value="{value}"]')
def values(pg,sel): return pg.eval_on_selector_all(sel,'els=>els.map(e=>e.dataset.value)')
with sync_playwright() as p:
    b=p.chromium.launch(); c=b.new_context(viewport={'width':390,'height':844},service_workers='block',timezone_id='Europe/Warsaw'); pg=c.new_page()
    errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
    msgs=[]; pg.on('dialog',lambda d:(msgs.append(d.message),d.accept()))
    c.route('https://script.google.com/**',api)
    c.route('https://cdn.tailwindcss.com/**',lambda r:r.fulfill(content_type='text/javascript',body='window.tailwind={};document.head.insertAdjacentHTML("beforeend",'+json.dumps('<style>'+css+'</style>')+')'))
    c.route('https://cdn.jsdelivr.net/**',lambda r:r.fulfill(content_type='text/javascript',body=chart,headers={'access-control-allow-origin':'*'}))
    pg.goto(BASE); pg.screenshot(path='1-setup.png')
    pg.fill('#setup-token','wrong'); pg.fill('#setup-pin','7391'); pg.click('#btn-setup'); pg.wait_for_timeout(500)
    assert pg.is_visible('#setup-panel') and msgs; done('wrong access key rejected')
    pg.fill('#setup-token',state()['token']); pg.click('#btn-setup'); pg.wait_for_selector('#transactions-container [data-tx]'); pg.wait_for_timeout(400)
    pg.screenshot(path='2-overview.png')
    assert pg.evaluate('window.pwned')!=1 and '<img src=x' in pg.inner_text('#transactions-container'); done('login works, injected HTML shown as text')
    assert pg.is_visible('#bal-pko') and pg.is_visible('#bal-mono') and not pg.is_visible('#bal-cash') and not pg.is_visible('#bal-jar')
    assert 'Готівка і Скарбничка' in pg.inner_text('#wallets-label'); pg.click('#btn-wallets'); assert pg.is_visible('#bal-cash') and pg.is_visible('#bal-jar') and pg.inner_text('#wallets-label')=='Згорнути'
    pg.reload()
    for k in '7391': pg.click(f'#numpad button:text-is("{k}")')
    pg.wait_for_selector('#transactions-container [data-tx]'); assert pg.is_visible('#bal-jar'); pg.click('#btn-wallets'); assert not pg.is_visible('#bal-jar'); done('PKO and Monobank always shown, other wallets fold and the choice is remembered')
    assert 'Витрати за' in pg.inner_text('#month-card')
    pg.click('#month-card'); assert pg.is_visible('#view-analytics'); done('month card opens the statistics'); pg.click('#nav-overview')
    pg.click('#btn-add-modal'); pg.evaluate('setFormType("Transfer")'); choose(pg,'form-acc1','Monobank'); choose(pg,'form-acc2','Готівка'); assert pg.input_value('#form-acc1')=='Monobank' and pg.input_value('#form-acc2')=='Готівка' and not pg.is_visible('#sub-row')
    pg.fill('#form-amount','5'); pg.click('#btn-submit-tx'); pg.wait_for_timeout(700); row=state()['tx'][-1]; assert row[2]=='Transfer' and row[4]=='Monobank' and row[5]=='Готівка',row; done('transfer picked with account buttons')
    pg.click('#nav-analytics'); assert 'text-sumacc' in pg.get_attribute('#nav-analytics','class') and 'text-sumacc' not in pg.get_attribute('#nav-overview','class'); done('active tab highlight')
    pg.wait_for_timeout(600); pg.screenshot(path='3-analytics.png'); assert pg.evaluate('!!window.Chart')
    names=pg.eval_on_selector_all('#analytics-categories [data-category]','els=>els.map(e=>e.dataset.category)')
    assert names==["Здоров'я",'Їжа','Транспорт'],names
    assert '65.00' in pg.inner_text('#analytics-categories [data-category="Їжа"]'); done('stats group subcategories under the parent, legacy names included')
    pg.click('#analytics-categories [data-category="Здоров\'я"] span.font-semibold'); assert "Здоров'я" in pg.inner_text('#sub-header-title'); done('category with apostrophe opens')
    pg.click('#sub-header button >> nth=0'); pg.click('#analytics-categories [data-category="Їжа"] span.font-semibold')
    assert pg.eval_on_selector_all('#sub-breakdown [data-sub]','els=>els.map(e=>e.dataset.sub)')==['Магазини','Ресторани']
    assert len(pg.query_selector_all('#sub-transactions-container [data-tx]'))==2; pg.screenshot(path='6-drill.png')
    pg.click('#sub-breakdown [data-sub="Ресторани"]'); assert len(pg.query_selector_all('#sub-transactions-container [data-tx]'))==1 and '25.00' in pg.inner_text('#sub-view-balance'); pg.screenshot(path='7-drill-sub.png')
    pg.click('#sub-transactions-container [data-tx]'); assert pg.input_value('#form-acc2')=='Їжа' and pg.input_value('#form-sub')=='Ресторани'
    pg.fill('#form-amount','26'); pg.click('#btn-submit-tx'); pg.wait_for_timeout(700)
    assert 'Ресторани' in pg.inner_text('#sub-header-title') and '26.00' in pg.inner_text('#sub-view-balance'); done('drill-down filters by subcategory and survives an edit')
    pg.click('#sub-breakdown [data-sub="Ресторани"]'); assert len(pg.query_selector_all('#sub-transactions-container [data-tx]'))==2; done('second tap removes the filter')
    pg.click('#sub-header button >> nth=0')
    # майбутнє закрите
    nxt='[data-bar=stats] [data-step="1"]'; prv='[data-bar=stats] [data-step="-1"]'; lab='[data-bar=stats] [data-period-label]'; label=pg.inner_text(lab)
    assert pg.is_disabled(nxt); pg.evaluate("stepPeriod('stats',1)"); assert pg.inner_text(lab)==label
    pg.click(prv); assert not pg.is_disabled(nxt); pg.click(nxt); assert pg.is_disabled(nxt) and pg.inner_text(lab)==label
    for kind in ['week','year','day']:
        pg.evaluate(f'setPeriod("stats", newPeriod("{kind}"))'); assert pg.is_disabled(nxt),kind
    pg.evaluate("openPeriodModal('stats')"); pg.click('#period-modal [data-input=day]'); today=pg.get_attribute('#date-single','max'); assert today
    pg.fill('#date-single','2027-12-26'); pg.click('#period-modal [data-apply=day]'); assert '2027' not in pg.inner_text(lab) and pg.is_disabled(nxt)
    pg.evaluate('setPeriod("stats", {...newPeriod("custom"), from:"2027-01-01", to:"2027-12-31"})'); assert '.27' not in pg.inner_text(lab),pg.inner_text(lab)
    pg.evaluate('setPeriod("stats", newPeriod("month"))'); done('no way into future periods')
    pg.click('#nav-overview'); pg.click('#inbox-row'); assert '10.00 UAH' in pg.inner_text('#inbox-container'); pg.screenshot(path='8-inbox.png'); pg.click('#inbox-container [data-tx]'); assert not pg.is_visible('#split-module')
    assert pg.input_value('#form-acc2')=='⚠️ Очікує конвертації'; pg.fill('#form-amount','0.9'); pg.click('#btn-submit-tx'); pg.wait_for_timeout(600)
    assert state()['tx'][6][6]=='⚠️ Очікує конвертації' and state()['tx'][6][3]==0.9; done('editing inbox item keeps category')
    pg.click('#sub-header button >> nth=0'); pg.click('#btn-add-modal'); pg.fill('#form-amount','7'); pg.fill('#form-date','2026-11-02'); pg.screenshot(path='4-form.png'); pg.click('#btn-submit-tx'); pg.wait_for_timeout(600)
    assert state()['tx'][-1][1].startswith('2026-11-0') and state()['tx'][-1][6]=='Їжа: Магазини'; done('back-dated entry, default subcategory')
    # дві крокові категорії
    pg.click('#btn-add-modal'); pg.fill('#form-amount','31'); choose(pg,'form-acc2','Транспорт')
    assert values(pg,'#form-sub-chips [data-choose]')==['Громадський','Таксі','']
    choose(pg,'form-sub','Таксі'); assert pg.get_attribute('#form-sub-chips [data-value="Таксі"]','aria-pressed')=='true'; pg.screenshot(path='4-form.png')
    local=datetime.now(ZoneInfo('Europe/Warsaw')).replace(tzinfo=None)
    pg.click('#btn-submit-tx'); pg.wait_for_timeout(700); row=state()['tx'][-1]; assert row[6]=='Транспорт: Таксі',row
    stored=datetime.fromisoformat(row[1].replace('Z','+00:00')).astimezone(ZoneInfo('Europe/Kyiv')).replace(tzinfo=None)
    assert abs((stored-local).total_seconds())<30,(stored,local); done('subcategory saved; phone in Warsaw keeps its clock time in a Kyiv sheet')
    pg.click('#btn-add-modal'); pg.fill('#form-amount','3'); choose(pg,'form-acc2','Інше'); assert not pg.is_visible('#sub-row'); pg.click('#btn-submit-tx'); pg.wait_for_timeout(700); assert state()['tx'][-1][6]=='Інше'
    pg.click('#btn-add-modal'); assert values(pg,'#form-acc2-pick [data-choose]')==['Їжа','Транспорт','Житло','Підписки','Розваги','Догляд',"Здоров'я",'Речі','Подарунки','Інше']; pg.evaluate('closeTxModal()')
    pg.click('#btn-add-modal'); pg.evaluate('setFormType("Income")'); assert not pg.is_visible('#sub-row'); pg.evaluate('closeTxModal()'); done('subcategory row only where it makes sense')
    pg.click('#transactions-container [data-tx="seed-bus-1"]'); assert pg.input_value('#form-acc2')=='Транспорт' and pg.input_value('#form-sub')=='Громадський'
    choose(pg,'form-sub',''); pg.click('#btn-submit-tx'); pg.wait_for_timeout(700); assert state()['tx'][5][6]=='Транспорт'
    pg.click('#transactions-container [data-tx="seed-bus-1"]'); assert pg.input_value('#form-sub')=='' and pg.is_visible('#sub-row'); pg.evaluate('closeTxModal()'); done('old names open correctly; parent-only category is kept')
    # офлайн-черга: мережа падає після першої операції
    before=len(state()['tx']); c.set_offline(True)
    for a in '1234':
        pg.click('#btn-add-modal'); pg.fill('#form-amount',a); pg.click('#btn-submit-tx'); pg.wait_for_timeout(150)
    q=lambda: pg.evaluate('JSON.parse(localStorage.offlineTxQueue||"[]").length')
    assert q()==4; net.update(failAfter=1,n=0); c.set_offline(False); pg.wait_for_timeout(1200)
    assert q()==3 and len(state()['tx'])==before+1,(q(),len(state()['tx'])-before); done('network drop keeps the rest of the queue')
    net['failAfter']=None; pg.click('#btn-sync'); pg.wait_for_timeout(1500)
    assert q()==0 and len(state()['tx'])==before+4; done('queue sent fully, no duplicates')
    pg.click('#view-overview [data-act="account"][data-arg="PKO"]'); pg.click('#btn-edit-balance'); pg.fill('#balance-input','500'); pg.click('#btn-save-balance'); pg.wait_for_timeout(900)
    assert '500.00' in pg.inner_text('#sub-view-balance'); done('balance correction')
    pg.click('#sub-header button >> nth=0'); pg.click('#btn-gear'); pg.wait_for_timeout(200); pg.screenshot(path='5-settings.png',full_page=True)
    assert pg.query_selector('#rule-keyword') is None and 'Правила' not in pg.inner_text('body'); done('rules are gone from the interface')
    pg.click('#sub-header button >> nth=0'); pg.click('#transactions-container [data-tx="seed-exp-1"]'); pg.click('#split-module button'); rows=pg.query_selector_all('.split-amount'); pg.query_selector_all('.split-cat')[1].select_option('Транспорт: Таксі'); rows[0].fill('50'); assert rows[1].input_value()=='50.5',rows[1].input_value(); rows[1].fill('10'); n=len(msgs); pg.click('#btn-submit-tx'); pg.wait_for_timeout(200)
    assert 'не розподілено' in msgs[-1]; rows[1].fill(''); rows[0].fill('40'); assert rows[1].input_value()=='60.5',rows[1].input_value(); pg.click('#btn-add-split-row'); r3=pg.query_selector_all('.split-amount'); assert len(r3)==3 and r3[1].input_value()=='60.5' and r3[2].input_value()=='',[x.input_value() for x in r3]; r3[1].fill('20'); assert r3[2].input_value()=='40.5',r3[2].input_value(); pg.query_selector_all('#split-container button')[2].click(); assert pg.query_selector_all('.split-amount')[1].input_value()=='60.5'; rows=pg.query_selector_all('.split-amount'); rows[0].fill('50'); rows[1].fill('50.5'); pg.click('#btn-submit-tx'); pg.wait_for_timeout(700); assert not pg.is_visible('#tx-modal') and {'Їжа: Магазини','Транспорт: Таксі'}<={r[6] for r in state()['tx'][-3:]},state()['tx'][-3:]; done('split checks the total and keeps subcategories')
    # порівняння й бюджети
    api_call=lambda **o: json.load(urllib.request.urlopen(BASE+'/api',data=json.dumps({'token':state()['token'],**o}).encode()))
    first=datetime.now().replace(day=1); prev=first.replace(year=first.year-(first.month==1),month=(first.month-2)%12+1)
    api_call(source='pwa',type='Expense',amount=30,accountFrom='PKO',category='Їжа: Магазини',date=prev.strftime('%Y-%m-01T10:00:00'))
    api_call(action='setBudget',category='Подарунки',limit=200)
    pg.click('#btn-sync'); pg.wait_for_timeout(800); pg.click('#nav-analytics'); pg.evaluate('setPeriod("stats", newPeriod("month"))'); pg.wait_for_timeout(300)
    text=pg.inner_text('#analytics-compare'); assert 'проти 1–' in text and ('▲' in text or '▼' in text),text
    assert '200.00' in pg.inner_text('#analytics-categories [data-category="Подарунки"]') and 'У бюджетах: 0.00 PLN з 200.00 PLN' in pg.inner_text('#analytics-budget'); done('comparison with the same days of last month; budget visible without spending')
    pg.click('#analytics-categories [data-category="Їжа"] span.font-semibold'); assert 'проти' in pg.inner_text('#sub-summary')
    pg.click('[data-budget]'); assert not pg.is_visible('#btn-remove-budget'); pg.fill('#budget-input','50'); pg.click('#btn-save-budget'); pg.wait_for_timeout(900)
    assert 'Бюджет 50.00 PLN' in pg.inner_text('#sub-summary') and 'перевищено' in pg.inner_text('#sub-summary'); pg.screenshot(path='9-budget-over.png')
    pg.click('[data-budget]'); assert pg.input_value('#budget-input')=='50'; pg.screenshot(path='10-budget-modal.png'); pg.fill('#budget-input','800'); pg.click('#btn-save-budget'); pg.wait_for_timeout(900)
    assert 'лишилось' in pg.inner_text('#sub-summary'); done('budget can be set and changed, shows over and remaining')
    pg.click('#sub-header button >> nth=0'); pg.wait_for_timeout(500); pg.screenshot(path='11-stats.png',full_page=True)
    assert 'Бюджет 800.00 PLN' in pg.inner_text('#analytics-categories [data-category="Їжа"]') and 'з 1000.00 PLN' in pg.inner_text('#analytics-budget')
    pg.click('[data-bar=stats] [data-step="-1"]'); assert 'Бюджет 800.00' in pg.inner_text('#analytics-categories') ; assert 'витрат не було' in pg.inner_text('#analytics-compare'),pg.inner_text('#analytics-compare')
    pg.evaluate('setPeriod("stats", newPeriod("year"))'); assert 'Бюджет' not in pg.inner_text('#analytics-categories') and pg.inner_text('#analytics-budget')==''
    pg.evaluate('setPeriod("stats", newPeriod("all"))'); assert pg.inner_text('#analytics-compare')==''
    pg.evaluate('setPeriod("stats", newPeriod("month"))'); pg.click('#analytics-categories [data-category="Їжа"] span.font-semibold'); pg.click('[data-budget]'); pg.click('#btn-remove-budget'); pg.wait_for_timeout(900)
    assert 'Бюджет 800' not in pg.inner_text('#sub-summary') and 'Встановити' in pg.inner_text('#sub-summary'); pg.click('#sub-header button >> nth=0'); done('budgets only in month view and can be removed')
    pg.reload(); assert pg.is_visible('#pin-panel')
    for k in '1111':
        pg.click(f'#numpad button:text-is("{k}")')
    pg.wait_for_timeout(300); assert 'Невірний' in pg.inner_text('#auth-message')
    for k in '7391': pg.click(f'#numpad button:text-is("{k}")')
    pg.wait_for_selector('#app-screen.flex'); done('PIN lock')
    pg.reload()
    for _ in range(5):
        for k in '0000': pg.click(f'#numpad button:text-is("{k}")')
        pg.wait_for_timeout(300)
    assert pg.is_visible('#setup-panel') and pg.evaluate('!localStorage["ft.token"]'); done('5 wrong PINs wipe the key')
    # service worker
    c2=b.new_context(); s=c2.new_page(); s.goto(BASE); s.evaluate('navigator.serviceWorker.ready'); s.wait_for_timeout(800); s.reload(); s.wait_for_timeout(500); c2.set_offline(True); s.reload(); assert s.is_visible('#auth-screen'); done('app opens offline via service worker')
    print('page errors:',errs)
    b.close()
