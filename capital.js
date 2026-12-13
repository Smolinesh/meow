'use strict';

// ===================== Дані інвестицій і досягнення =====================

const capUi = { data: null, state: 'loading', loadedAt: 0, saving: false, game: null, period: newPeriod('all'), assetId: null, editingAsset: null, coin: '',
    // Історія по днях тягнеться окремо й лише коли потрібна: rows — записані дні, day — коли завантажено, stale — час оновити.
    hist: { rows: null, day: '', state: 'idle', stale: false } };

const CAPITAL_STALE_MS = 5 * 60 * 1000;

const numFormats = new Map();
const num = (value, digits = 2) => {
    if (!numFormats.has(digits)) numFormats.set(digits, new Intl.NumberFormat('uk-UA', { minimumFractionDigits: 0, maximumFractionDigits: digits }));
    return numFormats.get(digits).format(Number(value || 0));
};
const money = (value, currency = 'PLN') => `${num(value)} ${currency}`;
const usd = value => `${value < -0.005 ? '−' : ''}$${num(Math.abs(value), Math.abs(value) < 1000 ? 2 : 0)}`;
const signed = (value, currency) => `${value > 0 ? '+' : ''}${money(value, currency)}`;
const signedUsd = value => `${value > 0.005 ? '+' : ''}${usd(value)}`;
const percent = (share, digits = 1) => `${(share * 100).toFixed(digits).replace('.', ',')}%`;
const percentText = share => `${share > 0 ? '+' : share < 0 ? '−' : ''}${percent(Math.abs(share))}`;
const pnlColor = value => value > 0.005 ? 'text-sumgood' : value < -0.005 ? 'text-sumbad' : 'text-sumtext';
const bar = (share, color = '#5154d4') => `<div class="w-full bg-sumsoft rounded-full h-[6px]"><div class="h-[6px] rounded-full" style="width: ${Math.max(0, Math.min(100, share * 100))}%; background-color: ${color}"></div></div>`;
const heading = (title, right = '') => `<div class="flex justify-between items-end px-1"><h2 class="text-sm font-medium text-sumink">${title}</h2><span class="text-sm font-medium text-sumtext">${right}</span></div>`;
const card = (html, extra = '') => `<div class="bg-sumcard p-4 rounded-[20px] space-y-3 ${extra}">${html}</div>`;
// Картка, підфарбована в колір теми, і насичений блок із білим текстом для головного на екрані.
const tintCard = (color, html) => `<div class="p-4 rounded-[20px] border space-y-3" style="${tintStyle(color)}">${html}</div>`;
const heroCard = (color, html) => `<div class="p-4 rounded-[24px] space-y-2.5 text-white" style="${heroStyle(color)}">${html}</div>`;
const dayText = day => day ? `${day.slice(8, 10)}.${day.slice(5, 7)}.${day.slice(0, 4)}` : '';

// ---------- Завантаження ----------

let capitalRequest = null;

// Один запит за раз: вкладки й синхронізація не дублюють виклик. Примусове оновлення чекає поточний і йде слідом.
async function refreshCapital(force = false) {
    if (!unlocked || !navigator.onLine) return renderGame();
    if (!force && capUi.data && Date.now() - capUi.loadedAt < CAPITAL_STALE_MS) return renderGame();
    if (capitalRequest) {
        if (!force) return capitalRequest;
        await capitalRequest.catch(() => {});
        if (capitalRequest) return capitalRequest;
    }
    const request = loadCapital(force);
    capitalRequest = request;
    try { await request; } finally { if (capitalRequest === request) capitalRequest = null; }
}

async function loadCapital(force) {
    try {
        // lazy: без історії по днях, вона тягнеться окремо. Старий бекенд прапорець ігнорує й віддає все одразу.
        const data = await api({ action: 'capital', lazy: true });
        // Старий бекенд віддає капітал у попередньому вигляді.
        capUi.data = data.version === 2 ? data : null;
        if (capUi.data?.dailyLazy) {
            capUi.data.daily = capUi.hist.rows || [];
            // Після змін історія могла правитися на сервері (прибрана операція), тому оновлюємо її, щойно вона знадобиться.
            if (force) capUi.hist.stale = true;
        } else if (capUi.data) {
            Object.assign(capUi.hist, { rows: capUi.data.daily, day: toDateInput(new Date()), state: 'ready', stale: false });
        }
        capUi.state = capUi.data ? 'ready' : 'old';
        capUi.loadedAt = Date.now();
    } catch (error) {
        if (error instanceof ServerError && error.message === 'unauthorized') return handleError(error);
        // Бекенд ще старий: ховаємо розділ, решта застосунку працює як раніше.
        capUi.state = error instanceof ServerError && error.message === 'invalid_request' ? 'old' : 'error';
        console.error(error);
    }
    renderGame();
    renderInvest();
    renderMonthRecap();
    prefetchHistory();
}

