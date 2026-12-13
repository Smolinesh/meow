'use strict';

// ===================== Екран «Досягнення» =====================

const WEAR_KEY = 'meow-wear';
const SEEN_KEY = 'meow-seen';
const PREVIEW = 9;
let openedAchievement = '';
let openedGroup = '';

function wearChoice() {
    try {
        const saved = JSON.parse(localStorage.getItem(WEAR_KEY));
        return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
    } catch {
        return {};
    }
}

function saveWearChoice(choice) {
    try {
        localStorage.setItem(WEAR_KEY, JSON.stringify(choice));
    } catch (error) {
        console.error(error);
    }
}

const allAchievements = game => [game.road, ...game.groups.flatMap(g => g.items)];
// Повторюване показує лічильник, зі сходинками показує, скільки з них пройдено.
const achievementBadge = a => a.kind === 'repeat'
    ? (a.count ? `×${a.count}` : '')
    : (a.total > 1 && a.done ? `${a.done}/${a.total}` : '');
const isComplete = a => a.kind === 'tiers' && !a.next;
const isStarted = a => a.kind === 'tiers' ? a.done > 0 : a.count > 0;

// Кругла медаль: кільце показує прогрес, а в разових досягнень його немає. Здобута зафарбована.
function medal(a, size = 84) {
    const started = isStarted(a);
    const complete = isComplete(a);
    const ring = !a.once;
    const around = 2 * Math.PI * 40;
    const share = complete ? 1 : a.progress;
    const arc = complete ? themed('#f2c14e', '#e5a823') : a.over ? themed('#ff8a7e', '#d0443a') : lighten(a.color, 0.3);
    const face = started
        ? `<circle cx="44" cy="44" r="${ring ? 33 : 40}" fill="${a.color}"/><circle cx="44" cy="44" r="${ring ? 33 : 40}" fill="url(#medal-shine)"/>`
        : `<circle cx="44" cy="44" r="${ring ? 33 : 39}" fill="${themed('#2f3347', '#e5e4df')}"${ring ? '' : ` stroke="${themed('#4a5068', '#cfcdc6')}" stroke-width="2"`}/>`;
    const track = ring ? `<circle cx="44" cy="44" r="40" fill="none" stroke="${themed('#353a50', '#e0dfd9')}" stroke-width="6"/>` : '';
    const progress = ring && share > 0.005
        ? `<circle cx="44" cy="44" r="40" fill="none" stroke="${arc}" stroke-width="6" stroke-linecap="round" stroke-dasharray="${Math.max(0.5, share * around)} ${around}" transform="rotate(-90 44 44)"/>`
        : '';
    return `<span class="relative block" style="width: ${size}px; height: ${size}px">
        <svg width="${size}" height="${size}" viewBox="0 0 88 88" aria-hidden="true">${track}${progress}${face}</svg>
        <span class="absolute inset-0 flex items-center justify-center ${started ? '' : 'opacity-60'}">${iconSvg(a.icon, started ? '#ffffff' : lighten(a.color), Math.round(size * 0.43))}</span>
    </span>`;
}

function achievementMedal(a) {
    const badge = achievementBadge(a);
    const owned = a.accessory && ACCESSORIES[a.accessory];
    return `<button data-ach="${a.key}" class="flex flex-col items-center text-center min-w-0 active:opacity-70">
        <span class="relative">
            ${medal(a)}
            ${owned ? `<span class="absolute -top-1 -right-2 w-8 h-7 flex items-center justify-center rounded-full bg-sumbg border border-sumline">${accessorySvg(a.accessory, 22)}</span>` : ''}
            ${badge ? `<span class="absolute -bottom-1.5 left-1/2 -translate-x-1/2 text-[11px] leading-none font-bold text-sumwarn bg-sumwarnbg border border-sumwarn/40 rounded-full px-2 py-1">${badge}</span>` : ''}
        </span>
        <span class="mt-2.5 text-xs font-semibold leading-tight ${isStarted(a) ? 'text-sumink' : 'text-sumtext'}">${a.title}</span>
        <span class="mt-0.5 text-[10px] leading-tight ${a.over ? 'text-sumbad' : 'text-sumtext'}">${a.short}</span>
    </button>`;
}

const xpText = xp => !xp ? '' : String(xp).startsWith('до ') ? `до +${String(xp).slice(3)} XP` : `+${xp} XP`;

