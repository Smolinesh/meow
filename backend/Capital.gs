/**
 * Meow — інвестиції та фінансова подушка: активи, операції, курси, значення по днях і нагороди.
 *
 * Дані лежать в окремих аркушах тієї самої таблиці й не змішуються з витратами.
 * Гроші з гаманців потрапляють сюди переказом на «Інвестиції» (рядок з ID «inv-…» або прив'язаний банківський).
 *
 * Два розділи: крипта й акції. У кожного є вільні гроші (на біржі чи в брокера) і сума вкладеного:
 * поповнення мінус виведення. Подушка рахується окремо і в капітал не входить.
 *
 * Курси валют: Національний банк Польщі (без ключа).
 * Ціни крипти: Coinbase (без ключа). Ціни акцій і ETF: GOOGLEFINANCE в аркуші Prices; інакше ціна вручну.
 */

const ASSETS = { name: 'Assets', header: ['ID', 'Name', 'Class', 'Currency', 'Symbol', 'ManualPrice', 'PriceDate', 'Note', 'Archived'] };
const ASSET_OPS = { name: 'AssetOps', header: ['ID', 'Date', 'AssetID', 'Kind', 'Quantity', 'Amount', 'Account', 'AmountPLN', 'Note', 'TxID', 'Before', 'Currency', 'AmountUSD', 'FlowUSD', 'Recorded', 'Parent'] };
const DAILY = { name: 'Daily', header: ['Date', 'Updated', 'CryptoUSD', 'StocksUSD', 'CushionPLN', 'USDPLN', 'Values'] };
const AWARDS = { name: 'Achievements', header: ['ID', 'Unlocked', 'Title', 'XP'] };
const SETTINGS = { name: 'CapitalSettings', header: ['Key', 'Value'] };
const PRICES = { name: 'Prices', header: ['Symbol', 'Price', 'LastGood', 'LastGoodDate', 'Currency'] };

// unit: «кількість» це самі гроші, ціна завжди 1. section: розділ інвестицій; без нього це подушка.
const ASSET_CLASSES = {
  cash: { group: 'cushion', unit: true },
  account: { group: 'cushion', unit: true },
  bond: { group: 'cushion', unit: false },
  etf: { group: 'portfolio', unit: false, section: 'stocks' },
  stock: { group: 'portfolio', unit: false, section: 'stocks' },
  crypto: { group: 'portfolio', unit: false, section: 'crypto' },
  other: { group: 'portfolio', unit: false, section: 'stocks' }
};
// Операції самого розділу записуються на ці «активи».
const SECTION_IDS = { '@crypto': 'crypto', '@stocks': 'stocks' };
// deposit/withdraw — гроші на біржу чи з неї; baseline — вкладено до початку обліку; cash — вільні гроші зараз.
const SECTION_KINDS = ['deposit', 'withdraw', 'baseline', 'cash'];
const FOREIGN_CURRENCIES = ['USD', 'EUR', 'UAH', 'GBP', 'CHF'];
const CAPITAL_CURRENCIES = ['PLN'].concat(FOREIGN_CURRENCIES);
// start — те, що вже було до обліку: впливає на залишок, але не вважається новим внеском.
const OP_KINDS = ['start', 'buy', 'sell', 'income', 'set'];
const CUSHION_SLOTS = {
  usd: { id: 'a-cushion-usd', name: 'Готівка USD', cls: 'cash', currency: 'USD' },
  eur: { id: 'a-cushion-eur', name: 'Готівка EUR', cls: 'cash', currency: 'EUR' },
  card: { id: 'a-cushion-card', name: 'На карті', cls: 'account', currency: 'PLN' },
  bonds: { id: 'a-cushion-bonds', name: 'Під облігації', cls: 'account', currency: 'PLN' }
};
const NBP_URL = 'https://api.nbp.pl/api/exchangerates/tables/a/';
const COINBASE_URL = 'https://api.coinbase.com/v2/prices/';
const CRYPTO_SYMBOL = /^CURRENCY:([A-Z0-9]{2,10})(USD|EUR|PLN|GBP|UAH|CHF)$/;
// Лише літери, цифри та один роздільник: символ потрапляє у формулу таблиці.
const SYMBOL_PATTERN = /^[A-Z0-9]{1,12}([.:\-][A-Z0-9]{1,12})?$/;

const DEFAULT_SETTINGS = {
  levelStep: 2500,
  targetEtf: 85,
  goals: [{ title: 'Перший бос', usd: 50000, deadline: '', monthly: 0 }, { title: 'Фінальний бос', usd: 200000, deadline: '', monthly: 0 }],
  ledger: ['PKO', 'Monobank', 'Готівка', 'Скарбничка'],
  sim: { salary: 5000, expenses: 0, rate: 5 },
  cushionGoal: 23000
};

// ---------- Читання ----------

// lazy: історію по днях не віддаємо, її окремо просить capitalHistory (екрани, яким вона потрібна).
function capitalRead_(payload) { return ok_(capitalState_(!!(payload && payload.lazy))); }

function capitalHistory_() { return ok_({ daily: readDaily_() }); }

// Усе про інвестиції та подушку. Заодно оновлює сьогоднішнє значення в аркуші Daily.
function capitalState_(lazy) {
  const settings = capitalSettings_();
  const assets = readAssets_();
  const ops = readOps_();
  const fx = fxRates_();
  const prices = readPrices_();
  cryptoQuotes_(assets, prices);
  const balances = readAll_().balances;
  const usdRate = fx.rates.USD || 0;

  const positions = assets.map(function (asset) {
    return valuate_(asset, ops.filter(function (op) { return op.assetId === asset.id; }), prices, fx);
  });
  const missing = positions.filter(function (p) { return !p.archived && p.qty && p.valuePLN === null; }).map(function (p) { return p.name; });

  const sections = {};
  ['crypto', 'stocks'].forEach(function (name) {
    const own = sectionOps_(ops, assets, name);
    const stats = sectionStats_(own);
    const held = positions.filter(function (p) { return p.section === name && !p.archived; });
    stats.assetsUSD = money_(held.reduce(function (sum, p) { return sum + (p.valueUSD || 0); }, 0));
    stats.valueUSD = money_(stats.assetsUSD + stats.cashUSD);
    stats.used = own.length > 0;
    sections[name] = stats;
  });

  const cushion = cushionState_(positions);
  cushion.goalPLN = settings.cushionGoal;

  const totals = {
    cryptoUSD: sections.crypto.valueUSD,
    stocksUSD: sections.stocks.valueUSD,
    netUSD: money_(sections.crypto.valueUSD + sections.stocks.valueUSD),
    investedUSD: money_(sections.crypto.investedUSD + sections.stocks.investedUSD),
    ledgerPLN: 0, cushionPLN: cushion.totalPLN, missing: missing
  };
  settings.ledger.forEach(function (name) { totals.ledgerPLN += balances[name] || 0; });
  totals.ledgerPLN = money_(totals.ledgerPLN);
  totals.netPLN = usdRate ? money_(totals.netUSD * usdRate) : 0;
  totals.portfolioPLN = totals.netPLN;
  if (!usdRate) totals.netUSD = null;

  const anything = sections.crypto.used || sections.stocks.used || cushion.totalPLN > 0;
  if (anything && usdRate && !missing.length) saveDaily_(positions, sections, cushion.totalPLN, usdRate);

  return {
    version: 2, fx: fx, settings: settings, assets: positions, ops: ops, sections: sections, cushion: cushion,
    totals: totals, daily: lazy ? [] : readDaily_(), dailyLazy: !!lazy, ledger: balances, snapshots: [], awards: readAwards_()
  };
}