// Історія по днях потрібна графікам і періодам. Підтягуємо її тихо, поки людина дивиться на перший екран, щоб вона вже була під рукою.
function prefetchHistory() {
    if (!capUi.data?.dailyLazy || capUi.hist.rows || capUi.hist.state !== 'idle') return;
    setTimeout(() => { if (capUi.data && !capUi.hist.rows && capUi.hist.state === 'idle') loadHistory(); }, 400);
}

function resetCapital() {
    Object.assign(capUi, { data: null, state: 'loading', loadedAt: 0, game: null, hist: { rows: null, day: '', state: 'idle', stale: false } });
}

// Чи є вже історія по днях, потрібна екрану. Без неї екран показує «Завантажую…», а завантаження запускається саме.
function historyReady() {
    const data = capUi.data;
    if (!data || !data.dailyLazy) return true;
    const hist = capUi.hist;
    if (hist.rows && (hist.stale || hist.day !== toDateInput(new Date()))) loadHistory();
    else if (!hist.rows && hist.state === 'idle') loadHistory();
    return !!hist.rows;
}

async function loadHistory() {
    const hist = capUi.hist;
    if (hist.state === 'loading' || !navigator.onLine) {
        if (!navigator.onLine && !hist.rows) hist.state = 'error';
        return;
    }
    hist.state = 'loading';
    hist.stale = false;
    try {
        const data = await api({ action: 'capitalHistory' });
        Object.assign(hist, { rows: data.daily || [], day: toDateInput(new Date()), state: 'ready' });
        if (capUi.data) capUi.data.daily = hist.rows;
    } catch (error) {
        if (error instanceof ServerError && error.message === 'unauthorized') return handleError(error);
        hist.state = 'error';
        console.error(error);
    }
    renderInvest();
}

// Чому розділу ще немає на екрані.
function capitalMessage() {
    if (capUi.state === 'old') return 'Бекенд ще не оновлено, тому цей розділ поки недоступний.';
    return capUi.state === 'error' || !navigator.onLine ? 'Не вдалося завантажити. Перевір інтернет і натисни «Синхронізувати».' : 'Завантажую…';
}

// ---------- Гейміфікація ----------

function renderGame() {
    if (capUi.data) capUi.game = computeGame({ transactions: state.transactions, budgets: state.budgets, capital: capUi.data, parseDate: parseTxDate });
    if (state.tab === 'achievements') renderAchievements();
    updateNewsBadge();
    if (capUi.data) saveEarnedAwards();
}

// Отримане записуємо на сервер, щоб воно не зникало, коли дані чи бюджети зміняться.
async function saveEarnedAwards() {
    const earned = capUi.game?.earned || [];
    // Без свіжих операцій підрахунок неповний: порожній список виглядав би як «спокійні дні».
    if (!state.synced || !earned.length || capUi.saving || !navigator.onLine || isTestMode()) return;
    capUi.saving = true;
    try {
        const today = toDateInput(new Date());
        // Бекенд приймає не більше 200 нагород за раз.
        for (let from = 0; from < earned.length; from += 150) {
            const part = earned.slice(from, from + 150);
            await api({ action: 'saveAwards', awards: part });
            capUi.data.awards.push(...part.map(a => ({ ...a, date: today })));
        }
        const xp = earned.reduce((sum, a) => sum + a.xp, 0);
        showToast(earned.length === 1 ? `${earned[0].title} · +${xp} XP` : `Нових нагород: ${earned.length} · +${xp} XP`, true);
        updateNewsBadge();
        if (state.tab === 'achievements') renderAchievements();
    } catch (error) {
        console.error(error);
    } finally {
        capUi.saving = false;
    }
}

let toastTimer = 0;
function showToast(text, news = false) {
    $('toast').textContent = '🎉 ' + text + (news ? ' · натисни' : '');
    $('toast').dataset.news = news ? '1' : '';
    show($('toast'), true);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => show($('toast'), false), news ? 7000 : 4000);
}

// Зміна в інвестиціях чи подушці: після успіху перечитуємо і їх, і операції.
async function capAction(button, payload, onSuccess = () => {}) {
    if (button) button.disabled = true;
    try {
        await api(payload);
        onSuccess();
        capUi.loadedAt = 0;
        await syncData();
    } catch (error) {
        handleError(error);
    } finally {
        if (button) button.disabled = false;
    }
}
