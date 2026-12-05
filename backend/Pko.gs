/**
 * Meow — імпорт виписки PKO (CSV розбирає застосунок, тут перевірка, категорії та запис).
 *
 * Аркуш BankImports пам'ятає кожен уже оброблений рядок виписки, тому ту саму виписку
 * (чи виписки, що перетинаються) можна імпортувати повторно без дублів.
 */

const IMPORTS_SHEET = 'BankImports';
const IMPORTS_HEADER = ['Key', 'TxID', 'Date', 'Amount'];
const PKO_ACCOUNT = 'PKO';
const SAVINGS_ACCOUNT = 'Скарбничка';
const CASH_ACCOUNT = 'Готівка';
const MAX_STATEMENT_ROWS = 1500;
// На скільки днів може відрізнятися дата в операції, яку ти вже вніс сам.
const MATCH_DAYS = 3;

function pkoPreview_(p) {
  const plan = pkoPlan_(p.rows);
  return ok_({ items: plan.items.map(pkoPublic_), balance: plan.balance, lastDate: plan.lastDate });
}

function pkoPlan_(rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > MAX_STATEMENT_ROWS) throw new Error('invalid_statement');
  const txRows = txSheet_().getDataRange().getValues();
  const data = { tx: txRows, rules: ruleValues_() };

  const registry = {};
  const importsSheet = spreadsheet_().getSheetByName(IMPORTS_SHEET);
  (importsSheet ? importsSheet.getDataRange().getValues().slice(1) : []).forEach(function (row) {
    registry[String(row[0])] = String(row[1]);
  });
  const existing = {};
  txRows.slice(1).forEach(function (row) { if (row[0]) existing[String(row[0])] = true; });

  const seen = {};
  const items = rows.map(function (raw) {
    const item = pkoItem_(raw);
    if (item.status) return item;
    if (seen[item.key]) { item.status = 'repeat'; return item; }
    seen[item.key] = true;
    if (item.key in registry) item.status = existing[registry[item.key]] ? 'imported' : 'removed';
    return item;
  });

  pkoMatch_(items, txRows, registry);
  items.forEach(function (item) {
    if (item.status) return;
    item.status = 'new';
  });
  items.forEach(function (item) {
    if (item.type !== 'Expense' && item.type !== 'Income') return;
    item.category = categorize_(item.name, item.comment, item.type, undefined, data);
  });

  return { items: items, balance: pkoBalance_(txRows), lastDate: pkoLastDate_(txRows), txRows: txRows };
}

// Один рядок виписки → майбутня операція.
function pkoItem_(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('invalid_statement');
  const amount = Number(raw.amount);
  if (!isFinite(amount) || Math.abs(amount) > 1e9) throw new Error('invalid_amount');
  const day = function (value) { return /^\d{4}-\d{2}-\d{2}$/.test(value || '') ? value : ''; };
  const booked = day(raw.booked);
  const date = day(raw.done) || day(raw.value) || booked;
  if (!date) throw new Error('invalid_date');

  const kind = text_(raw.type, 80);
  const merchant = text_(raw.merchant, 200).trim();
  const party = text_(raw.party, 120).trim();
  const title = text_(raw.title, 200).trim();
  const saldo = raw.saldo === null || raw.saldo === undefined || raw.saldo === '' ? null : Number(raw.saldo);
  const cents = Math.round(amount * 100);
  const isOut = cents < 0;
  const autosave = /autooszcz/i.test(kind + ' ' + title);
  // «bankomat», «w bankomacie», «wpłatomat»
  const cash = /bankoma|wpłatom|wpłata gotówk/i.test(kind);

  const item = {
    key: pkoKey_([booked, day(raw.value), kind, cents, saldo === null ? '' : Math.round(saldo * 100)]),
    date: date, booked: booked, amount: cents / 100,
    description: (merchant || [party, title].filter(Boolean).join(' — ') || kind || 'PKO').slice(0, 200),
    name: merchant || party || title || kind,
    comment: merchant ? '' : title,
    autosave: autosave,
    type: isOut ? 'Expense' : 'Income',
    accountFrom: isOut ? PKO_ACCOUNT : '',
    accountTo: isOut ? '' : PKO_ACCOUNT,
    category: ''
  };
  if (autosave || cash) {
    const other = autosave ? SAVINGS_ACCOUNT : CASH_ACCOUNT;
    item.type = 'Transfer';
    item.accountFrom = isOut ? PKO_ACCOUNT : other;
    item.accountTo = isOut ? other : PKO_ACCOUNT;
    item.category = 'Переказ';
  }

  if (!booked || saldo === null || !isFinite(saldo)) item.status = 'pending';
  else if (String(raw.currency || 'PLN') !== 'PLN') item.status = 'unsupported';
  else if (!cents) item.status = 'unsupported';
  return item;
}

