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

// Категорії витрат: батьківська → підкатегорії. У таблиці зберігається як «Їжа: Магазини».
const EXPENSE_TREE = {
    'Їжа': { icon: '🍽️', color: '#7df2d5', subs: { 'Магазини': '🛒', 'Ресторани': '🍔' } },
    'Транспорт': { icon: '🚌', color: '#3b82f6', subs: { 'Громадський': '🚌', 'Таксі': '🚕' } },
    'Житло': { icon: '🏠', color: '#f5a623', subs: { 'Оренда': '🏠', 'Комуналка': '💡', 'Побут': '🧻', 'Меблі і декор': '🛋️' } },
    'Підписки': { icon: '📱', color: '#ec4899', subs: {} },
    'Розваги': { icon: '🍿', color: '#8b5cf6', subs: { 'Ігри': '🎮', 'Події': '🎬' } },
    'Догляд': { icon: '✂️', color: '#14b8a6', subs: { 'Косметика': '🧴', 'Салон': '💈' } },
    'Здоров\'я': { icon: '💊', color: '#ef4444', subs: { 'Аптека': '💊', 'Лікарі': '🩺' } },
    'Речі': { icon: '👕', color: '#a3e635', subs: { 'Одяг': '👕', 'Техніка': '💻' } },
    'Подарунки': { icon: '🎁', color: '#fb7185', subs: {} },
    'Інше': { icon: '📦', color: '#64748b', subs: {} }
};
const INCOME_CATS = ['Зарплата', 'Подарунок', 'Відсотки', 'Повернення', 'Переказ', 'Інше'];
const EXTRA_ICONS = {
    'Зарплата': '💰', 'Відсотки': '📈', 'Подарунок': '🎁', 'Повернення': '↩️', 'Переказ': '⇄',
    'Корекція': '🔧', '⚠️ Очікує конвертації': '⏳', 'Нерозподілене': '❓'
};
const INBOX_CATS = ['Нерозподілене', '⚠️ Очікує конвертації'];
const CORRECTION_CATS = ['Корекція', 'Корекція балансу'];
const NO_SUB = 'Без підкатегорії';

const UK_DAYS = ['неділя', 'понеділок', 'вівторок', 'середа', 'четвер', 'п\'ятниця', 'субота'];
const UK_MONTHS = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
const UK_MONTHS_NOM = ['Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень', 'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень'];

// ===================== Утиліти =====================

const $ = id => document.getElementById(id);
const show = (el, visible) => el.classList.toggle('hidden', !visible);
const fmt = num => (Number(num) || 0).toFixed(2) + ' PLN';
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
    return group ? group.subs[sub] || group.icon : '💳';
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

