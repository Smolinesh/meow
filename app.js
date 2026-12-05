'use strict';

// ===================== Налаштування =====================

const WEB_APP_URL = 'https://script.google.com/macros/s/AKfycbyUYcXCmaaLYy6LulCMbLJDl2aVfF2qdmZITp-MoNptHnH9CvJX2ndKzib4XAOta9r6Iw/exec';
const MAX_PIN_ATTEMPTS = 5;
const LOCK_AFTER_MS = 5 * 60 * 1000;

const STORE = {
    token: 'ft.token', pin: 'ft.pin', fails: 'ft.fails', passkey: 'ft.passkey',
    queue: 'offlineTxQueue', rejected: 'ft.rejected'
};

const ACCOUNTS = {
    'PKO': { label: 'PKO Bank', balanceId: 'bal-pko' },
    'Monobank': { label: 'Monobank', balanceId: 'bal-mono' },
    'Готівка': { label: 'Готівка', balanceId: 'bal-cash' },
    'Скарбничка': { label: 'Скарбничка', balanceId: 'bal-jar' }
};
const SPENDING_ACCOUNTS = ['PKO', 'Monobank', 'Готівка'];

const CAT_ICONS = {
    'Їжа: Магазини': '🛒', 'Їжа: Ресторани': '🍔',
    'Трансп: Гром.': '🚌', 'Трансп: Машина': '🚗', 'Трансп: Таксі': '🚕',
    'Житло: Оренда': '🏠', 'Житло: Побут': '🧻',
    'Підписки': '📱', 'Догляд': '✂️',
    'Дрібниці': '🛍️', 'Розваги': '🍿', 'Речі': '👕', 'Техніка': '💻',
    'Здоров\'я: Аптека': '💊', 'Здоров\'я: Лікарі': '🩺',
    'Зарплата': '💰', 'Відсотки': '📈', 'Подарунок': '🎁', 'Переказ': '⇄',
    'Корекція': '🔧', '⚠️ Очікує конвертації': '⏳', 'Нерозподілене': '❓', 'Інше': '📦'
};
const NOT_EXPENSE_CATS = ['Зарплата', 'Відсотки', 'Подарунок', 'Переказ', 'Корекція', '⚠️ Очікує конвертації', 'Нерозподілене', 'Інше'];
const EXPENSE_CATS = Object.keys(CAT_ICONS).filter(c => !NOT_EXPENSE_CATS.includes(c)).concat('Інше');
const INCOME_CATS = ['Зарплата', 'Подарунок', 'Відсотки', 'Переказ', 'Інше'];
const INBOX_CATS = ['Нерозподілене', '⚠️ Очікує конвертації'];
const CORRECTION_CATS = ['Корекція', 'Корекція балансу'];