/** Запускається щоденним тригером, щоб значення по днях записувались, навіть коли застосунок не відкривали. */
function dailySnapshot() {
  fxRates_();
  warmQuotes_();
  withLock_(function () { capitalState_(true); });
}

/** Один раз запусти вручну в редакторі Apps Script: ставить щоденний знімок капіталу на вечір (23:00–24:00 за часом скрипта).
 *  Повторний запуск не створює дублів. */
function installDailyTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (trigger) {
    if (trigger.getHandlerFunction() === 'dailySnapshot') ScriptApp.deleteTrigger(trigger);
  });
  ScriptApp.newTrigger('dailySnapshot').timeBased().everyDays(1).atHour(23).create();
}

function tableRows_(table) {
  const sheet = spreadsheet_().getSheetByName(table.name);
  return sheet ? sheet.getDataRange().getValues().slice(1) : [];
}

// Додає нові колонки до аркуша, створеного попередньою версією.
function tableSheet_(table) {
  const sheet = sheetWithHeader_(table.name, table.header);
  if (sheet.getDataRange().getValues()[0].length < table.header.length) {
    sheet.getRange(1, 1, 1, table.header.length).setValues([table.header]);
  }
  return sheet;
}

function isoDate_(value) {
  const date = sheetDate_(value);
  if (isNaN(date.getTime())) return '';
  const pad = function (n) { return ('0' + n).slice(-2); };
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}

// День, записаний текстом «2026-12-05»; таблиця могла сама перетворити його на дату.
function dayText_(value) {
  if (value instanceof Date) return isoDate_(value);
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) ? String(value) : '';
}

function today_() { return isoDate_(new Date()); }

function money_(value) { return Math.round(value * 100) / 100; }

function readAssets_() {
  return tableRows_(ASSETS).filter(function (r) { return r[0] && ASSET_CLASSES[r[2]]; }).map(function (r) {
    const manual = toNumber_(r[5]);
    return {
      id: String(r[0]), name: String(r[1]), cls: r[2], currency: r[3], symbol: String(r[4] || ''),
      manualPrice: isFinite(manual) ? manual : null, priceDate: r[6] ? isoDate_(r[6]) : '',
      note: String(r[7] || ''), archived: r[8] === 'yes'
    };
  });
}

function readOps_() {
  return tableRows_(ASSET_OPS).filter(function (r) { return r[0]; }).map(function (r) {
    const date = isoDate_(r[1]);
    return {
      id: String(r[0]), date: date, assetId: String(r[2]), kind: r[3],
      quantity: toNumber_(r[4]) || 0, amount: toNumber_(r[5]) || 0,
      account: String(r[6] || ''), amountPLN: toNumber_(r[7]) || 0, note: String(r[8] || ''), txId: String(r[9] || ''),
      currency: String(r[11] || ''), amountUSD: toNumber_(r[12]) || 0, flowUSD: toNumber_(r[13]) || 0,
      recorded: dayText_(r[14]) || date, parent: String(r[15] || '')
    };
  });
}

// Кількість і собівартість за середньою ціною. valid = false, якщо десь продано більше, ніж було.
function position_(ops) {
  const p = { qty: 0, cost: 0, costUSD: 0, realized: 0, income: 0, valid: true };
  byDate_(ops).forEach(function (op) {
    const usd = op.amountUSD || 0;
    if (op.kind === 'buy' || op.kind === 'start') { p.qty += op.quantity; p.cost += op.amount; p.costUSD += usd; }
    else if (op.kind === 'sell') {
      if (op.quantity > p.qty + 1e-8) p.valid = false;
      const sold = Math.min(op.quantity, p.qty);
      const average = p.qty > 0 ? p.cost / p.qty : 0;
      const averageUSD = p.qty > 0 ? p.costUSD / p.qty : 0;
      p.cost -= average * sold;
      p.costUSD -= averageUSD * sold;
      p.qty -= sold;
      p.realized += op.amount - average * sold;
    } else if (op.kind === 'income') p.income += op.amount;
    else if (op.kind === 'set') { p.qty = op.quantity; p.cost = op.quantity; p.costUSD = usd; }
  });
  if (p.qty < 1e-8) { p.qty = 0; p.cost = 0; p.costUSD = 0; }
  return p;
}

// За датою, а в межах дня — у порядку запису.
function byDate_(ops) {
  return ops.map(function (op, i) { return [op, i]; })
    .sort(function (a, b) { return a[0].date < b[0].date ? -1 : a[0].date > b[0].date ? 1 : a[1] - b[1]; })
    .map(function (pair) { return pair[0]; });
}

function sectionName_(assetId, assets) {
  if (SECTION_IDS[assetId]) return SECTION_IDS[assetId];
  const asset = assets.filter(function (a) { return a.id === assetId; })[0];
  return (asset && ASSET_CLASSES[asset.cls].section) || '';
}

function sectionOps_(ops, assets, section) {
  return ops.filter(function (op) { return sectionName_(op.assetId, assets) === section; });
}

// Вільні гроші на біржі чи в брокера, у доларах. shortfall — наскільки вони десь ішли в мінус.
function cash_(ops) {
  let balance = 0;
  let shortfall = 0;
  byDate_(ops).forEach(function (op) {
    const usd = op.amountUSD || 0;
    if (op.kind === 'cash') balance = usd;
    else if (op.kind === 'deposit' || op.kind === 'sell') balance += usd;
    else if (op.kind === 'withdraw' || op.kind === 'buy') balance -= usd;
    else if (op.kind === 'income' && !op.account) balance += usd;
    shortfall = Math.max(shortfall, -balance);
  });
  return { balance: money_(balance), shortfall: money_(shortfall) };
}

