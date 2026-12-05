'use strict';

// ===================== Капітал і квести: екрани =====================

const ASSET_CLASS_UI = {
    cash: { label: 'Готівка (валюта)', icon: '💵' },
    account: { label: 'Рахунок / депозит', icon: '🏦' },
    bond: { label: 'ОВДП / облігації', icon: '📜' },
    etf: { label: 'ETF', icon: '📊' },
    stock: { label: 'Акції', icon: '📈' },
    crypto: { label: 'Крипта', icon: '🪙' },
    other: { label: 'Інше', icon: '📦' }
};
const UNIT_CLASSES = ['cash', 'account'];
const CURRENCIES = ['PLN', 'USD', 'EUR', 'UAH', 'GBP', 'CHF'];
const PRICE_SOURCE = { live: 'біржова ціна', last: 'остання відома ціна', manual: 'ціна вручну', cost: 'ціни немає, рахую за купівлею', unit: '' };
const SALARY_PRESETS = [5000, 7500, 10500, 15000];

const capUi = { data: null, state: 'loading', loadedAt: 0, saving: false, sim: null, assetId: null, editingAsset: null, opKind: 'buy', chart: null, game: null };

const CAPITAL_STALE_MS = 5 * 60 * 1000;

const num = (value, digits = 2) => Number(value || 0).toLocaleString('uk-UA', { minimumFractionDigits: 0, maximumFractionDigits: digits });
const money = (value, currency = 'PLN') => `${num(value)} ${currency}`;
const usd = value => `$${num(value, 0)}`;
const signed = (value, currency) => `${value > 0 ? '+' : ''}${money(value, currency)}`;
const pnlColor = value => value > 0 ? 'text-[#10b981]' : value < 0 ? 'text-[#ef4444]' : 'text-sumtext';
const bar = (share, color = '#2d63f5') => `<div class="w-full bg-[#1c212b] rounded-full h-[6px]"><div class="h-[6px] rounded-full" style="width: ${Math.max(0, Math.min(100, share * 100))}%; background-color: ${color}"></div></div>`;
const heading = (title, right = '') => `<div class="flex justify-between items-end px-1"><h2 class="text-sm font-medium text-white">${title}</h2><span class="text-sm font-medium text-[#10b981]">${right}</span></div>`;
const card = (html, extra = '') => `<div class="bg-sumcard p-4 rounded-[20px] space-y-3 ${extra}">${html}</div>`;

// ---------- Завантаження ----------

async function refreshCapital(force = false) {
    if (!unlocked || !navigator.onLine) return renderGame();
    if (!force && capUi.data && Date.now() - capUi.loadedAt < CAPITAL_STALE_MS) return renderGame();
    try {
        capUi.data = await api({ action: 'capital' });
        capUi.state = 'ready';
        capUi.loadedAt = Date.now();
    } catch (error) {
        if (error instanceof ServerError && error.message === 'unauthorized') return handleError(error);
        // Бекенд ще старий: ховаємо розділ, решта застосунку працює як раніше.
        capUi.state = error instanceof ServerError && error.message === 'invalid_request' ? 'old' : 'error';
        console.error(error);
    }
    renderGame();
    renderCapital();
}

function resetCapital() {
    Object.assign(capUi, { data: null, state: 'loading', loadedAt: 0, sim: null, game: null });
}

// ---------- Гейміфікація ----------

function renderGame() {
    if (!capUi.data) {
        show($('pet-card'), false);
        return;
    }
    const game = capUi.game = computeGame({ transactions: state.transactions, budgets: state.budgets, capital: capUi.data, parseDate: parseTxDate });
    const done = game.quests.filter(q => q.value >= q.target).length;
    $('pet-card').innerHTML = `
        <span class="text-3xl">${game.pet.icon}</span>
        <span class="flex-1 min-w-0 space-y-1">
            <span class="flex justify-between text-xs font-semibold"><span class="text-white truncate">${game.pet.title} · рівень ${game.pet.level}</span><span class="text-sumtext shrink-0">${num(game.xp, 0)} / ${num(game.pet.next, 0)} XP</span></span>
            ${bar(game.pet.progress, '#f5a623')}
            <span class="block text-[11px] text-sumtext">🧘 спокійних днів поспіль: ${game.calmStreak} · квести ${done}/${game.quests.length}</span>
        </span>
        <span class="text-sumtext">›</span>`;
    show($('pet-card'), true);
    if (state.tab === 'quests') renderQuests();
    saveEarnedAwards();
}

