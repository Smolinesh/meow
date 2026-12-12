/**
 * Meow — бекенд (Google Apps Script Web App).
 *
 * Файли бекенду: Code.gs (операції, Monobank), Pko.gs (імпорт виписки), Capital.gs (капітал).
 * Секретів у них немає: вони лежать у Script Properties.
 *   APP_TOKEN         — ключ доступу застосунку (створює setupSecrets)
 *   MONO_HOOK_SECRET  — секрет в адресі вебхука Monobank (створює setupSecrets)
 *   MONO_TOKEN        — токен Monobank API (вносиш вручну; для setMonobankWebhook і syncMonoAccounts)
 *   MONO_CARD_IDS,
 *   MONO_JAR_IDS,
 *   MONO_CURRENCIES   — списки карток і банок та валюти карток (створює syncMonoAccounts)
 *   WEBAPP_URL        — адреса деплою …/exec (вносиш вручну, потрібна лише для setMonobankWebhook)
 */

const TX_SHEET = 'Transactions';
const RULES_SHEET = 'Rules';
const BUDGETS_SHEET = 'Budgets';
const PLN = 985;
const CURRENCY_NAMES = { 980: 'UAH', 985: 'PLN', 840: 'USD', 978: 'EUR' };
// Позначка в колонці I: суму вніс не ти, а Monobank. Такі рядки не вчать категорії.
const AUTO_MARK = 'auto';
const ACCOUNTS = ['PKO', 'Monobank', 'Готівка', 'Скарбничка'];
// Не гаманець: сюди «переказуються» гроші, вкладені в капітал. У загальний баланс не входить.
const INVEST_ACCOUNT = 'Інвестиції';
const CORRECTION_CATEGORIES = ['Корекція', 'Корекція балансу'];
const TYPES = ['Expense', 'Income', 'Transfer'];
const CAT_PENDING = '⚠️ Очікує конвертації';
const CAT_UNKNOWN = 'Нерозподілене';

// Опис операції картки під час руху по банці («На банку …», «З банки …»).
const JAR_WORDS = 'на банку|з банки|поповнення банки|зняття з банки';
// Доставка їжі точніша за загальні слова на кшталт «uber».
const DELIVERY_WORDS = 'glovo|wolt|pyszne|uber\\W{0,3}eats|bolt\\W{0,3}food';

// Старі назви категорій показуємо під новими; самі рядки в таблиці не переписуються.
const CATEGORY_ALIASES = {
  'Трансп: Гром.': 'Транспорт: Громадський',
  'Трансп: Таксі': 'Транспорт: Таксі',
  'Трансп: Машина': 'Транспорт',
  'Техніка': 'Речі: Техніка',
  'Дрібниці': 'Інше'
};

// ---------- Правила автокатегоризації ----------
// [категорія, початки слів, слова лише цілком]. Порядок має значення: перший збіг перемагає.
// Власні правила можна додавати в аркуш Rules (слово → категорія), вони важливіші за ці.