// Вкладено = (вказана сума «до обліку» або вартість того, що вже було) + поповнення − виведення.
function sectionStats_(ops) {
  const sum = function (filter) { return ops.filter(filter).reduce(function (total, op) { return total + (op.amountUSD || 0); }, 0); };
  const baseline = ops.filter(function (o) { return o.kind === 'baseline'; }).pop() || null;
  const base = baseline ? baseline.amountUSD : sum(function (o) { return o.kind === 'start'; });
  const deposited = sum(function (o) { return o.kind === 'deposit'; });
  const withdrawn = sum(function (o) { return o.kind === 'withdraw' || (o.kind === 'income' && o.account); });
  return {
    cashUSD: cash_(ops).balance, baselineUSD: baseline ? baseline.amountUSD : null, baseUSD: money_(base),
    depositedUSD: money_(deposited), withdrawnUSD: money_(withdrawn), investedUSD: money_(base + deposited - withdrawn)
  };
}

function valuate_(asset, ops, prices, fx) {
  const kind = ASSET_CLASSES[asset.cls];
  const p = position_(ops);
  const average = p.qty > 0 ? p.cost / p.qty : 0;
  let price = 1;
  let source = 'unit';
  let mismatch = '';
  if (!kind.unit) {
    const found = findPrice_(asset, prices);
    mismatch = found.mismatch;
    price = found.price > 0 ? found.price : average;
    source = found.price > 0 ? found.source : 'cost';
  }
  const value = p.qty * price;
  const rate = fx.rates[asset.currency];
  const valuePLN = !p.qty ? 0 : rate ? money_(value * rate) : null;
  const valueUSD = !p.qty ? 0 : toUSD_(value, asset.currency, fx.rates);
  const pnl = kind.unit ? 0 : value - p.cost;
  return {
    id: asset.id, name: asset.name, cls: asset.cls, group: kind.group, section: kind.section || '', unit: kind.unit, currency: asset.currency,
    symbol: asset.symbol, quoteMismatch: mismatch, manualPrice: asset.manualPrice, priceDate: asset.priceDate, note: asset.note, archived: asset.archived,
    qty: Math.round(p.qty * 1e8) / 1e8, cost: money_(p.cost), costUSD: money_(p.costUSD), average: average, price: price, priceSource: source,
    value: money_(value), valuePLN: valuePLN, valueUSD: valueUSD,
    pnl: money_(pnl), pnlPct: p.cost > 0 && !kind.unit ? pnl / p.cost : null,
    realized: money_(p.realized), income: money_(p.income)
  };
}

// Подушка: чотири постійні рядки та інші ліквідні активи, якщо в них щось є.
function cushionState_(positions) {
  const live = positions.filter(function (p) { return p.group === 'cushion' && !p.archived; });
  const fixed = Object.keys(CUSHION_SLOTS).map(function (key) { return CUSHION_SLOTS[key].id; });
  const used = {};
  const items = Object.keys(CUSHION_SLOTS).map(function (key) {
    const slot = CUSHION_SLOTS[key];
    const found = slotAsset_(live, key, fixed);
    if (found) used[found.id] = true;
    return {
      slot: key, assetId: found ? found.id : '', name: slot.name, currency: slot.currency,
      qty: found ? found.qty : 0, valuePLN: found ? found.valuePLN : 0
    };
  });
  live.filter(function (p) { return !used[p.id] && p.qty > 0; }).forEach(function (p) {
    items.push({ slot: '', assetId: p.id, name: p.name, currency: p.currency, qty: p.unit ? p.qty : p.value, valuePLN: p.valuePLN, unit: p.unit });
  });
  const total = items.reduce(function (sum, item) { return sum + (item.valuePLN || 0); }, 0);
  return { items: items, totalPLN: money_(total) };
}

// Доларову чи єврову готівку, яку ти додав раніше сам, показуємо в постійному рядку.
function slotAsset_(assets, key, fixed) {
  const slot = CUSHION_SLOTS[key];
  const own = assets.filter(function (a) { return a.id === slot.id; })[0];
  if (own) return own;
  if (slot.cls !== 'cash') return null;
  return assets.filter(function (a) { return a.cls === 'cash' && a.currency === slot.currency && fixed.indexOf(a.id) === -1; })[0] || null;
}

// ---------- Курси та ціни ----------

// Біржова ціна має бути у валюті активу. Лондонські пенси переводимо у фунти,
// а іншу валюту не беремо зовсім: краще ручна ціна, ніж неправильна сума.
function convertQuote_(quote, currency) {
  const own = quote.currency || '';
  if (!own || own === currency) return quote;
  if (currency === 'GBP' && (own === 'GBp' || own === 'GBX')) {
    return { live: quote.live / 100, last: quote.last / 100, lastDate: quote.lastDate };
  }
  return { mismatch: own };
}

function toUSD_(amount, currency, rates) {
  if (currency === 'USD') return money_(amount);
  return rates[currency] && rates.USD ? money_(amount * rates[currency] / rates.USD) : null;
}

function ratesFrom_(table) {
  const rates = { PLN: 1 };
  table.rates.forEach(function (r) { if (FOREIGN_CURRENCIES.indexOf(r.code) !== -1 && r.mid > 0) rates[r.code] = r.mid; });
  return rates;
}

// Курси на день операції (останні опубліковані не пізніше нього). Якщо банк не відповів, беремо поточні.
function ratesOn_(day) {
  if (day >= today_()) return fxRates_().rates;
  const cache = CacheService.getScriptCache();
  const cached = cache.get('fx:' + day);
  if (cached) return JSON.parse(cached);
  const from = new Date(day + 'T12:00:00');
  from.setDate(from.getDate() - 10);
  try {
    const response = UrlFetchApp.fetch(NBP_URL + isoDate_(from) + '/' + day + '/?format=json', { muteHttpExceptions: true });
    if (response.getResponseCode() === 200) {
      const tables = JSON.parse(response.getContentText());
      const rates = ratesFrom_(tables[tables.length - 1]);
      cache.put('fx:' + day, JSON.stringify(rates), 21600);
      return rates;
    }
  } catch (error) {
    console.error(error);
  }
  return fxRates_().rates;
}

function usdOn_(amount, currency, day) {
  if (!amount) return 0;
  const usd = toUSD_(amount, currency, currency === 'USD' ? {} : ratesOn_(day));
  if (usd === null) throw new Error('invalid_rate');
  return usd;
}

// Ціна однієї штуки у валюті активу: біржова, інакше новіша з ручної та останньої відомої.
function findPrice_(asset, prices) {
  const quote = convertQuote_(prices[asset.symbol] || {}, asset.currency);
  const manual = asset.manualPrice > 0 ? { price: asset.manualPrice, date: asset.priceDate, source: 'manual' } : null;
  const last = quote.last > 0 ? { price: quote.last, date: quote.lastDate, source: 'last' } : null;
  let found = null;
  if (quote.live > 0) found = { price: quote.live, source: 'live' };
  else if (manual && last) found = manual.date >= last.date ? manual : last;
  else found = manual || last;
  return { price: found ? found.price : 0, source: found ? found.source : '', mismatch: quote.mismatch || '' };
}