// Отримане записуємо на сервер, щоб воно не зникало, коли дані чи бюджети зміняться.
async function saveEarnedAwards() {
    const earned = capUi.game?.earned || [];
    // Без свіжих операцій підрахунок неповний: порожній список виглядав би як «спокійні дні».
    if (!state.synced || !earned.length || capUi.saving || !navigator.onLine) return;
    capUi.saving = true;
    try {
        await api({ action: 'saveAwards', awards: earned });
        const today = toDateInput(new Date());
        capUi.data.awards.push(...earned.map(a => ({ ...a, date: today })));
        const xp = earned.reduce((sum, a) => sum + a.xp, 0);
        showToast(earned.length === 1 ? `Нагорода: ${earned[0].title} · +${xp} XP` : `Нових нагород: ${earned.length} · +${xp} XP`);
    } catch (error) {
        console.error(error);
    } finally {
        capUi.saving = false;
    }
}

let toastTimer = 0;
function showToast(text) {
    $('toast').textContent = '🎉 ' + text;
    show($('toast'), true);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => show($('toast'), false), 4000);
}

function openQuests() {
    state.subView = { type: 'quests', name: null, sub: null, back: state.tab };
    switchTab('quests');
    $('sub-header-title').textContent = 'Квести';
    renderQuests();
}

function renderQuests() {
    const game = capUi.game;
    if (!game) return;
    const quests = game.quests.map(q => {
        const done = q.value >= q.target;
        return `<div class="space-y-1">
            <div class="flex justify-between text-sm"><span class="text-white font-medium">${q.icon} ${q.title}</span><span class="text-[11px] ${done ? 'text-[#10b981]' : 'text-sumtext'} shrink-0">${done && !q.monthly ? '✓ ' : ''}${q.text}</span></div>
            ${bar(q.value / q.target, done ? '#10b981' : '#2d63f5')}
        </div>`;
    }).join('');
    const badges = game.badges.map(b => `
        <div class="bg-sumcard rounded-2xl p-3 text-center ${b.done ? '' : 'opacity-40'}">
            <div class="text-2xl">${b.icon}</div>
            <div class="text-[11px] font-semibold text-white leading-tight mt-1">${b.title}</div>
            <div class="text-[10px] text-sumtext leading-tight mt-1">${b.done ? 'отримано' : b.hint}</div>
        </div>`).join('');
    const awards = capUi.data.awards;
    const perks = awards.filter(a => a.id.startsWith('perk-')).map(a => `
        <div class="flex justify-between items-center bg-sumbg rounded-xl px-3 py-2">
            <span class="text-sm text-white truncate">🎓 ${esc(a.title)}</span>
            <button data-perk="${esc(a.id)}" class="text-red-400 px-2">✕</button>
        </div>`).join('');
    const recent = awards.filter(a => !a.id.startsWith('perk-')).slice(-8).reverse()
        .map(a => `<div class="flex justify-between text-xs"><span class="text-sumtext truncate">${esc(a.title)}</span><span class="text-[#f5a623] shrink-0">+${a.xp} XP</span></div>`).join('');

    $('quests-body').innerHTML = [
        card(`<div class="text-center space-y-2">
            <div class="text-6xl">${game.pet.icon}</div>
            <p class="text-xl font-bold text-white">${game.pet.title}</p>
            <p class="text-xs text-sumtext">Рівень ${game.pet.level} · ${num(game.xp, 0)} XP · до наступного ${num(game.pet.next - game.xp, 0)}</p>
            ${bar(game.pet.progress, '#f5a623')}
            <p class="text-xs text-white">🧘 Спокійна серія: ${game.calmStreak} дн. · 🔥 Внески поспіль: ${game.investStreak} міс.</p>
            <p class="text-[11px] text-sumtext">Дні пораховано до ${shortDay(game.horizon)}${game.waitingForPko ? ' (остання операція PKO; імпортуй свіжу виписку)' : ''}.</p>
        </div>`),
        heading('Квести місяця'), card(quests),
        heading('Досягнення', `${game.badges.filter(b => b.done).length}/${game.badges.length}`), `<div class="grid grid-cols-3 gap-2">${badges}</div>`,
        heading('Мої перки'), card(`${perks}
            <div class="flex gap-2"><input id="perk-input" maxlength="60" placeholder="Напр.: Технолог CAM" class="flex-1 min-w-0 bg-sumbg border border-[#2a2f3a] rounded-xl px-3 py-2 text-base text-white focus:outline-none focus:border-sumblue"><button id="btn-add-perk" class="px-4 text-sm font-semibold text-sumblue bg-sumblue/10 rounded-xl">Додати</button></div>`),
        recent ? heading('Останні нагороди') + card(recent) : '',
        card(`<p class="text-xs text-sumtext leading-relaxed">XP дають: спокійний день (без ресторанів, таксі, розваг і речей) +10 · внесок у капітал за місяць +150 · розібраний місяць +50 · місяць у плюсі +100 · відкладено 20% доходу +100 · кожен утриманий бюджет +40, усі разом ще +100 · досягнення +50 · перк +100. XP за спокійні дні поточного місяця уточнюється, доки приходять дані; решта отриманого не забирається. За прибуток і кількість угод XP немає.</p>`)
    ].join('');
    $('btn-add-perk').onclick = addPerk;
}