const MERCHANT_RULES = [
  ['Інше', JAR_WORDS, ''],
  ['Їжа: Ресторани', DELIVERY_WORDS, ''],
  ['Їжа: Магазини', 'lidl|лідл|biedronka|jmp s\\.a|zabka|żabka|carrefour|auchan|kaufland|stokrotka|delikatesy|lewiatan|u jedrusia|katarzyna meus|automatspec|jacek zagdanski|piekarnia|cukiernia|сільпо|silpo|novus', 'tik|aldi|netto|dino|атб'],
  ['Їжа: Ресторани', 'mcdonald|kfc|burger king|restauracja|kebab|pizz|sushi|bistro|bar mleczny|subway|starbucks|costa coffee|cafe|kawiarnia|lodziarnia', ''],
  ['Транспорт: Громадський', 'jakdojade|unicard|skycash|mobilet|koleje|intercity|polregio|flixbus|укрзаліз', 'mpk|ztm|pkp'],
  ['Транспорт: Таксі', 'freenow', 'uber|ubr|bolt'],
  ['Транспорт', 'orlen|circle k|parking', 'shell|bp'],
  ['Житло: Оренда', 'm works|czynsz|оренда', ''],
  ['Житло: Комуналка', 'tauron|pgnig|wodociag', 'mpec'],
  ['Житло: Меблі і декор', 'jysk|ikea', ''],
  ['Житло: Побут', 'tedi|pepco|dm.drogerie', 'action|dm'],
  ['Догляд: Косметика', 'rossmann|hebe|notino', ''],
  ['Догляд: Салон', 'salon beauty|barber|fryzjer', ''],
  ['Здоров\'я: Аптека', 'apteka|аптек', 'doz'],
  ['Здоров\'я: Лікарі', 'medicover|luxmed|lux med|przychodnia', ''],
  ['Підписки', 'claude|anthropic|openai|chatgpt|apple|google|youtube|spotify|netflix|t.mobile|київстар|kyivstar|lifecell|vodafone|buki|duolingo|udemy|coursera', 'play|orange'],
  ['Розваги: Ігри', 'supercell|fs \\*supercell|playstation|xbox|epic games|riot|pubg|пабг', 'steam'],
  ['Розваги', 'shakers', 'pub'],
  ['Розваги: Події', 'cinema city|multikino|ticketmaster|ebilet', 'kino'],
  ['Речі: Одяг', 'sinsay|reserved|cropp|h&m|decathlon|deichmann|half price', 'zara|ccc'],
  ['Речі: Техніка', 'media expert|rtv euro|media markt|x.kom', ''],
  ['Інше', 'rankom|ubezpiecz|страхув|empik|photoaid|isic|www isic', '']
];

// Запасний варіант: код типу торговця (MCC), який надсилає банк.
const MCC_RULES = {
  'Їжа: Магазини': [5297, 5298, 5300, 5311, 5331, 5399, 5411, 5412, 5422, 5441, 5451, 5462, 5499, 5921],
  'Їжа: Ресторани': [5811, 5812, 5814],
  'Транспорт: Громадський': [4011, 4111, 4112, 4131],
  'Транспорт: Таксі': [4121],
  'Транспорт': [5541, 5542, 5983, 7523, 7538, 7542],
  'Житло: Комуналка': [4900],
  'Житло: Побут': [5200, 5251, 5719],
  'Житло: Меблі і декор': [5712, 5713, 5714],
  'Підписки': [4812, 4814, 4899, 5815, 5817, 5818, 5968, 8211, 8220, 8241, 8244, 8249, 8299],
  'Розваги: Ігри': [5816, 7993, 7994],
  'Розваги': [5813],
  'Розваги: Події': [7832, 7922, 7991, 7996, 7999],
  'Догляд: Косметика': [5977],
  'Догляд: Салон': [7230, 7298],
  'Здоров\'я: Аптека': [5122, 5912],
  'Здоров\'я: Лікарі': [8011, 8021, 8031, 8041, 8042, 8043, 8049, 8050, 8062, 8071, 8099],
  'Речі: Одяг': [5611, 5621, 5631, 5641, 5651, 5655, 5661, 5691, 5699, 5941],
  'Речі: Техніка': [5045, 5732, 5734, 5946],
  'Інше': [5942, 5943, 5944, 5945, 5947, 5992, 5994, 6300]
};
const MCC_CASH = [6010, 6011];

// ---------- Точки входу ----------

// GET не віддає жодних даних. Відповідь потрібна лише для перевірки адреси вебхука.
function doGet() {
  return fail_('unauthorized');
}