// Крипту Google Finance знає не всю, тому спершу питаємо Coinbase.
function cryptoQuotes_(assets, prices) {
  const cache = CacheService.getScriptCache();
  const props = PropertiesService.getScriptProperties();
  const done = {};
  assets.forEach(function (asset) {
    const match = asset.cls === 'crypto' && !asset.archived && String(asset.symbol).match(CRYPTO_SYMBOL);
    if (!match || done[asset.symbol]) return;
    done[asset.symbol] = true;
    let price = Number(cache.get('px:' + asset.symbol)) || 0;
    if (!price) {
      try {
        const response = UrlFetchApp.fetch(COINBASE_URL + match[1] + '-' + match[2] + '/spot', { muteHttpExceptions: true });
        if (response.getResponseCode() === 200) price = Number(JSON.parse(response.getContentText()).data.amount) || 0;
      } catch (error) {
        console.error(error);
      }
      if (price > 0) {
        cache.put('px:' + asset.symbol, String(price), 300);
        props.setProperty('PX:' + asset.symbol, JSON.stringify({ price: price, date: today_() }));
      }
    }
    if (price > 0) prices[asset.symbol] = { live: price, last: price, lastDate: today_(), currency: match[2] };
    else {
      const saved = props.getProperty('PX:' + asset.symbol);
      const own = prices[asset.symbol];
      if (saved && !(own && (own.live || own.last))) {
        const last = JSON.parse(saved);
        prices[asset.symbol] = { live: 0, last: last.price, lastDate: last.date, currency: match[2] };
      }
    }
  });
}

// Запити в мережу робимо до блокування, щоб не затримувати вебхук Monobank.
function warmQuotes_() { cryptoQuotes_(readAssets_(), {}); }

function fxRates_() {
  const cache = CacheService.getScriptCache();
  const cached = cache.get('fx');
  if (cached) return JSON.parse(cached);
  const props = PropertiesService.getScriptProperties();
  try {
    const response = UrlFetchApp.fetch(NBP_URL + '?format=json', { muteHttpExceptions: true });
    if (response.getResponseCode() === 200) {
      const table = JSON.parse(response.getContentText())[0];
      const result = { rates: ratesFrom_(table), date: table.effectiveDate };
      cache.put('fx', JSON.stringify(result), 21600);
      props.setProperty('FX_LAST', JSON.stringify(result));
      return result;
    }
  } catch (error) {
    console.error(error);
  }
  const last = props.getProperty('FX_LAST');
  return last ? JSON.parse(last) : { rates: { PLN: 1 }, date: '' };
}

// Запам'ятовуємо останню вдалу ціну: GOOGLEFINANCE часом віддає помилку.
function readPrices_() {
  const sheet = spreadsheet_().getSheetByName(PRICES.name);
  const result = {};
  if (!sheet) return result;
  const today = isoDate_(new Date());
  sheet.getDataRange().getValues().forEach(function (row, index) {
    if (!index || !row[0]) return;
    const live = typeof row[1] === 'number' && row[1] > 0 ? row[1] : 0;
    let last = toNumber_(row[2]) || 0;
    let lastDate = row[3] ? isoDate_(row[3]) : '';
    if (live && (live !== last || lastDate !== today)) {
      last = live;
      lastDate = today;
      sheet.getRange(index + 1, 3, 1, 2).setValues([[live, new Date()]]);
    }
    // #N/A та «Loading...» — це не валюта.
    const currency = /^[A-Za-z]{3}$/.test(row[4] || '') ? String(row[4]) : '';
    result[String(row[0])] = { live: live, last: last, lastDate: lastDate, currency: currency };
  });
  return result;
}

function ensurePrice_(symbol) {
  const sheet = sheetWithHeader_(PRICES.name, PRICES.header);
  if (sheet.getDataRange().getValues().some(function (row) { return row[0] === symbol; })) return;
  sheet.appendRow([symbol, '', '', '', '']);
  sheet.getRange(sheet.getLastRow(), 2).setFormula('=GOOGLEFINANCE("' + symbol + '")');
  sheet.getRange(sheet.getLastRow(), 5).setFormula('=GOOGLEFINANCE("' + symbol + '","currency")');
}

// ---------- Значення по днях ----------

// Один рядок на день: щоразу переписуємо сьогоднішній, тож лишається останнє значення дня.
function saveDaily_(positions, sections, cushionPLN, usdRate) {
  const values = { '@crypto': sections.crypto.cashUSD, '@stocks': sections.stocks.cashUSD };
  positions.forEach(function (p) {
    if (p.section && !p.archived && p.qty) values[p.id] = [p.valueUSD, p.qty];
  });
  const day = today_();
  const row = [textCell_(day), new Date(), sections.crypto.valueUSD, sections.stocks.valueUSD, cushionPLN, usdRate, textCell_(JSON.stringify(values))];
  const sheet = tableSheet_(DAILY);
  // Рядки йдуть за датами, тож сьогоднішній, якщо він є, останній: весь аркуш читати не треба.
  const last = sheet.getLastRow();
  if (last > 1 && dayText_(sheet.getRange(last, 1).getValue()) === day) {
    sheet.getRange(last, 1, 1, row.length).setValues([row]);
    return;
  }
  sheet.appendRow(row);
}

function readDaily_() {
  return tableRows_(DAILY).map(function (r) {
    let values = {};
    try { values = JSON.parse(String(r[6] || '{}')); } catch (error) { console.error(error); }
    return { date: dayText_(r[0]), cryptoUSD: toNumber_(r[2]) || 0, stocksUSD: toNumber_(r[3]) || 0, values: values };
  }).filter(function (d) { return d.date; })
    .sort(function (a, b) { return a.date < b.date ? -1 : 1; })
    .slice(-1100);
}

// Прибрану операцію виймаємо і з уже записаних днів, щоб вона не виглядала як прибуток чи збиток.
function forgetInDaily_(removed, assets) {
  const sheet = spreadsheet_().getSheetByName(DAILY.name);
  if (!sheet) return;
  sheet.getDataRange().getValues().forEach(function (row, index) {
    const day = index ? dayText_(row[0]) : '';
    if (!day) return;
    let values;
    try { values = JSON.parse(String(row[6])); } catch (error) { return console.error(error); }
    const change = { crypto: 0, stocks: 0 };
    removed.forEach(function (op) {
      const section = sectionName_(op.assetId, assets);
      if (!section || day < op.recorded) return;
      const cashKey = '@' + section;
      const addCash = function (usd) { values[cashKey] = money_((values[cashKey] || 0) + usd); change[section] += usd; };
      if (op.kind === 'deposit') addCash(-op.amountUSD);
      else if (op.kind === 'withdraw') addCash(op.amountUSD);
      else if (op.kind === 'cash') addCash(-op.flowUSD);
      else if (op.kind === 'income') { if (!op.account) addCash(-op.amountUSD); }
      else if (op.kind === 'buy' || op.kind === 'sell' || op.kind === 'start') {
        // Якщо позиції в тому дні вже не було, ціну взяти нема звідки: день лишається як є.
        const held = values[op.assetId];
        if (!held || !(held[1] > 0)) return;
        const sign = op.kind === 'sell' ? -1 : 1;
        const price = held[0] / held[1];
        const quantity = sign * op.quantity;
        const left = held[1] - quantity;
        change[section] -= price * Math.min(quantity, held[1]);
        if (left > 1e-8) values[op.assetId] = [money_(price * left), left];
        else delete values[op.assetId];
        if (op.kind !== 'start') addCash(sign * op.amountUSD);
      }
    });
    if (!change.crypto && !change.stocks) return;
    sheet.getRange(index + 1, 3, 1, 2).setValues([[money_((toNumber_(row[2]) || 0) + change.crypto), money_((toNumber_(row[3]) || 0) + change.stocks)]]);
    sheet.getRange(index + 1, 7, 1, 1).setValues([[textCell_(JSON.stringify(values))]]);
  });
}

