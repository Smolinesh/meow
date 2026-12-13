'use strict';

// ===================== Налаштування =====================

const WEB_APP_URL = 'https://script.google.com/macros/s/AKfycbyUYcXCmaaLYy6LulCMbLJDl2aVfF2qdmZITp-MoNptHnH9CvJX2ndKzib4XAOta9r6Iw/exec';
const MAX_PIN_ATTEMPTS = 5;
const LOCK_AFTER_MS = 5 * 60 * 1000;
// Без обмеження завислий запит тримав би кнопки заблокованими, а чергу офлайн-операцій зупиненою.
const API_TIMEOUT_MS = 45 * 1000;

const STORE = {
    token: 'ft.token', pin: 'ft.pin', fails: 'ft.fails', passkey: 'ft.passkey',
    queue: 'offlineTxQueue', wallets: 'ft.wallets', testMode: 'ft.testmode', recap: 'ft.recap'
};

const ACCOUNTS = {
    'PKO': { label: 'PKO Bank', balanceId: 'bal-pko' },
    'Monobank': { label: 'Monobank', balanceId: 'bal-mono' },
    'Готівка': { label: 'Готівка', balanceId: 'bal-cash' },
    'Скарбничка': { label: 'Скарбничка', balanceId: 'bal-jar' }
};
const SPENDING_ACCOUNTS = ['PKO', 'Monobank', 'Готівка'];

// Категорії витрат: батьківська → підкатегорії. У таблиці зберігається як «Їжа: Магазини».
const EXPENSE_TREE = {
    'Їжа': { icon: 'apple', color: '#cf6a14', subs: { 'Магазини': 'cart', 'Ресторани': 'burger' } },
    'Транспорт': { icon: 'bus', color: '#138a7a', subs: { 'Громадський': 'bus', 'Таксі': 'taxi' } },
    'Житло': { icon: 'house', color: '#4a63cf', subs: { 'Оренда': 'key', 'Побут': 'spray' } },
    'Підписки': { icon: 'phone', color: '#cf4283', subs: { 'Зв\'язок': 'phone' } },
    'Розваги': { icon: 'ticket', color: '#8855cc', subs: { 'Ігри': 'gamepad', 'Події': 'film' } },
    'Догляд': { icon: 'scissors', color: '#1f86b8', subs: { 'Косметика': 'bottle', 'Салон': 'comb' } },
    'Здоров\'я': { icon: 'heart', color: '#d0443a', subs: { 'Аптека': 'pill', 'Лікарі': 'medic' } },
    'Речі': { icon: 'shirt', color: '#8a6850', subs: { 'Одяг': 'shirt', 'Техніка': 'laptop' } },
    'Подарунки': { icon: 'gift', color: '#a3760a', subs: {} },
    'Інше': { icon: 'box', color: '#6d727c', subs: {} }
};
const INCOME_CATS = ['Зарплата', 'Підробіток', 'Подарунок', 'Відсотки', 'Повернення', 'Переказ', 'Інше'];
const INCOME_COLORS = { 'Зарплата': '#23854c', 'Підробіток': '#138a7a', 'Подарунок': '#cf4283', 'Відсотки': '#a3760a', 'Повернення': '#1f86b8', 'Переказ': '#6d727c', 'Інше': '#8855cc' };
// Власні кольори підкатегорій, щоб у розбивці вони не були одного кольору.
const SUB_COLORS = {
    'Їжа: Магазини': '#cf6a14', 'Їжа: Ресторани': '#d0443a',
    'Транспорт: Громадський': '#138a7a', 'Транспорт: Таксі': '#a87800',
    'Житло: Оренда': '#4a63cf', 'Житло: Побут': '#d6701a',
    'Розваги: Ігри': '#8855cc', 'Розваги: Події': '#cf4283',
    'Догляд: Косметика': '#cf4283', 'Догляд: Салон': '#1f86b8',
    'Здоров\'я: Аптека': '#23854c', 'Здоров\'я: Лікарі': '#d0443a',
    'Речі: Одяг': '#8a6850', 'Речі: Техніка': '#4b6584'
};
// Об'єднані підкатегорії: таблиця й правила Monobank ще пишуть стару назву, а на екрані вона вже спільна.
const CATEGORY_RENAMES = { 'Житло: Комуналка': 'Житло: Оренда', 'Житло: Меблі і декор': 'Житло: Побут' };
const currentCategory = category => CATEGORY_RENAMES[category] || category;
const expenseColor = category => SUB_COLORS[category] || (EXPENSE_TREE[splitCategory(category)[0]] || EXPENSE_TREE['Інше']).color;
const EXTRA_ICONS = {
    'Зарплата': 'cash', 'Підробіток': 'briefcase', 'Відсотки': 'trend', 'Подарунок': 'gift', 'Повернення': 'back', 'Переказ': 'swap',
    'Корекція': 'wrench', 'Корекція балансу': 'wrench', '⚠️ Очікує конвертації': 'hourglass', 'Нерозподілене': 'question'
};
const INBOX_CATS = ['Нерозподілене', '⚠️ Очікує конвертації'];
const CORRECTION_CATS = ['Корекція', 'Корекція балансу'];
const NO_SUB = 'Без підкатегорії';

const UK_DAYS = ['неділя', 'понеділок', 'вівторок', 'середа', 'четвер', 'п\'ятниця', 'субота'];
// ===================== Утиліти =====================

const $ = id => document.getElementById(id);
const show = (el, visible) => el.classList.toggle('hidden', !visible);
// «6 262,00»: пробіл між тисячами й кома, як в інвестиціях.
const amountFormat = new Intl.NumberFormat('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtNumber = num => amountFormat.format(Number(num) || 0);
const fmt = num => fmtNumber(num) + ' PLN';
const round2 = num => Math.round(num * 100) / 100;
function splitCategory(category) {
    const text = String(category || 'Інше');
    const at = text.indexOf(': ');
    return at < 0 ? [text, ''] : [text.slice(0, at), text.slice(at + 2)];
}
const joinCategory = (parent, sub) => sub ? `${parent}: ${sub}` : parent;
function getIcon(category) {
    if (EXTRA_ICONS[category]) return EXTRA_ICONS[category];
    const [parent, sub] = splitCategory(category);
    const group = EXPENSE_TREE[parent];
    return group ? group.subs[sub] || group.icon : 'card';
}
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' };
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ESCAPES[ch]);
const option = (value, label = value) => `<option value="${esc(value)}">${esc(label)}</option>`;

function newId() {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
}

function readList(key) {
    try { return JSON.parse(localStorage.getItem(key)) || []; } catch { return []; }
}
const writeList = (key, list) => localStorage.setItem(key, JSON.stringify(list));

// Дата для поля вводу «2026-12-06»: та сама, що isoDay у period.js.
const toDateInput = isoDay;