function doPost(e) {
  try {
    const payload = parseBody_(e);
    const hook = e.parameter && e.parameter.hook;

    if (hook) {
      if (!secretMatches_(hook, 'MONO_HOOK_SECRET')) return fail_('unauthorized');
      return withLock_(function () { return addMonobank_(payload); });
    }

    if (!secretMatches_(payload.token, 'APP_TOKEN')) return fail_('unauthorized');
    if (payload.action === 'list') return ok_(readAll_());
    // Курс тягнемо до блокування, щоб не затримувати вебхук Monobank.
    if (payload.action === 'capital') { fxRates_(); warmQuotes_(); }
    return withLock_(function () { return handleAction_(payload); });
  } catch (error) {
    // Помилки не записуються в таблицю, щоб сторонні запити не засмічували базу.
    console.error(error);
    return fail_(error.message);
  }
}

function handleAction_(p) {
  switch (p.action) {
    case 'delete': return deleteTx_(p);
    case 'edit': return editTx_(p);
    case 'split': return splitTx_(p);
    case 'setBudget': return setBudget_(p);
    case 'pkoPreview': return pkoPreview_(p);
    case 'pkoImport': return pkoImport_(p);
    case 'capital': return capitalRead_(p);
    case 'capitalHistory': return capitalHistory_();
    case 'saveAsset': return saveAsset_(p);
    case 'deleteAsset': return deleteAsset_(p);
    case 'addAssetOp': return addAssetOp_(p);
    case 'deleteAssetOp': return deleteAssetOp_(p);
    case 'setCushion': return setCushion_(p);
    case 'linkCushion': return linkCushion_(p);
    case 'saveCapitalSettings': return saveCapitalSettings_(p);
    case 'saveAwards': return saveAwards_(p);
    case 'removeAward': return removeAward_(p);
    case 'categorizeMany': return categorizeMany_(p);
  }
  if (p.source === 'pwa') return addFromApp_(p);
  throw new Error('invalid_request');
}

// ---------- Читання ----------

function readAll_() {
  const rows = txSheet_().getDataRange().getValues().slice(1)
    .filter(function (row) { return row[0] && row[0] !== 'ID'; });

  const balances = {};
  ACCOUNTS.forEach(function (name) { balances[name] = 0; });
  let total = 0;
  const timeZone = Session.getScriptTimeZone();

  const transactions = rows.map(function (row) {
    const type = row[2];
    const amount = toNumber_(row[3]) || 0;
    const from = row[4];
    const to = row[5];

    if (type === 'Expense') {
      if (from in balances) balances[from] -= amount;
      total -= amount;
    } else if (type === 'Income') {
      if (to in balances) balances[to] += amount;
      total += amount;
    } else if (type === 'Transfer') {
      if (from in balances) balances[from] -= amount;
      if (to in balances) balances[to] += amount;
      if (to === INVEST_ACCOUNT) total -= amount;
      if (from === INVEST_ACCOUNT) total += amount;
    }

    const isDate = row[1] instanceof Date;
    return {
      id: String(row[0]),
      date: isDate ? Utilities.formatDate(row[1], timeZone, "yyyy-MM-dd'T'HH:mm:ss") : String(row[1]),
      type: type, amount: amount, accountFrom: from, accountTo: to,
      category: normalizeCategory_(row[6]), description: String(row[7]),
      time: sheetDate_(row[1]).getTime() || 0
    };
  });

  transactions.sort(function (a, b) { return b.time - a.time; });
  transactions.forEach(function (tx) { delete tx.time; });

  return { balance: total.toFixed(2), balances: balances, transactions: transactions, budgets: readBudgets_(), canBulk: true };
}

// ---------- Операції ----------

function addFromApp_(p) {
  const type = requireType_(p.type);
  const accounts = requireAccounts_(type, p.accountFrom, p.accountTo);
  const id = /^[A-Za-z0-9_-]{8,64}$/.test(p.clientId || '') ? p.clientId : Utilities.getUuid();
  return appendOnce_([
    id, requireDate_(p.date), type, requirePositive_(p.amount),
    accounts.from, accounts.to,
    requireCategory_(p.category || 'Інше'), text_(p.description, 500)
  ]);
}

// ---------- Бюджети (місячні, за батьківською категорією) ----------