function pkoKey_(parts) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, parts.join('|'), Utilities.Charset.UTF_8);
  return bytes.map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}

function dayNumber_(date) {
  return Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 864e5);
}

const isoDay_ = function (text) { return Math.round(Date.parse(text + 'T00:00:00Z') / 864e5); };

// Шукає операції, які ти вже вніс (вручну чи давнім імпортом): той самий напрямок і сума, близька дата.
// Кожна операція в таблиці може пояснити лише один рядок виписки.
function pkoMatch_(items, txRows, registry) {
  const linked = {};
  Object.keys(registry).forEach(function (key) { linked[registry[key]] = true; });
  const candidates = txRows.slice(1).filter(function (row) {
    return row[0] && !linked[String(row[0])] && CORRECTION_CATEGORIES.indexOf(String(row[6])) === -1 &&
      (row[4] === PKO_ACCOUNT || row[5] === PKO_ACCOUNT);
  }).map(function (row) {
    const date = sheetDate_(row[1]);
    return {
      id: String(row[0]), day: dayNumber_(date), cents: Math.round((toNumber_(row[3]) || 0) * 100),
      out: row[4] === PKO_ACCOUNT, category: normalizeCategory_(row[6]), description: String(row[7])
    };
  });

  const pairs = [];
  items.forEach(function (item, index) {
    if (item.status) return;
    const cents = Math.round(Math.abs(item.amount) * 100);
    const word = String(item.name).toLowerCase().split(/\s+/).filter(function (w) { return w.length > 3; })[0];
    candidates.forEach(function (c) {
      if (c.cents !== cents || c.out !== (item.amount < 0)) return;
      const diff = Math.min(Math.abs(c.day - isoDay_(item.date)), Math.abs(c.day - isoDay_(item.booked)) + 0.5);
      if (!(diff <= MATCH_DAYS)) return;
      const similar = word && c.description.toLowerCase().indexOf(word) !== -1;
      pairs.push({ index: index, candidate: c, score: diff * 10 - (similar ? 5 : 0) });
    });
  });

  pairs.sort(function (a, b) { return a.score - b.score || a.index - b.index; });
  const used = {};
  pairs.forEach(function (pair) {
    const item = items[pair.index];
    if (item.status || used[pair.candidate.id]) return;
    used[pair.candidate.id] = true;
    item.status = 'duplicate';
    const c = pair.candidate;
    item.match = {
      id: c.id, category: c.category, description: c.description,
      date: new Date(c.day * 864e5).toISOString().slice(0, 10)
    };
  });
}

function pkoBalance_(txRows) {
  const cents = txRows.slice(1).reduce(function (sum, row) {
    const value = Math.round((toNumber_(row[3]) || 0) * 100);
    if (row[2] !== 'Income' && row[4] === PKO_ACCOUNT) sum -= value;
    if (row[2] !== 'Expense' && row[5] === PKO_ACCOUNT) sum += value;
    return sum;
  }, 0);
  return cents / 100;
}

// Дата останньої операції PKO (корекції не рахуються).
function pkoLastDate_(txRows) {
  const days = txRows.slice(1).filter(function (row) {
    return row[0] && (row[4] === PKO_ACCOUNT || row[5] === PKO_ACCOUNT) &&
      CORRECTION_CATEGORIES.indexOf(String(row[6])) === -1;
  }).map(function (row) { return dayNumber_(sheetDate_(row[1])); }).filter(isFinite);
  return days.length ? new Date(Math.max.apply(null, days) * 864e5).toISOString().slice(0, 10) : '';
}