// ---------- Активи та операції ----------

function findRow_(table, id) {
  const sheet = spreadsheet_().getSheetByName(table.name);
  const rows = sheet ? sheet.getDataRange().getValues() : [];
  for (let i = 1; i < rows.length; i++) {
    if (id && String(rows[i][0]) === String(id)) return { sheet: sheet, rowNumber: i + 1, values: rows[i] };
  }
  return null;
}

function requireClientId_(prefix, value) {
  return prefix + (/^[A-Za-z0-9_-]{8,60}$/.test(value || '') ? value : Utilities.getUuid());
}

function requireQuantity_(value) {
  const n = toNumber_(value);
  if (!isFinite(n) || n <= 0 || n > 1e12) throw new Error('invalid_quantity');
  return Math.round(n * 1e8) / 1e8;
}

function requireNumber_(value, min, max, name) {
  const n = toNumber_(value);
  if (!isFinite(n) || n < min || n > max) throw new Error('invalid_' + name);
  return n;
}

// Перевіряє поля активу й повертає рядок для аркуша. found — наявний рядок, якщо це редагування.
function assetRow_(p, id, found) {
  const name = requireText_(p.name, 'name', 60);
  const kind = Object.prototype.hasOwnProperty.call(ASSET_CLASSES, p.cls) && ASSET_CLASSES[p.cls];
  if (!kind) throw new Error('invalid_class');
  if (CAPITAL_CURRENCIES.indexOf(p.currency) === -1) throw new Error('invalid_currency');
  const symbol = kind.unit ? '' : text_(p.symbol, 30).trim().toUpperCase();
  if (symbol && !SYMBOL_PATTERN.test(symbol)) throw new Error('invalid_symbol');
  const noPrice = kind.unit || p.manualPrice === undefined || p.manualPrice === null || p.manualPrice === '';
  const manual = noPrice ? '' : requireNumber_(p.manualPrice, 0, 1e12, 'price');
  const samePrice = found && String(found.values[5]) === String(manual);
  const priceDate = manual === '' ? '' : samePrice ? found.values[6] : new Date();
  return [id, name, p.cls, p.currency, symbol, manual, priceDate, text_(p.note, 200), ''];
}

function saveAsset_(p) {
  const found = p.id ? findRow_(ASSETS, p.id) : null;
  if (p.id && !found) throw new Error('invalid_id_not_found');
  const id = found ? String(p.id) : requireClientId_('a-', p.clientId);
  if (!found && findRow_(ASSETS, id)) return ok_({ id: id, duplicate: true });
  const row = assetRow_(p, id, found);

  if (found) {
    const used = readOps_().some(function (op) { return op.assetId === id; });
    const before = ASSET_CLASSES[found.values[2]];
    const after = ASSET_CLASSES[row[2]];
    if (used && (found.values[3] !== row[3] || before.unit !== after.unit || before.section !== after.section)) {
      throw new Error('invalid_asset_locked');
    }
  }
  if (row[4]) ensurePrice_(row[4]);
  if (found) found.sheet.getRange(found.rowNumber, 1, 1, row.length).setValues([row.map(safeCell_)]);
  else appendRows_(sheetWithHeader_(ASSETS.name, ASSETS.header), [row]);
  return ok_({ id: id });
}

// Актив з історією не видаляється, а ховається: інакше зникли б і значення минулих днів.
function deleteAsset_(p) {
  const found = findRow_(ASSETS, p.id);
  if (!found) throw new Error('invalid_id_not_found');
  const ops = readOps_().filter(function (op) { return op.assetId === String(p.id); });
  if (!ops.length) found.sheet.deleteRow(found.rowNumber);
  else if (position_(ops).qty > 0) throw new Error('invalid_asset_not_empty');
  else found.sheet.getRange(found.rowNumber, 9, 1, 1).setValues([['yes']]);
  return ok_();
}