function readBudgets_() {
  const sheet = spreadsheet_().getSheetByName(BUDGETS_SHEET);
  const budgets = {};
  if (!sheet) return budgets;
  sheet.getDataRange().getValues().slice(1).forEach(function (row) {
    const limit = toNumber_(row[1]);
    if (row[0] && limit > 0) budgets[normalizeCategory_(row[0])] = limit;
  });
  return budgets;
}

// limit = 0 прибирає бюджет.
function setBudget_(p) {
  const category = requireCategory_(p.category);
  const limit = toNumber_(p.limit) === 0 ? 0 : requirePositive_(p.limit);
  const sheet = sheetWithHeader_(BUDGETS_SHEET, ['Category', 'Limit']);
  const rows = sheet.getDataRange().getValues();
  for (let i = rows.length - 1; i > 0; i--) {
    if (normalizeCategory_(rows[i][0]) === category) sheet.deleteRow(i + 1);
  }
  if (limit) sheet.appendRow([safeCell_(category), limit]);
  return ok_();
}

// ---------- Monobank ----------

// Суму в PLN беремо від банку, коли вона там є. Інакше лишається 0, доки ти не внесеш її через Inbox.
function addMonobank_(p) {
  const data = p.type === 'StatementItem' && p.data;
  const item = data && data.statementItem;
  if (!item || !item.id || !Number.isFinite(item.amount) || !Number.isFinite(item.time)) throw new Error('invalid_webhook');

  // Рух по банці дублює операцію з картки, тому записуємо тільки сторону картки.
  if (isJarAccount_(data.account)) return ok_({ skipped: 'jar' });

  const accountCurrency = accountCurrency_(data.account);
  const value = item.amount / 100;
  const isExpense = value < 0;
  const pln = plnAmount_(item, accountCurrency);
  const name = text_(item.description || 'Монобанк', 300);
  const comment = text_(item.comment, 150);
  const isCash = isExpense && MCC_CASH.indexOf(item.mcc) !== -1;
  const type = isCash ? 'Transfer' : isExpense ? 'Expense' : 'Income';
  const category = isCash ? 'Переказ' : categorize_(name, comment, type, item.mcc);

  return appendOnce_([
    String(item.id), new Date(item.time * 1000), type, pln,
    isExpense ? 'Monobank' : '', isCash ? 'Готівка' : isExpense ? '' : 'Monobank',
    category, name + ' (' + value + ' ' + (CURRENCY_NAMES[accountCurrency] || 'UAH') + ')' + (comment ? ' ' + comment : ''),
    pln ? AUTO_MARK : ''
  ]);
}

// amount — у валюті картки, operationAmount — у валюті покупки.
// Якщо картка злотова, беремо amount. Інакше operationAmount, але лише коли покупка в PLN
// і суми справді різні: так ми не приймемо гривні за злоті.
function plnAmount_(item, accountCurrency) {
  if (accountCurrency === PLN) return Math.abs(item.amount) / 100;
  const operation = item.operationAmount;
  if (item.currencyCode !== PLN || !isFinite(operation) || Math.abs(operation) === Math.abs(item.amount)) return 0;
  return Math.abs(operation) / 100;
}

function accountCurrency_(accountId) {
  const found = listProperty_('MONO_CURRENCIES').filter(function (pair) { return pair.split(':')[0] === accountId; })[0];
  return found ? Number(found.split(':')[1]) : 0;
}