function addPerk() {
    const title = $('perk-input').value.trim();
    if (!title || !onlineOnly()) return;
    capAction($('btn-add-perk'), { action: 'saveAwards', awards: [{ id: 'perk-' + newId().slice(0, 12), title, xp: 100 }] });
}

function removePerk(id) {
    if (!confirm('Прибрати цей перк?') || !onlineOnly()) return;
    capAction(null, { action: 'removeAward', id });
}

// Дія з капіталом: після успіху перечитуємо і капітал, і операції.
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

// ---------- Вкладка «Капітал» ----------

function renderCapital() {
    const data = capUi.data;
    const message = capUi.state === 'old' ? 'Бекенд ще не оновлено, тому капітал поки недоступний.'
        : data ? '' : capUi.state === 'error' || !navigator.onLine ? 'Не вдалося завантажити. Перевір інтернет і натисни «Синхронізувати».' : 'Завантажую…';
    $('capital-message').textContent = message;
    show($('capital-message'), Boolean(message));
    show($('capital-body'), Boolean(data));
    if (state.tab === 'asset') renderAsset();
    if (!data) return;

    renderHud(data);
    renderVault(data);
    renderGrowth(data);
    renderSimulator();
}

function renderHud({ totals, settings, fx }) {
    const known = totals.netUSD !== null && !totals.missing.length;
    const level = capitalLevel(totals.netUSD, settings.levelStep);
    const goals = settings.goals.map(goal => {
        const share = (totals.netUSD || 0) / goal.usd;
        const won = share >= 1;
        let need = '';
        if (goal.deadline && !won && known) {
            const months = monthsUntil(goal.deadline);
            const sim = simValues();
            const monthly = requiredMonthly(totals.netUSD, goal.usd, months, sim.rate);
            need = monthly === null ? 'Термін минув'
                : `До ${dayText(goal.deadline)}: ≈ ${money(Math.round(monthly * fx.rates.USD))} на місяць за ${num(sim.rate)}% річних`;
        }
        return card(`
            <div class="flex justify-between items-center"><span class="text-sm font-semibold text-white">${won ? '🏆' : '🐲'} ${esc(goal.title)} · ${usd(goal.usd)}</span><span class="text-xs font-bold ${won ? 'text-[#10b981]' : 'text-sumtext'}">${(Math.max(0, share) * 100).toFixed(1)}%</span></div>
            ${bar(share, won ? '#10b981' : '#8b5cf6')}
            <p class="text-[11px] text-sumtext">${won ? 'Боса переможено' : `Лишилось ${usd(goal.usd - (totals.netUSD || 0))}`}${need ? ' · ' + need : ''}</p>`);
    }).join('');

    $('capital-hud').innerHTML = card(`<div class="text-center space-y-2">
            <p class="text-sumtext text-sm font-medium">Чистий капітал</p>
            <p class="text-4xl font-bold text-white">${totals.netUSD === null ? '—' : usd(totals.netUSD)}</p>
            <p class="text-sm text-sumtext">${money(totals.netPLN)}</p>
            ${known ? `<p class="text-xs font-semibold text-white pt-2">⚔️ Рівень капіталу ${level.level} · до наступного ${usd(level.toNext)}</p>${bar(level.progress, '#2d63f5')}` : ''}
            <p class="text-[11px] text-sumtext">${fx.rates.USD ? `1 USD = ${num(fx.rates.USD, 4)} PLN · курс НБП ${dayText(fx.date)}` : 'Курс валют недоступний'}</p>
            ${totals.missing.length ? `<p class="text-[11px] text-[#f5a623]">Без курсу, тому не пораховано: ${esc(totals.missing.join(', '))}</p>` : ''}
        </div>`) + goals;
}

const dayText = day => day ? `${day.slice(8, 10)}.${day.slice(5, 7)}.${day.slice(0, 4)}` : '';

function monthsUntil(day) {
    const now = new Date();
    return (Number(day.slice(0, 4)) - now.getFullYear()) * 12 + Number(day.slice(5, 7)) - 1 - now.getMonth();
}