function toDateInput(date) {
    const pad = n => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// Час «як на годиннику», без поясу: інакше дата зсувається, коли пояс телефона й таблиці різні.
function toWallClock(date) {
    const pad = n => String(n).padStart(2, '0');
    return `${toDateInput(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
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
    invalid_id_not_found: 'Операцію не знайдено. Онови список.',
    invalid_quantity: 'Не вистачає кількості: перевір суму й дати операцій.',
    invalid_op_order: 'Спочатку видали пізніші продажі чи зняття.',
    invalid_asset_not_empty: 'Спочатку обнули актив (продаж, зняття або залишок 0).',
    invalid_asset_locked: 'В активу вже є операції: валюту й тип змінити не можна.',
    invalid_symbol: 'Тікер має вигляд БІРЖА:ТІКЕР, лише латиниця та цифри.',
    invalid_investment_row: 'Це операція капіталу. Змінюй її у вкладці «Капітал».',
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
    ['tx-modal', 'balance-modal', 'period-modal', 'budget-modal', 'pko-modal', 'asset-modal', 'op-modal', 'capset-modal', 'toast'].forEach(id => show($(id), false));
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
    if (!saved) return alert('Спочатку увійди за PIN і увімкни Face ID у вкладці «Безпека».');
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

const state = { synced: false, transactions: [], balances: {}, budgets: {}, canBulk: false, tab: 'overview', subView: { type: null, name: null, sub: null } };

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

const SUB_VIEWS = ['sub-transactions', 'quests', 'asset'];
const TAB_TITLES = { overview: 'Огляд', inbox: 'Inbox', accounts: 'Рахунки', capital: 'Капітал', analytics: 'Статистика', settings: 'Безпека' };
const VIEWS = Object.keys(TAB_TITLES).concat(SUB_VIEWS);

function switchTab(tab) {
    state.tab = tab;
    VIEWS.forEach(view => show($(`view-${view}`), view === tab));
    Object.keys(TAB_TITLES).forEach(view => {
        $(`nav-${view}`).classList.toggle('text-sumblue', view === tab);
        $(`nav-${view}`).classList.toggle('text-sumtext', view !== tab);
    });
    const isSub = SUB_VIEWS.includes(tab);
    if (tab !== 'sub-transactions' && isSub) {
        show($('btn-edit-balance'), false);
        show($('sub-header-placeholder'), true);
    }
    show($('main-header'), !isSub);
    show($('sub-header'), isSub);
    show($('main-nav'), !isSub);
    show($('btn-add-modal'), !isSub && tab !== 'capital');
    if (!isSub) {
        $('main-nav').classList.add('flex');
        $('header-title').textContent = TAB_TITLES[tab];
    }
    if (tab === 'analytics') updateAnalytics();
    if (tab === 'capital') { renderCapital(); refreshCapital(); }
}

function closeSubView() {
    switchTab(state.subView.back || (state.subView.type === 'account' ? 'accounts' : 'analytics'));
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
    const total = sum === 0 ? '' : `${sum > 0 ? '+' : ''}${fmt(Math.abs(sum))}`;
    return `<div class="flex justify-between items-end mb-2 mt-6 px-1 border-b border-[#1e2433] pb-2">${title}<div class="text-[15px] font-bold ${color}">${total}</div></div>`;
}

// Операція чекає на тебе, якщо ще не має суми в PLN або категорії.
const needsReview = tx => INBOX_CATS.includes(tx.category) || Number(tx.amount) === 0;

function amountText(tx) {
    const bank = !Number(tx.amount) && String(tx.description).match(/\((-?\d+(?:\.\d+)?) ([A-Z]{3})\)/);
    if (bank) return `${Math.abs(Number(bank[1])).toFixed(2)} ${bank[2]}`;
    return (tx.type === 'Income' ? '+' : '') + fmt(Math.abs(tx.amount));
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
        <p class="font-bold text-[16px] tracking-tight shrink-0 ${color}">${amountText(tx)}</p>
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
    const inbox = state.transactions.filter(needsReview);
    renderOverview();
    renderList(inbox, 'inbox-container', { isInbox: true, emptyText: 'Inbox порожній 🎉' });
    show($('inbox-badge'), inbox.length > 0);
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
    show($('search-summary'), Boolean(query));
    if (!query) return renderList(state.transactions.filter(tx => !needsReview(tx)), 'transactions-container');
    // Під час пошуку показуємо всю історію, разом з операціями з Inbox.
    const found = searchTransactions(state.transactions, query);
    const spent = sumAmounts(found.filter(tx => tx.type === 'Expense'));
    const earned = sumAmounts(found.filter(tx => tx.type === 'Income'));
    $('search-summary').textContent = [`Знайдено: ${found.length}`, spent && `витрати ${fmt(spent)}`, earned && `доходи ${fmt(earned)}`].filter(Boolean).join(' · ');
    renderList(found, 'transactions-container', { emptyText: 'Нічого не знайдено.' });
}

function clearSearch() {
    $('search-input').value = '';
    renderOverview();
}

function showSubView(title, label, amount, list) {
    switchTab('sub-transactions');
    $('sub-header-title').textContent = title;
    $('sub-view-lbl').textContent = label;
    $('sub-view-balance').textContent = fmt(amount);
    show($('sub-summary'), state.subView.type === 'category');
    show($('sub-breakdown'), state.subView.type === 'category');
    renderList(list, 'sub-transactions-container');
}

function openAccountDetails(name) {
    state.subView = { type: 'account', name, sub: null };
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
    const inParent = expensesInPeriod().filter(tx => splitCategory(tx.category)[0] === parent);
    const groups = sumBy(inParent, subName);
    if (!groups.some(([name]) => name === sub)) sub = null;
    state.subView = { type: 'category', name: parent, sub };
    show($('btn-edit-balance'), false);
    show($('sub-header-placeholder'), true);
    const total = sumAmounts(inParent);
    const hasSubs = groups.some(([name]) => name !== NO_SUB);
    $('sub-breakdown').innerHTML = !hasSubs ? '' : groups.map(([name, sum]) => {
        const percent = total > 0 ? (sum / total) * 100 : 0;
        const icon = getIcon(joinCategory(parent, name === NO_SUB ? '' : name));
        return `
        <div class="bg-[#151923] p-3 rounded-2xl cursor-pointer border ${name === sub ? 'border-sumblue' : 'border-transparent'} ${sub && name !== sub ? 'opacity-50' : ''}" data-sub="${esc(name)}">
            <div class="flex justify-between items-center mb-2">
                <span class="text-sm font-semibold text-white">${icon} ${esc(name)}</span>
                <span class="text-sm font-bold text-white">${fmt(sum)} <span class="text-[11px] text-sumtext">${percent.toFixed(0)}%</span></span>
            </div>
            <div class="w-full bg-[#1c212b] rounded-full h-[5px]"><div class="h-[5px] rounded-full" style="width: ${percent}%; background-color: ${categoryColor(parent)}"></div></div>
        </div>`;
    }).join('');
    $('sub-summary').innerHTML = categorySummaryHtml(parent, total);
    const list = sub ? inParent.filter(tx => subName(tx) === sub) : inParent;
    showSubView(sub ? `${parent} · ${sub}` : parent, 'Витрати', sumAmounts(list), list);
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

const parentOptions = () => Object.keys(EXPENSE_TREE).map(name => option(name, `${EXPENSE_TREE[name].icon} ${name}`)).join('');

function fillSubcategories(selected) {
    const group = form.type === 'Expense' ? EXPENSE_TREE[$('form-acc2').value] : null;
    const subs = group ? Object.keys(group.subs) : [];
    $('form-sub').innerHTML = subs.map(name => option(name, `${group.subs[name]} ${name}`)).join('') + option('', 'Без підкатегорії');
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

// Список для спліту: одразу «категорія + підкатегорія» в одному випадному меню.
function splitCategoryOptions() {
    return Object.entries(EXPENSE_TREE).map(([parent, group]) => {
        const subs = Object.keys(group.subs);
        if (!subs.length) return option(parent, `${group.icon} ${parent}`);
        return `<optgroup label="${esc(parent)}">${subs.map(sub => option(joinCategory(parent, sub), `${group.subs[sub]} ${sub}`)).join('')}${option(parent, `${group.icon} ${parent} (загально)`)}</optgroup>`;
    }).join('');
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
        : type === 'Income' ? INCOME_CATS.map(c => option(c)).join('') : parentOptions();
    if (isTransfer) $('form-acc2').value = 'Скарбничка';
    fillSubcategories();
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
    row.innerHTML = `<input type="number" inputmode="decimal" placeholder="Сума" class="w-24 bg-sumbg rounded-lg border border-[#2a2f3a] px-3 py-2 text-sm text-white font-bold split-amount focus:outline-none focus:border-sumblue"><select class="flex-1 bg-sumbg rounded-lg border border-[#2a2f3a] px-2 py-2 text-xs font-semibold text-white split-cat appearance-none focus:outline-none">${splitCategoryOptions()}</select><button type="button" class="text-red-400 font-black px-3">✕</button>`;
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

const analytics = { chart: null, period: 'month', offset: 0, excluded: new Set(), total: 0 };

const categoryColor = parent => (EXPENSE_TREE[parent] || EXPENSE_TREE['Інше']).color;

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

const isFixedPeriod = () => analytics.period === 'all' || analytics.period === 'custom';

// Уперед можна гортати лише доти, доки не дійдеш до поточного періоду.
function canGoForward() {
    if (isFixedPeriod()) return false;
    if (analytics.period === 'single_day') return toDateInput(getPeriodRange().start) < toDateInput(new Date());
    return analytics.offset < 0;
}

function openPeriodModal() {
    ['date-start', 'date-end', 'date-single'].forEach(id => { $(id).max = toDateInput(new Date()); });
    show($('period-modal'), true);
}

function changePeriodOffset(direction) {
    if (isFixedPeriod() || (direction > 0 && !canGoForward())) return;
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
            if (start > now) start.setTime(new Date(y, m, d).getTime());
            return { start, end: dayEnd(start), label: `${longDate(start)} ${start.getFullYear()}` };
        }
        case 'custom': {
            const today = toDateInput(now);
            const clamp = value => value > today ? today : value;
            let [from, to] = [clamp($('date-start').value || '2000-01-01'), clamp($('date-end').value || today)];
            if (from > to) [from, to] = [to, from];
            const start = dayStart(from);
            const end = dayEnd(dayStart(to));
            return { start, end, label: `${shortDate(start)} - ${shortDate(end)}` };
        }
        default: {
            const start = new Date(y, m + offset, 1);
            return { start, end: dayEnd(new Date(y, m + offset + 1, 0)), label: `${UK_MONTHS_NOM[start.getMonth()]} ${start.getFullYear()}` };
        }
    }
}

// Попередній такий самий період. Незакінчений порівнюємо з тією ж кількістю днів.
function comparisonRange() {
    if (isFixedPeriod()) return null;
    const current = getPeriodRange();
    analytics.offset -= 1;
    const previous = getPeriodRange();
    analytics.offset += 1;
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

const changeColor = diff => diff > 0 ? 'text-[#ef4444]' : 'text-[#10b981]';
const changeText = diff => `${diff > 0 ? '▲' : '▼'} ${fmt(Math.abs(diff))}`;

function comparisonHtml(total, previousTotal, range) {
    if (!range) return '';
    if (!previousTotal) return `<span class="text-sumtext">За ${rangeText(range)} витрат не було</span>`;
    const diff = round2(total - previousTotal);
    if (!diff) return `<span class="text-sumtext">Стільки ж, як за ${rangeText(range)}</span>`;
    const percent = Math.round((diff / previousTotal) * 100);
    return `<span class="${changeColor(diff)}">${changeText(diff)} (${percent > 0 ? '+' : ''}${percent}%)</span> <span class="text-sumtext">проти ${rangeText(range)}</span>`;
}

// Бюджети місячні, тому показуються лише в місячному вигляді.
const budgetFor = parent => analytics.period === 'month' ? state.budgets[parent] || 0 : 0;
const budgetLeftText = (sum, budget) => sum > budget
    ? `<span class="text-[#ef4444]">перевищено на ${fmt(sum - budget)}</span>`
    : `лишилось ${fmt(budget - sum)}`;

function budgetBarHtml(parent, sum, budget) {
    const width = Math.min(100, (sum / budget) * 100);
    const color = sum > budget ? '#ef4444' : categoryColor(parent);
    return `<div class="w-full bg-[#1c212b] rounded-full h-[6px] mt-1"><div class="h-[6px] rounded-full" style="width: ${width}%; background-color: ${color}"></div></div>
        <p class="text-[11px] font-medium text-sumtext mt-2">Бюджет ${fmt(budget)} · ${budgetLeftText(sum, budget)}</p>`;
}

function categorySummaryHtml(parent, total) {
    const range = comparisonRange();
    const previous = range ? sumAmounts(expensesInPeriod(range).filter(tx => splitCategory(tx.category)[0] === parent)) : 0;
    const compare = range ? `<p class="text-xs font-semibold text-center">${comparisonHtml(total, previous, range)}</p>` : '';
    if (analytics.period !== 'month') return compare;
    const budget = budgetFor(parent);
    const button = `<button data-budget class="w-full py-3 text-sm font-semibold text-sumblue bg-sumblue/10 rounded-xl">${budget ? 'Змінити бюджет' : 'Встановити бюджет на місяць'}</button>`;
    return `${compare}<div class="bg-[#151923] p-3 rounded-2xl space-y-3">${budget ? `<div>${budgetBarHtml(parent, total, budget)}</div>` : ''}${button}</div>`;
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

function expensesInPeriod(range = getPeriodRange()) {
    const { start, end } = range;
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

function categoryHtml(category, sum, previous) {
    const excluded = analytics.excluded.has(category);
    const percent = !excluded && analytics.total > 0 ? (sum / analytics.total) * 100 : 0;
    const budget = budgetFor(category);
    const diff = previous === null ? 0 : round2(sum - previous);
    const bar = excluded ? '' : budget ? budgetBarHtml(category, sum, budget)
        : `<div class="w-full bg-[#1c212b] rounded-full h-[6px] mt-1"><div class="h-[6px] rounded-full" style="width: ${percent}%; background-color: ${categoryColor(category)}"></div></div>`;
    const change = excluded || !diff ? '' : ` · <span class="${changeColor(diff)}">${changeText(diff)}</span>`;
    return `
    <div class="bg-[#151923] p-4 rounded-[20px] mb-2 cursor-pointer ${excluded ? 'opacity-40' : ''}" data-category="${esc(category)}">
        <div class="flex justify-between items-center mb-2">
            <div class="flex items-center gap-3">
                <div class="w-10 h-10 rounded-xl bg-[#1c212b] border border-[#2a2f3a] flex items-center justify-center text-xl" data-toggle-category>${getIcon(category)}</div>
                <span class="font-semibold text-white text-sm">${esc(category)}</span>
            </div>
            <div class="text-right">
                <div class="text-sm font-bold text-white">${fmt(sum)}</div>
                ${excluded ? '' : `<div class="text-[11px] font-semibold text-sumtext mt-0.5">${percent.toFixed(1)}%${change}</div>`}
            </div>
        </div>
        ${bar}
    </div>`;
}

function updateAnalytics() {
    const range = getPeriodRange();
    $('period-label').textContent = range.label;
    $('btn-period-prev').disabled = isFixedPeriod();
    $('btn-period-next').disabled = !canGoForward();
    ['btn-period-prev', 'btn-period-next'].forEach(id => { $(id).style.opacity = $(id).disabled ? '0.3' : '1'; });

    const parentOf = tx => splitCategory(tx.category)[0];
    const sorted = sumBy(expensesInPeriod(), parentOf);
    // Категорії з бюджетом видно навіть без витрат.
    Object.keys(state.budgets).forEach(parent => {
        if (budgetFor(parent) && !sorted.some(([category]) => category === parent)) sorted.push([parent, 0]);
    });
    const active = sorted.filter(([category, sum]) => sum > 0 && !analytics.excluded.has(category));
    analytics.total = active.reduce((sum, [, value]) => sum + value, 0);

    const previousRange = comparisonRange();
    const previous = new Map(previousRange ? sumBy(expensesInPeriod(previousRange), parentOf) : []);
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

// Один обробник для динамічних елементів: дані користувача не потрапляють у код.
document.addEventListener('click', event => {
    const target = event.target;
    const tx = target.closest('[data-tx]');
    if (tx) return openTxModal(tx.dataset.tx);
    if (target.closest('[data-budget]')) return openBudgetModal();
    const sub = target.closest('[data-sub]');
    if (sub) return openCategoryDetails(state.subView.name, sub.dataset.sub === state.subView.sub ? null : sub.dataset.sub);
    const category = target.closest('[data-category]');
    if (category) {
        return target.closest('[data-toggle-category]') ? toggleCategory(category.dataset.category) : openCategoryDetails(category.dataset.category);
    }
});

$('btn-sync').onclick = () => { capUi.loadedAt = 0; flushQueue().finally(syncData); };
$('search-input').oninput = renderOverview;
$('search-input').onkeydown = event => { if (event.key === 'Enter') event.target.blur(); };
$('search-clear').onclick = clearSearch;
$('btn-add-modal').onclick = () => openTxModal(null);
$('btn-submit-tx').onclick = submitTx;
$('btn-delete-tx').onclick = deleteTx;
$('btn-setup').onclick = saveSetup;
$('form-acc2').onchange = () => fillSubcategories();
$('btn-save-budget').onclick = () => saveBudget($('btn-save-budget'), false);
$('btn-remove-budget').onclick = () => saveBudget($('btn-remove-budget'), true);
initCapital();

buildNumpad();
showAuthScreen();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(console.error);