// Час «як на годиннику», без поясу: інакше дата зсувається, коли пояс телефона й таблиці різні.
function toWallClock(date) {
    const pad = n => String(n).padStart(2, '0');
    return `${toDateInput(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

// Дати розбираються тисячі разів за оновлення (списки, статистика, пошук), тому розібране запам'ятовуємо.
const parsedDates = new Map();

function parseTxDate(value) {
    const text = String(value || '');
    let time = parsedDates.get(text);
    if (time === undefined) {
        const dotted = text.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
        const date = dotted ? new Date(+dotted[3], dotted[2] - 1, +dotted[1], +(dotted[4] || 0), +(dotted[5] || 0)) : new Date(text);
        // Дату, яку не вдалося прочитати, не запам'ятовуємо: вона дорівнює «зараз».
        if (isNaN(date)) return new Date();
        time = date.getTime();
        if (parsedDates.size > 50000) parsedDates.clear();
        parsedDates.set(text, time);
    }
    return new Date(time);
}

// ===================== API =====================

class ServerError extends Error {}

async function api(payload, token = localStorage.getItem(STORE.token), timeout = API_TIMEOUT_MS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
        const response = await fetch(WEB_APP_URL, { method: 'POST', body: JSON.stringify({ ...payload, token }), signal: controller.signal });
        const data = await response.json();
        if (data.status !== 'success') throw new ServerError(data.message || 'unknown');
        return data;
    } finally {
        clearTimeout(timer);
    }
}

const ERROR_TEXT = {
    unauthorized: 'Ключ доступу не підходить.',
    invalid_amount: 'Некоректна сума.',
    invalid_same_account: 'Рахунки переказу мають бути різними.',
    invalid_split_sum: 'Сума частин не дорівнює сумі операції.',
    invalid_id_not_found: 'Операцію не знайдено. Онови список.',
    invalid_quantity: 'Не вистачає кількості: перевір суму й дати операцій.',
    invalid_op_order: 'Спочатку видали пізніші продажі чи зняття.',
    invalid_asset_not_empty: 'Спочатку обнули актив (продаж, зняття або залишок 0).',
    invalid_asset_locked: 'В активу вже є операції: валюту й тип змінити не можна.',
    invalid_cash: 'Стільки вільних грошей там немає.',
    invalid_cash_order: 'Спочатку видали пізніші операції, які витратили ці гроші.',
    invalid_price_unknown: 'Ціни ще немає: впиши, скільки за це заплачено.',
    invalid_rate: 'Не вдалося отримати курс валюти. Спробуй пізніше.',
    invalid_symbol: 'Тікер має вигляд БІРЖА:ТІКЕР, лише латиниця та цифри.',
    invalid_investment_row: 'Це операція інвестицій. Змінюй її у розділі «Інвестиції».',
    invalid_link: 'Цей запис не можна прив’язати. Онови список і вибери ще раз.',
    invalid_stale_statement: 'У застосунку є новіші операції PKO, ніж у виписці. Вирівнювати до неї не можна.',
    invalid_statement: 'Не вдалося прийняти виписку.'
};
const errorText = error => error instanceof ServerError ? (ERROR_TEXT[error.message] || `Помилка сервера: ${error.message}`) : 'Помилка мережі.';

function handleError(error) {
    if (error instanceof ServerError && error.message === 'unauthorized') return forgetDevice(ERROR_TEXT.unauthorized);
    alert(errorText(error));
}

// ===================== Вхід і блокування =====================

let currentPin = '';
let unlocked = false;
let hiddenAt = 0;

async function hashPin(pin, salt) {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ':' + pin));
    return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}

function isConfigured() {
    return Boolean(localStorage.getItem(STORE.token) && localStorage.getItem(STORE.pin));
}

function showAuthScreen(message = '') {
    unlocked = false;
    currentPin = '';
    updatePinDots();
    show($('app-screen'), false);
    $('app-screen').classList.remove('flex');
    ['tx-modal', 'balance-modal', 'period-modal', 'budget-modal', 'pko-modal', 'asset-modal', 'op-modal', 'value-modal', 'pick-modal', 'capset-modal', 'ach-modal', 'group-modal', 'news-modal', 'toast'].forEach(id => show($(id), false));
    show($('auth-screen'), true);
    show($('setup-panel'), !isConfigured());
    show($('pin-panel'), isConfigured());
    $('auth-message').textContent = message;
}

function forgetDevice(message) {
    [STORE.token, STORE.pin, STORE.fails, STORE.passkey].forEach(key => localStorage.removeItem(key));
    resetCapital();
    state.synced = false;
    showAuthScreen(message);
}

async function saveSetup() {
    const token = $('setup-token').value.trim();
    const pin = $('setup-pin').value.trim();
    if (!token) return alert('Встав ключ доступу.');
    if (!/^\d{4}$/.test(pin)) return alert('PIN має складатися з 4 цифр.');
    const button = $('btn-setup');
    button.disabled = true;
    try {
        await api({ action: 'list' }, token);
        const salt = newId();
        localStorage.setItem(STORE.token, token);
        localStorage.setItem(STORE.pin, JSON.stringify({ salt, hash: await hashPin(pin, salt) }));
        $('setup-token').value = '';
        $('setup-pin').value = '';
        unlock();
    } catch (error) {
        alert(errorText(error));
    } finally {
        button.disabled = false;
    }
}

function unlock() {
    unlocked = true;
    localStorage.removeItem(STORE.fails);
    show($('auth-screen'), false);
    show($('app-screen'), true);
    $('app-screen').classList.add('flex');
    renderSecurity();
    renderWallets();
    flushQueue().finally(syncData);
}

async function checkPin(pin) {
    const saved = JSON.parse(localStorage.getItem(STORE.pin));
    if (await hashPin(pin, saved.salt) === saved.hash) return unlock();
    const fails = Number(localStorage.getItem(STORE.fails) || 0) + 1;
    localStorage.setItem(STORE.fails, fails);
    if (navigator.vibrate) navigator.vibrate(200);
    if (fails >= MAX_PIN_ATTEMPTS) return forgetDevice('Забагато спроб. Введи ключ доступу ще раз.');
    $('auth-message').textContent = `Невірний PIN. Залишилось спроб: ${MAX_PIN_ATTEMPTS - fails}`;
}

function updatePinDots() {
    document.querySelectorAll('.pin-dot').forEach((dot, i) => {
        dot.classList.toggle('bg-sumacc', i < currentPin.length);
        dot.classList.toggle('bg-sumline', i >= currentPin.length);
    });
}

function pressKey(key) {
    if (key === 'ID') return loginWithFaceId();
    if (key === 'C') currentPin = currentPin.slice(0, -1);
    else if (currentPin.length < 4) currentPin += key;
    updatePinDots();
    if (currentPin.length === 4) {
        const pin = currentPin;
        setTimeout(() => { currentPin = ''; updatePinDots(); checkPin(pin); }, 100);
    }
}

function buildNumpad() {
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 'ID', 0, 'C'].forEach(key => {
        const button = document.createElement('button');
        button.className = 'h-16 flex items-center justify-center text-2xl font-bold bg-sumsoft rounded-2xl active:bg-sumline text-sumink';
        button.innerHTML = key === 'ID' ? '<span class="text-sm text-sumacc font-bold">FaceID</span>'
            : key === 'C' ? '<span class="text-xl font-bold text-sumbad">C</span>' : key;
        button.onclick = () => pressKey(key);
        $('numpad').appendChild(button);
    });
}

// Face ID відкриває лише той ключ, який ти сам увімкнув після входу за PIN.
async function enableFaceId() {
    if (!window.PublicKeyCredential) return alert('Face ID не підтримується.');
    try {
        const credential = await navigator.credentials.create({
            publicKey: {
                challenge: crypto.getRandomValues(new Uint8Array(32)),
                rp: { name: 'Meow' },
                user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'owner', displayName: 'Власник' },
                pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
                authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required' }
            }
        });
        localStorage.setItem(STORE.passkey, btoa(String.fromCharCode(...new Uint8Array(credential.rawId))));
        renderSecurity();
    } catch {
        alert('Face ID не увімкнено.');
    }
}

async function loginWithFaceId() {
    const saved = localStorage.getItem(STORE.passkey);
    if (!saved) return alert('Спочатку увійди за PIN і увімкни Face ID в налаштуваннях (шестерня вгорі).');
    try {
        await navigator.credentials.get({
            publicKey: {
                challenge: crypto.getRandomValues(new Uint8Array(32)),
                allowCredentials: [{ type: 'public-key', id: Uint8Array.from(atob(saved), c => c.charCodeAt(0)) }],
                userVerification: 'required'
            }
        });
        unlock();
    } catch {
        $('auth-message').textContent = 'Face ID скасовано.';
    }
}

// Кнопка Face ID потрібна лише доти, доки його не ввімкнено.
function renderSecurity() {
    const enabled = Boolean(localStorage.getItem(STORE.passkey));
    show($('btn-faceid'), !enabled);
    show($('faceid-on'), enabled);
    const testing = isTestMode();
    $('btn-testmode').textContent = testing ? '🧪 Тестовий режим увімкнено: вимкнути' : '🧪 Тестовий режим (без нагород)';
    show($('testmode-note'), testing);
    renderThemeTiles();
}

// Плитки теми в налаштуваннях: вибрана підсвічена, у решти порожнє коло.
function renderThemeTiles() {
    const mode = window.themeMode ? window.themeMode() : 'auto';
    document.querySelectorAll('[data-act="theme"]').forEach(tile => {
        const selected = tile.dataset.arg === mode;
        tile.setAttribute('aria-pressed', String(selected));
        tile.classList.toggle('border-sumacc', selected);
        tile.classList.toggle('bg-sumacc/10', selected);
        tile.classList.toggle('border-sumline', !selected);
        const check = tile.querySelector('[data-theme-check]');
        check.textContent = selected ? '✓' : '';
        check.classList.toggle('bg-sumacc', selected);
        check.classList.toggle('border-sumacc', selected);
        check.classList.toggle('border-sumline', !selected);
    });
}

// Тестовий режим діє лише на цьому пристрої: нагороди не записуються в таблицю, решта працює як завжди.
const isTestMode = () => localStorage.getItem(STORE.testMode) === '1';

function toggleTestMode() {
    if (isTestMode()) {
        if (!confirm('Вимкнути тестовий режим? Нагороди за дані, які зараз у таблиці (разом з тестовими), будуть записані. Спершу видали тестові операції.')) return;
        localStorage.removeItem(STORE.testMode);
    } else {
        localStorage.setItem(STORE.testMode, '1');
    }
    renderSecurity();
    renderGame();
}

function confirmForget() {
    const unsent = readList(STORE.queue).length;
    const warning = unsent ? `\n\nНе надіслані операції (${unsent}) буде видалено разом із ним.` : '';
    if (!confirm('Видалити ключ доступу з цього пристрою?' + warning)) return;
    localStorage.removeItem(STORE.queue);
    forgetDevice('');
}

document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (unlocked && hiddenAt && Date.now() - hiddenAt > LOCK_AFTER_MS) showAuthScreen();
});

// ===================== Дані та офлайн-черга =====================

const state = { synced: false, transactions: [], balances: {}, budgets: {}, canBulk: false, tab: 'overview', subView: { type: null, name: null, sub: null }, investTab: 'inv-capital' };

// Кнопка вгорі це значок: під час оновлення крутиться, а текст з'являється лише коли є про що сказати.
function updateSyncButton(label) {
    const waiting = readList(STORE.queue).length;
    const busy = label === 'Оновл...';
    const text = busy ? '' : label || (waiting ? String(waiting) : '');
    $('sync-icon').classList.toggle('animate-spin', busy);
    $('sync-label').textContent = text;
    show($('sync-label'), Boolean(text));
    $('btn-sync').setAttribute('aria-label', label || (waiting ? `Синхронізувати (${waiting})` : 'Синхронізувати'));
    $('invest-sync-label').textContent = label || 'Оновити';
}

// Відповіді сервера можуть приходити не за порядком: старіша не має затирати свіжішу.
let syncStarted = 0;
let syncApplied = 0;

async function syncData() {
    if (!unlocked) return;
    if (!navigator.onLine) return updateSyncButton(`Офлайн (${readList(STORE.queue).length})`);
    updateSyncButton('Оновл...');
    const ticket = ++syncStarted;
    // Капітал вантажимо паралельно з операціями, а не після них: так розділ готовий вдвічі швидше.
    refreshCapital();
    try {
        const data = await api({ action: 'list' });
        if (ticket < syncApplied) return;
        syncApplied = ticket;
        // Пояс телефона міг змінитися, поки застосунок був відкритий: дати розбираємо заново.
        parsedDates.clear();
        state.transactions = data.transactions.map(tx => ({ ...tx, category: currentCategory(tx.category) }));
        state.balances = data.balances;
        state.budgets = data.budgets || {};
        // Старий бекенд не вміє ставити категорію кільком операціям одразу.
        state.canBulk = Boolean(data.canBulk);
        renderBalances(data.balance);
        state.synced = true;
        renderTransactions();
        updateAnalytics();
        if (state.tab === 'sub-transactions') refreshSubView();
        updateSyncButton();
        // Капітал перечитуємо одразу, якщо змінилися залишки на гаманцях.
        refreshCapital(Boolean(capUi.data) && JSON.stringify(capUi.data.ledger) !== JSON.stringify(data.balances));
    } catch (error) {
        updateSyncButton();
        handleError(error);
    }
}

function enqueue(payload) {
    writeList(STORE.queue, readList(STORE.queue).concat(payload));
}

let flushing = false;

// Операція видаляється з черги лише після відповіді сервера.
// Повторне надсилання безпечне: сервер не додає двічі той самий clientId.
async function flushQueue() {
    if (flushing || !unlocked || !navigator.onLine) return;
    flushing = true;
    const rejected = [];
    try {
        while (unlocked) {
            const queue = readList(STORE.queue);
            if (!queue.length) break;
            if (!queue[0].clientId) {
                queue[0].clientId = newId();
                writeList(STORE.queue, queue);
            }
            const item = queue[0];
            try {
                await api(item);
            } catch (error) {
                const isInvalid = error instanceof ServerError && error.message.startsWith('invalid_');
                if (!isInvalid) {
                    if (error instanceof ServerError) handleError(error);
                    break;
                }
                rejected.push(item);
            }
            writeList(STORE.queue, readList(STORE.queue).filter(q => q.clientId !== item.clientId));
        }
    } finally {
        flushing = false;
        updateSyncButton();
    }
    if (rejected.length) {
        alert('Сервер відхилив операції, внеси їх ще раз:\n' + rejected.map(i => `${i.amount} PLN ${i.description || i.category || ''}`).join('\n'));
    }
}

async function addTransaction(payload) {
    const item = { ...payload, clientId: newId() };
    if (navigator.onLine) {
        try {
            await api(item);
            return;
        } catch (error) {
            if (error instanceof ServerError) throw error;
        }
    }
    enqueue(item);
}

// Виконує дію, блокуючи кнопку, і оновлює дані після успіху.
async function runAction(button, action, onSuccess) {
    button.disabled = true;
    try {
        await action();
        onSuccess();
        syncData();
    } catch (error) {
        handleError(error);
    } finally {
        button.disabled = false;
    }
}

function onlineOnly() {
    if (navigator.onLine) return true;
    alert('Ця дія доступна тільки онлайн.');
    return false;
}

window.addEventListener('online', () => flushQueue().finally(syncData));

// ===================== Навігація =====================

// Два «додатки» з власним нижнім меню: трекер витрат та інвестиції. Решта екранів відкривається поверх.
const EXPENSE_TABS = { overview: 'Огляд', analytics: 'Статистика', achievements: 'Досягнення' };
const INVEST_TABS = { 'inv-capital': 'Капітал', 'inv-stocks': 'Акції', 'inv-crypto': 'Крипта', 'inv-cushion': 'Подушка' };
const SUB_VIEWS = ['sub-transactions', 'inbox', 'settings', 'asset', 'invstats'];
const VIEWS = [...Object.keys(EXPENSE_TABS), ...Object.keys(INVEST_TABS), ...SUB_VIEWS];

function switchTab(tab) {
    state.tab = tab;
    const isSub = SUB_VIEWS.includes(tab);
    const isExpense = tab in EXPENSE_TABS;
    const isInvest = tab in INVEST_TABS;
    if (isInvest) state.investTab = tab;
    VIEWS.forEach(view => show($(`view-${view}`), view === tab));
    [...Object.keys(EXPENSE_TABS), ...Object.keys(INVEST_TABS)].forEach(view => {
        $(`nav-${view}`).classList.toggle('text-sumacc', view === tab);
        $(`nav-${view}`).classList.toggle('text-sumtext', view !== tab);
    });
    if (isSub && tab !== 'sub-transactions') {
        show($('btn-edit-balance'), false);
        show($('sub-header-placeholder'), true);
    }
    show($('main-header'), isExpense);
    show($('invest-header'), isInvest);
    show($('sub-header'), isSub);
    show($('main-nav'), isExpense);
    show($('invest-nav'), isInvest);
    $('btn-add-invest').classList.add('invisible');
    if (isExpense) {
        $('header-title').textContent = EXPENSE_TABS[tab];
        show($('btn-search'), tab === 'overview');
        show($('btn-news'), tab === 'achievements');
    }
    if (isInvest) $('invest-title').textContent = INVEST_TABS[tab];
    if (tab === 'analytics') updateAnalytics();
    if (tab === 'achievements') { renderAchievements(); refreshCapital(); }
    if (isInvest || tab === 'asset' || tab === 'invstats') renderInvest();
    if (isInvest) refreshCapital();
}

function openScreen(tab, title, back) {
    state.subView = { type: tab, name: null, sub: null, back };
    switchTab(tab);
    $('sub-header-title').textContent = title;
}
const openInbox = () => openScreen('inbox', 'Inbox', 'overview');
const openSettings = () => openScreen('settings', 'Налаштування', state.tab);

function closeSubView() {
    shownSubView = '';
    const back = state.subView.back || 'overview';
    // З монети повертаємось у статистику розділу, а не в нікуди.
    if (back === 'invstats') return openStats(invUi.statsSection, invUi.subMode);
    switchTab(back);
}

// ===================== Списки операцій =====================

function renderBalances(total) {
    $('balance-display').innerHTML = `${fmtNumber(total)} <span class="text-lg font-semibold text-white/75">PLN</span>`;
    Object.entries(ACCOUNTS).forEach(([name, account]) => paintBalance($(account.balanceId), state.balances[name]));
    renderWallets();
}

// Залишки стоять на кольоровому блоці, тому мінус рожевий, а нуль приглушений.
function paintBalance(element, value) {
    const amount = round2(Number(value) || 0);
    element.textContent = fmtNumber(amount);
    element.classList.toggle('text-white', amount > 0);
    element.classList.toggle('text-[#ffd3cd]', amount < 0);
    element.classList.toggle('text-white/60', amount === 0);
}

// Щодня потрібні лише PKO і Monobank; решта рахунків ховається під кнопкою (стан пам'ятається на пристрої).
const MAIN_ACCOUNTS = ['PKO', 'Monobank'];

function walletsOpen() {
    try { return localStorage.getItem(STORE.wallets) === 'open'; } catch { return false; }
}

function renderWallets() {
    const open = walletsOpen();
    const hidden = Object.keys(ACCOUNTS).filter(name => !MAIN_ACCOUNTS.includes(name));
    const sum = round2(hidden.reduce((total, name) => total + (Number(state.balances[name]) || 0), 0));
    show($('wallets-more'), open);
    $('btn-wallets').setAttribute('aria-expanded', String(open));
    $('wallets-label').textContent = open ? 'Згорнути' : `${hidden.map(name => ACCOUNTS[name].label).join(' і ')}${sum ? ` · ${fmtNumber(sum)}` : ''}`;
    $('wallets-arrow').classList.toggle('rotate-180', open);
}

function toggleWallets() {
    try { localStorage.setItem(STORE.wallets, walletsOpen() ? '' : 'open'); } catch (error) { console.error(error); }
    renderWallets();
}

// Підсумок поточного місяця: витрати, дохід і смужка категорій.
function renderMonthSummary() {
    const range = periodRange(newPeriod('month'));
    const month = UK_MONTHS_NOM[range.start.getMonth()].toLowerCase();
    const spent = statsInPeriod(range, 'Expense');
    const total = sumAmounts(spent);
    const income = sumAmounts(statsInPeriod(range, 'Income'));
    show($('month-card'), total > 0 || income > 0);
    const parents = sumBy(spent, tx => splitCategory(tx.category)[0]);
    const color = name => (EXPENSE_TREE[name] || EXPENSE_TREE['Інше']).color;
    const whole = value => fmtNumber(value).replace(/,\d\d$/, '');
    $('month-card').innerHTML = `
        <span class="flex justify-between items-baseline gap-2 text-sm font-semibold text-sumink"><span>Витрати за ${month}</span><span class="text-base font-bold">${fmt(total)}</span></span>
        ${total > 0 ? `<span class="flex gap-[3px]">${parents.map(([name, value]) => `<span class="block h-2.5 rounded-full min-w-[4px]" style="flex: ${value} 1 0; background-color: ${color(name)}"></span>`).join('')}</span>` : ''}
        <span class="flex justify-between items-start gap-3 text-xs text-sumtext">
            <span class="flex flex-wrap gap-x-3 gap-y-1">${parents.slice(0, 3).map(([name, value]) => `<span class="flex items-center gap-1.5"><span class="w-2 h-2 rounded-full" style="background-color: ${color(name)}"></span>${esc(name)} ${whole(value)}</span>`).join('')}</span>
            ${income > 0 ? `<span class="shrink-0 font-semibold text-sumgood">дохід +${whole(income)}</span>` : ''}
        </span>`;
}

// Підсумок минулого місяця: перші дні нового місяця показуємо картку, її можна закрити.
const RECAP_DAYS = 10;
const recapPct = share => share === null ? '' : `${share > 0 ? '+' : share < 0 ? '−' : ''}${Math.round(Math.abs(share) * 100)}%`;
const recapTone = share => share === null || share === 0 ? 'text-sumtext' : share > 0 ? 'text-sumbad' : 'text-sumgood';

function recapDismissed(key) {
    try { return localStorage.getItem(STORE.recap) === key; } catch { return false; }
}

// Дані підсумку минулого місяця: витрати, 50/30/20, інвестиції. null, якщо витрат не було.
function monthRecapData(now = new Date()) {
    const range = periodRange({ ...newPeriod('month'), offset: -1 }, now);
    const beforeRange = periodRange({ ...newPeriod('month'), offset: -2 }, now);
    const recap = recapSpending({
        spent: statsInPeriod(range, 'Expense'),
        prevSpent: statsInPeriod(beforeRange, 'Expense'),
        income: statsInPeriod(range, 'Income'),
        days: range.end.getDate()
    }, category => splitCategory(category)[0]);
    if (recap.total <= 0) return null;
    return {
        ...recap, range, key: isoDay(range.start).slice(0, 7),
        month: UK_MONTHS_NOM[range.start.getMonth()].toLowerCase(),
        beforeMonth: UK_MONTHS[beforeRange.start.getMonth()],
        beforeName: UK_MONTHS_NOM[beforeRange.start.getMonth()],
        invest: recapInvestData(range)
    };
}

function recapInvestData(range) {
    const data = capUi.data;
    if (!data?.settings?.goals?.length) return null;
    const flows = contributions(data);
    const net = data.totals.netUSD || 0;
    const goal = targetGoal(data, net);
    const need = goal ? Math.round(goalPlan(goal, net, flows).need) : 0;
    const money = recapInvested(flows, isoDay(range.start), isoDay(range.end), need);
    const before = recapInvested(flows, isoDay(periodRange({ ...newPeriod('month'), offset: -2 }).start), isoDay(periodRange({ ...newPeriod('month'), offset: -2 }).end));
    const growth = data.daily?.length ? periodResult(data, INVEST_SECTIONS, { ...newPeriod('month'), offset: -1 }, range) : null;
    return { ...money, before: before.usd, growth: growth && growth.kind === 'period' ? growth.result : null };
}

const recapWhole = value => fmtNumber(value).replace(/,\d\d$/, '');
const recapPercent = share => `${Math.round(share * 100)}%`;

function renderMonthRecap() {
    const box = $('recap-card');
    const recap = monthRecapData();
    const visible = Boolean(recap) && new Date().getDate() <= RECAP_DAYS && !recapDismissed(recap.key);
    show(box, visible);
    if (!visible) return;
    const cell = (label, value, tone = 'text-sumink') => `<span class="flex flex-col gap-0.5 min-w-0"><span class="text-xs text-sumtext truncate">${label}</span><span class="text-base font-bold ${tone} truncate">${value}</span></span>`;
    const cells = [
        recap.rate !== null ? cell('Заощаджено', recapPercent(recap.rate), recap.rate >= 0.2 ? 'text-sumgood' : 'text-sumink') : '',
        cell('Фіксоване', recapPercent(recap.fixedShare)),
        recap.invest ? cell('Інвестовано', `${usd(recap.invest.usd)}${recap.invest.met ? ' <span class="text-sumgood">✓</span>' : ''}`) : ''
    ].filter(Boolean);
    box.dataset.key = recap.key;
    box.innerHTML = `
        <button type="button" id="recap-open" class="w-full flex flex-col gap-3 text-left bg-sumcard rounded-[20px] px-4 py-3.5 active:bg-sumsoft">
            <span class="flex flex-col gap-0.5 pr-9"><span class="flex justify-between items-baseline gap-2 text-sm font-semibold text-sumink"><span>Підсумок: ${recap.month}</span><span class="text-base font-bold">${fmt(recap.total)}</span></span>
            ${recap.change === null ? '' : `<span class="text-xs text-sumtext"><span class="font-semibold ${recapTone(recap.change)}">${recapPct(recap.change)}</span> проти ${recap.beforeMonth}</span>`}</span>
            <span class="grid gap-2 border-t border-sumline pt-3" style="grid-template-columns: repeat(${cells.length}, minmax(0, 1fr))">${cells.join('')}</span>
            <span class="text-xs font-semibold text-sumacc">Усі показники ›</span>
        </button>
        <button type="button" id="recap-close" aria-label="Закрити підсумок" class="absolute right-1 top-1 w-11 h-11 flex items-center justify-center text-sumtext rounded-xl active:bg-sumsoft"><svg class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" /></svg></button>`;
}