function assetRowHtml(asset) {
    const meta = asset.unit ? ASSET_CLASS_UI[asset.cls].label : `${num(asset.qty, 8)} × ${money(asset.price, asset.currency)}`;
    const foreign = asset.currency !== 'PLN';
    return `
    <div class="bg-sumcard p-4 rounded-[20px] flex justify-between items-center gap-3 cursor-pointer active:bg-[#1e2433]" data-asset="${esc(asset.id)}">
        <div class="flex items-center gap-3 min-w-0">
            <div class="w-10 h-10 shrink-0 rounded-xl bg-[#1c212b] flex items-center justify-center text-xl">${ASSET_CLASS_UI[asset.cls].icon}</div>
            <div class="min-w-0"><p class="font-semibold text-[#e2e4e9] text-sm truncate">${esc(asset.name)}</p><p class="text-[11px] text-sumtext truncate">${meta}</p></div>
        </div>
        <div class="text-right shrink-0">
            <p class="font-bold text-sm text-white">${asset.valuePLN === null ? money(asset.value, asset.currency) : money(asset.valuePLN)}</p>
            <p class="text-[11px] ${asset.unit ? 'text-sumtext' : pnlColor(asset.pnl)}">${asset.unit ? (foreign ? money(asset.value, asset.currency) : '') : signed(asset.pnl, asset.currency)}</p>
        </div>
    </div>`;
}

function allocationHtml(assets, targetEtf) {
    const sum = classes => assets.filter(a => classes.includes(a.cls)).reduce((total, a) => total + (a.valuePLN || 0), 0);
    const etf = sum(['etf', 'stock']);
    const crypto = sum(['crypto']);
    if (!(etf + crypto > 0)) return '';
    const share = etf / (etf + crypto) * 100;
    return card(`
        <div class="flex justify-between text-xs font-semibold"><span class="text-white">📊 ETF та акції ${share.toFixed(0)}%</span><span class="text-white">Крипта ${(100 - share).toFixed(0)}% 🪙</span></div>
        <div class="w-full bg-[#f5a623] rounded-full h-[8px]"><div class="h-[8px] rounded-full bg-sumblue" style="width: ${share}%"></div></div>
        <p class="text-[11px] text-sumtext">Твоя ціль: ${num(targetEtf, 0)} / ${num(100 - targetEtf, 0)} · відхилення ${share >= targetEtf ? '+' : '−'}${Math.abs(share - targetEtf).toFixed(1)} п. п.</p>`);
}

function renderVault({ assets, totals, ledger, settings }) {
    const visible = assets.filter(a => !a.archived);
    const group = name => visible.filter(a => a.group === name);
    const wallets = settings.ledger.map(name => `<div class="flex justify-between text-xs"><span class="text-sumtext">${esc(name)}</span><span class="text-white">${money(ledger[name])}</span></div>`).join('');
    $('capital-vault').innerHTML = [
        heading('Подушка', money(totals.ledgerPLN + totals.cushionPLN)),
        wallets ? card(`<p class="text-sm font-semibold text-white">👛 Гаманці з обліку</p>${wallets}`) : '',
        group('cushion').map(assetRowHtml).join(''),
        heading('Портфель', money(totals.portfolioPLN)),
        group('portfolio').map(assetRowHtml).join('') || '<p class="text-xs text-sumtext px-1">Поки порожньо.</p>',
        allocationHtml(visible, settings.targetEtf)
    ].join('');
}

function renderGrowth({ snapshots }) {
    const enough = snapshots.length >= 2;
    show($('capital-chart-box'), enough && Boolean(window.Chart));
    show($('capital-chart-note'), !enough);
    if (capUi.chart) { capUi.chart.destroy(); capUi.chart = null; }
    if (!enough || !window.Chart) return;
    capUi.chart = new Chart($('capital-chart'), {
        type: 'line',
        data: {
            labels: snapshots.map(s => `${s.month.slice(5)}.${s.month.slice(2, 4)}`),
            datasets: [{ data: snapshots.map(s => s.netUSD), borderColor: '#2d63f5', backgroundColor: 'rgba(45,99,245,0.15)', fill: true, tension: 0.3, pointRadius: 3 }]
        },
        options: {
            maintainAspectRatio: false, animation: false, plugins: { legend: { display: false } },
            scales: { x: { ticks: { color: '#7a8294' }, grid: { display: false } }, y: { ticks: { color: '#7a8294', callback: v => '$' + v }, grid: { color: '#1e2433' } } }
        }
    });
}

// ---------- Калькулятор ----------

