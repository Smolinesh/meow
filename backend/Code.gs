/**
 * Finance PWA — бекенд (Google Apps Script Web App).
 *
 * Секретів у цьому файлі немає: вони лежать у Script Properties.
 *   APP_TOKEN         — ключ доступу застосунку (створює setupSecrets)
 *   MONO_HOOK_SECRET  — секрет в адресі вебхука Monobank (створює setupSecrets)
 *   MONO_TOKEN        — токен Monobank API (вносиш вручну, потрібен лише для setMonobankWebhook)
 *   WEBAPP_URL        — адреса деплою …/exec (вносиш вручну, потрібна лише для setMonobankWebhook)
 */

const TX_SHEET = 'Transactions';
const RULES_SHEET = 'Rules';
const ACCOUNTS = ['PKO', 'Monobank', 'Готівка', 'Скарбничка'];
const TYPES = ['Expense', 'Income', 'Transfer'];
const CAT_PENDING = '⚠️ Очікує конвертації';
const CAT_UNSORTED = 'Нерозподілене';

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
    return withLock_(function () { return handleAction_(payload); });
  } catch (error) {
    // Помилки не записуються в таблицю, щоб сторонні запити не засмічували базу.
    console.error(error);
    return fail_(error.message);
  }
}

function handleAction_(p) {
  switch (p.action) {
    case 'addRule': return addRule_(p);
    case 'deleteRule': return deleteRule_(p);
    case 'delete': return deleteTx_(p);
    case 'edit': return editTx_(p);
    case 'split': return splitTx_(p);
  }
  if (p.source === 'pwa') return addFromApp_(p);
  if (p.source === 'apple') return addFromApple_(p);
  throw new Error('invalid_request');
}

// ---------- Читання ----------

function readAll_() {
  const rows = txSheet_().getDataRange().getValues().slice(1)
    .filter(function (row) { return row[0] && row[0] !== 'ID'; });

  const balances = {};
  ACCOUNTS.forEach(function (name) { balances[name] = 0; });
  let total = 0;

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
    }

    const isDate = row[1] instanceof Date;
    return {
      id: String(row[0]),
      date: isDate ? Utilities.formatDate(row[1], Session.getScriptTimeZone(), "yyyy-MM-dd'T'HH:mm:ss") : String(row[1]),
      type: type, amount: amount, accountFrom: from, accountTo: to,
      category: String(row[6]), description: String(row[7]),
      time: (isDate ? row[1] : new Date(row[1])).getTime() || 0
    };
  });

  transactions.sort(function (a, b) { return b.time - a.time; });
  transactions.forEach(function (tx) { delete tx.time; });

  const rulesSheet = spreadsheet_().getSheetByName(RULES_SHEET);
  const rules = !rulesSheet ? [] : rulesSheet.getDataRange().getValues().slice(1)
    .filter(function (row) { return row[0]; })
    .map(function (row) { return { keyword: String(row[0]), category: String(row[1]) }; });

  return { balance: total.toFixed(2), balances: balances, transactions: transactions, rules: rules };
}

// ---------- Правила ----------

function addRule_(p) {
  const keyword = requireText_(p.keyword, 'keyword', 100).toLowerCase();
  const category = requireText_(p.category, 'category', 60);
  rulesSheet_().appendRow([safeCell_(keyword), safeCell_(category)]);
  return ok_();
}

function deleteRule_(p) {
  const sheet = rulesSheet_();
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(p.keyword)) {
      sheet.deleteRow(i + 1);
      return ok_();
    }
  }
  throw new Error('invalid_rule_not_found');
}

// ---------- Операції ----------

function addFromApp_(p) {
  const type = requireType_(p.type);
  const accounts = requireAccounts_(type, p.accountFrom, p.accountTo);
  const id = /^[A-Za-z0-9_-]{8,64}$/.test(p.clientId || '') ? p.clientId : Utilities.getUuid();
  return appendOnce_([
    id, requireDate_(p.date), type, requirePositive_(p.amount),
    accounts.from, accounts.to,
    requireText_(p.category || 'Інше', 'category', 60), text_(p.description, 500)
  ]);
}

function addFromApple_(p) {
  const type = p.type === 'Income' ? 'Income' : 'Expense';
  const merchant = text_(p.merchant || 'Невідомий продавець', 200);
  return appendOnce_([
    Utilities.getUuid(), new Date(), type, requirePositive_(Math.abs(toNumber_(p.amount))),
    type === 'Expense' ? 'PKO' : '', type === 'Income' ? 'PKO' : '',
    categoryByRules_(merchant), merchant
  ]);
}

// Сума в PLN лишається 0, доки ти не внесеш її вручну через Inbox.
function addMonobank_(p) {
  const item = p.type === 'StatementItem' && p.data && p.data.statementItem;
  if (!item || !item.id || !isFinite(item.amount) || !isFinite(item.time)) throw new Error('invalid_webhook');
  const uah = item.amount / 100;
  const isExpense = uah < 0;
  return appendOnce_([
    String(item.id), new Date(item.time * 1000), isExpense ? 'Expense' : 'Income', 0,
    isExpense ? 'Monobank' : '', isExpense ? '' : 'Monobank',
    CAT_PENDING, text_(item.description || 'Монобанк', 300) + ' (' + uah + ' UAH)'
  ]);
}

function deleteTx_(p) {
  const found = findTx_(p.id);
  found.sheet.deleteRow(found.rowNumber);
  return ok_();
}

function editTx_(p) {
  const found = findTx_(p.id);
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
  if (p.category !== undefined) row[6] = requireText_(p.category, 'category', 60);
  if (p.description !== undefined) row[7] = text_(p.description, 500);

  found.sheet.getRange(found.rowNumber, 1, 1, 8).setValues([row.map(safeCell_)]);
  return ok_();
}

function splitTx_(p) {
  const found = findTx_(p.id);
  const orig = found.values;
  const splits = p.splits;
  if (!Array.isArray(splits) || splits.length < 2 || splits.length > 30) throw new Error('invalid_split_count');

  // Спочатку перевіряємо всі частини, і лише потім змінюємо таблицю.
  const rows = splits.map(function (s) {
    return [
      Utilities.getUuid(), orig[1], orig[2], requirePositive_(s.amount), orig[4], orig[5],
      requireText_(s.category, 'category', 60), text_(s.description || orig[7], 500)
    ];
  });
  const cents = function (value) { return Math.round(value * 100); };
  const sum = rows.reduce(function (acc, row) { return acc + cents(row[3]); }, 0);
  if (sum !== cents(toNumber_(orig[3]))) throw new Error('invalid_split_sum');

  rows.forEach(function (row) { found.sheet.appendRow(row.map(safeCell_)); });
  found.sheet.deleteRow(found.rowNumber);
  return ok_();
}

// ---------- Допоміжні функції ----------

function appendOnce_(row) {
  const sheet = txSheet_();
  const exists = sheet.getDataRange().getValues().some(function (r) { return String(r[0]) === row[0]; });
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

function categoryByRules_(merchant) {
  const sheet = spreadsheet_().getSheetByName(RULES_SHEET);
  if (!sheet) return CAT_UNSORTED;
  const lower = merchant.toLowerCase();
  const match = sheet.getDataRange().getValues().slice(1)
    .find(function (r) { return r[0] && lower.indexOf(String(r[0]).toLowerCase()) !== -1; });
  return match ? String(match[1]) : CAT_UNSORTED;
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
function rulesSheet_() {
  return spreadsheet_().getSheetByName(RULES_SHEET) || spreadsheet_().insertSheet(RULES_SHEET);
}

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
