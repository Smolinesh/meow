'use strict';

// ===================== Дані інвестицій і досягнення =====================

const capUi = { data: null, state: 'loading', loadedAt: 0, saving: false, game: null, period: newPeriod('all'), assetId: null, editingAsset: null, coin: '' };

const CAPITAL_STALE_MS = 5 * 60 * 1000;

const num = (value, digits = 2) => Number(value || 0).toLocaleString('uk-UA', { minimumFractionDigits: 0, maximumFractionDigits: digits });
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

async function refreshCapital(force = false) {
    if (!unlocked || !navigator.onLine) return renderGame();
    if (!force && capUi.data && Date.now() - capUi.loadedAt < CAPITAL_STALE_MS) return renderGame();
    try {
        const data = await api({ action: 'capital' });
        // Старий бекенд віддає капітал у попередньому вигляді.
        capUi.data = data.version === 2 ? data : null;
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
}

function resetCapital() {
    Object.assign(capUi, { data: null, state: 'loading', loadedAt: 0, game: null });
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
    if (capUi.data) saveEarnedAwards();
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

function renderAchievements() {
    const game = capUi.game;
    if (!game || !capUi.data) {
        $('quests-body').innerHTML = `<p class="text-sm text-sumtext text-center mt-10 px-4">${capitalMessage()}</p>`;
        return;
    }
    // Поки пишеш перк, список не перемальовуємо, щоб не збити клавіатуру.
    if (document.activeElement?.id === 'perk-input') return;
    const quests = game.quests.map(q => {
        const done = q.value >= q.target;
        return `<div class="space-y-1">
            <div class="flex justify-between text-sm"><span class="text-sumink font-medium">${q.icon} ${q.title}</span><span class="text-[11px] ${done ? 'text-sumgood' : 'text-sumtext'} shrink-0">${done && !q.monthly ? '✓ ' : ''}${q.text}</span></div>
            ${bar(q.value / q.target, done ? '#2b8a50' : '#5154d4')}
        </div>`;
    }).join('');
    const badges = game.badges.map(b => `
        <div class="rounded-2xl p-3 text-center border ${b.done ? '' : 'opacity-45'}" style="${tintStyle(b.done ? '#a3760a' : '#6d727c')}">
            <div class="text-2xl">${b.icon}</div>
            <div class="text-[11px] font-semibold text-sumink leading-tight mt-1">${b.title}</div>
            <div class="text-[10px] text-sumtext leading-tight mt-1">${b.done ? 'отримано' : b.hint}</div>
        </div>`).join('');
    const awards = capUi.data.awards;
    const perks = awards.filter(a => a.id.startsWith('perk-')).map(a => `
        <div class="flex justify-between items-center bg-sumbg rounded-xl px-3 py-2">
            <span class="text-sm text-sumink truncate">🎓 ${esc(a.title)}</span>
            <button data-perk="${esc(a.id)}" class="text-sumbad px-2">✕</button>
        </div>`).join('');
    const recent = awards.filter(a => !a.id.startsWith('perk-')).slice(-8).reverse()
        .map(a => `<div class="flex justify-between text-xs"><span class="text-sumtext truncate">${esc(a.title)}</span><span class="text-sumwarn shrink-0">+${a.xp} XP</span></div>`).join('');

    $('quests-body').innerHTML = [
        heroCard('#c2620f', `<div class="text-center space-y-2">
            <div class="text-6xl">${game.pet.icon}</div>
            <p class="text-xl font-bold">${game.pet.title}</p>
            <p class="text-xs">Рівень ${game.pet.level} · ${num(game.xp, 0)} XP · до наступного ${num(game.pet.next - game.xp, 0)}</p>
            <div class="w-full bg-white/30 rounded-full h-[6px]"><div class="h-[6px] rounded-full bg-white" style="width: ${Math.max(0, Math.min(100, game.pet.progress * 100))}%"></div></div>
            <p class="text-xs">🧘 Спокійна серія: ${game.calmStreak} дн. · 🔥 Внески поспіль: ${game.investStreak} міс.</p>
            <p class="text-[11px] text-white/85">Дні пораховано до ${shortDay(game.horizon)}${game.waitingForPko ? ' (остання операція PKO; імпортуй свіжу виписку)' : ''}.</p>
        </div>`),
        heading('Квести місяця'), tintCard('#5154d4', quests),
        heading('Досягнення', `${game.badges.filter(b => b.done).length}/${game.badges.length}`), `<div class="grid grid-cols-3 gap-2">${badges}</div>`,
        heading('Мої перки'), card(`${perks}
            <div class="flex gap-2"><input id="perk-input" maxlength="60" placeholder="Напр.: Технолог CAM" class="flex-1 min-w-0 bg-sumbg border border-sumline rounded-xl px-3 py-2 text-base text-sumink focus:outline-none focus:border-sumacc"><button id="btn-add-perk" class="px-4 text-sm font-semibold text-sumacc bg-sumacc/10 rounded-xl">Додати</button></div>`),
        recent ? heading('Останні нагороди') + card(recent) : '',
        card(`<p class="text-xs text-sumtext leading-relaxed">XP дають: спокійний день (без ресторанів, таксі, розваг і речей) +10 · внесок в інвестиції за місяць +150 · розібраний місяць +50 · місяць у плюсі +100 · відкладено 20% доходу +100 · кожен утриманий бюджет +40, усі разом ще +100 · досягнення +50 · перк +100. XP за спокійні дні поточного місяця уточнюється, доки приходять дані; решта отриманого не забирається. За прибуток і кількість угод XP немає.</p>`)
    ].join('');
    $('btn-add-perk').onclick = addPerk;
}

function addPerk() {
    const title = $('perk-input').value.trim();
    if (!title || !onlineOnly()) return;
    $('perk-input').blur();
    capAction($('btn-add-perk'), { action: 'saveAwards', awards: [{ id: 'perk-' + newId().slice(0, 12), title, xp: 100 }] });
}

function removePerk(id) {
    if (!confirm('Прибрати цей перк?') || !onlineOnly()) return;
    capAction(null, { action: 'removeAward', id });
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