function simValues() {
    if (!capUi.sim) {
        const saved = capUi.data.settings.sim;
        const average = Math.round(capUi.game?.averageExpense || 0);
        capUi.sim = { salary: saved.salary, expenses: saved.expenses || average, rate: saved.rate };
    }
    return capUi.sim;
}

function renderSimulator() {
    const sim = simValues();
    ['salary', 'expenses', 'rate'].forEach(key => {
        const input = $(`sim-${key}`);
        if (document.activeElement !== input) input.value = sim[key];
    });
    $('sim-presets').innerHTML = SALARY_PRESETS.map(value =>
        `<button data-salary="${value}" class="flex-1 py-2 text-xs font-semibold rounded-lg ${sim.salary === value ? 'bg-sumblue text-white' : 'bg-sumbg text-sumtext'}">${num(value, 0)}</button>`).join('');
    renderSimResult();
}

function renderSimResult() {
    const { totals, settings, fx } = capUi.data;
    const sim = simValues();
    const savings = sim.salary - sim.expenses;
    if (!fx.rates.USD || totals.netUSD === null) {
        $('sim-result').innerHTML = '<p class="text-xs text-sumtext">Немає курсу долара.</p>';
        return;
    }
    const lines = settings.goals.map(goal => {
        const months = monthsToTarget(totals.netUSD, savings / fx.rates.USD, sim.rate, goal.usd);
        let when = 'не раніше ніж за 50 років';
        if (months === 0) when = 'вже є';
        else if (months !== null) {
            const date = new Date(new Date().getFullYear(), new Date().getMonth() + months, 1);
            const years = Math.floor(months / 12);
            when = `${years ? years + ' р. ' : ''}${months % 12} міс. · ${UK_MONTHS_NOM[date.getMonth()].toLowerCase()} ${date.getFullYear()}`;
        }
        return `<div class="flex justify-between text-sm gap-3"><span class="text-sumtext">${usd(goal.usd)}</span><span class="text-white font-semibold text-right">${when}</span></div>`;
    }).join('');
    $('sim-result').innerHTML = `<p class="text-xs text-white">Відкладаєш ${money(Math.round(savings))} на місяць</p>${lines}`;
}

function onSimInput(key, value) {
    const sim = simValues();
    sim[key] = Number(value) || 0;
    if (key === 'salary') renderSimulator();
    else renderSimResult();
    renderHud(capUi.data);
}

function saveSim() {
    if (!onlineOnly()) return;
    capAction($('btn-sim-save'), { action: 'saveCapitalSettings', settings: { sim: simValues() } });
}

// ---------- Актив ----------

const currentAsset = () => capUi.data?.assets.find(a => a.id === capUi.assetId);

function openAsset(id) {
    capUi.assetId = id;
    state.subView = { type: 'asset', name: id, sub: null, back: 'capital' };
    switchTab('asset');
    renderAsset();
}

function opLabel(asset, kind) {
    if (asset.unit) return { start: 'Вже маю', buy: 'Поповнення', sell: 'Зняття', income: 'Відсотки', set: 'Залишок' }[kind];
    return { start: 'Вже маю', buy: 'Купівля', sell: 'Продаж', income: asset.cls === 'bond' ? 'Купон' : 'Дивіденди', set: 'Залишок' }[kind];
}