// Повний підсумок: шість блоків, кожен показується, лише якщо для нього є дані.
function recapSheetHtml(recap) {
    const card = (label, body) => `<div class="bg-sumbg rounded-[20px] p-4 flex flex-col gap-3"><p class="text-[13px] text-sumtext">${label}</p>${body}</div>`;
    const track = (share, color, mark = null) => `<span class="relative block h-2 rounded bg-sumsoft"><span class="absolute left-0 top-0 bottom-0 rounded" style="width:${Math.max(0, Math.min(100, share * 100)).toFixed(1)}%;background:${color}"></span>${mark === null ? '' : `<span class="absolute -top-[3px] w-0.5 h-3.5 bg-sumink opacity-70" style="left:${mark * 100}%"></span>`}</span>`;
    const dot = color => `<span class="block w-[9px] h-[9px] rounded-full shrink-0" style="background:${color}"></span>`;
    const color = name => (EXPENSE_TREE[name] || EXPENSE_TREE['Інше']).color;
    const parts = [];
    const previous = recap.before > 0 ? `<span class="text-sm font-semibold ${recapTone(recap.change)}">${recapPct(recap.change)} проти ${recap.beforeMonth}</span>` : '';
    parts.push(card('Витрати', `<div class="flex justify-between items-baseline gap-2"><span class="text-[28px] leading-none font-bold text-sumink whitespace-nowrap">${recapWhole(recap.total)} <span class="text-base text-sumtext font-semibold">PLN</span></span>${previous}</div>
        ${recap.before > 0 ? `<div class="flex flex-col gap-2">
            <span class="flex flex-col gap-1"><span class="flex justify-between text-xs text-sumtext"><span>${recap.beforeName}</span><span>${recapWhole(recap.before)}</span></span>${track(1, themed('#4a4f68', '#b9b8c6'))}</span>
            <span class="flex flex-col gap-1"><span class="flex justify-between text-xs text-sumtext"><span>${UK_MONTHS_NOM[recap.range.start.getMonth()]}</span><span>${recapWhole(recap.total)}</span></span>${track(recap.total / recap.before, themed('#7479ff', '#5154d4'))}</span></div>` : ''}`));
    if (recap.rate !== null) {
        const toInvest = recap.invest && recap.saved > 0 ? Math.min(1, recap.invest.usd * usdRate() / recap.saved) : null;
        parts.push(card('Норма заощаджень', `<div class="flex justify-between items-baseline gap-2"><span class="text-[30px] leading-none font-bold ${recap.rate >= 0.2 ? 'text-sumgood' : 'text-sumink'}">${recapPercent(recap.rate)}</span><span class="text-xs text-sumtext text-right">дохід ${recapWhole(recap.earned)} · лишилось ${recap.saved < 0 ? '−' : ''}${recapWhole(Math.abs(recap.saved))}</span></div>
            ${track(Math.max(0, recap.rate), themed('#4fd1b0', '#17917a'), 0.2)}
            <p class="text-xs leading-relaxed text-sumtext">Риска: 20%, мінімум, до якого радять прагнути.${toInvest !== null && usdRate() ? ` З лишку в інвестиції пішло ${usd(recap.invest.usd)} (${recapPercent(toInvest)}).` : ''}</p>`));
        const row = (name, share, value, mark, tint) => `<span class="flex flex-col gap-1.5"><span class="flex justify-between items-baseline gap-2 text-sm"><span class="font-semibold text-sumink">${name}</span><span class="text-sumink"><b>${recapPercent(share)}</b> <span class="text-xs text-sumtext">· ${recapWhole(value)} · орієнтир ${mark * 100}%</span></span></span>${track(Math.max(0, share), tint, mark)}</span>`;
        parts.push(card('Правило 50 / 30 / 20', `${row('Потреби', recap.needsShare, recap.needs, 0.5, themed('#8aa2ff', '#4a63cf'))}${row('Бажання', recap.wantsShare, recap.wants, 0.3, themed('#f9a949', '#cf7a10'))}${row('Заощадження', recap.rate, recap.saved, 0.2, themed('#4fd1b0', '#17917a'))}
            <p class="text-xs leading-relaxed text-sumtext">Потреби: житло, продукти з магазинів, проїзний, зв'язок. Решта витрат: бажання.</p>`));
    }
    parts.push(card('Фіксоване і змінне', `<span class="flex h-2.5 rounded-[5px] overflow-hidden gap-0.5"><span style="width:${(recap.fixedShare * 100).toFixed(1)}%;background:${themed('#aaadff', '#5154d4')}"></span><span style="width:${((1 - recap.fixedShare) * 100).toFixed(1)}%;background:#f9a949"></span></span>
        <span class="flex justify-between text-sm text-sumink"><span class="flex items-center gap-2">${dot(themed('#aaadff', '#5154d4'))}Фіксоване <b>${recapWhole(recap.fixed)}</b></span><span class="flex items-center gap-2">${dot(themed('#f9a949', '#cf7a10'))}Змінне <b>${recapWhole(recap.variable)}</b></span></span>
        <p class="text-xs leading-relaxed text-sumtext">Оренда, проїзний і зв'язок уже вирішені. Керувати можна змінним: це ≈${recapWhole(recap.perDay)} PLN на день.</p>`));
    parts.push(card(`Категорії проти ${recap.beforeMonth}`, `<span class="flex flex-col">${recap.categories.map(item => `<span class="flex justify-between items-center gap-3 min-h-[30px] text-sm text-sumink"><span class="flex items-center gap-2 min-w-0">${dot(color(item.name))}<span class="truncate">${esc(item.name)}</span></span><span class="shrink-0"><b>${recapWhole(item.value)}</b> <span class="inline-block min-w-[44px] text-right ${recapTone(item.change)}">${item.change === null ? '' : recapPct(item.change)}</span></span></span>`).join('')}</span>`));
    if (recap.invest) {
        const growth = recap.invest.growth === null ? '' : ` Вартість за місяць ${signedUsd(recap.invest.growth)}, це без внесків.`;
        parts.push(card('Інвестиції', `<div class="flex justify-between items-baseline gap-2"><span class="text-[26px] leading-none font-bold text-sumink">${usd(recap.invest.usd)}${recap.invest.met ? ' <span class="text-xl text-sumgood">✓</span>' : ''}</span>${recap.invest.need > 0 ? `<span class="text-xs text-sumtext">треба ≈${usd(recap.invest.need)} на місяць</span>` : ''}</div>
            <p class="text-xs leading-relaxed text-sumtext">Місяцем раніше ${usd(recap.invest.before)}.${growth}</p>`));
    }
    parts.push('<button type="button" id="recap-stats" class="w-full min-h-[52px] bg-sumsoft text-sumacc font-semibold rounded-2xl">Відкрити Стат за ' + recap.month + ' ›</button>');
    return parts.join('');
}

