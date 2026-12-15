import json, urllib.request, datetime, re
norm=lambda t: re.sub(r'[\u00a0\u202f]',' ',t)
from playwright.sync_api import sync_playwright
BASE='http://localhost:8765'
state=lambda: json.load(urllib.request.urlopen(BASE+'/state'))
chart=open('node_modules/chart.js/dist/chart.umd.js','rb').read()
def post(o):
    r=json.load(urllib.request.urlopen(BASE+'/api',data=json.dumps({**o,'token':state()['token']}).encode()))
    assert r['status']=='success',(o,r); return r
seen=[]
def api(route):
    try: seen.append(json.loads(route.request.post_data).get('action'))
    except Exception: pass
    r=urllib.request.urlopen(BASE+'/api',data=route.request.post_data.encode()).read()
    route.fulfill(status=200,content_type='application/json',body=r,headers={'access-control-allow-origin':'*'})
def done(n): print('✓',n,flush=True)
today=datetime.date.today()
day=lambda n:(today-datetime.timedelta(days=n)).isoformat()+'T12:00:00'
n_id=[0]
def cid():
    n_id[0]+=1; return 'seed%028d'%n_id[0]
def add(**o): post({'source':'pwa','clientId':cid(),**o})
add(type='Income',amount=12000,accountTo='PKO',category='Зарплата',date=day(70),description='Start')
add(type='Expense',amount=43,accountFrom='PKO',category='Підписки',date=day(55),description='NETFLIX')
add(type='Expense',amount=210,accountFrom='PKO',category='Їжа: Магазини',date=day(37),description='LIDL')
add(type='Expense',amount=1500,accountFrom='PKO',category='Житло: Оренда',date=day(4),description='CZYNSZ')
add(type='Expense',amount=800,accountFrom='PKO',category='Інше',date=day(3),description='Obligacje przelew')
add(type='Expense',amount=12,accountFrom='Monobank',category='Нерозподілене',date=day(2),description='Sklep Zosia (-120 UAH)')
def op(**o): return post({'action':'addAssetOp','clientId':cid(),**o})
op(assetId='@crypto',kind='deposit',amount=2000,currency='USD',date=day(64))
btc=op(newAsset={'clientId':cid(),'name':'BTC','cls':'crypto','currency':'USD','symbol':'CURRENCY:BTCUSD'},kind='buy',quantity=0.012,amount=1300,funding='free',date=day(63))['assetId']
op(newAsset={'clientId':cid(),'name':'ETH','cls':'crypto','currency':'USD','symbol':'CURRENCY:ETHUSD'},kind='buy',quantity=0.2,amount=650,funding='free',date=day(31))
op(assetId='@stocks',kind='deposit',amount=4000,currency='PLN',account='PKO',date=day(20))
op(newAsset={'clientId':cid(),'name':'VWCE','cls':'etf','currency':'EUR','symbol':'ETR:VWCE'},kind='buy',quantity=5,amount=650,funding='free',date=day(19))
post({'action':'setCushion','slot':'usd','amount':900,'clientId':cid()})
post({'action':'setCushion','slot':'card','amount':2000,'clientId':cid()})
with sync_playwright() as p:
    b=p.chromium.launch(); c=b.new_context(viewport={'width':390,'height':844},service_workers='block',timezone_id='Europe/Warsaw',has_touch=True); pg=c.new_page()
    errs=[]; pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('console',lambda m: errs.append(m.text) if m.type=='error' else None)
    msgs=[]; pg.on('dialog',lambda d:(msgs.append(d.message),d.accept()))
    c.route('https://script.google.com/**',api)
    c.route('https://cdn.jsdelivr.net/**',lambda r:r.fulfill(content_type='text/javascript',body=chart,headers={'access-control-allow-origin':'*'}))
    w=lambda ms=600: pg.wait_for_timeout(ms)
    def shot(name,h=844):
        pg.set_viewport_size({'width':390,'height':h}); w(250); pg.screenshot(path=f'inv/{name}.png'); pg.set_viewport_size({'width':390,'height':844}); w(150)
    def noscroll_x():
        bad=pg.evaluate("""[...document.querySelectorAll('main:not(.hidden), div.fixed:not(.hidden) > div')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.id||e.parentElement.id)""")
        assert not bad,('horizontal overflow',bad)
    def sheet(mid):
        box=pg.locator(f'#{mid} > div').bounding_box(); assert abs(box['y']+box['height']-844)<2 and box['y']>=0,(mid,box); noscroll_x()
    def tx_rows(): return state()['tx']
    pg.goto(BASE); pg.fill('#setup-token',state()['token']); pg.fill('#setup-pin','7391'); pg.click('#btn-setup'); pg.wait_for_selector('#nav-overview'); w(2500)
    # ---- Огляд ----
    assert [e.inner_text() for e in pg.locator('#main-nav button span.font-medium').all()]==['Огляд','Стат','Досягнення','Інвестиції']
    assert pg.is_visible('#inbox-row') and '2' in pg.inner_text('#inbox-row-text'), pg.inner_text('#inbox-row-text')
    assert pg.inner_text('#bal-pko')!='0.00 PLN'; shot('01-overview'); noscroll_x(); done('overview: four tabs, wallet cards, inbox row')
    pg.click('#inbox-row'); w(200); assert pg.is_visible('#view-inbox') and pg.inner_text('#sub-header-title')=='Inbox'; pg.click('#sub-header button >> nth=0'); assert pg.is_visible('#view-overview')
    pg.click('#btn-gear'); w(200); assert pg.is_visible('#btn-pko') and pg.is_visible('#btn-faceid') and not pg.is_visible('#faceid-on'); shot('02-settings')
    pg.click('#btn-pko'); w(200); sheet('pko-modal'); pg.click('#pko-modal button[aria-label="Закрити"]')
    pg.evaluate("localStorage.setItem('ft.passkey','x'); renderSecurity()"); assert not pg.is_visible('#btn-faceid') and pg.is_visible('#faceid-on'); pg.evaluate("localStorage.removeItem('ft.passkey')")
    pg.click('#sub-header button >> nth=0'); assert pg.is_visible('#view-overview'); done('settings behind the gear; Face ID button disappears once enabled')
    pg.click('#view-overview button >> text=PKO Bank'); w(200); assert pg.is_visible('#btn-pko-account') and pg.is_visible('#btn-edit-balance'); shot('03-pko'); pg.click('#btn-edit-balance'); sheet('balance-modal'); pg.click('#balance-modal button >> nth=0'); pg.click('#sub-header button >> nth=0')
    pg.click('#btn-wallets'); pg.click('#view-overview button[data-act="account"][data-arg="Скарбничка"]'); w(200); assert not pg.is_visible('#btn-pko-account'); pg.click('#sub-header button >> nth=0'); done('wallet card opens its operations')
    # ---- Стат і вибір періоду ----
    label=lambda bar='stats': pg.inner_text(f'[data-bar={bar}] [data-period-label]')
    pg.click('#nav-analytics'); w(500); first=label(); shot('04-stats')
    pg.click('[data-bar=stats] [data-open-period]'); w(200); sheet('period-modal'); body=pg.inner_text('#period-modal')
    assert 'Сьогодні' not in body and 'Вибрати місяць' in body and 'Вибрати тиждень' in body; shot('05-period')
    pg.click('#period-modal [data-view=months]'); w(150); sheet('period-modal'); shot('06-months')
    pg.click('#period-modal [data-month="9"]'); w(300); assert label()==f'Жовтень {today.year}',label(); done('month picker: '+label())
    pg.click('[data-bar=stats] [data-open-period]'); w(150); assert '28 вересня - 4 жовтня' in pg.inner_text('#period-modal') or today.year!=2026
    pg.click('#period-modal [data-set=week]'); w(300); wk=label(); assert 'жовтня' in wk,wk; done('from October "week" gives its first week: '+wk)
    pg.click('[data-bar=stats] [data-open-period]'); pg.click('#period-modal [data-view=weeks]'); w(150); sheet('period-modal'); shot('07-weeks')
    pg.click('#period-modal [data-view=jump]'); w(150); assert pg.locator('#period-modal [data-jump]').count()==1
    pg.click('#period-modal [data-shift="year-"]'); w(150); pg.click('#period-modal [data-month="2"]'); w(150); assert f'Березень {today.year-1}' in pg.inner_text('#period-modal'); pg.click('#period-modal [data-week] >> nth=1'); w(300); assert str(today.year-1) in label(),label(); done('week of last year: '+label())
    pg.click('[data-bar=stats] [data-step="-1"]'); w(200); pg.click('[data-bar=stats] [data-open-period]'); pg.click('#period-modal [data-input=day]'); w(150); sheet('period-modal'); shot('08-day'); pg.fill('#date-single',(today-datetime.timedelta(days=4)).isoformat()); pg.click('#period-modal [data-apply=day]'); w(300); assert str(today.year) in label(); done('single day: '+label())
    pg.click('[data-bar=stats] [data-open-period]'); pg.click('#period-modal [data-input=custom]'); pg.fill('#date-start',(today-datetime.timedelta(days=60)).isoformat()); pg.fill('#date-end',today.isoformat()); pg.click('#period-modal [data-apply=custom]'); w(300); assert ' - ' in label(); done('range: '+label())
    pg.click('[data-bar=stats] [data-open-period]'); pg.click('#period-modal [data-set=month]'); w(300)
    pg.click('[data-bar=stats] [data-open-period]'); pg.click('#period-modal [data-view=months]'); pg.click('#period-cancel'); assert pg.is_visible('#period-modal'); pg.click('#period-cancel'); assert not pg.is_visible('#period-modal')
    pg.click('#analytics-categories [data-category] >> nth=0'); w(200); pg.click('#sub-header button >> nth=0'); assert pg.is_visible('#view-analytics'); done('category back returns to stats')
    # ---- Досягнення ----
    pg.click('#nav-achievements'); w(1200); body=pg.inner_text('#quests-body')
    assert pg.locator('#quests-body svg[aria-label="Твій кіт"]').count()==1 and pg.locator('#quests-body [data-acc]').count()==9
    for text in ('Цей тиждень','Цей місяць','Дорога','Відкладання','Інвестиції','Дохід','Особливі'): assert text in body, text
    assert 'перк' not in body.lower() and 'XP дають' not in body and pg.locator('#perk-input').count()==0
    assert pg.is_visible('#btn-add-modal'); shot('09-achievements',1500); noscroll_x()
    assert pg.locator('#quests-body [data-group]').count()==5 and pg.locator('#quests-body [data-ach]').count()==46
    assert pg.is_visible('#btn-news') and pg.is_visible('#news-count'); fresh=pg.inner_text('#news-count'); assert fresh not in ('','0'), fresh
    pg.click('#btn-news'); w(400); assert pg.is_visible('#news-modal') and 'Нові' in pg.inner_text('#news-body'); assert not pg.is_visible('#news-count') and not pg.is_visible('#news-dot'); shot('09c-news',844)
    pg.locator('#news-body [data-award]').first.click(); w(300); assert pg.is_visible('#ach-modal'); pg.click('#btn-close-ach'); pg.click('#btn-close-news'); w(200); assert not pg.is_visible('#news-modal')
    pg.click('#btn-news'); w(300); assert 'Нові' not in pg.inner_text('#news-body'); pg.click('#btn-close-news')
    pg.click('#quests-body [data-group="investing"]'); w(300); assert pg.is_visible('#group-modal') and pg.locator('#group-body [data-ach]').count()==15; shot('09d-group',844)
    pg.click('#group-body [data-ach="nerves"]'); w(300); assert 'Залізні нерви' in pg.inner_text('#ach-body'); pg.click('#btn-close-ach'); pg.click('#btn-close-group'); w(200); assert not pg.is_visible('#group-modal')
    pg.click('#quests-body [data-quest="m-close"]'); w(200); assert 'Підбити місяць' in pg.inner_text('#ach-body'); pg.click('#btn-close-ach')
    pg.evaluate("showToast('перевірка', true)"); pg.click('#toast'); w(300); assert pg.is_visible('#news-modal'); pg.click('#btn-close-news')
    pg.evaluate("openGroup('investing')"); pg.click('#group-body [data-ach="rent"]'); w(300); assert pg.is_visible('#ach-modal') and 'Як за оренду' in pg.inner_text('#ach-body'); shot('09b-achievement',400); pg.click('#btn-close-ach'); w(200); assert not pg.is_visible('#ach-modal'); pg.click('#btn-close-group')
    pg.click('#quests-body [data-quest="light"]'); w(200); assert 'Тиждень-лайт' in pg.inner_text('#ach-body'); pg.click('#btn-close-ach')
    pg.click('#nav-achievements'); pg.click('#quests-body [data-acc="cape"]'); w(200); assert 'Дорога капіталу' in pg.inner_text('#ach-body'); pg.click('#btn-close-ach')
    pg.click('#quests-body [data-ach="road"]'); w(200); assert pg.is_visible('#ach-modal'); pg.click('#btn-close-ach')
    done('achievements tab: drawn cat, road, quests, achievement sheet')
    # ---- Інвестиції ----
    pg.click('#nav-invest'); w(1200); assert pg.is_visible('#invest-nav') and not pg.is_visible('#main-nav')
    assert [e.inner_text() for e in pg.locator('#invest-nav button span.font-medium').all()]==['Капітал','Акції','Крипта','Подушка']
    t=norm(pg.inner_text('#inv-capital-body')); assert 'Крипта' in t and 'Фонди' in t and 'Акції' in t and 'Графік і склад' in t and 'Цей місяць' in t and 'Минулий місяць' in t and 'Треба в місяць' in t and 'Ріст вартості' not in t and 'змінити' in t and 'Перший бос' not in t and 'Капітал зараз' not in t and 'Динаміка' not in t,t; shot('10-capital',1700); noscroll_x()
    # банка: стадія за замовчуванням першого непройденого етапу, контури більших банок, перемикання етапів і легенда
    assert pg.locator('#inv-capital-body svg[role=img][aria-label^="Банка до"]').count()==1 and 'Етап 1 із 3 · до $10' in t,t
    outlines=lambda: pg.locator('#inv-capital-body div[style*="aspect-ratio"] > svg[aria-hidden="true"]').count()
    assert outlines()==2 and pg.locator('#inv-capital-body [data-inv-stage]').count()==3   # три вузли шкали зліва
    pg.click('#inv-capital-body [data-inv-stage="1"] >> nth=0'); w(300); t=norm(pg.inner_text('#inv-capital-body')); assert 'Етап 2 із 3 · до $25' in t and outlines()==1 and '$25 000' in norm(pg.get_attribute('#inv-capital-body svg[role=img][aria-label^="Банка до"]','aria-label')),t; shot('10b-capital-stage2',1700)
    pg.click('#inv-capital-body [data-inv-stage="2"] >> nth=0'); w(300); t=norm(pg.inner_text('#inv-capital-body')); assert 'Головна ціль · $50' in t and outlines()==0 and '$50 000' in norm(pg.get_attribute('#inv-capital-body svg[role=img][aria-label^="Банка до"]','aria-label')),t
    pg.click('#inv-capital-body [data-inv-stage="0"] >> nth=0'); w(300); assert outlines()==2 and 'Етап 1 із 3' in norm(pg.inner_text('#inv-capital-body'))
    assert 'Що означають камінці' not in pg.inner_text('#inv-capital-body'); pg.click('[data-inv-action=legend]'); w(200); assert 'Що означають камінці' in pg.inner_text('#inv-capital-body'); shot('10c-capital-legend',1100); pg.click('[data-inv-action=legend]'); w(200); assert 'Що означають камінці' not in pg.inner_text('#inv-capital-body')
    shot('11-capital-fold'); done('capital screen')
    pg.click('[data-bar=invest]:visible [data-open-period]'); pg.click('#period-modal [data-set=month]'); w(400); shot('12-capital-month',1100); assert 'Фонди' in pg.inner_text('#inv-capital-body') and pg.locator('#inv-capital-body svg[role=img]').count()==1
    pg.click('[data-bar=invest]:visible [data-open-period]'); pg.click('#period-modal [data-set=all]'); w(300)
    # минулий місяць: великий блок показує стан на кінець місяця, а не «зараз»
    pg.click('[data-bar=invest]:visible [data-open-period]'); pg.click('#period-modal [data-set=month]'); w(300)
    pg.click('[data-bar=invest]:visible [data-step="-1"]') if pg.locator('[data-bar=invest]:visible [data-step="-1"]').count() else None; w(300)
    t=pg.inner_text('#inv-capital-body'); assert ('На кінець місяця' in t and 'Зараз' not in t.split('\n')[1:6]) or 'За цей період' in t or 'Тут поки' in t, t[:200]; done('past month shows end-of-month label')
    pg.click('[data-bar=invest]:visible [data-open-period]'); pg.click('#period-modal [data-set=all]'); w(300)
    # + з капіталу: нова монета SOL, нові гроші з Monobank
    pg.click('#btn-add-invest'); sheet('pick-modal'); pg.click('[data-pick=crypto]'); w(200); sheet('op-modal')
    pg.select_option('#op-asset','+'); pg.click('[data-new-coin=SOL]'); pg.fill('#op-quantity','2'); pg.fill('#op-amount','300'); pg.select_option('#op-funding','new'); pg.select_option('#op-account','Monobank'); assert pg.is_visible('#op-pln-row'); pg.fill('#op-pln','1200'); shot('13-op-newcoin',1000)
    pg.click('#btn-save-op'); w(2000); assert not pg.is_visible('#op-modal'),msgs
    inv=[r for r in tx_rows() if str(r[0]).startswith('inv-') and 'SOL' in str(r[7])]; assert len(inv)==1 and float(inv[0][3])==1200 and inv[0][4]=='Monobank',inv; done('new coin with new money from Monobank')
    # Акції: поповнення з гаманця
    pg.click('#nav-inv-stocks'); w(600); shot('14-stocks',1300); noscroll_x()
    pg.click('#btn-add-invest'); w(200); pg.click('[data-kind=deposit]'); assert pg.input_value('#op-currency')=='PLN'; pg.fill('#op-amount','1000'); pg.select_option('#op-account','PKO'); assert not pg.is_visible('#op-pln-row'); shot('15-op-deposit'); sheet('op-modal'); pg.click('#btn-save-op'); w(2000); assert not pg.is_visible('#op-modal'),msgs; done('stock top-up from PKO')
    # прив'язка банківського запису
    pg.click('#btn-add-invest'); pg.click('[data-kind=deposit]'); pg.select_option('#op-account','PKO'); val=pg.eval_on_selector('#op-link',"s=>[...s.options].find(o=>o.text.includes('Obligacje')).value"); pg.select_option('#op-link',val); assert pg.input_value('#op-amount')=='800' and not pg.is_visible('#op-date-row'); pg.click('#op-modal button[aria-label="Закрити"]'); done('linked bank row fills the amount')
    # Крипта
    pg.click('#nav-inv-crypto'); w(600); t=pg.inner_text('#inv-crypto-body'); assert 'Графік і підсумки' in t and 'Історія' in t and 'SOL' in t and 'Вже маю' not in t and 'Вклав раніше' not in t and 'Вкладено' not in t,t; nop=pg.locator('#view-inv-crypto [data-op]').count(); nas=pg.locator('#view-inv-crypto [data-asset]').count(); assert nop==0 and nas>=2,(nop,nas,t); assert pg.locator('#inv-donut-crypto').count()==1; shot('16-crypto',1500); noscroll_x(); done('crypto screen: donut, coin cards, no operations list')
    pg.click('#btn-add-invest'); w(200); assert pg.locator('[data-kind=start]').count()==0 and pg.locator('[data-kind=buy]').count()==1; pg.click('#op-modal [data-act=close]'); w(200); done('no "already have" kind in the new record sheet')
    pg.click('#view-inv-crypto [data-inv-action=history]'); w(700); assert pg.is_visible('#view-invstats') and 'Історія' in pg.inner_text('#sub-header-title'); hs=pg.inner_text('#inv-stats-body'); assert pg.locator('#inv-stats-body [data-op]').count()>=1,hs; shot('18-history',1500); noscroll_x(); pg.click('#sub-header button >> nth=0'); assert pg.is_visible('#view-inv-crypto'); done('history screen lists operations and goes back')
    pg.click('#view-inv-crypto [data-inv-action=stats]'); w(700); assert pg.is_visible('#view-invstats') and 'Крипта' in pg.inner_text('#sub-header-title'); st=pg.inner_text('#inv-stats-body'); assert 'BTC' in st and 'Вкладено' in st and pg.locator('#inv-stats-body [data-op]').count()==0,st; shot('19-stats',1500); noscroll_x()
    pg.click('#sub-header button >> nth=0'); assert pg.is_visible('#view-inv-crypto')
    pg.click('#inv-crypto-body [data-inv-action=cash]'); w(200); assert not pg.is_visible('#value-currency'); pg.fill('#value-input','55'); pg.click('#btn-save-value'); w(2000); assert '$55' in pg.inner_text('#inv-crypto-body'); done('free cash set from the section screen')
    pg.click('#view-inv-crypto [data-inv-action=stats]'); w(500)
    pg.click('#inv-stats-body [data-coin] >> text=BTC'); w(400); assert 'Заплачено' in pg.inner_text('#inv-stats-body'); shot('20-stats-btc',1500)
    pg.click('[data-bar=invest]:visible [data-open-period]'); sheet('period-modal'); pg.click('#period-modal [data-set=month]'); w(300); pg.click('[data-bar=invest]:visible [data-open-period]'); pg.click('#period-modal [data-set=all]'); w(300)
    pg.click('#sub-header button >> nth=0'); w(300); pg.click(f'#inv-crypto-body [data-asset="{btc}"]'); w(300); assert pg.inner_text('#sub-header-title')=='BTC'; shot('21-asset',1100)
    pg.click('#btn-add-op'); w(200); assert not pg.is_visible('#op-asset-row'); pg.click('[data-kind=sell]'); pg.fill('#op-quantity','0.002'); pg.fill('#op-amount','230'); pg.click('#btn-save-op'); w(2000); assert 'Продаж' in pg.inner_text('#asset-history'),msgs
    before=pg.locator('#asset-history [data-op]').count(); pg.click('#asset-history [data-op] >> nth=0'); w(2000); assert pg.locator('#asset-history [data-op]').count()==before-1,msgs; done('sell and delete from the coin screen')
    pg.click('#btn-edit-asset'); sheet('asset-modal'); pg.click('#asset-modal button[aria-label="Закрити"]'); pg.click('#sub-header button >> nth=0'); assert pg.is_visible('#view-inv-crypto'); done('coin opened from the section returns to the section')
    # Подушка
    pg.click('#nav-inv-cushion'); w(600); assert not pg.is_visible('#btn-add-invest'); t=pg.inner_text('#inv-cushion-body')
    for s in ('Готівка USD','Готівка EUR','На карті','Під облігації','23'): assert s in t,s
    shot('22-cushion',1100); noscroll_x()
    pg.fill('[data-cushion-slot=eur]','400'); pg.press('[data-cushion-slot=eur]','Enter'); w(2200); assert pg.input_value('[data-cushion-slot=eur]')=='400' and '≈ 1' in pg.inner_text('#inv-cushion-body'); done('cushion amount saves itself')
    pg.fill('[data-cushion-slot=bonds]','5000'); pg.click('[data-cushion-slot=card]'); w(2200); pg.evaluate("document.activeElement.blur()"); w(900); assert pg.input_value('[data-cushion-slot=bonds]')=='5000'; done('moving to the next field keeps working')
    pg.evaluate("() => { window.realApi=api; api=async()=>{throw new Error('boom')} }")
    pg.fill('[data-cushion-slot=eur]','450'); pg.press('[data-cushion-slot=eur]','Enter'); w(600); assert pg.input_value('[data-cushion-slot=eur]')=='400'; pg.evaluate("() => { api=window.realApi }")
    pg.fill('[data-cushion-slot=eur]',''); pg.press('[data-cushion-slot=eur]','Enter'); w(300); assert pg.input_value('[data-cushion-slot=eur]')=='400'; done('failed or empty cushion input shows the saved amount')
    pg.click('[data-inv-action=cushion-goal]'); pg.fill('#value-input','25000'); pg.click('#btn-save-value'); w(2000); assert '25' in pg.inner_text('#inv-cushion-body'),msgs
    pg.click('[data-inv-action=cushion-link]'); w(200); sheet('value-modal'); val=pg.eval_on_selector('#value-tx',"s=>[...s.options].find(o=>o.text.includes('Obligacje')).value"); pg.select_option('#value-tx',val); shot('23-link'); pg.click('#btn-save-value'); w(2000)
    r=[r for r in tx_rows() if r[7]=='Obligacje przelew'][0]; assert r[2]=='Transfer' and r[5]=='Інвестиції',r; shot('24-cushion-after',1200); done('bank expense turned into saving')
    # цілі та повернення
    pg.click('#nav-inv-capital'); w(500); pg.click('[data-inv-action=goals]'); sheet('capset-modal'); pg.fill('.goal-usd >> nth=0','60000'); pg.fill('.goal-monthly >> nth=0','900'); pg.fill('.goal-date >> nth=0','2028-12-01'); pg.click('#btn-save-capset'); w(2000); gt=norm(pg.inner_text('#inv-capital-body')); assert '$60' in gt and 'Цей місяць' in gt and '$12k' in gt and '$30k' in gt,msgs
    # історія по днях: екран капіталу її не тягне, графік і період — тягнуть один раз
    assert 0<seen.count('capitalHistory')<seen.count('capital'),seen
    pg.click('#inv-capital-body [data-inv-action=chart]'); w(700); assert seen.count('capitalHistory')<seen.count('capital'),seen; assert pg.is_visible('#view-invstats') and 'Динаміка' in pg.inner_text('#inv-stats-body'); shot('26-capital-chart',1600); noscroll_x(); pg.click('#sub-header button >> nth=0'); w(300); assert pg.is_visible('#view-inv-capital'); done('goal with monthly plan; chart screen from the capital tab')
    shot('25-capital-after',1800)
    pg.click('#nav-inv-crypto'); pg.click('#btn-to-expenses'); assert pg.is_visible('#view-overview') and pg.is_visible('#main-nav'); pg.click('#nav-invest'); assert pg.is_visible('#view-inv-crypto'); done('leaving and returning keeps the section')
    pg.click('#btn-invest-sync'); w(1500)
    print('dialogs:',msgs)
    print('page errors:',errs)
    b.close()