// Порядок: доставка → твій аркуш Rules → як ти категоризував цього торговця раніше → вбудовані правила → MCC.
// data (необов'язково) — уже прочитані аркуші, щоб імпорт не читав таблицю для кожного рядка.
function categorize_(name, comment, type, mcc, data) {
  const text = (name + ' ' + comment).toLowerCase();
  if (type === 'Expense' && wordRegex_(DELIVERY_WORDS, '').test(text)) return 'Їжа: Ресторани';
  const builtIn = matchBuiltIn_(text);

  // Якщо твоя відповідь загальна («Підписки»), а вбудована точніша («Підписки: Зв'язок»), беремо точнішу.
  const refine = function (category) {
    return builtIn && builtIn.indexOf(category + ': ') === 0 ? builtIn : category;
  };

  if (type === 'Expense') {
    const own = matchOwnRule_(text, data);
    if (own) return refine(own);
  }
  const learned = learnedCategory_(name, type, data);
  if (learned) return refine(learned);

  if (type === 'Income') {
    if (wordRegex_(JAR_WORDS, '').test(text)) return 'Переказ';
    if (/wynagrodz|pensja|salary|зарплат/.test(text)) return 'Зарплата';
    if (/кешбек|кешбэк|відсотк/.test(text)) return 'Відсотки';
    if (/скасування|повернення|refund|zwrot/.test(text)) return 'Повернення';
    if (/^від:/.test(text)) return 'Переказ';
    return 'Інше';
  }
  if (builtIn) return builtIn;
  const byMcc = Object.keys(MCC_RULES).filter(function (c) { return MCC_RULES[c].indexOf(mcc) !== -1; })[0];
  return byMcc || CAT_UNKNOWN;
}

const LETTERS = 'a-z0-9а-яіїєґąćęłńóśźż';

function wordRegex_(starts, whole) {
  const parts = [];
  if (starts) parts.push('(?:' + starts + ')');
  if (whole) parts.push('(?:' + whole + ')(?![' + LETTERS + '])');
  return new RegExp('(?:^|[^' + LETTERS + '])(?:' + parts.join('|') + ')');
}

function matchBuiltIn_(text) {
  for (let i = 0; i < MERCHANT_RULES.length; i++) {
    const rule = MERCHANT_RULES[i];
    if (wordRegex_(rule[1], rule[2]).test(text)) return rule[0];
  }
  return '';
}

function ruleValues_() {
  const sheet = spreadsheet_().getSheetByName(RULES_SHEET);
  return sheet ? sheet.getDataRange().getValues() : [];
}

function matchOwnRule_(text, data) {
  const rows = (data ? data.rules : ruleValues_()).slice(1);
  for (let i = 0; i < rows.length; i++) {
    const keyword = String(rows[i][0]).trim().toLowerCase();
    if (!keyword || !rows[i][1]) continue;
    const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Короткі слова (до 4 літер) мають збігатися цілком, щоб «play» не ловило «playstation».
    const regex = keyword.length <= 4 ? wordRegex_('', escaped) : wordRegex_(escaped, '');
    if (regex.test(text)) return normalizeCategory_(rows[i][1]);
  }
  return '';
}

function merchantKey_(description) {
  return String(description).toLowerCase().split(' (')[0].trim();
}

// Найчастіша категорія серед 5 останніх підтверджених операцій із тією самою назвою.
function learnedCategory_(name, type, data) {
  const key = merchantKey_(name);
  if (!key) return '';
  const ignored = [CAT_PENDING, CAT_UNKNOWN, 'Корекція', ''];
  const rows = data ? data.tx : txSheet_().getDataRange().getValues();
  const recent = [];
  for (let i = rows.length - 1; i > 0 && recent.length < 5; i--) {
    const category = normalizeCategory_(rows[i][6]);
    if (rows[i][2] === type && toNumber_(rows[i][3]) > 0 && rows[i][8] !== AUTO_MARK && ignored.indexOf(category) === -1 &&
        merchantKey_(rows[i][7]) === key) recent.push(category);
  }
  const count = function (c) { return recent.filter(function (x) { return x === c; }).length; };
  return recent.reduce(function (best, c) { return !best || count(c) > count(best) ? c : best; }, '');
}

function listProperty_(name) {
  return String(PropertiesService.getScriptProperties().getProperty(name) || '').split(',').filter(Boolean);
}