function renderAsset() {
    const asset = currentAsset();
    if (!asset || asset.archived) return switchTab('capital');
    $('sub-header-title').textContent = asset.name;
    const line = (label, value, color = 'text-white') => `<div class="flex justify-between text-sm gap-3"><span class="text-sumtext">${label}</span><span class="${color} font-semibold text-right">${value}</span></div>`;
    const rows = [
        line('Вартість', money(asset.value, asset.currency)),
        asset.currency !== 'PLN' && asset.valuePLN !== null ? line('У злотих', money(asset.valuePLN)) : '',
        asset.unit ? '' : line('Кількість', num(asset.qty, 8)),
        asset.unit ? '' : line('Ціна', `${money(asset.price, asset.currency)}<br><span class="text-[11px] text-sumtext">${PRICE_SOURCE[asset.priceSource]}</span>`),
        asset.quoteMismatch ? `<p class="text-xs text-[#f5a623]">Біржа дає ціну в ${esc(asset.quoteMismatch)}, а актив у ${asset.currency}, тому її не беру. Перевір тікер або валюту.</p>` : '',
        asset.unit ? '' : line('Середня купівля', money(asset.average, asset.currency)),
        asset.unit ? '' : line('Зміна', `${signed(asset.pnl, asset.currency)}${asset.pnlPct === null ? '' : ` (${(asset.pnlPct * 100).toFixed(1)}%)`}`, pnlColor(asset.pnl)),
        asset.realized ? line('Зафіксовано продажами', signed(asset.realized, asset.currency), pnlColor(asset.realized)) : '',
        asset.income ? line('Отримано доходу', money(asset.income, asset.currency)) : '',
        asset.note ? `<p class="text-xs text-sumtext">${esc(asset.note)}</p>` : ''
    ].join('');
    const history = capUi.data.ops.filter(o => o.assetId === asset.id).reverse().sort((a, b) => b.date.localeCompare(a.date)).map(op => `
        <div class="flex justify-between items-center gap-3 bg-sumcard rounded-2xl px-4 py-3">
            <div class="min-w-0">
                <p class="text-sm font-semibold text-white">${opLabel(asset, op.kind)}${!asset.unit && op.quantity ? ` · ${num(op.quantity, 8)}` : ''}</p>
                <p class="text-[11px] text-sumtext truncate">${op.txId ? '🔗 ' : ''}${dayText(op.date)}${op.account ? ` · ${esc(op.account)} ${money(op.amountPLN)}` : ''}${op.note ? ` · ${esc(op.note)}` : ''}</p>
            </div>
            <div class="flex items-center gap-2 shrink-0"><span class="text-sm font-bold text-white">${money(op.amount, asset.currency)}</span><button data-op="${esc(op.id)}" class="text-red-400 px-2 py-1">✕</button></div>
        </div>`).join('');
    $('asset-summary').innerHTML = card(rows);
    $('asset-history').innerHTML = history || '<p class="text-xs text-sumtext text-center">Ще немає операцій. Почни з «Вже маю», якщо актив у тебе вже є.</p>';
}

function openAssetModal(id = null) {
    const asset = id ? capUi.data.assets.find(a => a.id === id) : null;
    capUi.editingAsset = asset;
    $('asset-modal-title').textContent = asset ? 'Редагувати актив' : 'Новий актив';
    $('asset-name').value = asset?.name || '';
    $('asset-class').innerHTML = Object.entries(ASSET_CLASS_UI).map(([key, c]) => option(key, `${c.icon} ${c.label}`)).join('');
    $('asset-class').value = asset?.cls || 'etf';
    $('asset-currency').innerHTML = CURRENCIES.map(c => option(c)).join('');
    $('asset-currency').value = asset?.currency || 'EUR';
    $('asset-symbol').value = asset?.symbol || '';
    $('asset-price').value = asset?.manualPrice ?? '';
    $('asset-note').value = asset?.note || '';
    show($('btn-delete-asset'), Boolean(asset));
    updateAssetFields();
    show($('asset-modal'), true);
}

function updateAssetFields() {
    const cls = $('asset-class').value;
    show($('asset-market-fields'), !UNIT_CLASSES.includes(cls));
    $('asset-symbol').placeholder = cls === 'crypto' ? 'BTC' : cls === 'bond' ? 'порожньо' : 'БІРЖА:ТІКЕР';
    $('asset-symbol-hint').textContent = cls === 'crypto' ? 'Достатньо назви монети: BTC, ETH.'
        : cls === 'bond' ? 'Для облігацій біржової ціни немає: впиши ціну однієї штуки вручну.'
        : 'Тікер як у Google Finance. Валюта активу має збігатися з валютою біржі.';
}

function saveAsset() {
    const cls = $('asset-class').value;
    const currency = $('asset-currency').value;
    let symbol = $('asset-symbol').value.trim().toUpperCase();
    if (cls === 'crypto' && /^[A-Z0-9]{2,6}$/.test(symbol)) symbol = `CURRENCY:${symbol}${currency}`;
    const name = $('asset-name').value.trim();
    if (!name) return alert('Введи назву.');
    if (!onlineOnly()) return;
    const editing = capUi.editingAsset;
    capAction($('btn-save-asset'), {
        action: 'saveAsset', id: editing?.id, clientId: newId(), name, cls, currency, symbol,
        manualPrice: $('asset-price').value, note: $('asset-note').value
    }, () => show($('asset-modal'), false));
}

function deleteAsset() {
    if (!confirm('Прибрати цей актив?') || !onlineOnly()) return;
    capAction($('btn-delete-asset'), { action: 'deleteAsset', id: capUi.editingAsset.id }, () => {
        show($('asset-modal'), false);
        switchTab('capital');
    });
}

// ---------- Операція з активом ----------