function openRecapSheet() {
    const recap = monthRecapData();
    if (!recap) return;
    $('recap-title').textContent = `Підсумок: ${recap.month}`;
    $('recap-body').innerHTML = recapSheetHtml(recap);
    show($('recap-modal'), true);
}

function openRecapStats() {
    show($('recap-modal'), false);
    Object.assign(analytics.range, { ...newPeriod('month'), offset: -1 });
    analytics.kind = 'Expense';
    analytics.excluded.clear();
    switchTab('analytics');
}

function closeRecap() {
    try { localStorage.setItem(STORE.recap, $('recap-card').dataset.key || ''); } catch (error) { console.error(error); }
    show($('recap-card'), false);
}

function openMonthStats() {
    Object.assign(analytics.range, newPeriod('month'));
    analytics.kind = 'Expense';
    analytics.excluded.clear();
    switchTab('analytics');
}

function dayHeaderHtml(date, sum) {
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    let title;
    if (date.toDateString() === today.toDateString()) title = '<span class="text-sm font-semibold text-sumink">Сьогодні</span>';
    else if (date.toDateString() === yesterday.toDateString()) title = '<span class="text-sm font-semibold text-sumink">Вчора</span>';
    else title = `<span class="flex items-baseline gap-1.5"><span class="text-sm font-semibold text-sumink">${date.getDate()} ${UK_MONTHS[date.getMonth()]}${date.getFullYear() === today.getFullYear() ? '' : ` ${date.getFullYear()}`}</span><span class="text-xs text-sumtext">${UK_DAYS[date.getDay()]}</span></span>`;
    const color = sum > 0 ? 'text-sumgood' : 'text-sumtext';
    const total = sum === 0 ? '' : `${sum > 0 ? '+' : '−'}${fmt(Math.abs(sum))}`;
    return `<div class="flex justify-between items-baseline gap-2 px-2 pb-1.5">${title}<span class="text-xs font-semibold ${color}">${total}</span></div>`;
}

// Операція чекає на тебе, якщо ще не має суми в PLN або категорії.
const needsReview = tx => INBOX_CATS.includes(tx.category) || Number(tx.amount) === 0;

function amountText(tx) {
    const bank = !Number(tx.amount) && String(tx.description).match(/\((-?\d+(?:\.\d+)?) ([A-Z]{3})\)/);
    if (bank) return `${fmtNumber(Math.abs(Number(bank[1])))} ${bank[2]}`;
    return (tx.type === 'Income' ? '+' : '') + fmt(Math.abs(tx.amount));
}

function txHtml(tx, isInbox) {
    const isTransfer = tx.type === 'Transfer';
    const color = tx.type === 'Income' ? 'text-sumgood' : 'text-sumink';
    const category = isTransfer ? 'Переказ' : tx.category;
    const account = isTransfer ? `${tx.accountFrom} → ${tx.accountTo}` : (tx.accountFrom || tx.accountTo || 'Гаманець');
    // Сума в іншій валюті з опису Monobank переїжджає з назви під суму в злотих.
    const bank = String(tx.description || '').match(/\((-?\d+(?:\.\d+)?) ([A-Z]{3})\)/);
    const description = bank ? String(tx.description).replace(bank[0], '').trim() : tx.description;
    // Два рядки: що саме (опис або категорія), а під ним категорія й рахунок.
    const title = description || category;
    const details = description ? `${category} · ${account}` : account;
    const tint = txColor(tx);
    return `
    <div class="flex justify-between items-center gap-3 p-2.5 min-h-[62px] rounded-[18px] border active:opacity-70 cursor-pointer" style="${tintStyle(tint)}" data-tx="${esc(tx.id)}">
        <div class="flex items-center gap-3 flex-1 min-w-0">
            ${solidTile(getIcon(category), tint, 42)}
            <div class="flex-1 min-w-0">
                <p class="font-semibold text-sumink text-[15px] leading-tight truncate">${esc(title)}</p>
                <p class="text-xs text-sumtext mt-1 truncate">${esc(details)}</p>
            </div>
        </div>
        <div class="shrink-0 text-right">
            <p class="font-semibold text-[15px] leading-tight ${color}">${amountText(tx)}</p>
            ${bank && Number(tx.amount) ? `<p class="text-[11px] text-sumtext mt-1">${fmtNumber(Math.abs(Number(bank[1])))} ${bank[2]}</p>` : ''}
        </div>
    </div>`;
}