function questRow(q) {
    const color = q.done ? '#2b8a50' : q.over ? '#c2483e' : q.color;
    return `<button data-quest="${q.key}" class="w-full flex items-center gap-3 text-left active:opacity-70">
        ${iconTile(q.icon, color, 36)}
        <span class="flex-1 min-w-0 space-y-1">
            <span class="flex justify-between gap-2"><span class="text-sm font-semibold text-sumink truncate">${q.title}${q.count ? ` <span class="text-[11px] font-bold text-sumwarn">×${q.count}</span>` : ''}</span><span class="shrink-0 text-[11px] ${q.done ? 'text-sumgood font-bold' : 'text-sumtext'}">${q.done ? '✓ ' : ''}${xpText(q.xp)}</span></span>
            <span class="block">${bar(q.progress, color)}</span>
            <span class="block text-[11px] ${q.over ? 'text-sumbad' : 'text-sumtext'} truncate">${q.text}</span>
        </span>
    </button>`;
}

function catCard(game) {
    const worn = catOutfit(game.accessories, wearChoice());
    const wardrobe = Object.entries(ACCESSORIES).map(([name, item]) => {
        const owned = game.accessories[name]?.owned;
        const on = worn[item.slot] === name;
        return `<button data-acc="${name}" aria-label="${item.title}" aria-pressed="${on}" class="relative h-14 flex items-center justify-center rounded-2xl border ${on ? 'border-sumacc bg-sumacc/25' : 'border-sumline bg-sumbg/60'}">
            <span class="${owned ? '' : 'opacity-40 grayscale'}">${accessorySvg(name, 40)}</span>
            ${owned ? '' : '<span class="absolute right-1 bottom-0.5 text-[10px]">🔒</span>'}
        </button>`;
    }).join('');
    const pet = game.pet;
    return tintCard('#cf6a14', `
        <div class="flex justify-center">${catSvg(pet.level, worn, 220)}</div>
        <div class="text-center">
            <p class="text-xl font-bold text-sumink">${pet.title}</p>
            <p class="text-xs text-sumtext mt-0.5">Рівень ${pet.level} · ${num(game.xp, 0)} XP · до наступного ${num(pet.next - game.xp, 0)}</p>
        </div>
        ${bar(pet.progress, '#f2a24a')}
        <div class="grid grid-cols-5 gap-2 pt-1">${wardrobe}</div>
        ${game.waitingForPko ? `<p class="text-[11px] text-sumwarn text-center">Дані PKO є до ${shortDay(game.horizon)}. Імпортуй свіжу виписку.</p>` : ''}`);
}

function roadCard(road) {
    if (road.net === null) {
        return `<button data-ach="road" class="w-full text-left">${tintCard('#4a63cf', '<p class="text-sm font-semibold text-sumink">Дорога капіталу</p><p class="text-xs text-sumtext">Чекаю на ціни активів, щоб порахувати суму.</p>')}</button>`;
    }
    const part = road.goal / 20;
    const segments = Array.from({ length: 20 }, (_, i) => {
        const share = Math.max(0, Math.min(1, (road.net - i * part) / part));
        return `<span class="flex-1 h-3 rounded-[3px] bg-sumsoft overflow-hidden"><span class="block h-full" style="width: ${share * 100}%; background-color: #8ea0ee"></span></span>`;
    }).join('');
    const toStop = road.net >= road.goal ? 'ціль пройдена' : `до зупинки ${road.stop + 1}: ${usd(road.toStop)}`;
    return `<button data-ach="road" class="w-full text-left active:opacity-80">${tintCard('#4a63cf', `
        <div class="flex justify-between items-baseline gap-2"><p class="text-sm font-semibold text-sumink">Дорога до $${num(road.goal, 0)}</p><p class="text-xs text-sumtext">${percent(Math.min(1, road.net / road.goal))}</p></div>
        <p class="text-3xl font-bold text-sumink">${usd(road.net)}</p>
        <div class="flex gap-[3px]">${segments}</div>
        <div class="flex justify-between gap-2 text-[11px] text-sumtext"><span>Зупинка ${road.stop} з ${road.stops}</span><span>${toStop}</span></div>`)}</button>`;
}

function renderAchievements() {
    const game = capUi.game;
    if (!game || !capUi.data) {
        $('quests-body').innerHTML = `<p class="text-sm text-sumtext text-center mt-10 px-4">${capitalMessage()}</p>`;
        return;
    }
    const groups = game.groups.map(group => [
        heading(group.title, groupCount(group)),
        card(`${medalGrid(closest(group.items).slice(0, PREVIEW))}${group.items.length > PREVIEW
            ? `<button data-group="${group.key}" class="w-full mt-2 py-3 text-sm font-semibold text-sumacc bg-sumacc/25 rounded-2xl active:opacity-70">Відкрити всі (${group.items.length})</button>`
            : ''}`, '!px-3 !pt-5 !pb-3')
    ].join('')).join('');

    const testBanner = isTestMode()
        ? '<p class="text-xs text-center text-sumink bg-sumsoft rounded-2xl px-3 py-2">🧪 Тестовий режим: нагороди не записуються в таблицю</p>' : '';
    $('quests-body').innerHTML = [
        testBanner,
        catCard(game),
        roadCard(game.road),
        heading('Цей тиждень'), tintCard('#138a7a', game.weekly.map(questRow).join('')),
        heading('Цей місяць'), tintCard('#5154d4', game.monthly.map(questRow).join('')),
        heading('Досягнення', `здобуто ${game.done}`),
        groups
    ].join('');
    if (openedGroup) fillGroup();
    if (openedAchievement) fillAchievement();
}

