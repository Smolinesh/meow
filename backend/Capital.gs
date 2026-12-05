/**
 * Meow — капітал: активи, операції з ними, курси, зрізи по місяцях і нагороди.
 *
 * Дані лежать в окремих аркушах тієї самої таблиці й не змішуються з витратами.
 * Гроші з гаманців потрапляють сюди переказом на «Інвестиції» (рядок з ID «inv-…»).
 *
 * Курси валют: Національний банк Польщі (без ключа).
 * Ціни ETF, акцій і крипти: формула GOOGLEFINANCE в аркуші Prices; якщо її немає, ціна вручну.
 */

const ASSETS = { name: 'Assets', header: ['ID', 'Name', 'Class', 'Currency', 'Symbol', 'ManualPrice', 'PriceDate', 'Note', 'Archived'] };
const ASSET_OPS = { name: 'AssetOps', header: ['ID', 'Date', 'AssetID', 'Kind', 'Quantity', 'Amount', 'Account', 'AmountPLN', 'Note', 'TxID', 'Before'] };
const SNAPSHOTS = { name: 'Snapshots', header: ['Month', 'Updated', 'NetPLN', 'NetUSD', 'LedgerPLN', 'CushionPLN', 'PortfolioPLN', 'USDPLN'] };
const AWARDS = { name: 'Achievements', header: ['ID', 'Unlocked', 'Title', 'XP'] };
const SETTINGS = { name: 'CapitalSettings', header: ['Key', 'Value'] };
const PRICES = { name: 'Prices', header: ['Symbol', 'Price', 'LastGood', 'LastGoodDate', 'Currency'] };

// unit: «кількість» це самі гроші, ціна завжди 1.
const ASSET_CLASSES = {
  cash: { group: 'cushion', unit: true },
  account: { group: 'cushion', unit: true },
  bond: { group: 'cushion', unit: false },
  etf: { group: 'portfolio', unit: false },
  stock: { group: 'portfolio', unit: false },
  crypto: { group: 'portfolio', unit: false },
  other: { group: 'portfolio', unit: false }
};
const FOREIGN_CURRENCIES = ['USD', 'EUR', 'UAH', 'GBP', 'CHF'];
const CAPITAL_CURRENCIES = ['PLN'].concat(FOREIGN_CURRENCIES);
// start — те, що вже було до обліку: впливає на залишок, але не вважається новим внеском.
const OP_KINDS = ['start', 'buy', 'sell', 'income', 'set'];
const NBP_URL = 'https://api.nbp.pl/api/exchangerates/tables/a/?format=json';
// Лише літери, цифри та один роздільник: символ потрапляє у формулу таблиці.
const SYMBOL_PATTERN = /^[A-Z0-9]{1,12}([.:\-][A-Z0-9]{1,12})?$/;

const DEFAULT_SETTINGS = {
  levelStep: 2500,
  targetEtf: 85,
  goals: [{ title: 'Перший бос', usd: 50000, deadline: '' }, { title: 'Фінальний бос', usd: 200000, deadline: '' }],
  ledger: ['PKO', 'Monobank', 'Готівка', 'Скарбничка'],
  sim: { salary: 5000, expenses: 0, rate: 5 }
};

// ---------- Читання ----------

function capitalRead_() {
  const settings = capitalSettings_();
  const assets = readAssets_();
  const ops = readOps_();
  const fx = fxRates_();
  const prices = readPrices_();
  const balances = readAll_().balances;

  const totals = { ledgerPLN: 0, cushionPLN: 0, portfolioPLN: 0, netPLN: 0, netUSD: null, missing: [] };
  settings.ledger.forEach(function (name) { totals.ledgerPLN += balances[name] || 0; });

  const positions = assets.map(function (asset) {
    const position = valuate_(asset, ops.filter(function (op) { return op.assetId === asset.id; }), prices, fx);
    if (position.valuePLN === null) totals.missing.push(asset.name);
    else totals[ASSET_CLASSES[asset.cls].group === 'cushion' ? 'cushionPLN' : 'portfolioPLN'] += position.valuePLN;
    return position;
  });

  ['ledgerPLN', 'cushionPLN', 'portfolioPLN'].forEach(function (key) { totals[key] = money_(totals[key]); });
  totals.netPLN = money_(totals.ledgerPLN + totals.cushionPLN + totals.portfolioPLN);
  if (fx.rates.USD) totals.netUSD = money_(totals.netPLN / fx.rates.USD);

  if (assets.length && !totals.missing.length && totals.netUSD !== null) saveSnapshot_(totals, fx.rates.USD);

  return ok_({
    fx: fx, settings: settings, assets: positions, ops: ops, totals: totals, ledger: balances,
    snapshots: readSnapshots_(), awards: readAwards_()
  });
}