function isJarAccount_(accountId) {
  if (!accountId) return false;
  if (listProperty_('MONO_JAR_IDS').indexOf(accountId) !== -1) return true;
  if (listProperty_('MONO_CARD_IDS').indexOf(accountId) !== -1) return false;
  // Невідомий рахунок (нова банка чи картка): оновлюємо списки, якщо токен ще є.
  const cache = CacheService.getScriptCache();
  if (!PropertiesService.getScriptProperties().getProperty('MONO_TOKEN') || cache.get('mono-sync')) return false;
  cache.put('mono-sync', '1', 90);
  try { syncMonoAccounts(); } catch (error) { console.error(error); return false; }
  return listProperty_('MONO_JAR_IDS').indexOf(accountId) !== -1;
}

// Рядки, створені операціями капіталу, змінюються лише разом із ними.
function requireOwnRow_(values) {
  if (values[4] === INVEST_ACCOUNT || values[5] === INVEST_ACCOUNT || String(values[0]).indexOf('inv-') === 0) {
    throw new Error('invalid_investment_row');
  }
}

function deleteTx_(p) {
  const found = findTx_(p.id);
  requireOwnRow_(found.values);
  found.sheet.deleteRow(found.rowNumber);
  return ok_();
}

function editTx_(p) {
  const found = findTx_(p.id);
  requireOwnRow_(found.values);
  const row = found.values.slice(0, 8);

  if (p.date !== undefined) row[1] = requireDate_(p.date);
  if (p.type !== undefined) row[2] = requireType_(p.type);
  if (p.amount !== undefined) row[3] = requirePositive_(p.amount);
  if (p.type !== undefined || p.accountFrom !== undefined || p.accountTo !== undefined) {
    const accounts = requireAccounts_(row[2],
      p.accountFrom !== undefined ? p.accountFrom : row[4],
      p.accountTo !== undefined ? p.accountTo : row[5]);
    row[4] = accounts.from;
    row[5] = accounts.to;
  }
  if (p.category !== undefined) row[6] = requireCategory_(p.category);
  if (p.description !== undefined) row[7] = text_(p.description, 500);

  found.sheet.getRange(found.rowNumber, 1, 1, 8).setValues([row.map(safeCell_)]);
  // Після твоєї правки рядок вважається перевіреним.
  if (found.values[8] === AUTO_MARK) found.sheet.getRange(found.rowNumber, 9, 1, 1).setValues([['']]);
  return ok_();
}

function splitTx_(p) {
  const found = findTx_(p.id);
  requireOwnRow_(found.values);
  const orig = found.values;
  const splits = p.splits;
  if (!Array.isArray(splits) || splits.length < 2 || splits.length > 30) throw new Error('invalid_split_count');

  // Спочатку перевіряємо всі частини, і лише потім змінюємо таблицю.
  const rows = splits.map(function (s) {
    return [
      Utilities.getUuid(), orig[1], orig[2], requirePositive_(s.amount), orig[4], orig[5],
      requireCategory_(s.category), text_(s.description || orig[7], 500)
    ];
  });
  const cents = function (value) { return Math.round(value * 100); };
  const sum = rows.reduce(function (acc, row) { return acc + cents(row[3]); }, 0);
  if (sum !== cents(toNumber_(orig[3]))) throw new Error('invalid_split_sum');

  rows.forEach(function (row) { found.sheet.appendRow(row.map(safeCell_)); });
  found.sheet.deleteRow(found.rowNumber);
  return ok_();
}

// Одна категорія для кількох операцій одразу (однакові торговці в Inbox).
function categorizeMany_(p) {
  const category = requireCategory_(p.category);
  const type = requireType_(p.type);
  if (type === 'Transfer' || !Array.isArray(p.ids) || !p.ids.length || p.ids.length > 200) throw new Error('invalid_ids');
  const wanted = {};
  p.ids.forEach(function (id) { wanted[String(id)] = true; });
  const sheet = txSheet_();
  // Категорія та сама для всіх, тож міняємо два діапазони одним записом, а не по рядку.
  const categoryCells = [];
  const markCells = [];
  sheet.getDataRange().getValues().forEach(function (row, index) {
    if (!index || !wanted[String(row[0])] || row[2] !== type) return;
    if (row[4] === INVEST_ACCOUNT || row[5] === INVEST_ACCOUNT) return;
    categoryCells.push('G' + (index + 1));
    // Категорію підтвердив ти, тож рядок може вчити наступні. Суму від банку це не змінює.
    if (row[8] === AUTO_MARK) markCells.push('I' + (index + 1));
  });
  if (categoryCells.length) sheet.getRangeList(categoryCells).setValue(safeCell_(category));
  if (markCells.length) sheet.getRangeList(markCells).setValue('');
  const changed = categoryCells.length;
  return ok_({ changed: changed });
}