function txColor(tx) {
    if (tx.type === 'Transfer' || CORRECTION_CATS.includes(tx.category)) return '#6d727c';
    if (INBOX_CATS.includes(tx.category)) return '#b26f08';
    if (tx.type === 'Income') return INCOME_COLORS[tx.category] || '#23854c';
    return expenseColor(tx.category);
}

const emptyHtml = text => `<div class="p-6 text-center text-sumtext text-sm font-medium bg-sumcard rounded-[22px] mt-3">${text}</div>`;

// Скільки днів історії малювати одразу: вся історія на кожне оновлення гальмує телефон.
const DAYS_PER_PAGE = 30;
// На головному екрані спершу лише останні операції, решта за кнопкою.
const OVERVIEW_OPS_PER_PAGE = 10;
const listPages = new Map();

function renderList(list, containerId, { isInbox = false, emptyText = 'Немає транзакцій.', opsPerPage = 0 } = {}) {
    const days = new Map();
    let sorted = list.map(tx => ({ tx, date: parseTxDate(tx.date) })).sort((a, b) => b.date - a.date);
    // Сторінка в операціях, а не в днях: так довгий день не розтягує екран.
    const hidden = opsPerPage ? Math.max(0, sorted.length - opsPerPage * (listPages.get(containerId) || 1)) : 0;
    if (hidden) sorted = sorted.slice(0, sorted.length - hidden);
    sorted.forEach(({ tx, date }) => {
        const key = date.toDateString();
        if (!days.has(key)) days.set(key, { date, items: [], sum: 0 });
        const day = days.get(key);
        day.items.push(tx);
        if (tx.type === 'Expense') day.sum -= Number(tx.amount);
        else if (tx.type === 'Income') day.sum += Number(tx.amount);
    });
    const visible = opsPerPage ? [...days.values()] : [...days.values()].slice(0, DAYS_PER_PAGE * (listPages.get(containerId) || 1));
    const left = opsPerPage ? hidden : days.size - visible.length;
    const more = left > 0
        ? `<button type="button" data-more="${containerId}" class="w-full mt-4 py-3 text-sm font-semibold text-sumacc bg-sumacc/25 rounded-xl">Показати ще (${left}${opsPerPage ? '' : ' дн.'})</button>`
        : '';
    $(containerId).innerHTML = days.size
        ? visible.map(day => `<section class="mt-4">${dayHeaderHtml(day.date, day.sum)}<div class="space-y-1.5">${day.items.map(tx => txHtml(tx, isInbox)).join('')}</div></section>`).join('') + more
        : emptyHtml(emptyText);
}

function renderTransactions() {
    const inbox = state.transactions.filter(needsReview);
    renderMonthSummary();
    renderMonthRecap();
    renderOverview();
    renderList(inbox, 'inbox-container', { isInbox: true, emptyText: 'Inbox порожній 🎉' });
    show($('inbox-badge'), inbox.length > 0);
    show($('inbox-row'), inbox.length > 0);
    $('inbox-row-text').textContent = `📥 Inbox: ${inbox.length} без категорії`;
}

// ===================== Пошук =====================

// Без урахування регістру й латинських діакритик: «zabka» знаходить «Żabka».
const searchText = value => String(value ?? '').toLowerCase().replace(/ł/g, 'l')
    .normalize('NFD').replace(/([a-z])[\u0300-\u036f]+/g, '$1').normalize('NFC');
// Сума в гривнях з опису Monobank не бере участі в пошуку, інакше «25» знаходило б «-725.06 UAH».
const BANK_AMOUNT = /\(-?\d+(?:\.\d+)? [A-Z]{3}\)/g;
const NUMBER_WORD = /^\d+([.,]\d{1,2})?$/;

function amountMatches(amount, word) {
    const value = Math.abs(Number(amount));
    const wanted = Number(word.replace(',', '.'));
    return /[.,]/.test(word) ? round2(value) === wanted : Math.trunc(value) === wanted;
}

// «5.12» чи «05.12» це також пошук за датою; сама «26» датою не вважається.
function dayMatches(day, word) {
    const parts = word.match(/^(\d{1,2})\.(\d{2})$/);
    return Boolean(parts) && day.startsWith(`${parts[1].padStart(2, '0')}.${parts[2]}.`);
}

// Кожне слово запиту має знайтися в описі, категорії, рахунку, місяці, даті або сумі.
function searchTransactions(list, query) {
    const words = searchText(query).split(/\s+/).filter(Boolean);
    return list.filter(tx => {
        const date = parseTxDate(tx.date);
        const day = [date.getDate(), date.getMonth() + 1].map(n => String(n).padStart(2, '0')).join('.') + '.' + date.getFullYear();
        const text = searchText([
            String(tx.description).replace(BANK_AMOUNT, ''),
            tx.type === 'Transfer' ? 'Переказ' : tx.category,
            tx.accountFrom, tx.accountTo, UK_MONTHS_NOM[date.getMonth()]
        ].join(' '));
        return words.every(word => NUMBER_WORD.test(word)
            ? amountMatches(tx.amount, word) || text.includes(word) || dayMatches(day, word)
            : text.includes(word) || day.includes(word));
    });
}

function renderOverview() {
    const query = $('search-input').value.trim();
    show($('search-clear'), Boolean($('search-input').value));
    // Під час пошуку підсумки ховаються, щоб знайдене було одразу під полем.
    show($('overview-summary'), !query);
    show($('search-summary'), Boolean(query));
    if (!query) return renderList(state.transactions.filter(tx => !needsReview(tx)), 'transactions-container', { opsPerPage: OVERVIEW_OPS_PER_PAGE });
    // Під час пошуку показуємо всю історію, разом з операціями з Inbox.
    const found = searchTransactions(state.transactions, query);
    const spent = sumAmounts(found.filter(tx => tx.type === 'Expense'));
    const earned = sumAmounts(found.filter(tx => tx.type === 'Income'));
    $('search-summary').textContent = [`Знайдено: ${found.length}`, spent && `витрати ${fmt(spent)}`, earned && `доходи ${fmt(earned)}`].filter(Boolean).join(' · ');
    renderList(found, 'transactions-container', { emptyText: 'Нічого не знайдено.' });
}

function onSearchInput() {
    listPages.delete('transactions-container');
    renderOverview();
}

function clearSearch() {
    $('search-input').value = '';
    onSearchInput();
}

// Поле пошуку відкривається кнопкою в шапці й закривається разом із запитом.
function toggleSearch() {
    const open = $('search-box').classList.contains('hidden');
    show($('search-box'), open);
    $('btn-search').setAttribute('aria-expanded', String(open));
    if (!open) return clearSearch();
    $('view-overview').scrollTop = 0;
    $('search-input').focus();
}

function showMore(containerId) {
    listPages.set(containerId, (listPages.get(containerId) || 1) + 1);
    if (containerId === 'transactions-container') renderOverview();
    else if (containerId === 'inbox-container') renderTransactions();
    else refreshSubView();
}

let shownSubView = '';

function showSubView(title, label, amount, list) {
    switchTab('sub-transactions');
    // Новий рахунок чи категорія відкриваються згори; оновлення того самого екрана місце не збиває.
    const key = `${state.subView.type}:${state.subView.name}`;
    if (key !== shownSubView) {
        shownSubView = key;
        listPages.delete('sub-transactions-container');
        $('view-sub-transactions').scrollTop = 0;
    }
    $('sub-header-title').textContent = title;
    $('sub-view-lbl').textContent = label;
    $('sub-view-balance').textContent = fmt(amount);
    const { type, name, sub } = state.subView;
    const tone = type === 'account' ? ACCOUNT_UI[name]?.[1] || '#5154d4'
        : analytics.kind === 'Income' ? categoryColor(name) : expenseColor(joinCategory(name, sub && sub !== NO_SUB ? sub : ''));
    $('sub-hero').style.cssText = heroStyle(tone);
    const bank = type === 'account' ? ACCOUNT_UI[name]?.[0] : '';
    $('sub-hero-card').innerHTML = bank?.startsWith('card:') ? cardArt(bank.slice(5), 62) : '';
    show($('sub-actions'), state.subView.type === 'account' && state.subView.name === 'PKO');
    show($('sub-summary'), state.subView.type === 'category');
    show($('sub-breakdown'), state.subView.type === 'category');
    renderList(list, 'sub-transactions-container');
}

function openAccountDetails(name) {
    state.subView = { type: 'account', name, sub: null, back: 'overview' };
    show($('btn-edit-balance'), true);
    show($('sub-header-placeholder'), false);
    showSubView(name, 'Поточний баланс', state.balances[name] || 0,
        state.transactions.filter(tx => tx.accountFrom === name || tx.accountTo === name));
}

function sumBy(list, keyOf) {
    const totals = new Map();
    list.forEach(tx => totals.set(keyOf(tx), (totals.get(keyOf(tx)) || 0) + Number(tx.amount)));
    return [...totals].sort((a, b) => b[1] - a[1]);
}
const sumAmounts = list => list.reduce((sum, tx) => sum + Number(tx.amount), 0);
const subName = tx => splitCategory(tx.category)[1] || NO_SUB;

