import json, urllib.request
from playwright.sync_api import sync_playwright
BASE='http://localhost:8765'
state=lambda: json.load(urllib.request.urlopen(BASE+'/state'))
chart=open('node_modules/chart.js/dist/chart.umd.js','rb').read()
old={'on':False}
def api(route):
    body=route.request.post_data
    if old['on'] and '"action":"capital"' in body: return route.fulfill(status=200,content_type='application/json',body='{"status":"error","message":"invalid_request"}',headers={'access-control-allow-origin':'*'})
    r=urllib.request.urlopen(BASE+'/api',data=body.encode()).read()
    route.fulfill(status=200,content_type='application/json',body=r,headers={'access-control-allow-origin':'*'})
def done(n): print('✓',n)
with sync_playwright() as p:
    b=p.chromium.launch(); c=b.new_context(viewport={'width':390,'height':844},service_workers='block',timezone_id='Europe/Warsaw',device_scale_factor=1); pg=c.new_page()
    errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
    msgs=[]; pg.on('dialog',lambda d:(msgs.append(d.message),d.accept()))
    c.route('https://script.google.com/**',api)
    c.route('https://cdn.jsdelivr.net/**',lambda r:r.fulfill(content_type='text/javascript',body=chart,headers={'access-control-allow-origin':'*'}))
    w=lambda ms=700: pg.wait_for_timeout(ms)
    pg.goto(BASE); pg.fill('#setup-token',state()['token']); pg.fill('#setup-pin','7391'); pg.click('#btn-setup'); pg.wait_for_selector('#pet-card span'); w(1200)
    pg.screenshot(path='c1-overview.png'); assert 'рівень' in pg.inner_text('#pet-card'); done('pet card on overview: '+pg.inner_text('#pet-card').replace('\n',' '))
    pg.click('#nav-capital'); w(); assert pg.is_visible('#capital-body'); pg.screenshot(path='c2-capital-empty.png',full_page=True); done('capital tab')
    # asset: ETF
    pg.click('#btn-add-asset'); pg.fill('#asset-name','VWCE <b>x</b>'); pg.select_option('#asset-class','etf'); pg.select_option('#asset-currency','EUR'); pg.fill('#asset-symbol','etr:vwce'); pg.screenshot(path='c3-asset-modal.png'); pg.click('#btn-save-asset'); w()
    assert not pg.is_visible('#asset-modal'); assert 'VWCE <b>x</b>' in pg.inner_text('#capital-vault'); done('asset added, markup stays text')
    pg.click('#capital-vault [data-asset]'); w(300); assert pg.is_visible('#view-asset')
    pg.click('#btn-add-op'); assert 'Те, що в тебе вже є' in pg.inner_text('#op-hint') and not pg.is_visible('#op-account-row')
    pg.click('#op-kinds [data-kind="buy"]'); pg.fill('#op-quantity','2'); pg.fill('#op-amount','260'); pg.select_option('#op-account','PKO'); assert pg.is_visible('#op-pln-row'); pg.fill('#op-pln','1100'); pg.screenshot(path='c4-op-modal.png'); pg.click('#btn-save-op'); w(1500)
    assert '280' in pg.inner_text('#asset-summary'), pg.inner_text('#asset-summary'); pg.screenshot(path='c5-asset.png'); done('purchase from PKO shows value and change')
    assert any(r[0].startswith('inv-') for r in state()['tx'][1:]); done('wallet record created')
    toast=pg.is_visible('#toast'); print('  toast visible:',toast, pg.inner_text('#toast') if toast else '')
    pg.click('#btn-add-op'); pg.click('#op-kinds [data-kind="sell"]'); pg.fill('#op-quantity','5'); pg.fill('#op-amount','100'); pg.click('#btn-save-op'); w(); assert 'Не вистачає' in msgs[-1]; pg.click('#op-modal button[aria-label="Закрити"]'); done('overselling refused with a clear message')
    pg.click('#btn-add-op'); pg.click('#op-kinds [data-kind="buy"]'); pg.select_option('#op-account','PKO'); assert pg.is_visible('#op-link-row')
    pg.select_option('#op-link','seed-food-2'); assert not pg.is_visible('#op-pln-row') and not pg.is_visible('#op-date-row'); pg.fill('#op-quantity','0.1'); pg.fill('#op-amount','5.5'); pg.screenshot(path='c11-link.png'); n=len(state()['tx']); pg.click('#btn-save-op'); w(1500)
    row=[r for r in state()['tx'] if r[0]=='seed-food-2'][0]; assert row[2]=='Transfer' and row[5]=='Інвестиції' and len(state()['tx'])==n, row
    pg.click('#asset-history [data-op] >> nth=0'); w(1500); row=[r for r in state()['tx'] if r[0]=='seed-food-2'][0]; assert row[2]=='Expense', (row, msgs[-1]); done('bank record linked and restored')
    pg.click('#sub-header button'); w(300); assert pg.is_visible('#view-capital')
    # crypto shortcut and cash
    pg.click('#btn-add-asset'); pg.fill('#asset-name','Bitcoin'); pg.select_option('#asset-class','crypto'); pg.select_option('#asset-currency','USD'); pg.fill('#asset-symbol','btc'); pg.click('#btn-save-asset'); w()
    pg.click('#capital-vault [data-asset] >> text=Bitcoin'); pg.click('#btn-add-op'); pg.fill('#op-quantity','0.005'); pg.fill('#op-amount','450'); pg.click('#btn-save-op'); w(1000); pg.click('#sub-header button'); w(300)
    pg.click('#btn-add-asset'); pg.fill('#asset-name','Долари'); pg.select_option('#asset-class','cash'); pg.select_option('#asset-currency','USD'); assert not pg.is_visible('#asset-market-fields'); pg.click('#btn-save-asset'); w()
    pg.click('#capital-vault [data-asset] >> text=Долари'); pg.click('#btn-add-op'); assert not pg.is_visible('#op-quantity-row'); pg.fill('#op-amount','1500'); pg.click('#btn-save-op'); w(1000); pg.click('#sub-header button'); w(500)
    hud=pg.inner_text('#capital-hud'); print('  ',hud.replace('\n',' | ')[:400])
    v=pg.inner_text('#capital-vault'); assert 'відхилення' in v; done('allocation against target')
    # simulator
    pg.fill('#sim-expenses','3500'); pg.click('#sim-presets [data-salary="10500"]'); w(200); assert '7 000' in pg.inner_text('#sim-result').replace(' ',' '); done('simulator: '+pg.inner_text('#sim-result').replace('\n',' '))
    pg.click('#btn-sim-save'); w(900)
    pg.click('#btn-capset'); pg.fill('.set-goal >> nth=0 >> .goal-date','2029-12-31'); pg.screenshot(path='c6-settings.png'); pg.click('#btn-save-capset'); w(1200); assert 'на місяць' in pg.inner_text('#capital-hud'); done('goal deadline shows required monthly amount')
    assert not pg.is_visible('#btn-add-modal'); pg.evaluate("document.getElementById('view-capital').scrollTop=0"); w(300); pg.screenshot(path='c7-capital.png'); pg.evaluate("document.getElementById('view-capital').scrollTop=520"); w(300); pg.screenshot(path='c8-capital-mid.png'); pg.evaluate("document.getElementById('view-capital').scrollTop=2000"); w(300); pg.screenshot(path='c9-capital-bottom.png')
    # quests
    pg.evaluate("document.getElementById('view-capital').scrollTop=0"); pg.click('#btn-quests'); w(400); assert 'Квести місяця' in pg.inner_text('#quests-body'); pg.screenshot(path='q1-quests.png')
    pg.evaluate("document.getElementById('view-quests').scrollTop=500"); w(200); pg.screenshot(path='q2-badges.png')
    pg.fill('#perk-input','Технолог <CAM>'); pg.click('#btn-add-perk'); w(1200); assert 'Технолог <CAM>' in pg.inner_text('#quests-body'); done('manual perk')
    n=len(msgs); pg.click('#quests-body [data-perk]'); w(1200); assert 'Технолог <CAM>' not in pg.inner_text('#quests-body'); done('perk removed')
    pg.click('#sub-header button'); w(300); assert pg.is_visible('#view-capital'); done('back returns where you came from')
    # investment row in wallet list
    pg.click('#nav-overview'); w(300); n=len(msgs); pg.click('#transactions-container [data-tx^="inv-"]'); w(200); assert not pg.is_visible('#tx-modal') and 'капіталу' in msgs[-1]; done('investment row is protected')
    pg.screenshot(path='c10-overview.png')
    awards=len(state()['tx']); 
    # PKO import
    head='"Data operacji","Data waluty","Typ transakcji","Kwota","Waluta","Saldo po transakcji","Opis transakcji","","","",""'
    L=lambda *c: ','.join('"%s"'%x for x in list(c)+['']*(11-len(c)))
    csv='\r\n'.join([head,
      L('2026-12-04','2026-12-04','Przelew na konto','+4700.00','PLN','+8942.10','Nazwa nadawcy: ACME','Tytuł: wynagrodzenie UOP za 11/2026'),
      L('2026-12-05','2026-12-03','Płatność kartą','-38.07','PLN','+8904.03','Lokalizacja: Adres: LIDL CZERWONE MAKI Miasto: KRAKOW Kraj: POLSKA','Data wykonania operacji: 2026-12-03'),
      L('2026-12-05','2026-12-03','Autooszczędzanie','-0.93','PLN','+8903.10','AUTOOSZCZĘDZANIE-PRZELEW'),
      L('','2026-12-04','Blokada','-29.82','PLN','W rozliczeniu','Lokalizacja: Adres: JMP S.A. BIEDRONKA 645 Miasto: KRAKOW Kraj: POLSKA')])+'\r\n'
    open('/tmp/meow-stmt.csv','wb').write(csv.encode('cp1250'))
    pg.click('#nav-accounts'); pg.click('#btn-pko'); pg.screenshot(path='p1-empty.png'); pg.set_input_files('#pko-file','/tmp/meow-stmt.csv'); pg.wait_for_selector('#pko-result [data-pko]'); w(300); pg.screenshot(path='p2-preview.png')
    t=pg.inner_text('#pko-result'); assert 'LIDL' in t and 'Автозаощадження' in t and 'обробці' in t; done('preview')
    pg.check('#pko-correct'); assert pg.is_checked('#pko-correct'); pg.screenshot(path='p3-correct.png')
    before=len(state()['tx']); pg.click('#btn-pko-import'); w(1800); assert not pg.is_visible('#pko-modal'); assert 'Додано операцій: 3' in msgs[-1], msgs[-1]; assert len(state()['tx'])==before+4; done('import: '+msgs[-1].replace('\n',' | '))
    assert '8903.10' in pg.inner_text('#bal-pko'); done('PKO equals the statement after correction')
    pg.click('#btn-pko'); pg.set_input_files('#pko-file','/tmp/meow-stmt.csv'); w(1200); assert not pg.query_selector('#pko-result [data-pko]') and pg.is_disabled('#btn-pko-import'); done('second import offers nothing: '+pg.inner_text('#btn-pko-import'))
    open('/tmp/meow-bad.csv','w').write('a,b\n1,2\n'); pg.set_input_files('#pko-file','/tmp/meow-bad.csv'); w(400); assert 'не схоже' in msgs[-1]; done('wrong file refused')
    pg.click('#pko-modal button[aria-label="Закрити"]')
    # old backend
    old['on']=True; pg.reload(); w(500)
    for k in '7391': pg.click('#numpad button >> text="%s"'%k)
    w(1500); assert not pg.is_visible('#pet-card') and pg.query_selector('#transactions-container [data-tx]'); pg.click('#nav-capital'); w(500); assert 'Бекенд ще не оновлено' in pg.inner_text('#capital-message'); done('with the old backend the rest of the app works')
    print('page errors:',errs)