const medalGrid = items => `<div class="grid grid-cols-3 gap-x-2 gap-y-5 items-start">${items.map(achievementMedal).join('')}</div>`;
const groupCount = group => `здобуто ${group.items.filter(isStarted).length} з ${group.items.length}`;

// На головному екрані спершу те, що найближче до нагороди, далі вже здобуте.
function closest(items) {
    const score = a => !a.once && a.progress > 0 && !isComplete(a) ? 2 + a.progress : isStarted(a) ? 1.5 : 0;
    return [...items].sort((a, b) => score(b) - score(a));
}

function openGroup(key) {
    openedGroup = key;
    fillGroup();
    show($('group-modal'), true);
    $('group-scroll').scrollTop = 0;
}

function closeGroup() {
    openedGroup = '';
    show($('group-modal'), false);
}

function fillGroup() {
    const group = capUi.game?.groups.find(g => g.key === openedGroup);
    if (!group) return closeGroup();
    $('group-title').textContent = group.title;
    $('group-count').textContent = groupCount(group);
    $('group-body').innerHTML = card(medalGrid(group.items), '!px-3 !py-5');
}

// ---------- Історія нагород ----------

function seenAwards() {
    try {
        return new Set(JSON.parse(localStorage.getItem(SEEN_KEY)) || []);
    } catch {
        return new Set();
    }
}

const ownAwards = () => (capUi.data?.awards || []).filter(a => !a.id.startsWith('perk-'));

function updateNewsBadge() {
    const seen = seenAwards();
    const fresh = ownAwards().filter(a => !seen.has(a.id)).length;
    $('news-count').textContent = fresh > 99 ? '99+' : String(fresh);
    show($('news-count'), fresh > 0);
    show($('news-dot'), fresh > 0);
}

// За який квест чи досягнення дано нагороду.
function awardSource(id) {
    const game = capUi.game;
    if (!game) return null;
    const found = allAchievements(game).find(a => a.steps?.some(s => s.id === id) || a.times?.some(t => t.id === id));
    if (found) return found;
    if (id.startsWith('q-hamster-')) return allAchievements(game).find(a => a.key === 'hamster');
    const week = game.weekly.find(q => id.startsWith(`q-${q.key}-`));
    if (week) return week;
    const kind = /^(inv|done|plus|save20|budget)-\d{4}-\d{2}$/.exec(id)?.[1];
    const quest = { inv: 'm-invest', done: 'm-close', plus: 'm-plus', save20: 'm-save', budget: 'm-budget' }[kind];
    return game.monthly.find(q => q.key === quest) || null;
}

function openNews() {
    if (!capUi.data) return;
    const seen = seenAwards();
    const awards = ownAwards().map((a, order) => ({ ...a, order, fresh: !seen.has(a.id) }))
        .sort((a, b) => b.fresh - a.fresh || String(b.date).localeCompare(String(a.date)) || b.order - a.order);
    let heading_ = '';
    $('news-body').innerHTML = awards.map(a => {
        const source = awardSource(a.id);
        const title = a.fresh ? 'Нові' : dayText(a.date);
        const head = title === heading_ ? '' : `<p class="text-xs font-semibold text-sumtext pt-2">${title}</p>`;
        heading_ = title;
        return `${head}<button ${source ? `data-award="${source.key}"` : ''} class="w-full flex items-center gap-3 text-left rounded-2xl px-3 py-2.5 ${a.fresh ? 'bg-sumwarnbg border border-sumwarn/40' : 'bg-sumbg'}">
            ${solidTile(source?.icon || 'star', source?.color || '#6d727c', 40)}
            <span class="flex-1 min-w-0"><span class="block text-sm font-semibold text-sumink leading-snug">${esc(a.title)}</span><span class="block text-[11px] text-sumtext">${dayText(a.date)}</span></span>
            <span class="shrink-0 text-xs font-bold text-sumwarn">+${a.xp} XP</span>
        </button>`;
    }).join('') || '<p class="text-sm text-sumtext text-center py-6">Нагород ще немає.</p>';
    try {
        localStorage.setItem(SEEN_KEY, JSON.stringify(ownAwards().map(a => a.id)));
    } catch (error) {
        console.error(error);
    }
    updateNewsBadge();
    show($('news-modal'), true);
    $('news-scroll').scrollTop = 0;
}

const closeNews = () => show($('news-modal'), false);