// Деталі категорії: зверху розбивка на підкатегорії, натискання на рядок фільтрує список.
function openCategoryDetails(parent, sub = null) {
    const inParent = statsInPeriod().filter(tx => splitCategory(tx.category)[0] === parent);
    const groups = sumBy(inParent, subName);
    if (!groups.some(([name]) => name === sub)) sub = null;
    state.subView = { type: 'category', name: parent, sub, back: 'analytics' };
    show($('btn-edit-balance'), false);
    show($('sub-header-placeholder'), true);
    const total = sumAmounts(inParent);
    const hasSubs = groups.some(([name]) => name !== NO_SUB);
    $('sub-breakdown').innerHTML = !hasSubs ? '' : groups.map(([name, sum]) => {
        const percent = total > 0 ? (sum / total) * 100 : 0;
        const category = joinCategory(parent, name === NO_SUB ? '' : name);
        const tone = analytics.kind === 'Income' ? categoryColor(parent) : name === NO_SUB ? '#6d727c' : expenseColor(category);
        return `
        <div class="p-3 rounded-2xl cursor-pointer border-2 ${sub && name !== sub ? 'opacity-50' : ''}" style="${tintStyle(tone)}${name === sub ? `; border-color: ${tone}` : ''}" data-sub="${esc(name)}">
            <div class="flex justify-between items-center mb-2">
                <span class="flex items-center gap-2.5 text-sm font-semibold text-sumink">${solidTile(getIcon(category), tone, 30)}${esc(name)}</span>
                <span class="text-sm font-bold text-sumink">${fmt(sum)} <span class="text-[11px] text-sumtext">${percent.toFixed(0)}%</span></span>
            </div>
            <div class="w-full bg-sumink/15 rounded-full h-[6px]"><div class="h-[6px] rounded-full" style="width: ${percent}%; background-color: ${tone}"></div></div>
        </div>`;
    }).join('');
    $('sub-summary').innerHTML = categorySummaryHtml(parent, total);
    const list = sub ? inParent.filter(tx => subName(tx) === sub) : inParent;
    showSubView(sub ? `${parent} · ${sub}` : parent, STATS_KINDS[analytics.kind].title, sumAmounts(list), list);
}

function refreshSubView() {
    if (state.subView.type === 'account') openAccountDetails(state.subView.name);
    else openCategoryDetails(state.subView.name, state.subView.sub);
}

// ===================== Корекція балансу =====================

function openBalanceModal() {
    if (state.subView.type !== 'account') return;
    $('balance-input').value = round2(state.balances[state.subView.name] || 0);
    show($('balance-modal'), true);
}

function saveNewBalance() {
    const target = parseFloat($('balance-input').value);
    if (isNaN(target)) return alert('Введіть суму');
    const name = state.subView.name;
    const diff = round2(target - (state.balances[name] || 0));
    const close = () => show($('balance-modal'), false);
    if (diff === 0) return close();
    if (!onlineOnly()) return;
    runAction($('btn-save-balance'), () => addTransaction({
        source: 'pwa', type: diff > 0 ? 'Income' : 'Expense', date: toWallClock(new Date()), amount: Math.abs(diff),
        accountFrom: diff < 0 ? name : '', accountTo: diff > 0 ? name : '',
        category: 'Корекція', description: 'Корекція балансу'
    }), close);
}

// ===================== Форма операції =====================

const form = { editing: null, type: 'Expense', splitting: false };

// Зберігає значення, якого немає у стандартному списку (напр. «Нерозподілене»).
function selectValue(select, value) {
    if (!value) return;
    if (![...select.options].some(o => o.value === value)) select.insertAdjacentHTML('afterbegin', option(value));
    select.value = value;
}

const parentOptions = () => Object.keys(EXPENSE_TREE).map(name => option(name)).join('');

function fillSubcategories(selected) {
    const group = form.type === 'Expense' ? EXPENSE_TREE[$('form-acc2').value] : null;
    const subs = group ? Object.keys(group.subs) : [];
    $('form-sub').innerHTML = subs.map(name => option(name)).join('') + option('', NO_SUB);
    if (selected) selectValue($('form-sub'), selected);
    else if (selected === '') $('form-sub').value = '';
    show($('sub-row'), subs.length > 0 || Boolean(selected));
}

function selectCategory(category) {
    if (form.type !== 'Expense') return selectValue($('form-acc2'), category);
    const [parent, sub] = splitCategory(category);
    selectValue($('form-acc2'), parent);
    fillSubcategories(sub);
}

const formCategory = () => form.type === 'Expense' ? joinCategory($('form-acc2').value, $('form-sub').value) : $('form-acc2').value;

// Значення форми живуть у прихованих списках, а на екрані це плитки й кнопки.
const ACCOUNT_UI = { 'PKO': ['card:pko', '#c3242c'], 'Monobank': ['card:mono', '#0b0b0e'], 'Готівка': ['cash', '#23854c'], 'Скарбничка': ['jar', '#a3760a'] };

// Увімкнена кнопка залита кольором свого рахунку чи підкатегорії, решта ледь ним підфарбовані.
function chipsHtml(id, iconOf) {
    const select = $(id);
    // Підкатегорії мають стояти в один рядок, тому вони вужчі й ділять усю ширину.
    const size = id === 'form-sub' ? 'flex-auto gap-1.5 px-2 text-sm' : 'gap-1 px-1 text-[13px]';
    return [...select.options].map(item => {
        const active = item.value === select.value;
        const icon = iconOf ? iconOf(item.value) : null;
        const tone = icon ? icon[1] : '#5154d4';
        const style = active ? `background-color: ${tone}; border-color: ${lighten(tone, 0.45)}` : tintStyle(tone);
        const art = !icon ? '' : icon[0].startsWith('card:') ? cardArt(icon[0].slice(5), 21) : iconSvg(icon[0], active ? '#ffffff' : lighten(tone), 18);
        return `<button type="button" data-choose="${id}" data-value="${esc(item.value)}" aria-pressed="${active}" class="flex items-center justify-center min-h-[42px] min-w-0 ${size} rounded-full border font-semibold whitespace-nowrap ${active ? 'text-white' : 'text-sumink'}" style="${style}">${art ? `<span class="shrink-0 flex">${art}</span>` : ''}${esc(id === 'form-sub' && !item.value ? 'Загально' : item.textContent)}</button>`;
    }).join('');
}

function categoryTilesHtml() {
    const select = $('form-acc2');
    return [...select.options].map(({ value }) => {
        const active = value === select.value;
        const color = txColor({ type: form.type, category: value });
        return `<button type="button" data-choose="form-acc2" data-value="${esc(value)}" aria-pressed="${active}" class="flex flex-col items-center gap-1 min-w-0 py-2 rounded-2xl" style="${active ? `background-color: ${color}1f; box-shadow: inset 0 0 0 2px ${color}` : ''}">${(active ? solidTile : iconTile)(getIcon(value), color, 44)}<span class="max-w-full truncate text-[11px] leading-tight text-sumink ${active ? 'font-semibold' : ''}">${esc(value)}</span></button>`;
    }).join('');
}

function renderPickers() {
    const transfer = form.type === 'Transfer';
    const account = name => ACCOUNT_UI[name];
    const accountGrid = id => `grid gap-2 ${$(id).options.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`;
    $('form-acc1-chips').className = accountGrid('form-acc1');
    $('form-acc1-chips').innerHTML = chipsHtml('form-acc1', account);
    $('form-acc2-pick').className = transfer ? accountGrid('form-acc2') : 'grid grid-cols-5 gap-0.5 bg-sumcard rounded-[22px] p-1.5';
    $('form-acc2-pick').innerHTML = transfer ? chipsHtml('form-acc2', account) : categoryTilesHtml();
    const group = form.type === 'Expense' ? EXPENSE_TREE[$('form-acc2').value] : null;
    $('form-sub-chips').innerHTML = chipsHtml('form-sub', name => group?.subs[name] ? [group.subs[name], expenseColor(joinCategory($('form-acc2').value, name))] : null);
    // У переказі спершу «звідки», а в решті операцій головне — категорія.
    $('acc1-row').style.order = transfer ? '1' : '3';
}

function onChoose(event) {
    const choice = event.target.closest('[data-choose]');
    if (!choice) return;
    const select = $(choice.dataset.choose);
    select.value = choice.dataset.value;
    if (select.id === 'form-acc2') fillSubcategories();
    renderPickers();
}

// Список для спліту: одразу «категорія + підкатегорія» в одному випадному меню.
function splitCategoryOptions() {
    return Object.entries(EXPENSE_TREE).map(([parent, group]) => {
        const subs = Object.keys(group.subs);
        if (!subs.length) return option(parent);
        return `<optgroup label="${esc(parent)}">${subs.map(sub => option(joinCategory(parent, sub), sub)).join('')}${option(parent, `${parent} (загально)`)}</optgroup>`;
    }).join('');
}

const TYPE_ACTIVE = { Expense: 'bg-sumexp', Income: 'bg-sumgood', Transfer: 'bg-sumacc' };

function setFormType(type) {
    form.type = type;
    document.querySelectorAll('.tx-type-btn').forEach(button => {
        const active = button.id === `btn-type-${type.toLowerCase()}`;
        Object.values(TYPE_ACTIVE).forEach(name => button.classList.remove(name));
        if (active) button.classList.add(TYPE_ACTIVE[type]);
        button.classList.toggle('text-white', active);
        button.classList.toggle('text-sumtext', !active);
    });
    const accountOptions = names => names.map(n => option(n, ACCOUNTS[n].label)).join('');
    const isTransfer = type === 'Transfer';
    $('lbl-form-acc1').textContent = type === 'Income' ? 'На рахунок' : 'З рахунку';
    $('lbl-form-acc2').textContent = isTransfer ? 'На рахунок' : 'Категорія';
    $('form-acc1').innerHTML = accountOptions(isTransfer ? Object.keys(ACCOUNTS) : SPENDING_ACCOUNTS);
    $('form-acc2').innerHTML = isTransfer ? accountOptions(Object.keys(ACCOUNTS))
        : type === 'Income' ? INCOME_CATS.map(c => option(c)).join('') : parentOptions();
    if (isTransfer) $('form-acc2').value = 'Скарбничка';
    fillSubcategories();
    renderPickers();
    show($('split-module'), type === 'Expense' && Number(form.editing?.amount) > 0);
}

function resetSplit() {
    form.splitting = false;
    $('split-container').innerHTML = '';
    show($('split-container'), false);
    show($('btn-add-split-row'), false);
}

function openTxModal(id) {
    const tx = id ? state.transactions.find(t => t.id === id) : null;
    if (id && !tx) return;
    if (tx && (id.startsWith('inv-') || [tx.accountFrom, tx.accountTo].includes('Інвестиції'))) return alert(ERROR_TEXT.invalid_investment_row);
    form.editing = tx;
    $('modal-title').textContent = tx ? 'Редагування' : 'Нова операція';
    show($('btn-delete-tx'), Boolean(tx));
    $('form-amount').value = tx ? tx.amount || '' : '';
    $('form-desc').value = tx ? tx.description : '';
    $('form-date').max = toDateInput(new Date());
    $('form-date').value = toDateInput(tx ? parseTxDate(tx.date) : new Date());
    resetSplit();
    setFormType(tx ? tx.type : 'Expense');
    if (tx) {
        selectValue($('form-acc1'), tx.type === 'Income' ? tx.accountTo : tx.accountFrom);
        if (tx.type === 'Transfer') selectValue($('form-acc2'), tx.accountTo);
        else selectCategory(tx.category);
        renderPickers();
    }
    show($('tx-modal'), true);
    $('tx-scroll').scrollTop = 0;
}

function closeTxModal() {
    show($('tx-modal'), false);
}

function toggleSplitMode() {
    form.splitting = !form.splitting;
    show($('split-container'), form.splitting);
    show($('btn-add-split-row'), form.splitting);
    if (form.splitting && !$('split-container').children.length) { addSplitRow(); addSplitRow(); }
}