// ---------- Допоміжні функції ----------

// Апостроф змушує таблицю лишити значення текстом, а не перетворити його на дату чи число.
function textCell_(value) { return value === '' ? '' : '\'' + value; }

// Додає кілька рядків одним записом.
function appendRows_(sheet, rows) {
  if (!rows.length) return;
  sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, rows[0].length)
    .setValues(rows.map(function (row) { return row.map(safeCell_); }));
}

function sheetWithHeader_(name, header) {
  let sheet = spreadsheet_().getSheetByName(name);
  if (!sheet) {
    sheet = spreadsheet_().insertSheet(name);
    sheet.appendRow(header);
  }
  return sheet;
}

// Дати в таблиці бувають датами або текстом «30.11.2026 00:00:00» (давні імпорти).
function sheetDate_(value) {
  if (value instanceof Date) return value;
  const dotted = String(value).match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
  if (dotted) return new Date(+dotted[3], dotted[2] - 1, +dotted[1], +(dotted[4] || 0), +(dotted[5] || 0));
  return new Date(value);
}

function appendOnce_(row) {
  const sheet = txSheet_();
  const last = sheet.getLastRow();
  const exists = last > 0 && sheet.getRange(1, 1, last, 1).getValues().some(function (r) { return String(r[0]) === String(row[0]); });
  if (!exists) sheet.appendRow(row.map(safeCell_));
  return ok_({ id: row[0], duplicate: exists });
}

function findTx_(id) {
  const sheet = txSheet_();
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (id && String(data[i][0]) === String(id)) return { sheet: sheet, rowNumber: i + 1, values: data[i] };
  }
  throw new Error('invalid_id_not_found');
}

// Текст, схожий на формулу, зберігаємо як звичайний текст.
function safeCell_(value) {
  return typeof value === 'string' && /^[=+\-@]/.test(value) ? "'" + value : value;
}

function toNumber_(value) {
  if (typeof value === 'number') return value;
  const cleaned = String(value === undefined || value === null ? '' : value).replace(/\s/g, '').replace(',', '.');
  return cleaned === '' ? NaN : Number(cleaned);
}

function requirePositive_(value) {
  const n = toNumber_(value);
  if (!isFinite(n) || n <= 0 || n > 1e9) throw new Error('invalid_amount');
  return Math.round(n * 100) / 100;
}

function requireType_(type) {
  if (TYPES.indexOf(type) === -1) throw new Error('invalid_type');
  return type;
}

function requireAccounts_(type, from, to) {
  const result = { from: type === 'Income' ? '' : from, to: type === 'Expense' ? '' : to };
  if (type !== 'Income' && ACCOUNTS.indexOf(result.from) === -1) throw new Error('invalid_account_from');
  if (type !== 'Expense' && ACCOUNTS.indexOf(result.to) === -1) throw new Error('invalid_account_to');
  if (type === 'Transfer' && result.from === result.to) throw new Error('invalid_same_account');
  return result;
}

function normalizeCategory_(value) {
  const name = String(value === undefined || value === null ? '' : value);
  return Object.prototype.hasOwnProperty.call(CATEGORY_ALIASES, name) ? CATEGORY_ALIASES[name] : name;
}

function requireCategory_(value) {
  return normalizeCategory_(requireText_(value, 'category', 60));
}