function pkoPublic_(item) {
  const result = {};
  ['key', 'status', 'date', 'booked', 'amount', 'type', 'accountFrom', 'accountTo', 'category', 'description', 'autosave', 'match']
    .forEach(function (name) { if (item[name] !== undefined) result[name] = item[name]; });
  return result;
}

function noonOf_(day) {
  const parts = day.split('-').map(Number);
  return new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
}

// selected — ключі рядків, які треба додати. autosave — чи переносити автозаощадження.
// correctTo — залишок із виписки, до якого вирівняти PKO (необов'язково).
function pkoImport_(p) {
  const plan = pkoPlan_(p.rows);
  const selected = {};
  (Array.isArray(p.selected) ? p.selected : []).forEach(function (key) { selected[String(key)] = true; });
  const canAdd = { 'new': true, duplicate: true, removed: true };

  const txRows = [];
  const registry = [];
  const remember = function (item, txId) { registry.push([item.key, txId, noonOf_(item.date), item.amount]); };
  const savings = [];
  let linked = 0;

  plan.items.forEach(function (item) {
    if (item.autosave) {
      if (p.autosave && item.status === 'new') savings.push(item);
      else if (item.status === 'duplicate') { remember(item, item.match.id); linked++; }
      return;
    }
    if (selected[item.key] && canAdd[item.status]) {
      const id = 'pko-' + item.key + (item.status === 'removed' ? '-' + Utilities.getUuid().slice(0, 4) : '');
      txRows.push([id, noonOf_(item.date), item.type, Math.abs(item.amount), item.accountFrom, item.accountTo,
        item.category || CAT_UNKNOWN, item.description, '']);
      remember(item, id);
    } else if (item.status === 'duplicate') {
      // Ти залишив свій запис: наступного разу цей рядок уже не пропонуватиметься.
      remember(item, item.match.id);
      linked++;
    }
  });

  // Дрібні автозаощадження записуються одним переказом, щоб не засмічувати стрічку.
  let autosaved = 0;
  if (savings.length) {
    const cents = savings.reduce(function (sum, item) { return sum + Math.round(item.amount * 100); }, 0);
    const last = savings.map(function (item) { return item.date; }).sort().pop();
    let id = '';
    if (cents) {
      id = 'pko-auto-' + pkoKey_(savings.map(function (item) { return item.key; }).sort());
      txRows.push([id, noonOf_(last), 'Transfer', Math.abs(cents) / 100,
        cents < 0 ? PKO_ACCOUNT : SAVINGS_ACCOUNT, cents < 0 ? SAVINGS_ACCOUNT : PKO_ACCOUNT,
        'Переказ', 'Autooszczędzanie: ' + savings.length + ' операцій', '']);
    }
    savings.forEach(function (item) { remember(item, id); });
    autosaved = -cents / 100;
  }

  txRows.sort(function (a, b) { return a[1] - b[1]; });
  const added = txRows.length;

  let correction = 0;
  if (p.correctTo !== undefined && p.correctTo !== null) {
    const target = Number(p.correctTo);
    if (!isFinite(target) || Math.abs(target) > 1e9) throw new Error('invalid_amount');
    const lastBooked = plan.items.map(function (item) { return item.booked; }).sort().pop();
    // Стара виписка не знає про новіші операції, тож вирівнювати до неї не можна.
    if (plan.lastDate && plan.lastDate > lastBooked) throw new Error('invalid_stale_statement');
    const balance = pkoBalance_(plan.txRows.concat(txRows));
    correction = Math.round((target - balance) * 100) / 100;
    if (correction) {
      txRows.push(['pko-fix-' + Utilities.getUuid().slice(0, 12), new Date(), correction > 0 ? 'Income' : 'Expense',
        Math.abs(correction), correction < 0 ? PKO_ACCOUNT : '', correction > 0 ? PKO_ACCOUNT : '',
        'Корекція', 'Корекція балансу за випискою PKO', '']);
    }
  }

  // Спочатку операції: якщо щось зірветься, рядок радше запропонується ще раз, ніж загубиться.
  appendRows_(txSheet_(), txRows);
  if (registry.length) appendRows_(sheetWithHeader_(IMPORTS_SHEET, IMPORTS_HEADER), registry);

  return ok_({
    added: added, linked: linked, autosaved: autosaved, correction: correction,
    balance: pkoBalance_(txSheet_().getDataRange().getValues())
  });
}