function tableRows_(table) {
  const sheet = spreadsheet_().getSheetByName(table.name);
  return sheet ? sheet.getDataRange().getValues().slice(1) : [];
}

function isoDate_(value) {
  const date = sheetDate_(value);
  if (isNaN(date.getTime())) return '';
  const pad = function (n) { return ('0' + n).slice(-2); };
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}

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
    return {
      id: String(r[0]), date: isoDate_(r[1]), assetId: String(r[2]), kind: r[3],
      quantity: toNumber_(r[4]) || 0, amount: toNumber_(r[5]) || 0,
      account: String(r[6] || ''), amountPLN: toNumber_(r[7]) || 0, note: String(r[8] || ''), txId: String(r[9] || '')
    };
  });
}

// Кількість і собівартість за середньою ціною. valid = false, якщо десь продано більше, ніж було.
function position_(ops) {
  const sorted = ops.map(function (op, i) { return [op, i]; })
    .sort(function (a, b) { return a[0].date < b[0].date ? -1 : a[0].date > b[0].date ? 1 : a[1] - b[1]; });
  const p = { qty: 0, cost: 0, realized: 0, income: 0, valid: true };
  sorted.forEach(function (pair) {
    const op = pair[0];
    if (op.kind === 'buy' || op.kind === 'start') { p.qty += op.quantity; p.cost += op.amount; }
    else if (op.kind === 'sell') {
      if (op.quantity > p.qty + 1e-8) p.valid = false;
      const sold = Math.min(op.quantity, p.qty);
      const average = p.qty > 0 ? p.cost / p.qty : 0;
      p.cost -= average * sold;
      p.qty -= sold;
      p.realized += op.amount - average * sold;
    } else if (op.kind === 'income') p.income += op.amount;
    else if (op.kind === 'set') { p.qty = op.quantity; p.cost = op.quantity; }
  });
  if (p.qty < 1e-8) { p.qty = 0; p.cost = 0; }
  return p;
}