// ---------- Картка одного досягнення ----------

function openAchievement(key) {
    openedAchievement = key;
    fillAchievement();
    show($('ach-modal'), true);
}

function closeAchievement() {
    openedAchievement = '';
    show($('ach-modal'), false);
}

function fillAchievement() {
    const game = capUi.game;
    const a = game && [...allAchievements(game), ...game.weekly, ...game.monthly].find(item => item.key === openedAchievement);
    if (!a) return closeAchievement();
    const item = a.accessory && ACCESSORIES[a.accessory];
    let list = '';
    if (a.kind === 'tiers') {
        list = a.steps.map(step => `
            <div class="flex justify-between items-center gap-3 rounded-xl px-3 py-2 ${step.done ? 'bg-sumgood/25' : 'bg-sumbg'}">
                <span class="text-sm ${step.done ? 'text-sumink font-semibold' : 'text-sumtext'}">${step.done ? '✓ ' : ''}${step.label}</span>
                <span class="flex items-center gap-2 text-xs text-sumtext">${step.accessory ? accessorySvg(step.accessory, 26) : ''}${a.accessoryAt === step.id ? accessorySvg(a.accessory, 26) : ''}+${step.xp} XP</span>
            </div>`).join('');
    } else if (a.kind === 'repeat') {
        list = a.times.slice(-6).reverse().map(t => `<div class="flex justify-between text-sm bg-sumgood/25 rounded-xl px-3 py-2"><span class="text-sumink">✓ ${esc(t.when)}</span></div>`).join('')
            || '<p class="text-xs text-sumtext text-center">Ще жодного разу.</p>';
    }
    const count = a.kind === 'repeat' ? `Виконано: ${a.count}` : a.kind === 'tiers' ? `Сходинки: ${a.done} з ${a.total}` : a.count !== undefined ? `Виконано тижнів: ${a.count}` : '';
    const reward = a.reward || (a.kind ? '' : xpText(a.xp));
    $('ach-body').innerHTML = `
        <div class="flex justify-center">${a.kind ? medal(a, 104) : solidTile(a.icon, a.color, 72)}</div>
        <div class="text-center space-y-1">
            <h2 class="text-xl font-bold text-sumink">${a.title}</h2>
            <p class="text-sm italic text-sumwarn">«${a.story}»</p>
        </div>
        <p class="text-sm text-sumtext text-center">${a.how}</p>
        <div class="space-y-1.5">${a.once ? '' : bar(a.progress, a.over ? '#c2483e' : a.color)}<p class="text-xs text-sumtext text-center">${a.text}</p></div>
        ${reward || item ? `<div class="flex items-center justify-center gap-3 bg-sumbg rounded-2xl px-3 py-2">${item ? accessorySvg(a.accessory, 36) : ''}<span class="text-sm text-sumink">${reward || `Річ для кота: ${item.title.toLowerCase()}`}</span></div>` : ''}
        ${count ? `<p class="text-xs font-semibold text-sumtext">${count}</p>` : ''}
        <div class="space-y-1.5">${list}</div>`;
}

function onAchievementsClick(event) {
    const find = selector => event.target.closest(selector);
    let hit;
    if ((hit = find('[data-ach]'))) return openAchievement(hit.dataset.ach);
    if ((hit = find('[data-group]'))) return openGroup(hit.dataset.group);
    if ((hit = find('[data-quest]'))) return openAchievement(hit.dataset.quest);
    if ((hit = find('[data-acc]'))) {
        const name = hit.dataset.acc;
        const owner = capUi.game.accessories[name];
        // Замкнена річ веде до досягнення, за яке її дають.
        if (!owner?.owned) return owner && openAchievement(owner.from);
        const slot = ACCESSORIES[name].slot;
        const choice = wearChoice();
        choice[slot] = catOutfit(capUi.game.accessories, choice)[slot] === name ? '' : name;
        saveWearChoice(choice);
        renderAchievements();
    }
}

function initAchievements() {
    $('quests-body').addEventListener('click', onAchievementsClick);
    $('btn-close-ach').onclick = closeAchievement;
    $('ach-modal').addEventListener('click', event => { if (event.target === $('ach-modal')) closeAchievement(); });
    $('group-body').addEventListener('click', onAchievementsClick);
    $('btn-close-group').onclick = closeGroup;
    $('btn-news').onclick = openNews;
    $('btn-close-news').onclick = closeNews;
    $('news-body').addEventListener('click', event => {
        const hit = event.target.closest('[data-award]');
        if (hit) openAchievement(hit.dataset.award);
    });
    $('news-modal').addEventListener('click', event => { if (event.target === $('news-modal')) closeNews(); });
    $('toast').addEventListener('click', () => {
        if (!$('toast').dataset.news) return;
        show($('toast'), false);
        openNews();
    });
}