function addAssetOp_(p) {
  const id = requireClientId_('o-', p.clientId);
  if (findRow_(ASSET_OPS, id)) return ok_({ id: id, duplicate: true });
  if (SECTION_IDS[p.assetId]) return addSectionOp_(p, id);

  // Нову монету чи папір можна створити разом із першою операцією.
  let asset;
  let newRow = null;
  if (p.newAsset) {
    const assetId = requireClientId_('a-', p.newAsset.clientId);
    if (findRow_(ASSETS, assetId)) throw new Error('invalid_asset');
    newRow = assetRow_(p.newAsset, assetId, null);
    if (!ASSET_CLASSES[newRow[2]].section) throw new Error('invalid_class');
    asset = {
      id: assetId, name: newRow[1], cls: newRow[2], currency: newRow[3], symbol: newRow[4],
      manualPrice: newRow[5] === '' ? null : newRow[5], priceDate: newRow[6] ? today_() : '', archived: false
    };
  } else {
    asset = readAssets_().filter(function (a) { return a.id === p.assetId && !a.archived; })[0];
  }
  if (!asset) throw new Error('invalid_asset');
  if (!ASSET_CLASSES[asset.cls].section) return addCushionOp_(p, id, asset);

  const kind = p.kind;
  if (['start', 'buy', 'sell', 'income'].indexOf(kind) === -1) throw new Error('invalid_kind');
  const assets = readAssets_().concat(newRow ? [asset] : []);
  const ops = readOps_();
  const section = ASSET_CLASSES[asset.cls].section;
  const today = today_();
  const date = requireDate_(p.date);
  const day = isoDate_(date);
  const quantity = kind === 'income' ? 0 : requireQuantity_(p.quantity);

  if (asset.symbol) { ensurePrice_(asset.symbol); SpreadsheetApp.flush(); }
  const fx = fxRates_();
  const prices = readPrices_();
  cryptoQuotes_([asset], prices);
  const price = findPrice_(asset, prices).price;
  // Скільки ця кількість коштує зараз на біржі (null, якщо ціни ще немає).
  const market = price > 0 && quantity ? toUSD_(quantity * price, asset.currency, fx.rates) : null;

  let amount;
  if (kind === 'start' && (p.amount === '' || p.amount === undefined || p.amount === null)) {
    // Не пам'ятаєш, за скільки купував: рахуємо від сьогоднішньої ціни, щоб не показувати вигаданий прибуток.
    if (market === null) throw new Error('invalid_price_unknown');
    amount = money_(quantity * price);
  } else amount = requirePositive_(p.amount);
  const usd = usdOn_(amount, asset.currency, day);

  const funding = kind !== 'buy' ? '' : p.funding || (p.account ? 'new' : 'free');
  const out = kind === 'sell' || kind === 'income' ? (p.payout ? p.payout === 'out' : Boolean(p.account)) : false;
  const wallet = (funding === 'new' || out) ? walletMove_(p, funding === 'new' ? 'deposit' : kind === 'income' ? 'income' : 'withdraw', amount, asset.currency) : null;
  const incomeToWallet = kind === 'income' && wallet && wallet.account;

  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const backdated = day < isoDate_(yesterday);
  let flow = 0;
  if (kind === 'start') flow = market === null ? usd : market;
  else if (kind === 'income') flow = incomeToWallet ? -usd : 0;
  else if (backdated && market !== null) flow = money_((kind === 'buy' ? 1 : -1) * (market - usd));

  const op = {
    id: id, date: day, assetId: asset.id, kind: kind, quantity: quantity, amount: amount,
    account: incomeToWallet ? wallet.account : '', amountPLN: incomeToWallet ? wallet.pln : 0, txId: incomeToWallet ? wallet.txId : '',
    link: incomeToWallet ? wallet.link : null, currency: asset.currency, amountUSD: usd, flowUSD: flow,
    note: text_(p.note, 200), parent: '', title: asset.name
  };
  const history = ops.filter(function (o) { return o.assetId === asset.id; });
  if (!position_(history.concat(op)).valid) throw new Error('invalid_quantity');

  const batch = [op];
  const child = function (childKind, childUSD, childAmount, currency, move) {
    return {
      id: id + (childKind === 'deposit' ? '-in' : '-out'), date: day, assetId: '@' + section, kind: childKind, quantity: 0,
      amount: childAmount, account: move ? move.account : '', amountPLN: move ? move.pln : 0, txId: move ? move.txId : '',
      link: move ? move.link : null, currency: currency, amountUSD: childUSD, flowUSD: childKind === 'deposit' ? childUSD : -childUSD,
      note: '', parent: id, title: asset.name
    };
  };
  if (funding === 'new') batch.unshift(child('deposit', usd, amount, asset.currency, wallet));
  else if (funding === 'free') {
    const own = sectionOps_(ops, assets, section);
    const lack = money_(cash_(own.concat(op)).shortfall - cash_(own).shortfall);
    // Вільних грошей не вистачає: отже, решту ти щойно докинув.
    if (lack > 0) batch.unshift(child('deposit', lack, lack, 'USD', null));
  }
  if (out && kind === 'sell') batch.push(child('withdraw', usd, amount, asset.currency, wallet));
  if (out && kind === 'income' && !incomeToWallet) batch.push(child('withdraw', usd, amount, asset.currency, wallet));

  if (newRow) appendRows_(sheetWithHeader_(ASSETS.name, ASSETS.header), [newRow]);
  writeOps_(batch);
  return ok_({ id: id, assetId: asset.id });
}

// Поповнення й виведення біржі чи брокера, «вкладено до обліку» та вільні гроші зараз.
function addSectionOp_(p, id) {
  const kind = p.kind;
  if (SECTION_KINDS.indexOf(kind) === -1) throw new Error('invalid_kind');
  const section = SECTION_IDS[p.assetId];
  const assets = readAssets_();
  const own = sectionOps_(readOps_(), assets, section);
  const currency = kind === 'cash' ? 'USD' : p.currency;
  if (CAPITAL_CURRENCIES.indexOf(currency) === -1) throw new Error('invalid_currency');
  const moves = kind === 'deposit' || kind === 'withdraw';
  const amount = moves ? requirePositive_(p.amount) : money_(requireNumber_(p.amount, 0, 1e9, 'amount'));
  const wallet = moves ? walletMove_(p, kind, amount, currency) : null;
  const date = wallet && wallet.link ? sheetDate_(wallet.link.found.values[1]) : kind === 'cash' ? new Date() : requireDate_(p.date);
  const day = isoDate_(date);
  const usd = usdOn_(amount, currency, day);

  const op = {
    id: id, date: day, assetId: p.assetId, kind: kind, quantity: 0, amount: amount,
    account: wallet ? wallet.account : '', amountPLN: wallet ? wallet.pln : 0, txId: wallet ? wallet.txId : '',
    link: wallet ? wallet.link : null, currency: currency, amountUSD: usd,
    flowUSD: kind === 'deposit' ? usd : kind === 'withdraw' ? -usd : 0, note: text_(p.note, 200), parent: '',
    title: section === 'crypto' ? 'Крипта' : 'Акції'
  };
  if (kind === 'cash') op.flowUSD = money_(usd - cash_(own).balance);
  if (kind === 'withdraw' && cash_(own.concat(op)).shortfall > cash_(own).shortfall + 0.01) throw new Error('invalid_cash');

  // «Вкладено до обліку» одне на розділ: нове значення замінює старе, нуль прибирає.
  if (kind === 'baseline') {
    removeOpRows_(own.filter(function (o) { return o.kind === 'baseline'; }).map(function (o) { return o.id; }));
    if (!amount) return ok_({ id: id });
  }
  writeOps_([op]);
  return ok_({ id: id });
}

// Рух між гаманцем і біржею: перевіряє рахунок, суму в злотих і банківський запис, який треба прив'язати.
function walletMove_(p, kind, amount, currency) {
  const account = text_(p.account, 20);
  if (!account) return { account: '', pln: 0, txId: '', link: null };
  if (ACCOUNTS.indexOf(account) === -1) throw new Error('invalid_account_from');
  // Якщо банк уже записав цей рух грошей, не додаємо другий запис, а перетворюємо наявний.
  const link = p.linkTx ? linkTarget_(p.linkTx, kind, account) : null;
  const pln = link ? link.amount : currency === 'PLN' ? amount : requirePositive_(p.amountPLN);
  return { account: account, pln: pln, txId: link ? String(p.linkTx) : '', link: link };
}