// Остання частина сама бере решту: сума чеку мінус те, що вже вписано вище. Якщо вписати своє значення, авто вимикається.
function refreshSplitRest() {
    const rows = [...$('split-container').children];
    const last = rows[rows.length - 1];
    if (!last || last.dataset.auto !== '1') return;
    const filled = rows.slice(0, -1).reduce((sum, row) => sum + (parseFloat(row.querySelector('.split-amount').value) || 0), 0);
    const rest = round2(Number(form.editing?.amount || 0) - filled);
    const input = last.querySelector('.split-amount');
    input.value = filled > 0 && rest > 0 ? String(rest) : '';
    input.classList.toggle('text-sumacc', input.value !== '');
}

function addSplitRow() {
    const container = $('split-container');
    const before = container.lastElementChild;
    if (before) before.dataset.auto = '';
    const row = document.createElement('div');
    row.className = 'flex gap-2 items-center bg-sumsoft p-2 rounded-xl border border-sumline';
    row.dataset.auto = '1';
    row.innerHTML = `<input type="number" inputmode="decimal" placeholder="Сума" class="w-24 bg-sumbg rounded-lg border border-sumline px-3 py-2 text-sm text-sumink font-bold split-amount focus:outline-none focus:border-sumacc"><select class="flex-1 bg-sumbg rounded-lg border border-sumline px-2 py-2 text-xs font-semibold text-sumink split-cat appearance-none focus:outline-none">${splitCategoryOptions()}</select><button type="button" aria-label="Прибрати частину" class="text-sumbad font-black px-3">✕</button>`;
    const amount = row.querySelector('.split-amount');
    amount.addEventListener('input', () => {
        // Своє значення в останньому полі вимикає авто; порожнє поле вмикає його знову.
        if (row === container.lastElementChild) { row.dataset.auto = amount.value === '' ? '1' : ''; amount.classList.remove('text-sumacc'); }
        refreshSplitRest();
    });
    row.querySelector('button').onclick = () => {
        const wasLast = row === container.lastElementChild;
        row.remove();
        if (wasLast && container.lastElementChild) container.lastElementChild.dataset.auto = '1';
        refreshSplitRest();
    };
    container.appendChild(row);
    refreshSplitRest();
}

function formDate() {
    const chosen = $('form-date').value;
    const base = form.editing ? parseTxDate(form.editing.date) : new Date();
    if (!chosen) return base;
    const [year, month, day] = chosen.split('-').map(Number);
    const result = new Date(base);
    result.setFullYear(year, month - 1, day);
    return result;
}

function submitSplit() {
    const splits = [...$('split-container').children].map(row => ({
        amount: round2(parseFloat(row.querySelector('.split-amount').value) || 0),
        category: row.querySelector('.split-cat').value,
        description: $('form-desc').value
    })).filter(s => s.amount > 0);
    if (splits.length < 2) return alert('Потрібно мінімум 2 частини');
    const difference = round2(form.editing.amount - splits.reduce((sum, s) => sum + s.amount, 0));
    if (difference !== 0) return alert(difference > 0 ? `Ще не розподілено ${fmt(difference)}` : `Частини перевищують чек на ${fmt(-difference)}`);
    if (!onlineOnly()) return;
    runAction($('btn-submit-tx'), () => api({ action: 'split', id: form.editing.id, splits }), closeTxModal);
}

// Та сама назва торговця, що й на сервері (без суми банку в дужках).
const merchantName = description => String(description ?? '').toLowerCase().split(' (')[0].trim();

// Інші нерозібрані операції того самого торговця.
function inboxTwins(tx, type) {
    const key = merchantName(tx.description);
    if (!key) return [];
    return state.transactions.filter(other => other.id !== tx.id && other.type === type &&
        INBOX_CATS.includes(other.category) && merchantName(other.description) === key);
}

function submitTx() {
    if (form.splitting && form.type === 'Expense') return submitSplit();
    const amount = round2(parseFloat($('form-amount').value));
    if (!(amount > 0)) return alert('Введіть суму');
    const first = $('form-acc1').value;
    const second = $('form-acc2').value;
    if (form.type === 'Transfer' && first === second) return alert('Виберіть два різні рахунки');
    const payload = {
        source: 'pwa', type: form.type, amount, description: $('form-desc').value,
        accountFrom: form.type === 'Income' ? '' : first,
        accountTo: form.type === 'Income' ? first : form.type === 'Transfer' ? second : '',
        category: form.type === 'Transfer' ? 'Переказ' : formCategory()
    };
    const editing = form.editing;
    if (!editing) {
        return runAction($('btn-submit-tx'), () => addTransaction({ ...payload, date: toWallClock(formDate()) }), closeTxModal);
    }
    if (!onlineOnly()) return;
    if ($('form-date').value !== toDateInput(parseTxDate(editing.date))) payload.date = toWallClock(formDate());
    const sorted = state.canBulk && needsReview(editing) && form.type !== 'Transfer' && !INBOX_CATS.includes(payload.category);
    let twins = sorted ? inboxTwins(editing, form.type) : [];
    if (twins.length && !confirm(`В Inbox є ще операції від «${String(editing.description).split(' (')[0]}»: ${twins.length}. Поставити їм теж «${payload.category}»?`)) twins = [];
    runAction($('btn-submit-tx'), async () => {
        await api({ ...payload, action: 'edit', id: editing.id });
        if (twins.length) await api({ action: 'categorizeMany', type: form.type, category: payload.category, ids: twins.slice(0, 200).map(t => t.id) });
    }, closeTxModal);
}

function deleteTx() {
    if (!confirm('Дійсно видалити транзакцію?') || !onlineOnly()) return;
    runAction($('btn-delete-tx'), () => api({ action: 'delete', id: form.editing.id }), closeTxModal);
}

// ===================== Статистика =====================

const STATS_KINDS = { Expense: { title: 'Витрати', none: 'витрат' }, Income: { title: 'Доходи', none: 'доходів' } };
const analytics = { chart: null, kind: 'Expense', range: newPeriod('month'), excluded: new Set(), total: 0 };

const categoryColor = parent => analytics.kind === 'Income'
    ? INCOME_COLORS[parent] || '#727780'
    : (EXPENSE_TREE[parent] || EXPENSE_TREE['Інше']).color;

// Попередній такий самий період. Незакінчений порівнюємо з тією ж кількістю днів.
function comparisonRange() {
    const period = analytics.range;
    if (isFixedPeriod(period)) return null;
    const current = periodRange(period);
    const previous = periodRange({ ...period, offset: period.offset - 1 });
    const now = new Date();
    if (current.end > now) {
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const days = Math.round((today - current.start) / 864e5);
        const start = previous.start;
        const cut = new Date(start.getFullYear(), start.getMonth(), start.getDate() + days, 23, 59, 59, 999);
        if (cut < previous.end) previous.end = cut;
    }
    return previous;
}

function rangeText({ start, end }) {
    const year = end.getFullYear() === new Date().getFullYear() ? '' : ` ${end.getFullYear()}`;
    const day = date => `${date.getDate()} ${UK_MONTHS[date.getMonth()]}`;
    if (start.toDateString() === end.toDateString()) return day(end) + year;
    if (start.getMonth() === end.getMonth()) return `${start.getDate()}–${day(end)}${year}`;
    return `${day(start)} – ${day(end)}${year}`;
}

// Більші витрати червоні, більші доходи зелені.
const changeColor = diff => (diff > 0) === (analytics.kind === 'Expense') ? 'text-sumbad' : 'text-sumgood';
const changeText = diff => `${diff > 0 ? '▲' : '▼'} ${fmt(Math.abs(diff))}`;

function comparisonHtml(total, previousTotal, range) {
    if (!range) return '';
    if (!previousTotal) return `<span class="text-sumtext">За ${rangeText(range)} ${STATS_KINDS[analytics.kind].none} не було</span>`;
    const diff = round2(total - previousTotal);
    if (!diff) return `<span class="text-sumtext">Стільки ж, як за ${rangeText(range)}</span>`;
    const percent = Math.round((diff / previousTotal) * 100);
    return `<span class="${changeColor(diff)}">${changeText(diff)} (${percent > 0 ? '+' : ''}${percent}%)</span> <span class="text-sumtext">проти ${rangeText(range)}</span>`;
}

// Бюджети місячні, тому показуються лише в місячному вигляді.
const hasBudgets = () => analytics.kind === 'Expense' && analytics.range.type === 'month';
const budgetFor = parent => hasBudgets() ? state.budgets[parent] || 0 : 0;
const budgetLeftText = (sum, budget) => sum > budget
    ? `<span class="text-sumbad">перевищено на ${fmt(sum - budget)}</span>`
    : `лишилось ${fmt(budget - sum)}`;

function budgetBarHtml(parent, sum, budget) {
    const width = Math.min(100, (sum / budget) * 100);
    const color = sum > budget ? '#d0443a' : categoryColor(parent);
    return `<div class="w-full bg-sumsoft rounded-full h-[6px] mt-1"><div class="h-[6px] rounded-full" style="width: ${width}%; background-color: ${color}"></div></div>
        <p class="text-[11px] font-medium text-sumtext mt-2">Бюджет ${fmt(budget)} · ${budgetLeftText(sum, budget)}</p>`;
}

function categorySummaryHtml(parent, total) {
    const range = comparisonRange();
    const previous = range ? sumAmounts(statsInPeriod(range).filter(tx => splitCategory(tx.category)[0] === parent)) : 0;
    const compare = range ? `<p class="text-xs font-semibold text-center">${comparisonHtml(total, previous, range)}</p>` : '';
    if (!hasBudgets()) return compare;
    const budget = budgetFor(parent);
    const button = `<button data-budget class="w-full py-3 text-sm font-semibold text-sumacc bg-sumacc/25 rounded-xl">${budget ? 'Змінити бюджет' : 'Встановити бюджет на місяць'}</button>`;
    return `${compare}<div class="bg-sumcard p-3 rounded-2xl space-y-3">${budget ? `<div>${budgetBarHtml(parent, total, budget)}</div>` : ''}${button}</div>`;
}

function openBudgetModal() {
    const budget = state.budgets[state.subView.name] || 0;
    $('budget-title').textContent = `Бюджет: ${state.subView.name}`;
    $('budget-input').value = budget || '';
    show($('btn-remove-budget'), Boolean(budget));
    show($('budget-modal'), true);
}

function saveBudget(button, remove) {
    const limit = remove ? 0 : round2(parseFloat($('budget-input').value));
    if (!remove && !(limit > 0)) return alert('Введіть суму');
    if (!onlineOnly()) return;
    runAction(button, () => api({ action: 'setBudget', category: state.subView.name, limit }), () => show($('budget-modal'), false));
}