const CAT_COLORS = { 'Їжа: Магазини': '#7df2d5', 'Трансп: Гром.': '#3b82f6', 'Розваги': '#8b5cf6', 'Підписки': '#ec4899', 'Житло: Оренда': '#f5a623' };
const BASE_COLORS = ['#f5a623', '#ef4444', '#ec4899', '#14b8a6', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#7df2d5'];

const UK_DAYS = ['неділя', 'понеділок', 'вівторок', 'середа', 'четвер', 'п\'ятниця', 'субота'];
const UK_MONTHS = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
const UK_MONTHS_NOM = ['Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень', 'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень'];

// ===================== Утиліти =====================

const $ = id => document.getElementById(id);
const show = (el, visible) => el.classList.toggle('hidden', !visible);
const fmt = num => (Number(num) || 0).toFixed(2) + ' PLN';
const round2 = num => Math.round(num * 100) / 100;
const getIcon = cat => CAT_ICONS[cat] || '💳';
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

function toDateInput(date) {
    const pad = n => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function parseTxDate(value) {
    const text = String(value || '');
    const dotted = text.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
    if (dotted) return new Date(+dotted[3], dotted[2] - 1, +dotted[1], +(dotted[4] || 0), +(dotted[5] || 0));
    const date = new Date(text);
    return isNaN(date) ? new Date() : date;
}

// ===================== API =====================

class ServerError extends Error {}

async function api(payload, token = localStorage.getItem(STORE.token)) {
    const response = await fetch(WEB_APP_URL, { method: 'POST', body: JSON.stringify({ ...payload, token }) });
    const data = await response.json();
    if (data.status !== 'success') throw new ServerError(data.message || 'unknown');
    return data;
}

const ERROR_TEXT = {
    unauthorized: 'Ключ доступу не підходить.',
    invalid_amount: 'Некоректна сума.',
    invalid_same_account: 'Рахунки переказу мають бути різними.',
    invalid_split_sum: 'Сума частин не дорівнює сумі операції.',
    invalid_id_not_found: 'Операцію не знайдено. Онови список.'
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
    ['tx-modal', 'balance-modal', 'period-modal'].forEach(id => show($(id), false));
    show($('auth-screen'), true);
    show($('setup-panel'), !isConfigured());
    show($('pin-panel'), isConfigured());
    $('auth-message').textContent = message;
}

function forgetDevice(message) {
    [STORE.token, STORE.pin, STORE.fails, STORE.passkey].forEach(key => localStorage.removeItem(key));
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
        dot.classList.toggle('bg-[#2d63f5]', i < currentPin.length);
        dot.classList.toggle('bg-sumcard', i >= currentPin.length);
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
        button.className = 'h-16 flex items-center justify-center text-2xl font-bold bg-[#1c212b] rounded-2xl active:bg-[#2a2f3a] text-white';
        button.innerHTML = key === 'ID' ? '<span class="text-sm text-sumblue font-bold">FaceID</span>'
            : key === 'C' ? '<span class="text-xl font-bold text-red-400">C</span>' : key;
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
                rp: { name: 'Finance' },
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
    if (!saved) return alert('Спочатку увійди за PIN і увімкни Face ID у вкладці «Правила».');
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

function renderSecurity() {
    $('btn-faceid').textContent = localStorage.getItem(STORE.passkey) ? 'Face ID увімкнено (налаштувати знову)' : 'Увімкнути Face ID';
}

function confirmForget() {
    if (confirm('Видалити ключ доступу з цього пристрою?')) forgetDevice('');
}

document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (unlocked && hiddenAt && Date.now() - hiddenAt > LOCK_AFTER_MS) showAuthScreen();
});

// ===================== Дані та офлайн-черга =====================

const state = { transactions: [], rules: [], balances: {}, tab: 'overview', subView: { type: null, name: null } };

function updateSyncButton(label) {
    const waiting = readList(STORE.queue).length;
    $('btn-sync').textContent = label || (waiting ? `Синхронізувати (${waiting})` : 'Синхронізувати');
}

async function syncData() {
    if (!unlocked) return;
    if (!navigator.onLine) return updateSyncButton(`Офлайн (${readList(STORE.queue).length})`);
    updateSyncButton('Оновл...');
    try {
        const data = await api({ action: 'list' });
        state.transactions = data.transactions;
        state.rules = data.rules || [];
        state.balances = data.balances;
        renderBalances(data.balance);
        renderTransactions();
        updateAnalytics();
        renderRules();
        if (state.tab === 'sub-transactions') refreshSubView();
        updateSyncButton();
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
                writeList(STORE.rejected, readList(STORE.rejected).concat(item));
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

const VIEWS = ['overview', 'inbox', 'accounts', 'analytics', 'settings', 'sub-transactions'];
const TAB_TITLES = { overview: 'Огляд', inbox: 'Inbox', accounts: 'Рахунки', analytics: 'Статистика', settings: 'Правила' };

function switchTab(tab) {
    state.tab = tab;
    VIEWS.forEach(view => show($(`view-${view}`), view === tab));
    Object.keys(TAB_TITLES).forEach(view => {
        $(`nav-${view}`).classList.toggle('text-sumblue', view === tab);
        $(`nav-${view}`).classList.toggle('text-sumtext', view !== tab);
    });
    const isSub = tab === 'sub-transactions';
    show($('main-header'), !isSub);
    show($('sub-header'), isSub);
    show($('main-nav'), !isSub);
    show($('btn-add-modal'), !isSub);
    if (!isSub) {
        $('main-nav').classList.add('flex');
        $('header-title').textContent = TAB_TITLES[tab];
    }
    if (tab === 'analytics') updateAnalytics();
}

function closeSubView() {
    switchTab(state.subView.type === 'account' ? 'accounts' : 'analytics');
}

// ===================== Списки операцій =====================

function renderBalances(total) {
    $('balance-display').textContent = fmt(total);
    Object.entries(ACCOUNTS).forEach(([name, account]) => { $(account.balanceId).textContent = fmt(state.balances[name]); });
    $('total-wallets').textContent = fmt(SPENDING_ACCOUNTS.reduce((sum, name) => sum + (state.balances[name] || 0), 0));
    $('total-savings').textContent = fmt(state.balances['Скарбничка']);
}

function dayHeaderHtml(date, sum) {
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    let title;
    if (date.toDateString() === today.toDateString()) title = '<span class="text-base font-bold text-[#e2e4e9]">Сьогодні</span>';
    else if (date.toDateString() === yesterday.toDateString()) title = '<span class="text-base font-bold text-[#e2e4e9]">Вчора</span>';
    else title = `<div class="flex items-center gap-2"><span class="text-2xl font-normal text-[#e2e4e9]">${date.getDate()}</span><div class="flex flex-col"><span class="text-[13px] text-[#e2e4e9] leading-tight">${UK_DAYS[date.getDay()]}</span><span class="text-[11px] text-sumtext leading-tight">${UK_MONTHS[date.getMonth()]} ${date.getFullYear()}</span></div></div>`;
    const color = sum > 0 ? 'text-[#10b981]' : sum < 0 ? 'text-[#ef4444]' : 'text-sumtext';
    return `<div class="flex justify-between items-end mb-2 mt-6 px-1 border-b border-[#1e2433] pb-2">${title}<div class="text-[15px] font-bold ${color}">${sum > 0 ? '+' : ''}${fmt(Math.abs(sum))}</div></div>`;
}

function txHtml(tx, isInbox) {
    const isTransfer = tx.type === 'Transfer';
    const isIncome = tx.type === 'Income';
    const color = isTransfer ? 'text-[#e2e4e9]' : isIncome ? 'text-[#10b981]' : 'text-sumtext';
    const category = isTransfer ? 'Переказ' : tx.category;
    const account = isTransfer ? `${tx.accountFrom} → ${tx.accountTo}` : (tx.accountFrom || tx.accountTo || 'Гаманець');
    const description = tx.description ? `<span class="block text-[11px] text-sumtext mt-1 truncate italic">${esc(tx.description)}</span>` : '';
    return `
    <div class="flex justify-between items-center py-3 px-2 active:bg-[#1c212c] rounded-2xl transition-colors cursor-pointer ${isInbox ? 'border-l-2 border-[#f5a623] pl-3' : ''}" data-tx="${esc(tx.id)}">
        <div class="flex items-center gap-4 flex-1 min-w-0">
            <div class="w-11 h-11 shrink-0 rounded-[14px] bg-[#151923] flex items-center justify-center text-[22px]">${getIcon(category)}</div>
            <div class="flex-1 min-w-0 pr-2">
                <p class="font-medium text-[#e2e4e9] text-[15px] leading-tight truncate">${esc(category)}</p>
                <div class="flex items-center gap-1 mt-0.5">
                    <svg class="w-[11px] h-[11px] text-sumtext shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z"/></svg>
                    <span class="text-[11px] font-medium text-sumtext truncate">${esc(account)}</span>
                </div>
                ${description}
            </div>
        </div>
        <p class="font-bold text-[16px] tracking-tight shrink-0 ${color}">${isIncome ? '+' : ''}${fmt(Math.abs(tx.amount))}</p>
    </div>`;
}

const emptyHtml = text => `<div class="p-6 text-center text-sumtext text-sm font-medium border border-dashed border-[#2a2f3a] rounded-2xl mt-4">${text}</div>`;

function renderList(list, containerId, { isInbox = false, emptyText = 'Немає транзакцій.' } = {}) {
    const days = new Map();
    [...list].sort((a, b) => parseTxDate(b.date) - parseTxDate(a.date)).forEach(tx => {
        const date = parseTxDate(tx.date);
        const key = date.toDateString();
        if (!days.has(key)) days.set(key, { date, items: [], sum: 0 });
        const day = days.get(key);
        day.items.push(tx);
        if (tx.type === 'Expense') day.sum -= Number(tx.amount);
        else if (tx.type === 'Income') day.sum += Number(tx.amount);
    });
    $(containerId).innerHTML = days.size
        ? [...days.values()].map(day => dayHeaderHtml(day.date, day.sum) + day.items.map(tx => txHtml(tx, isInbox)).join('')).join('')
        : emptyHtml(emptyText);
}

function renderTransactions() {
    const inbox = state.transactions.filter(tx => INBOX_CATS.includes(tx.category));
    renderList(state.transactions.filter(tx => !INBOX_CATS.includes(tx.category)), 'transactions-container');
    renderList(inbox, 'inbox-container', { isInbox: true, emptyText: 'Inbox порожній 🎉' });
    show($('inbox-badge'), inbox.length > 0);
}

function showSubView(title, label, amount, list) {
    switchTab('sub-transactions');
    $('sub-header-title').textContent = title;
    $('sub-view-lbl').textContent = label;
    $('sub-view-balance').textContent = fmt(amount);
    renderList(list, 'sub-transactions-container');
}

function openAccountDetails(name) {
    state.subView = { type: 'account', name };
    show($('btn-edit-balance'), true);
    show($('sub-header-placeholder'), false);
    showSubView(name, 'Поточний баланс', state.balances[name] || 0,
        state.transactions.filter(tx => tx.accountFrom === name || tx.accountTo === name));
}

function openCategoryDetails(category) {
    state.subView = { type: 'category', name: category };
    show($('btn-edit-balance'), false);
    show($('sub-header-placeholder'), true);
    const list = expensesInPeriod().filter(tx => (tx.category || 'Інше') === category);
    showSubView(category, 'Витрати', list.reduce((sum, tx) => sum + Number(tx.amount), 0), list);
}

function refreshSubView() {
    if (state.subView.type === 'account') openAccountDetails(state.subView.name);
    else openCategoryDetails(state.subView.name);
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
    runAction($('btn-save-balance'), () => addTransaction({
        source: 'pwa', type: diff > 0 ? 'Income' : 'Expense', date: new Date().toISOString(), amount: Math.abs(diff),
        accountFrom: diff < 0 ? name : '', accountTo: diff > 0 ? name : '',
        category: 'Корекція', description: 'Корекція балансу'
    }), close);
}

// ===================== Правила =====================

function renderRules() {
    $('rule-category').innerHTML = EXPENSE_CATS.map(c => option(c)).join('');
    $('rules-container').innerHTML = state.rules.length ? state.rules.map(rule => `
        <div class="flex justify-between items-center bg-sumbg p-3 rounded-xl border border-[#2a2f3a]">
            <div class="flex flex-col"><span class="text-sm font-bold text-white">${esc(rule.keyword)}</span><span class="text-[10px] font-semibold text-sumblue uppercase tracking-widest mt-1">${esc(rule.category)}</span></div>
            <button data-delete-rule="${esc(rule.keyword)}" class="text-red-400 font-bold p-2 active:scale-90">✕</button>
        </div>`).join('') : '<p class="text-xs text-sumtext text-center">Правил ще немає.</p>';
}

function addRule() {
    const keyword = $('rule-keyword').value.toLowerCase().trim();
    if (!keyword) return alert('Введіть ключове слово');
    if (!onlineOnly()) return;
    runAction($('btn-add-rule'), () => api({ action: 'addRule', keyword, category: $('rule-category').value }),
        () => { $('rule-keyword').value = ''; });
}

function deleteRule(button) {
    const keyword = button.dataset.deleteRule;
    if (!confirm(`Видалити правило для "${keyword}"?`) || !onlineOnly()) return;
    runAction(button, () => api({ action: 'deleteRule', keyword }), () => {});
}

// ===================== Форма операції =====================

const form = { editing: null, type: 'Expense', splitting: false };

// Зберігає значення, якого немає у стандартному списку (напр. «Нерозподілене»).
function selectValue(select, value) {
    if (!value) return;
    if (![...select.options].some(o => o.value === value)) select.insertAdjacentHTML('afterbegin', option(value));
    select.value = value;
}

function setFormType(type) {
    form.type = type;
    document.querySelectorAll('.tx-type-btn').forEach(button => {
        const active = button.id === `btn-type-${type.toLowerCase()}`;
        button.classList.toggle('bg-sumcard', active);
        button.classList.toggle('text-white', active);
        button.classList.toggle('text-sumtext', !active);
    });
    const accountOptions = names => names.map(n => option(n, ACCOUNTS[n].label)).join('');
    const isTransfer = type === 'Transfer';
    $('lbl-form-acc1').textContent = type === 'Income' ? 'На рахунок' : 'З рахунку';
    $('lbl-form-acc2').textContent = isTransfer ? 'На рахунок' : 'Категорія';
    $('form-acc1').innerHTML = accountOptions(isTransfer ? Object.keys(ACCOUNTS) : SPENDING_ACCOUNTS);
    $('form-acc2').innerHTML = isTransfer ? accountOptions(Object.keys(ACCOUNTS))
        : (type === 'Income' ? INCOME_CATS : EXPENSE_CATS).map(c => option(c)).join('');
    if (isTransfer) $('form-acc2').value = 'Скарбничка';
    show($('split-module'), type === 'Expense' && Boolean(form.editing));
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
    form.editing = tx;
    $('modal-title').textContent = tx ? 'Редагування' : 'Нова операція';
    show($('btn-delete-tx'), Boolean(tx));
    $('form-amount').value = tx ? tx.amount || '' : '';
    $('form-desc').value = tx ? tx.description : '';
    $('form-date').value = toDateInput(tx ? parseTxDate(tx.date) : new Date());
    resetSplit();
    setFormType(tx ? tx.type : 'Expense');
    if (tx) {
        selectValue($('form-acc1'), tx.type === 'Income' ? tx.accountTo : tx.accountFrom);
        selectValue($('form-acc2'), tx.type === 'Transfer' ? tx.accountTo : tx.category);
    }
    show($('tx-modal'), true);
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

function addSplitRow() {
    const row = document.createElement('div');
    row.className = 'flex gap-2 items-center bg-[#1c212b] p-2 rounded-xl border border-[#2a2f3a]';
    row.innerHTML = `<input type="number" inputmode="decimal" placeholder="Сума" class="w-24 bg-sumbg rounded-lg border border-[#2a2f3a] px-3 py-2 text-sm text-white font-bold split-amount focus:outline-none focus:border-sumblue"><select class="flex-1 bg-sumbg rounded-lg border border-[#2a2f3a] px-2 py-2 text-xs font-semibold text-white split-cat appearance-none focus:outline-none">${EXPENSE_CATS.map(c => option(c)).join('')}</select><button type="button" class="text-red-400 font-black px-3">✕</button>`;
    row.querySelector('button').onclick = () => row.remove();
    $('split-container').appendChild(row);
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
        category: form.type === 'Transfer' ? 'Переказ' : second
    };
    const editing = form.editing;
    if (!editing) {
        return runAction($('btn-submit-tx'), () => addTransaction({ ...payload, date: formDate().toISOString() }), closeTxModal);
    }
    if (!onlineOnly()) return;
    if ($('form-date').value !== toDateInput(parseTxDate(editing.date))) payload.date = formDate().toISOString();
    runAction($('btn-submit-tx'), () => api({ ...payload, action: 'edit', id: editing.id }), closeTxModal);
}

function deleteTx() {
    if (!confirm('Дійсно видалити транзакцію?') || !onlineOnly()) return;
    runAction($('btn-delete-tx'), () => api({ action: 'delete', id: form.editing.id }), closeTxModal);
}

// ===================== Статистика =====================

const analytics = { chart: null, period: 'month', offset: 0, excluded: new Set(), total: 0 };

function categoryColor(category) {
    if (!CAT_COLORS[category]) CAT_COLORS[category] = BASE_COLORS[Object.keys(CAT_COLORS).length % BASE_COLORS.length];
    return CAT_COLORS[category];
}

function toggleDateInputs(id) {
    ['custom-date-inputs', 'single-date-inputs'].forEach(other => {
        const el = $(other);
        const open = other === id && el.classList.contains('hidden');
        el.classList.toggle('hidden', !open);
        el.classList.toggle('flex', open);
    });
}
const toggleCustomDates = () => toggleDateInputs('custom-date-inputs');
const toggleSingleDate = () => toggleDateInputs('single-date-inputs');

function setPeriodType(type) {
    analytics.period = type;
    analytics.offset = 0;
    show($('period-modal'), false);
    toggleDateInputs(null);
    updateAnalytics();
}

function changePeriodOffset(direction) {
    if (analytics.period === 'all' || analytics.period === 'custom') return;
    analytics.offset += direction;
    updateAnalytics();
}

function getPeriodRange() {
    const now = new Date();
    const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()];
    const offset = analytics.offset;
    const dayStart = value => new Date(value + 'T00:00:00');
    const dayEnd = date => new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999);
    const longDate = date => `${date.getDate()} ${UK_MONTHS[date.getMonth()]}`;
    const shortDate = date => `${date.getDate()}.${date.getMonth() + 1}.${String(date.getFullYear()).slice(-2)}`;

    switch (analytics.period) {
        case 'all':
            return { start: new Date(2000, 0, 1), end: new Date(2100, 0, 1), label: 'Весь час' };
        case 'year':
            return { start: new Date(y + offset, 0, 1), end: dayEnd(new Date(y + offset, 11, 31)), label: `${y + offset} рік` };
        case 'week': {
            const start = new Date(y, m, d - ((now.getDay() + 6) % 7) + offset * 7);
            const end = dayEnd(new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6));
            const label = start.getMonth() === end.getMonth() ? `${start.getDate()} - ${longDate(end)}` : `${longDate(start)} - ${longDate(end)}`;
            return { start, end, label };
        }
        case 'today': {
            const start = new Date(y, m, d + offset);
            return { start, end: dayEnd(start), label: offset === 0 ? 'Сьогодні' : offset === -1 ? 'Вчора' : longDate(start) };
        }
        case 'single_day': {
            const value = $('date-single').value;
            const start = value ? dayStart(value) : new Date(y, m, d);
            start.setDate(start.getDate() + offset);
            return { start, end: dayEnd(start), label: `${longDate(start)} ${start.getFullYear()}` };
        }
        case 'custom': {
            const from = $('date-start').value;
            const to = $('date-end').value;
            const start = from ? dayStart(from) : new Date(2000, 0, 1);
            const end = dayEnd(to ? dayStart(to) : now);
            return { start, end, label: `${shortDate(start)} - ${shortDate(end)}` };
        }
        default: {
            const start = new Date(y, m + offset, 1);
            return { start, end: dayEnd(new Date(y, m + offset + 1, 0)), label: `${UK_MONTHS_NOM[start.getMonth()]} ${start.getFullYear()}` };
        }
    }
}