// Записує операції та відповідні рухи в гаманцях.
function writeOps_(batch) {
  const recorded = textCell_(today_());
  const rows = batch.map(function (op) {
    const date = new Date(op.date + 'T12:00:00');
    const link = op.link;
    const before = link ? JSON.stringify([2, 4, 5, 6].map(function (i) { return link.found.values[i]; })) : '';
    return [op.id, date, op.assetId, op.kind, op.quantity, op.amount, op.account, op.account ? op.amountPLN : '', op.note, op.txId, before,
      op.currency, op.amountUSD, op.flowUSD, recorded, op.parent];
  });
  appendRows_(tableSheet_(ASSET_OPS), rows);

  batch.forEach(function (op) {
    if (!op.account) return;
    const toInvest = op.kind === 'deposit' || op.kind === 'buy' || op.kind === 'move';
    // Дохід, який банк уже записав, лишається доходом: тут лише запам'ятовуємо, що це він.
    if (op.link && op.kind === 'income') return;
    if (op.link) {
      setMovement_(op.link.found, toInvest
        ? ['Transfer', op.account, INVEST_ACCOUNT, 'Переказ'] : ['Transfer', INVEST_ACCOUNT, op.account, 'Переказ']);
      return;
    }
    const income = op.kind === 'income';
    const label = { deposit: 'вклав у', buy: 'вклав у', withdraw: 'вивів з', sell: 'вивів з', income: 'дохід від' }[op.kind];
    appendRows_(txSheet_(), [[
      'inv-' + op.id, new Date(op.date + 'T12:00:00'), income ? 'Income' : 'Transfer', op.amountPLN,
      income ? '' : toInvest ? op.account : INVEST_ACCOUNT,
      income ? op.account : toInvest ? INVEST_ACCOUNT : op.account,
      income ? 'Відсотки' : 'Переказ', 'Інвестиції: ' + label + ' «' + op.title + '»', ''
    ]]);
  });
}

// Операції активів подушки, доданих окремо (облігації, власні рахунки).
function addCushionOp_(p, id, asset) {
  const unit = ASSET_CLASSES[asset.cls].unit;
  if (OP_KINDS.indexOf(p.kind) === -1 || (p.kind === 'set' && !unit)) throw new Error('invalid_kind');
  const amount = p.kind === 'set' ? requireNumber_(p.amount, 0, 1e12, 'amount') : requirePositive_(p.amount);
  const quantity = p.kind === 'income' ? 0 : unit ? amount : requireQuantity_(p.quantity);
  const kind = p.kind === 'buy' ? 'deposit' : p.kind === 'sell' ? 'withdraw' : p.kind;
  const wallet = p.kind === 'set' || p.kind === 'start' ? null : walletMove_(p, kind, amount, asset.currency);
  const date = wallet && wallet.link ? sheetDate_(wallet.link.found.values[1]) : requireDate_(p.date);
  const day = isoDate_(date);
  const op = {
    id: id, date: day, assetId: asset.id, kind: p.kind, quantity: quantity, amount: amount,
    account: wallet ? wallet.account : '', amountPLN: wallet ? wallet.pln : 0, txId: wallet ? wallet.txId : '',
    link: wallet ? wallet.link : null, currency: asset.currency, amountUSD: 0, flowUSD: 0, note: text_(p.note, 200), parent: '', title: asset.name
  };
  const history = readOps_().filter(function (o) { return o.assetId === asset.id; });
  if (!position_(history.concat(op)).valid) throw new Error('invalid_quantity');
  writeOps_([op]);
  return ok_({ id: id });
}

function removeOpRows_(ids) {
  if (!ids.length) return;
  const sheet = spreadsheet_().getSheetByName(ASSET_OPS.name);
  const rows = sheet.getDataRange().getValues();
  for (let i = rows.length - 1; i > 0; i--) {
    if (ids.indexOf(String(rows[i][0])) !== -1) sheet.deleteRow(i + 1);
  }
}

// Операція зникає разом із пов'язаними (купівля та поповнення, яке її оплатило).
function deleteAssetOp_(p) {
  const ops = readOps_();
  const target = ops.filter(function (o) { return o.id === String(p.id); })[0];
  if (!target) throw new Error('invalid_id_not_found');
  const root = target.parent && ops.some(function (o) { return o.id === target.parent; }) ? target.parent : target.id;
  const group = ops.filter(function (o) { return o.id === root || o.parent === root; });
  const rest = ops.filter(function (o) { return group.indexOf(o) === -1; });

  const assets = readAssets_();
  group.forEach(function (op) {
    if (!SECTION_IDS[op.assetId] && !position_(rest.filter(function (o) { return o.assetId === op.assetId; })).valid) {
      throw new Error('invalid_op_order');
    }
    const section = sectionName_(op.assetId, assets);
    if (section && cash_(sectionOps_(rest, assets, section)).shortfall > cash_(sectionOps_(ops, assets, section)).shortfall + 0.01) {
      throw new Error('invalid_cash_order');
    }
  });

  const originals = {};
  group.forEach(function (op) { originals[op.id] = String(findRow_(ASSET_OPS, op.id).values[10] || ''); });
  removeOpRows_(group.map(function (o) { return o.id; }));
  group.forEach(function (op) {
    if (op.txId) {
      // Банківський запис повертаємо таким, яким він був.
      const original = findRow_({ name: TX_SHEET }, op.txId);
      if (original && originals[op.id]) setMovement_(original, JSON.parse(originals[op.id]));
    } else {
      const created = findRow_({ name: TX_SHEET }, 'inv-' + op.id);
      if (created) created.sheet.deleteRow(created.rowNumber);
    }
  });
  forgetInDaily_(group, assets);
  return ok_();
}

function linkTarget_(txId, kind, account) {
  const found = findRow_({ name: TX_SHEET }, txId);
  const type = kind === 'deposit' || kind === 'move' ? 'Expense' : kind === 'withdraw' || kind === 'income' ? 'Income' : '';
  const amount = found ? toNumber_(found.values[3]) : 0;
  if (!found || !account || found.values[2] !== type || found.values[type === 'Expense' ? 4 : 5] !== account || !(amount > 0)) {
    throw new Error('invalid_link');
  }
  return { found: found, amount: amount };
}

// movement: [тип, з рахунку, на рахунок, категорія]
function setMovement_(found, movement) {
  found.sheet.getRange(found.rowNumber, 3, 1, 1).setValues([[movement[0]]]);
  found.sheet.getRange(found.rowNumber, 5, 1, 3).setValues([movement.slice(1).map(safeCell_)]);
}

// ---------- Подушка ----------

// Актив постійного рядка подушки; створюється, коли в нього вперше щось записують.
function cushionAsset_(key) {
  if (!Object.prototype.hasOwnProperty.call(CUSHION_SLOTS, key)) throw new Error('invalid_slot');
  const slot = CUSHION_SLOTS[key];
  const fixed = Object.keys(CUSHION_SLOTS).map(function (k) { return CUSHION_SLOTS[k].id; });
  const found = slotAsset_(readAssets_().filter(function (a) { return !a.archived; }), key, fixed);
  if (found) return found;
  const old = findRow_(ASSETS, slot.id);
  if (old) old.sheet.getRange(old.rowNumber, 9, 1, 1).setValues([['']]);
  else appendRows_(sheetWithHeader_(ASSETS.name, ASSETS.header), [[slot.id, slot.name, slot.cls, slot.currency, '', '', '', '', '']]);
  return { id: slot.id, name: slot.name, cls: slot.cls, currency: slot.currency };
}