function openOpModal() {
    const asset = currentAsset();
    if (!asset) return;
    capUi.opClientId = newId();
    $('op-title').textContent = asset.name;
    $('op-quantity').value = '';
    $('op-amount').value = '';
    $('op-pln').value = '';
    $('op-note').value = '';
    $('op-date').max = toDateInput(new Date());
    $('op-date').value = toDateInput(new Date());
    $('op-account').innerHTML = option('', 'Не з гаманців') + Object.entries(ACCOUNTS).map(([key, a]) => option(key, a.label)).join('');
    $('op-link').value = '';
    setOpKind(capUi.data.ops.some(o => o.assetId === asset.id) ? 'buy' : 'start');
    show($('op-modal'), true);
}

function setOpKind(kind) {
    capUi.opKind = kind;
    const asset = currentAsset();
    const kinds = asset.unit ? ['start', 'buy', 'sell', 'income', 'set'] : ['start', 'buy', 'sell', 'income'];
    $('op-kinds').innerHTML = kinds.map(k =>
        `<button type="button" data-kind="${k}" class="flex-1 py-2 text-xs font-semibold rounded-lg ${k === kind ? 'bg-sumblue text-white' : 'text-sumtext'}">${opLabel(asset, k)}</button>`).join('');
    $('op-hint').textContent = {
        start: 'Те, що в тебе вже є. Гаманці не змінюються, внеском не вважається.',
        buy: 'Новий внесок. Якщо вибереш рахунок, гроші спишуться з нього.',
        sell: 'Якщо вибереш рахунок, гроші повернуться на нього.',
        income: 'Якщо вибереш рахунок, це запишеться туди як дохід «Відсотки».',
        set: 'Скільки тут є зараз.'
    }[kind];
    show($('op-quantity-row'), !asset.unit && kind !== 'income');
    $('op-amount-label').textContent = kind === 'set' ? `Залишок (${asset.currency})`
        : asset.unit || kind === 'income' ? `Сума (${asset.currency})` : kind === 'start' ? `Скільки за це заплачено всього (${asset.currency})` : `Сума всього (${asset.currency})`;
    show($('op-account-row'), kind !== 'set' && kind !== 'start');
    $('op-account-label').textContent = kind === 'buy' ? 'Гроші з рахунку' : 'Гроші на рахунок';
    updateLinkOptions();
}

// Рухи грошей, які банк уже записав: щоб внесок не порахувався двічі.
function linkCandidates() {
    const account = $('op-account').value;
    const kind = capUi.opKind;
    if (!account || !['buy', 'sell'].includes(kind)) return [];
    const since = Date.now() - 62 * 864e5;
    return state.transactions.filter(tx => Number(tx.amount) > 0 && !tx.id.startsWith('inv-')
        && (kind === 'buy' ? tx.type === 'Expense' && tx.accountFrom === account : tx.type === 'Income' && tx.accountTo === account)
        && parseTxDate(tx.date) >= since).slice(0, 40);
}

function updateLinkOptions() {
    const list = linkCandidates();
    const chosen = $('op-link').value;
    $('op-link').innerHTML = option('', 'Ні, створити новий запис') + list.map(tx =>
        option(tx.id, `${shortDay(toDateInput(parseTxDate(tx.date)))} · ${fmt(tx.amount)} · ${String(tx.description || tx.category).slice(0, 32)}`)).join('');
    $('op-link').value = list.some(tx => tx.id === chosen) ? chosen : '';
    show($('op-link-row'), list.length > 0);
    updateOpFields();
}

function updateOpFields() {
    const asset = currentAsset();
    const wallet = !['set', 'start'].includes(capUi.opKind) && $('op-account').value;
    const linked = Boolean(wallet && $('op-link').value);
    show($('op-pln-row'), Boolean(wallet) && !linked && asset.currency !== 'PLN');
    show($('op-date-row'), !linked);
}

function saveOp() {
    const asset = currentAsset();
    const kind = capUi.opKind;
    const amount = $('op-amount').value;
    const quantity = $('op-quantity').value;
    const wallet = ['set', 'start'].includes(kind) ? '' : $('op-account').value;
    if (amount === '' || (kind !== 'set' && !(Number(amount) > 0))) return alert('Введи суму.');
    if (!asset.unit && kind !== 'income' && !(Number(quantity) > 0)) return alert('Введи кількість.');
    const linkTx = wallet ? $('op-link').value : '';
    if (wallet && !linkTx && asset.currency !== 'PLN' && !(Number($('op-pln').value) > 0)) return alert('Введи, скільки це в злотих.');
    if (!onlineOnly()) return;
    const chosen = $('op-date').value || toDateInput(new Date());
    capAction($('btn-save-op'), {
        action: 'addAssetOp', clientId: capUi.opClientId, assetId: asset.id, kind, amount, quantity,
        account: wallet, linkTx, amountPLN: $('op-pln').value, note: $('op-note').value, date: chosen + 'T12:00:00'
    }, () => show($('op-modal'), false));
}