function requireDate_(value) {
  const date = value ? new Date(value) : new Date();
  if (isNaN(date.getTime())) throw new Error('invalid_date');
  return date;
}

function text_(value, maxLength) {
  return String(value === undefined || value === null ? '' : value).slice(0, maxLength);
}

function requireText_(value, name, maxLength) {
  const result = text_(value, maxLength).trim();
  if (!result) throw new Error('invalid_' + name);
  return result;
}

function parseBody_(e) {
  let body = null;
  try { body = JSON.parse(e.postData.contents); } catch (error) { /* нижче */ }
  if (!body || typeof body !== 'object') throw new Error('invalid_json');
  return body;
}

function secretMatches_(given, propertyName) {
  const expected = PropertiesService.getScriptProperties().getProperty(propertyName);
  return Boolean(expected) && typeof given === 'string' && given === expected;
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const result = fn();
    SpreadsheetApp.flush();
    return result;
  } finally {
    lock.releaseLock();
  }
}

function spreadsheet_() { return SpreadsheetApp.getActiveSpreadsheet(); }
function txSheet_() { return spreadsheet_().getSheetByName(TX_SHEET); }

function ok_(data) { return json_(Object.assign({ status: 'success' }, data)); }
function fail_(message) { return json_({ status: 'error', message: message }); }
function json_(body) {
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}

// ---------- Запускаються вручну з редактора ----------

/** Створює секрети (лише відсутні) і друкує їх у журналі виконання. */
function setupSecrets() {
  const props = PropertiesService.getScriptProperties();
  ['APP_TOKEN', 'MONO_HOOK_SECRET'].forEach(function (name) {
    if (!props.getProperty(name)) {
      props.setProperty(name, (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''));
    }
  });
  props.deleteProperty('PLAID_ACCESS_TOKEN');
  Logger.log('APP_TOKEN (введи в застосунку на телефоні): ' + props.getProperty('APP_TOKEN'));
}

/** Перемикає вебхук Monobank на захищену адресу. */
function setMonobankWebhook() {
  const props = PropertiesService.getScriptProperties();
  const token = props.getProperty('MONO_TOKEN');
  const url = props.getProperty('WEBAPP_URL');
  const secret = props.getProperty('MONO_HOOK_SECRET');
  if (!token || !url || !secret) throw new Error('Заповни MONO_TOKEN, WEBAPP_URL і запусти setupSecrets');
  const response = UrlFetchApp.fetch('https://api.monobank.ua/personal/webhook', {
    method: 'post',
    contentType: 'application/json',
    headers: { 'X-Token': token },
    payload: JSON.stringify({ webHookUrl: url + '?hook=' + secret }),
    muteHttpExceptions: true
  });
  Logger.log(response.getResponseCode() + ' ' + response.getContentText());
}

/** Запам'ятовує, які рахунки Monobank є картками, а які банками. Потрібен MONO_TOKEN. */
function syncMonoAccounts() {
  const props = PropertiesService.getScriptProperties();
  const token = props.getProperty('MONO_TOKEN');
  if (!token) throw new Error('Заповни MONO_TOKEN у властивостях сценарію');
  const response = UrlFetchApp.fetch('https://api.monobank.ua/personal/client-info', {
    headers: { 'X-Token': token },
    muteHttpExceptions: true
  });
  if (response.getResponseCode() !== 200) {
    throw new Error('Monobank: ' + response.getResponseCode() + ' ' + response.getContentText());
  }
  const info = JSON.parse(response.getContentText());
  const ids = function (list) { return (list || []).map(function (x) { return x.id; }); };
  const cards = ids(info.accounts);
  const jars = ids(info.jars);
  props.setProperty('MONO_CARD_IDS', cards.join(','));
  props.setProperty('MONO_JAR_IDS', jars.join(','));
  props.setProperty('MONO_CURRENCIES', (info.accounts || []).map(function (a) { return a.id + ':' + a.currencyCode; }).join(','));
  Logger.log('Карток і рахунків: ' + cards.length + ', банок: ' + jars.length);
}