// «Скільки тут зараз». Кілька правок за один день лишають один запис.
function setCushion_(p) {
  const amount = money_(requireNumber_(p.amount, 0, 1e9, 'amount'));
  let asset;
  if (p.slot) asset = cushionAsset_(p.slot);
  else {
    asset = readAssets_().filter(function (a) { return a.id === p.assetId && !a.archived; })[0];
    if (!asset || !ASSET_CLASSES[asset.cls].unit) throw new Error('invalid_asset');
  }
  const today = today_();
  const history = readOps_().filter(function (o) { return o.assetId === asset.id; });
  const last = byDate_(history).pop();
  if (last && last.kind === 'set' && last.date === today && !last.txId) {
    const row = findRow_(ASSET_OPS, last.id);
    row.sheet.getRange(row.rowNumber, 5, 1, 2).setValues([[amount, amount]]);
    return ok_({ id: last.id });
  }
  const id = requireClientId_('o-', p.clientId);
  if (findRow_(ASSET_OPS, id)) return ok_({ id: id, duplicate: true });
  writeOps_([{
    id: id, date: today, assetId: asset.id, kind: 'set', quantity: amount, amount: amount, account: '', amountPLN: 0, txId: '',
    link: null, currency: asset.currency, amountUSD: 0, flowUSD: 0, note: '', parent: '', title: asset.name
  }]);
  return ok_({ id: id });
}

// Банківська витрата, яка насправді була переказом у подушку: перестає рахуватися витратою.
function linkCushion_(p) {
  const id = requireClientId_('o-', p.clientId);
  if (findRow_(ASSET_OPS, id)) return ok_({ id: id, duplicate: true });
  const row = findRow_({ name: TX_SHEET }, p.linkTx);
  const account = row ? String(row.values[4]) : '';
  if (ACCOUNTS.indexOf(account) === -1) throw new Error('invalid_link');
  const link = linkTarget_(p.linkTx, 'move', account);
  const asset = cushionAsset_(p.slot);
  writeOps_([{
    id: id, date: isoDate_(link.found.values[1]), assetId: asset.id, kind: 'move', quantity: 0, amount: link.amount, account: account,
    amountPLN: link.amount, txId: String(p.linkTx), link: link, currency: 'PLN', amountUSD: 0, flowUSD: 0, note: '', parent: '', title: asset.name
  }]);
  return ok_({ id: id });
}

// ---------- Налаштування ----------

function capitalSettings_() {
  const result = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  tableRows_(SETTINGS).forEach(function (row) {
    try { result[row[0]] = JSON.parse(String(row[1])); } catch (error) { console.error(error); }
  });
  // З цього місяця рахуються досвід і нагороди.
  if (!result.gameStart) {
    result.gameStart = isoDate_(new Date()).slice(0, 8) + '01';
    writeSetting_('gameStart', result.gameStart);
  }
  return result;
}

function writeSetting_(key, value) {
  const found = findRow_(SETTINGS, key);
  const text = textCell_(JSON.stringify(value));
  if (found) found.sheet.getRange(found.rowNumber, 2, 1, 1).setValues([[text]]);
  else sheetWithHeader_(SETTINGS.name, SETTINGS.header).appendRow([key, text]);
}

const SETTING_RULES = {
  levelStep: function (v) { return requireNumber_(v, 100, 1e7, 'setting'); },
  targetEtf: function (v) { return requireNumber_(v, 0, 100, 'setting'); },
  cushionGoal: function (v) { return requireNumber_(v, 1, 1e8, 'setting'); },
  goals: function (v) {
    if (!Array.isArray(v) || !v.length || v.length > 5) throw new Error('invalid_setting');
    return v.map(function (g) {
      const deadline = g.deadline || '';
      if (deadline && !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) throw new Error('invalid_date');
      return { title: requireText_(g.title, 'name', 40), usd: requireNumber_(g.usd, 1, 1e9, 'setting'), deadline: deadline, monthly: requireNumber_(g.monthly || 0, 0, 1e7, 'setting') };
    });
  },
  ledger: function (v) {
    if (!Array.isArray(v)) throw new Error('invalid_setting');
    return ACCOUNTS.filter(function (name) { return v.indexOf(name) !== -1; });
  },
  sim: function (v) {
    if (!v) throw new Error('invalid_setting');
    return {
      salary: requireNumber_(v.salary, 0, 1e7, 'setting'),
      expenses: requireNumber_(v.expenses, 0, 1e7, 'setting'),
      rate: requireNumber_(v.rate, -50, 100, 'setting')
    };
  }
};

function saveCapitalSettings_(p) {
  const keys = Object.keys(p.settings || {});
  if (!keys.length) throw new Error('invalid_setting');
  const checked = keys.map(function (key) {
    if (!Object.prototype.hasOwnProperty.call(SETTING_RULES, key)) throw new Error('invalid_setting');
    return [key, SETTING_RULES[key](p.settings[key])];
  });
  checked.forEach(function (pair) { writeSetting_(pair[0], pair[1]); });
  return ok_();
}

// ---------- Нагороди ----------

function readAwards_() {
  return tableRows_(AWARDS).filter(function (r) { return r[0]; }).map(function (r) {
    return { id: String(r[0]), date: isoDate_(r[1]), title: String(r[2]), xp: toNumber_(r[3]) || 0 };
  });
}

// Отримана нагорода лишається назавжди; повторне надсилання нічого не змінює.
function saveAwards_(p) {
  if (!Array.isArray(p.awards) || p.awards.length > 200) throw new Error('invalid_award');
  const known = {};
  readAwards_().forEach(function (a) { known[a.id] = true; });
  const rows = [];
  p.awards.forEach(function (a) {
    if (!a || !/^[a-z0-9-]{2,60}$/.test(a.id || '')) throw new Error('invalid_award');
    const xp = requireNumber_(a.xp, 0, 2000, 'award');
    if (known[a.id]) return;
    known[a.id] = true;
    rows.push([a.id, new Date(), requireText_(a.title, 'award', 80), Math.round(xp)]);
  });
  if (rows.length) appendRows_(sheetWithHeader_(AWARDS.name, AWARDS.header), rows);
  return ok_({ added: rows.length });
}

// Прибрати можна лише те, що ти додав сам.
function removeAward_(p) {
  if (String(p.id).indexOf('perk-') !== 0) throw new Error('invalid_award');
  const found = findRow_(AWARDS, p.id);
  if (found) found.sheet.deleteRow(found.rowNumber);
  return ok_();
}