function deleteOp(id) {
    const op = capUi.data.ops.find(o => o.id === id);
    const question = op?.txId ? 'Видалити операцію? Банківський запис залишиться і стане звичайним.'
        : op?.account ? 'Видалити операцію разом із записом у гаманці?' : 'Видалити операцію?';
    if (!op || !confirm(question) || !onlineOnly()) return;
    capAction(null, { action: 'deleteAssetOp', id });
}

// ---------- Налаштування ----------

function openCapitalSettings() {
    const settings = capUi.data.settings;
    $('set-step').value = settings.levelStep;
    $('set-etf').value = settings.targetEtf;
    $('set-goals').innerHTML = settings.goals.map(goal => `
        <div class="space-y-2 bg-sumbg rounded-xl p-3 set-goal">
            <input value="${esc(goal.title)}" maxlength="40" class="goal-title w-full bg-sumcard rounded-lg px-3 py-2 text-base text-white focus:outline-none">
            <div class="grid grid-cols-2 gap-2">
                <input type="number" inputmode="numeric" value="${goal.usd}" class="goal-usd w-full bg-sumcard rounded-lg px-3 py-2 text-base text-white focus:outline-none">
                <input type="date" value="${esc(goal.deadline)}" class="goal-date w-full bg-sumcard rounded-lg px-3 py-2 text-sm text-white focus:outline-none">
            </div>
        </div>`).join('');
    $('set-ledger').innerHTML = Object.entries(ACCOUNTS).map(([key, a]) =>
        `<label class="flex items-center gap-3 text-sm text-white"><input type="checkbox" value="${esc(key)}" ${settings.ledger.includes(key) ? 'checked' : ''} class="w-5 h-5">${esc(a.label)}</label>`).join('');
    show($('capset-modal'), true);
}

function saveCapitalSettings() {
    const goals = [...document.querySelectorAll('.set-goal')].map(row => ({
        title: row.querySelector('.goal-title').value.trim(),
        usd: Number(row.querySelector('.goal-usd').value),
        deadline: row.querySelector('.goal-date').value
    }));
    if (goals.some(g => !g.title || !(g.usd > 0))) return alert('Кожна ціль має назву й суму.');
    if (!onlineOnly()) return;
    capAction($('btn-save-capset'), {
        action: 'saveCapitalSettings',
        settings: {
            levelStep: $('set-step').value, targetEtf: $('set-etf').value, goals,
            ledger: [...$('set-ledger').querySelectorAll('input:checked')].map(i => i.value)
        }
    }, () => { capUi.sim = null; show($('capset-modal'), false); });
}

function initCapital() {
    document.addEventListener('click', event => {
        const target = event.target;
        const asset = target.closest('[data-asset]');
        if (asset) return openAsset(asset.dataset.asset);
        const op = target.closest('[data-op]');
        if (op) return deleteOp(op.dataset.op);
        const perk = target.closest('[data-perk]');
        if (perk) return removePerk(perk.dataset.perk);
        const kind = target.closest('[data-kind]');
        if (kind) return setOpKind(kind.dataset.kind);
        const salary = target.closest('[data-salary]');
        if (salary) return onSimInput('salary', salary.dataset.salary);
    });
    $('pet-card').onclick = openQuests;
    $('btn-quests').onclick = openQuests;
    $('btn-add-asset').onclick = () => openAssetModal();
    $('btn-edit-asset').onclick = () => openAssetModal(capUi.assetId);
    $('btn-add-op').onclick = openOpModal;
    $('btn-save-asset').onclick = saveAsset;
    $('btn-delete-asset').onclick = deleteAsset;
    $('asset-class').onchange = updateAssetFields;
    $('op-account').onchange = updateLinkOptions;
    $('op-link').onchange = updateOpFields;
    $('btn-save-op').onclick = saveOp;
    $('btn-capset').onclick = openCapitalSettings;
    $('btn-save-capset').onclick = saveCapitalSettings;
    ['salary', 'expenses', 'rate'].forEach(key => { $(`sim-${key}`).oninput = event => onSimInput(key, event.target.value); });
    $('btn-sim-save').onclick = saveSim;
    $('btn-pko').onclick = openPkoModal;
    $('pko-file').onchange = event => loadPkoFile(event.target.files[0]);
    $('pko-result').onchange = onPkoChange;
    $('pko-footer').onchange = onPkoChange;
    $('btn-pko-import').onclick = submitPkoImport;
}