function valuate_(asset, ops, prices, fx) {
  const kind = ASSET_CLASSES[asset.cls];
  const p = position_(ops);
  const average = p.qty > 0 ? p.cost / p.qty : 0;
  let price = 1;
  let source = 'unit';
  let mismatch = '';
  if (!kind.unit) {
    const quote = convertQuote_(prices[asset.symbol] || {}, asset.currency);
    if (quote.mismatch) mismatch = quote.mismatch;
    const manual = asset.manualPrice > 0 ? { price: asset.manualPrice, date: asset.priceDate, source: 'manual' } : null;
    const last = quote.last > 0 ? { price: quote.last, date: quote.lastDate, source: 'last' } : null;
    let found = null;
    if (quote.live > 0) found = { price: quote.live, source: 'live' };
    else if (manual && last) found = manual.date >= last.date ? manual : last;
    else found = manual || last;
    price = found ? found.price : average;
    source = found ? found.source : 'cost';
  }
  const value = p.qty * price;
  const rate = fx.rates[asset.currency];
  const pnl = kind.unit ? 0 : value - p.cost;
  return {
    id: asset.id, name: asset.name, cls: asset.cls, group: kind.group, unit: kind.unit, currency: asset.currency,
    symbol: asset.symbol, quoteMismatch: mismatch, manualPrice: asset.manualPrice, priceDate: asset.priceDate, note: asset.note, archived: asset.archived,
    qty: Math.round(p.qty * 1e8) / 1e8, cost: money_(p.cost), average: average, price: price, priceSource: source,
    value: money_(value), valuePLN: !p.qty ? 0 : rate ? money_(value * rate) : null,
    pnl: money_(pnl), pnlPct: p.cost > 0 && !kind.unit ? pnl / p.cost : null,
    realized: money_(p.realized), income: money_(p.income)
  };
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

function fxRates_() {
  const cache = CacheService.getScriptCache();
  const cached = cache.get('fx');
  if (cached) return JSON.parse(cached);
  const props = PropertiesService.getScriptProperties();
  try {
    const response = UrlFetchApp.fetch(NBP_URL, { muteHttpExceptions: true });
    if (response.getResponseCode() === 200) {
      const table = JSON.parse(response.getContentText())[0];
      const rates = { PLN: 1 };
      table.rates.forEach(function (r) { if (FOREIGN_CURRENCIES.indexOf(r.code) !== -1 && r.mid > 0) rates[r.code] = r.mid; });
      const result = { rates: rates, date: table.effectiveDate };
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

// ---------- Зрізи ----------

function monthOf_(value) {
  return value instanceof Date ? isoDate_(value).slice(0, 7) : String(value);
}

// Один зріз на місяць: щоразу переписуємо поточний, тож лишається останнє значення місяця.
function saveSnapshot_(totals, usd) {
  const sheet = sheetWithHeader_(SNAPSHOTS.name, SNAPSHOTS.header);
  const now = new Date();
  const month = isoDate_(now).slice(0, 7);
  const row = ['\'' + month, now, totals.netPLN, totals.netUSD, totals.ledgerPLN, totals.cushionPLN, totals.portfolioPLN, usd];
  const rows = sheet.getDataRange().getValues();
  for (let i = rows.length - 1; i > 0; i--) {
    if (monthOf_(rows[i][0]) === month) {
      sheet.getRange(i + 1, 1, 1, row.length).setValues([row]);
      return;
    }
  }
  sheet.appendRow(row);
}

function readSnapshots_() {
  return tableRows_(SNAPSHOTS).filter(function (r) { return r[0]; }).map(function (r) {
    return { month: monthOf_(r[0]), netPLN: toNumber_(r[2]) || 0, netUSD: toNumber_(r[3]) || 0 };
  }).sort(function (a, b) { return a.month < b.month ? -1 : 1; });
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

function saveAsset_(p) {
  const name = requireText_(p.name, 'name', 60);
  const kind = Object.prototype.hasOwnProperty.call(ASSET_CLASSES, p.cls) && ASSET_CLASSES[p.cls];
  if (!kind) throw new Error('invalid_class');
  if (CAPITAL_CURRENCIES.indexOf(p.currency) === -1) throw new Error('invalid_currency');
  const symbol = kind.unit ? '' : text_(p.symbol, 30).trim().toUpperCase();
  if (symbol && !SYMBOL_PATTERN.test(symbol)) throw new Error('invalid_symbol');
  const noPrice = kind.unit || p.manualPrice === undefined || p.manualPrice === null || p.manualPrice === '';
  const manual = noPrice ? '' : requireNumber_(p.manualPrice, 0, 1e12, 'price');

  const found = p.id ? findRow_(ASSETS, p.id) : null;
  if (p.id && !found) throw new Error('invalid_id_not_found');
  const id = found ? String(p.id) : requireClientId_('a-', p.clientId);
  if (!found && findRow_(ASSETS, id)) return ok_({ id: id, duplicate: true });

  if (found) {
    const used = readOps_().some(function (op) { return op.assetId === id; });
    const oldUnit = ASSET_CLASSES[found.values[2]].unit;
    if (used && (found.values[3] !== p.currency || oldUnit !== kind.unit)) throw new Error('invalid_asset_locked');
  }
  const samePrice = found && String(found.values[5]) === String(manual);
  const priceDate = manual === '' ? '' : samePrice ? found.values[6] : new Date();
  const row = [id, name, p.cls, p.currency, symbol, manual, priceDate, text_(p.note, 200), ''];

  if (symbol) ensurePrice_(symbol);
  if (found) found.sheet.getRange(found.rowNumber, 1, 1, row.length).setValues([row.map(safeCell_)]);
  else appendRows_(sheetWithHeader_(ASSETS.name, ASSETS.header), [row]);
  return ok_({ id: id });
}

// Актив з історією не видаляється, а ховається: інакше зникли б і зрізи минулих місяців.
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
  const asset = readAssets_().filter(function (a) { return a.id === p.assetId && !a.archived; })[0];
  if (!asset) throw new Error('invalid_asset');
  const unit = ASSET_CLASSES[asset.cls].unit;
  if (OP_KINDS.indexOf(p.kind) === -1 || (p.kind === 'set' && !unit)) throw new Error('invalid_kind');

  const id = requireClientId_('o-', p.clientId);
  if (findRow_(ASSET_OPS, id)) return ok_({ id: id, duplicate: true });

  const amount = p.kind === 'set' ? requireNumber_(p.amount, 0, 1e12, 'amount') : requirePositive_(p.amount);
  const quantity = p.kind === 'income' ? 0 : unit ? amount : requireQuantity_(p.quantity);
  const account = p.kind === 'set' || p.kind === 'start' ? '' : text_(p.account, 20);
  if (account && ACCOUNTS.indexOf(account) === -1) throw new Error('invalid_account_from');
  // Якщо банк уже записав цей рух грошей, не додаємо другий запис, а перетворюємо наявний.
  const link = p.linkTx ? linkTarget_(p.linkTx, p.kind, account) : null;
  const pln = !account ? '' : link ? link.amount : asset.currency === 'PLN' ? amount : requirePositive_(p.amountPLN);
  const date = link ? sheetDate_(link.found.values[1]) : requireDate_(p.date);
  const op = {
    id: id, date: isoDate_(date), assetId: asset.id, kind: p.kind, quantity: quantity, amount: amount
  };
  const history = readOps_().filter(function (o) { return o.assetId === asset.id; });
  if (!position_(history.concat(op)).valid) throw new Error('invalid_quantity');

  const before = link ? JSON.stringify([2, 4, 5, 6].map(function (i) { return link.found.values[i]; })) : '';
  appendRows_(sheetWithHeader_(ASSET_OPS.name, ASSET_OPS.header),
    [[id, date, asset.id, p.kind, quantity, amount, account, pln, text_(p.note, 200), link ? String(p.linkTx) : '', before]]);

  if (link) {
    setMovement_(link.found, p.kind === 'buy'
      ? ['Transfer', account, INVEST_ACCOUNT, 'Переказ'] : ['Transfer', INVEST_ACCOUNT, account, 'Переказ']);
  } else if (account) {
    const label = { buy: 'вклав у', sell: 'вивів з', income: 'дохід від' }[p.kind];
    const income = p.kind === 'income';
    appendRows_(txSheet_(), [[
      'inv-' + id, date, income ? 'Income' : 'Transfer', pln,
      income ? '' : p.kind === 'buy' ? account : INVEST_ACCOUNT,
      income ? account : p.kind === 'buy' ? INVEST_ACCOUNT : account,
      income ? 'Відсотки' : 'Переказ', 'Капітал: ' + label + ' «' + asset.name + '»', ''
    ]]);
  }
  return ok_({ id: id });
}

function deleteAssetOp_(p) {
  const found = findRow_(ASSET_OPS, p.id);
  if (!found) throw new Error('invalid_id_not_found');
  const rest = readOps_().filter(function (o) { return o.assetId === String(found.values[2]) && o.id !== String(p.id); });
  if (!position_(rest).valid) throw new Error('invalid_op_order');
  const txId = String(found.values[9] || '');
  const before = String(found.values[10] || '');
  found.sheet.deleteRow(found.rowNumber);
  if (txId) {
    // Банківський запис повертаємо таким, яким він був.
    const original = findRow_({ name: TX_SHEET }, txId);
    if (original && before) setMovement_(original, JSON.parse(before));
  } else {
    const created = findRow_({ name: TX_SHEET }, 'inv-' + p.id);
    if (created) created.sheet.deleteRow(created.rowNumber);
  }
  return ok_();
}

function linkTarget_(txId, kind, account) {
  const found = findRow_({ name: TX_SHEET }, txId);
  const type = kind === 'buy' ? 'Expense' : kind === 'sell' ? 'Income' : '';
  const amount = found ? toNumber_(found.values[3]) : 0;
  if (!found || !account || found.values[2] !== type || found.values[kind === 'buy' ? 4 : 5] !== account || !(amount > 0)) {
    throw new Error('invalid_link');
  }
  return { found: found, amount: amount };
}

// movement: [тип, з рахунку, на рахунок, категорія]
function setMovement_(found, movement) {
  found.sheet.getRange(found.rowNumber, 3, 1, 1).setValues([[movement[0]]]);
  found.sheet.getRange(found.rowNumber, 5, 1, 3).setValues([movement.slice(1).map(safeCell_)]);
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
  goals: function (v) {
    if (!Array.isArray(v) || !v.length || v.length > 5) throw new Error('invalid_setting');
    return v.map(function (g) {
      const deadline = g.deadline || '';
      if (deadline && !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) throw new Error('invalid_date');
      return { title: requireText_(g.title, 'name', 40), usd: requireNumber_(g.usd, 1, 1e9, 'setting'), deadline: deadline };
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