function expensesInPeriod() {
    const { start, end } = getPeriodRange();
    return state.transactions.filter(tx => {
        const date = parseTxDate(tx.date);
        return tx.type === 'Expense' && Number(tx.amount) > 0 && !CORRECTION_CATS.includes(tx.category) && date >= start && date <= end;
    });
}

function resetChartCenter() {
    show($('chart-icon-box'), false);
    $('chart-lbl').textContent = 'Витрати';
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
                backgroundColor: empty ? ['#1e293b'] : entries.map(([category]) => categoryColor(category)),
                borderWidth: 0, spacing: empty ? 0 : 8
            }]
        },
        options: {
            cutout: '75%', layout: { padding: 5 }, plugins: { legend: { display: false }, tooltip: { enabled: false } },
            onClick: (event, elements) => {
                if (empty || !elements.length) return resetChartCenter();
                const [category, sum] = entries[elements[0].index];
                $('chart-icon-box').textContent = getIcon(category);
                show($('chart-icon-box'), true);
                $('chart-lbl').textContent = category;
                $('chart-val').textContent = ((sum / analytics.total) * 100).toFixed(0) + '%';
            }
        }
    });
}

function categoryHtml(category, sum) {
    const excluded = analytics.excluded.has(category);
    const percent = !excluded && analytics.total > 0 ? (sum / analytics.total) * 100 : 0;
    const bar = excluded ? '' : `<div class="w-full bg-[#1c212b] rounded-full h-[6px] mt-1"><div class="h-[6px] rounded-full" style="width: ${percent}%; background-color: ${categoryColor(category)}"></div></div>`;
    return `
    <div class="bg-[#151923] p-4 rounded-[20px] mb-2 cursor-pointer ${excluded ? 'opacity-40' : ''}" data-category="${esc(category)}">
        <div class="flex justify-between items-center mb-2">
            <div class="flex items-center gap-3">
                <div class="w-10 h-10 rounded-xl bg-[#1c212b] border border-[#2a2f3a] flex items-center justify-center text-xl" data-toggle-category>${getIcon(category)}</div>
                <span class="font-semibold text-white text-sm">${esc(category)}</span>
            </div>
            <div class="text-right">
                <div class="text-sm font-bold text-white">${fmt(sum)}</div>
                ${excluded ? '' : `<div class="text-[11px] font-semibold text-sumtext mt-0.5">${percent.toFixed(1)}%</div>`}
            </div>
        </div>
        ${bar}
    </div>`;
}