function statsInPeriod(range = periodRange(analytics.range), kind = analytics.kind) {
    const { start, end } = range;
    return state.transactions.filter(tx => {
        const date = parseTxDate(tx.date);
        return tx.type === kind && Number(tx.amount) > 0 && !CORRECTION_CATS.includes(tx.category) && date >= start && date <= end;
    });
}

// Перемикач із сумами обох сторін і різницею між ними за вибраний період.
const KIND_ACTIVE = { Expense: 'bg-sumexp', Income: 'bg-sumgood' };

function statsKindHtml() {
    const totals = Object.fromEntries(Object.keys(STATS_KINDS).map(kind => [kind, sumAmounts(statsInPeriod(undefined, kind))]));
    const flow = round2(totals.Income - totals.Expense);
    const buttons = Object.entries(STATS_KINDS).map(([kind, { title }]) => {
        const active = kind === analytics.kind;
        return `<button type="button" data-stats-kind="${kind}" aria-pressed="${active}" class="py-2 rounded-2xl transition-colors ${active ? `${KIND_ACTIVE[kind]} text-white` : ''}">
            <span class="block text-xs font-medium ${active ? 'text-white' : 'text-sumtext'}">${title}</span>
            <span class="block text-base font-bold ${active ? 'text-white' : kind === 'Income' ? 'text-sumgood' : 'text-sumbad'}">${fmtNumber(totals[kind])}</span>
        </button>`;
    }).join('');
    return `<div class="grid grid-cols-2 gap-1 bg-sumsoft p-1 rounded-[20px]">${buttons}</div>
        <p class="text-xs font-semibold text-sumtext text-center mt-2">Грошовий потік: <span class="${flow < 0 ? 'text-sumbad' : 'text-sumgood'}">${flow > 0 ? '+' : flow < 0 ? '−' : ''}${fmt(Math.abs(flow))}</span></p>`;
}

function setStatsKind(kind) {
    if (analytics.kind === kind) return;
    analytics.kind = kind;
    analytics.excluded.clear();
    updateAnalytics();
}

function resetChartCenter() {
    show($('chart-icon-box'), false);
    $('chart-lbl').textContent = STATS_KINDS[analytics.kind].title;
    $('chart-val').textContent = fmt(analytics.total);
}

function drawChart(entries) {
    if (!window.Chart) return;
    if (analytics.chart) analytics.chart.destroy();
    const empty = entries.length === 0;
    analytics.chart = new Chart($('analytics-chart'), {
        type: 'doughnut',
        data: {
            labels: empty ? ['Немає'] : entries.map(([category]) => category),
            datasets: [{
                data: empty ? [1] : entries.map(([, sum]) => sum),
                backgroundColor: empty ? [chartLine()] : entries.map(([category]) => categoryColor(category)),
                borderWidth: 0, spacing: empty ? 0 : 8
            }]
        },
        options: {
            cutout: '75%', layout: { padding: 5 }, plugins: { legend: { display: false }, tooltip: { enabled: false } },
            onClick: (event, elements) => {
                if (empty || !elements.length) return resetChartCenter();
                const [category, sum] = entries[elements[0].index];
                $('chart-icon-box').innerHTML = iconSvg(getIcon(category), lighten(categoryColor(category)), 26);
                show($('chart-icon-box'), true);
                $('chart-lbl').textContent = category;
                $('chart-val').textContent = ((sum / analytics.total) * 100).toFixed(0) + '%';
            }
        }
    });
}

function categoryHtml(category, sum, previous) {
    const excluded = analytics.excluded.has(category);
    const percent = !excluded && analytics.total > 0 ? (sum / analytics.total) * 100 : 0;
    const budget = budgetFor(category);
    const diff = previous === null ? 0 : round2(sum - previous);
    const bar = excluded ? '' : budget ? budgetBarHtml(category, sum, budget)
        : `<div class="w-full bg-sumink/15 rounded-full h-[6px] mt-1"><div class="h-[6px] rounded-full" style="width: ${percent}%; background-color: ${categoryColor(category)}"></div></div>`;
    const change = excluded || !diff ? '' : ` · <span class="${changeColor(diff)}">${changeText(diff)}</span>`;
    return `
    <div class="p-3.5 rounded-[20px] border mb-2 cursor-pointer ${excluded ? 'opacity-40' : ''}" style="${tintStyle(categoryColor(category))}" data-category="${esc(category)}">
        <div class="flex justify-between items-center mb-2">
            <div class="flex items-center gap-3">
                <div data-toggle-category>${solidTile(getIcon(category), categoryColor(category), 42)}</div>
                <span class="font-semibold text-sumink text-sm">${esc(category)}</span>
            </div>
            <div class="text-right">
                <div class="text-sm font-bold text-sumink">${fmt(sum)}</div>
                ${excluded ? '' : `<div class="text-[11px] font-semibold text-sumtext mt-0.5">${percent.toFixed(1).replace('.', ',')}%${change}</div>`}
            </div>
        </div>
        ${bar}
    </div>`;
}

function updateAnalytics() {
    $('stats-bar').innerHTML = periodBarHtml('stats');
    $('stats-kind').innerHTML = statsKindHtml();

    const parentOf = tx => splitCategory(tx.category)[0];
    const sorted = sumBy(statsInPeriod(), parentOf);
    // Категорії з бюджетом видно навіть без витрат.
    Object.keys(state.budgets).forEach(parent => {
        if (budgetFor(parent) && !sorted.some(([category]) => category === parent)) sorted.push([parent, 0]);
    });
    const active = sorted.filter(([category, sum]) => sum > 0 && !analytics.excluded.has(category));
    analytics.total = active.reduce((sum, [, value]) => sum + value, 0);

    const previousRange = comparisonRange();
    const previous = new Map(previousRange ? sumBy(statsInPeriod(previousRange), parentOf) : []);
    const previousTotal = [...previous].reduce((sum, [category, value]) => analytics.excluded.has(category) ? sum : sum + value, 0);
    $('analytics-compare').innerHTML = comparisonHtml(analytics.total, previousTotal, previousRange);

    const budgeted = sorted.filter(([category]) => budgetFor(category));
    const limit = budgeted.reduce((sum, [category]) => sum + budgetFor(category), 0);
    const spent = budgeted.reduce((sum, [, value]) => sum + value, 0);
    $('analytics-budget').innerHTML = limit ? `У бюджетах: ${fmt(spent)} з ${fmt(limit)}` : '';

    resetChartCenter();
    drawChart(active);
    $('analytics-categories').innerHTML = sorted
        .map(([category, sum]) => categoryHtml(category, sum, previousTotal ? previous.get(category) || 0 : null)).join('');
}

function toggleCategory(category) {
    if (!analytics.excluded.delete(category)) analytics.excluded.add(category);
    updateAnalytics();
}

// ===================== Запуск =====================

const chartInk = () => window.IS_LIGHT ? '#5a5e64' : '#a6abc3';
const chartLine = () => window.IS_LIGHT ? '#dddcd6' : '#3a3f56';
if (window.Chart) Object.assign(Chart.defaults, { color: chartInk(), borderColor: chartLine() });

// Зміна теми (вибір у налаштуваннях чи перемикання iPhone): оновити кольори графіків і перемалювати поточний екран.
window.addEventListener('themechange', () => {
    if (window.Chart) Object.assign(Chart.defaults, { color: chartInk(), borderColor: chartLine() });
    if (!unlocked) return;
    renderTransactions();
    renderPickers();
    switchTab(state.tab);
    renderSecurity();
});

// Один обробник для динамічних елементів: дані користувача не потрапляють у код.
// Кнопки в розмітці описані атрибутами data-act та data-arg, а не вбудованим кодом: тоді CSP може забороняти вбудовані скрипти.
const CLICK_ACTIONS = {
    tab: switchTab, invest: openInvest, back: closeSubView, 'edit-balance': openBalanceModal, 'save-balance': saveNewBalance,
    account: openAccountDetails, theme: mode => window.setThemeMode(mode), faceid: enableFaceId, 'test-mode': toggleTestMode, lock: () => showAuthScreen(), forget: confirmForget,
    'close-tx': closeTxModal, 'form-type': setFormType, split: toggleSplitMode, 'split-row': () => addSplitRow(),
    close: id => show($(id), false)
};

document.addEventListener('click', event => {
    const target = event.target;
    const action = target.closest('[data-act]');
    if (action) return CLICK_ACTIONS[action.dataset.act](action.dataset.arg);
    const tx = target.closest('[data-tx]');
    if (tx) return openTxModal(tx.dataset.tx);
    if (target.closest('[data-budget]')) return openBudgetModal();
    const more = target.closest('[data-more]');
    if (more) return showMore(more.dataset.more);
    const kind = target.closest('[data-stats-kind]');
    if (kind) return setStatsKind(kind.dataset.statsKind);
    const sub = target.closest('[data-sub]');
    if (sub) return openCategoryDetails(state.subView.name, sub.dataset.sub === state.subView.sub ? null : sub.dataset.sub);
    const category = target.closest('[data-category]');
    if (category) {
        return target.closest('[data-toggle-category]') ? toggleCategory(category.dataset.category) : openCategoryDetails(category.dataset.category);
    }
});

$('btn-sync').onclick = () => { capUi.loadedAt = 0; flushQueue().finally(syncData); };
$('search-input').oninput = onSearchInput;
$('search-input').onkeydown = event => { if (event.key === 'Enter') event.target.blur(); };
$('search-clear').onclick = clearSearch;
$('btn-search').onclick = toggleSearch;
$('btn-add-modal').onclick = () => openTxModal(null);
$('btn-submit-tx').onclick = submitTx;
$('btn-delete-tx').onclick = deleteTx;
$('btn-setup').onclick = saveSetup;
$('tx-modal').addEventListener('click', onChoose);
$('btn-wallets').onclick = toggleWallets;
$('month-card').onclick = openMonthStats;
$('recap-modal').addEventListener('click', event => { if (event.target.closest('#recap-stats')) openRecapStats(); });
$('recap-card').addEventListener('click', event => {
    if (event.target.closest('#recap-close')) closeRecap();
    else if (event.target.closest('#recap-open')) openRecapSheet();
});
$('btn-invest-sync').onclick = $('btn-sync').onclick;
$('btn-gear').onclick = openSettings;
$('inbox-row').onclick = openInbox;
$('btn-to-expenses').onclick = () => switchTab('overview');
$('btn-pko').onclick = openPkoModal;
$('btn-pko-account').onclick = openPkoModal;
$('pko-file').onchange = event => loadPkoFile(event.target.files[0]);
$('pko-result').onchange = onPkoChange;
$('pko-footer').onchange = onPkoChange;
$('btn-pko-import').onclick = submitPkoImport;
$('btn-save-budget').onclick = () => saveBudget($('btn-save-budget'), false);
$('btn-remove-budget').onclick = () => saveBudget($('btn-remove-budget'), true);
registerPeriodBar('stats', analytics.range, updateAnalytics);
initInvest();
initAchievements();

buildNumpad();
showAuthScreen();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(console.error);