function updateAnalytics() {
    const range = getPeriodRange();
    $('period-label').textContent = range.label;
    const fixed = analytics.period === 'all' || analytics.period === 'custom';
    $('btn-period-prev').style.opacity = $('btn-period-next').style.opacity = fixed ? '0.3' : '1';

    const totals = {};
    expensesInPeriod().forEach(tx => {
        const category = tx.category || 'Інше';
        totals[category] = (totals[category] || 0) + Number(tx.amount);
    });
    const sorted = Object.entries(totals).sort((a, b) => b[1] - a[1]);
    const active = sorted.filter(([category]) => !analytics.excluded.has(category));
    analytics.total = active.reduce((sum, [, value]) => sum + value, 0);

    resetChartCenter();
    drawChart(active);
    $('analytics-categories').innerHTML = sorted.map(([category, sum]) => categoryHtml(category, sum)).join('');
}

function toggleCategory(category) {
    if (!analytics.excluded.delete(category)) analytics.excluded.add(category);
    updateAnalytics();
}

// ===================== Запуск =====================

// Один обробник для динамічних елементів: дані користувача не потрапляють у код.
document.addEventListener('click', event => {
    const target = event.target;
    const tx = target.closest('[data-tx]');
    if (tx) return openTxModal(tx.dataset.tx);
    const rule = target.closest('[data-delete-rule]');
    if (rule) return deleteRule(rule);
    const category = target.closest('[data-category]');
    if (category) {
        return target.closest('[data-toggle-category]') ? toggleCategory(category.dataset.category) : openCategoryDetails(category.dataset.category);
    }
});

$('btn-sync').onclick = () => flushQueue().finally(syncData);
$('btn-add-modal').onclick = () => openTxModal(null);
$('btn-submit-tx').onclick = submitTx;
$('btn-delete-tx').onclick = deleteTx;
$('btn-setup').onclick = saveSetup;

buildNumpad();
showAuthScreen();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(console.error);
