'use strict';

// ===================== Гейміфікація: лише підрахунки =====================
// Нагороджуємо звички, на які ти впливаєш: порядок у даних, бюджети, спокійні дні, регулярні внески.
// Не нагороджуємо за прибуток чи кількість угод. Отримане не забирається.

const PET_LEVELS = [
    ['🐱', 'Кошеня'], ['🐈', 'Домашній кіт'], ['😺', 'Спритний кіт'], ['😼', 'Мисливець'],
    ['😻', 'Кіт-скарбник'], ['🐆', 'Гепард'], ['🐅', 'Тигр'], ['🦁', 'Лев']
];
// Витрати «для задоволення»: день без них вважається спокійним.
const FUN_PARENTS = ['Розваги', 'Речі'];
const FUN_CATEGORIES = ['Їжа: Ресторани', 'Транспорт: Таксі'];
const GAME_SKIP = ['Корекція', 'Корекція балансу'];
const GAME_PENDING = ['Нерозподілене', '⚠️ Очікує конвертації'];
const CALM_TARGET = 12;
const GAME_MONTHS = ['січень', 'лютий', 'березень', 'квітень', 'травень', 'червень', 'липень', 'серпень', 'вересень', 'жовтень', 'листопад', 'грудень'];

const xpFloor = level => 100 * level * (level - 1);

function petLevel(xp) {
    let level = 1;
    while (xpFloor(level + 1) <= xp) level++;
    const [icon, title] = PET_LEVELS[Math.min(level, PET_LEVELS.length) - 1];
    const floor = xpFloor(level);
    const next = xpFloor(level + 1);
    return { level, icon, title, xp, next, progress: (xp - floor) / (next - floor) };
}

// Рівень капіталу з плану «Capital Quest»: один рівень за кожні $2 500.
function capitalLevel(netUSD, step) {
    const net = Math.max(0, netUSD || 0);
    const level = Math.floor(net / step);
    return { level, toNext: (level + 1) * step - net, progress: (net - level * step) / step };
}

const monthlyRate = annual => Math.pow(1 + annual / 100, 1 / 12) - 1;

// Через скільки місяців назбирається ціль. null, якщо не раніше ніж за 50 років.
function monthsToTarget(start, monthly, annual, target) {
    if (start >= target) return 0;
    const rate = monthlyRate(annual);
    let capital = start;
    for (let month = 1; month <= 600; month++) {
        capital = capital * (1 + rate) + monthly;
        if (capital >= target) return month;
    }
    return null;
}

function requiredMonthly(start, target, months, annual) {
    if (months < 1) return null;
    const rate = monthlyRate(annual);
    if (!rate) return Math.max(0, (target - start) / months);
    const growth = Math.pow(1 + rate, months);
    return Math.max(0, (target - start * growth) * rate / (growth - 1));
}

const gamePad = n => String(n).padStart(2, '0');
const monthKey = date => `${date.getFullYear()}-${gamePad(date.getMonth() + 1)}`;
const dayKey = date => `${monthKey(date)}-${gamePad(date.getDate())}`;
const monthName = key => `${GAME_MONTHS[Number(key.slice(5)) - 1]} ${key.slice(0, 4)}`;

const isFun = category => FUN_CATEGORIES.includes(category) || FUN_PARENTS.includes(String(category).split(': ')[0]);

// Внесок — нові гроші на біржу чи брокеру, або банківська витрата, прив'язана до подушки.
const isContribution = op => op.kind === 'deposit' || op.kind === 'move';

// Скільки місяців поспіль були внески. Поточний місяць без внеску ще не обриває серію.
function investStreaks(ops, now) {
    const months = [...new Set(ops.filter(isContribution).map(o => o.date.slice(0, 7)))].sort();
    const index = key => Number(key.slice(0, 4)) * 12 + Number(key.slice(5, 7));
    let best = 0;
    let run = 0;
    months.forEach((key, i) => {
        run = i && index(key) - index(months[i - 1]) === 1 ? run + 1 : 1;
        best = Math.max(best, run);
    });
    const last = months[months.length - 1];
    const current = last && index(monthKey(now)) - index(last) <= 1 ? run : 0;
    return { current, best };
}

// Середні витрати за останні три повні місяці, у яких узагалі були витрати.
function averageExpense(expenses, now) {
    const totals = new Map();
    expenses.forEach(e => totals.set(e.month, (totals.get(e.month) || 0) + e.amount));
    const full = [...totals.keys()].filter(key => key < monthKey(now)).sort().slice(-3);
    return full.length ? full.reduce((sum, key) => sum + totals.get(key), 0) / full.length : 0;
}

function computeGame({ transactions, budgets = {}, capital, now = new Date(), parseDate }) {
    const all = transactions.map(tx => {
        const date = parseDate(tx.date);
        return { ...tx, amount: Number(tx.amount) || 0, day: dayKey(date), month: monthKey(date) };
    }).filter(tx => !GAME_SKIP.includes(tx.category));
    const expenses = all.filter(tx => tx.type === 'Expense');
    const ops = capital?.ops || [];
    const stored = new Map((capital?.awards || []).map(a => [a.id, a]));

    const startText = capital?.settings?.gameStart || `${monthKey(now)}-01`;
    const start = new Date(Number(startText.slice(0, 4)), Number(startText.slice(5, 7)) - 1, 1);

    // Виписка PKO приходить із запізненням: дні після останньої операції PKO ще невідомі.
    const yesterday = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
    const lastPko = all.filter(tx => tx.accountFrom === 'PKO' || tx.accountTo === 'PKO')
        .reduce((max, tx) => tx.day > max ? tx.day : max, '');
    const horizon = lastPko && lastPko < yesterday ? lastPko : yesterday;

    const spoiled = new Set(expenses.filter(tx => isFun(tx.category) || GAME_PENDING.includes(tx.category)).map(tx => tx.day));
    const calmDays = [];
    let run = 0;
    let bestRun = 0;
    for (let d = new Date(start); dayKey(d) <= horizon; d.setDate(d.getDate() + 1)) {
        const key = dayKey(d);
        if (spoiled.has(key)) run = 0;
        else { calmDays.push(key); run++; }
        bestRun = Math.max(bestRun, run);
    }

    const budgetNames = Object.keys(budgets);
    const months = [];
    for (let d = new Date(start); monthKey(d) <= monthKey(now); d.setMonth(d.getMonth() + 1)) {
        const key = monthKey(d);
        const inMonth = all.filter(tx => tx.month === key);
        const spent = inMonth.filter(tx => tx.type === 'Expense');
        const total = spent.reduce((sum, tx) => sum + tx.amount, 0);
        const income = inMonth.filter(tx => tx.type === 'Income' && tx.category !== 'Переказ').reduce((sum, tx) => sum + tx.amount, 0);
        const kept = budgetNames.filter(parent =>
            spent.filter(tx => tx.category.split(': ')[0] === parent).reduce((sum, tx) => sum + tx.amount, 0) <= budgets[parent]).length;
        const pending = inMonth.filter(tx => GAME_PENDING.includes(tx.category) || (tx.type !== 'Transfer' && !tx.amount)).length;
        const lastDay = dayKey(new Date(d.getFullYear(), d.getMonth() + 1, 0));
        months.push({
            key, spent: total, income, kept, pending, count: inMonth.length,
            calm: calmDays.filter(day => day.startsWith(key)).length,
            invested: ops.some(o => isContribution(o) && o.date.startsWith(key)),
            // Місяць підбиваємо, коли він минув, дані дійшли до його кінця і все розібрано.
            closed: key < monthKey(now) && horizon >= lastDay && !pending && inMonth.length > 0
        });
    }

    const events = [];
    let liveXp = 0;
    months.forEach(m => {
        const name = monthName(m.key);
        if (m.invested) events.push({ id: `inv-${m.key}`, title: `Внесок в інвестиції · ${name}`, xp: 150 });
        if (!m.closed) {
            if (!stored.has(`calm-${m.key}`)) liveXp += m.calm * 10;
            return;
        }
        events.push({ id: `done-${m.key}`, title: `Місяць розібраний · ${name}`, xp: 50 });
        if (m.calm) events.push({ id: `calm-${m.key}`, title: `Спокійні дні: ${m.calm} · ${name}`, xp: m.calm * 10 });
        if (m.income > m.spent) events.push({ id: `plus-${m.key}`, title: `Місяць у плюсі · ${name}`, xp: 100 });
        if (m.income > 0 && (m.income - m.spent) / m.income >= 0.2) events.push({ id: `save20-${m.key}`, title: `Відкладено 20% доходу · ${name}`, xp: 100 });
        if (m.kept) {
            const every = m.kept === budgetNames.length;
            events.push({ id: `budget-${m.key}`, title: `${every ? 'Усі бюджети' : `Бюджетів: ${m.kept}`} · ${name}`, xp: 40 * m.kept + (every ? 100 : 0), every });
        }
    });

    const streak = investStreaks(ops, now);
    const average = averageExpense(expenses, now);
    const totals = capital?.totals;
    const known = Boolean(totals) && !totals.missing.length;
    const cushionMonths = known && average ? totals.cushionPLN / average : 0;
    const net = known ? totals.netUSD || 0 : 0;

    const badge = (id, icon, title, done, hint) => ({ id: `b-${id}`, icon, title, hint, done: done || stored.has(`b-${id}`) });
    const badges = [
        badge('first-invest', '🌱', 'Перший внесок', streak.best >= 1, 'Запиши перше поповнення в інвестиціях'),
        badge('invest-3', '🔥', '3 місяці внесків поспіль', streak.best >= 3, 'Будь-яка сума щомісяця'),
        badge('invest-6', '⚡', 'Пів року внесків', streak.best >= 6, '6 місяців поспіль'),
        badge('invest-12', '👑', 'Рік внесків', streak.best >= 12, '12 місяців поспіль'),
        badge('cushion-1', '🛟', 'Подушка на місяць', cushionMonths >= 1, 'Подушка покриває місяць витрат'),
        badge('cushion-3', '🛡️', 'Подушка на 3 місяці', cushionMonths >= 3, '3 середні місяці витрат'),
        badge('cushion-6', '🏰', 'Подушка на пів року', cushionMonths >= 6, '6 середніх місяців витрат'),
        ...[[1000, '🥉'], [5000, '🥈'], [10000, '🥇'], [25000, '💎'], [50000, '🐲'], [100000, '🚀'], [200000, '🏆']]
            .map(([usd, icon]) => badge(`net-${usd}`, icon, `Капітал $${usd.toLocaleString('en-US')}`, net >= usd, 'Крипта й акції разом, у доларах')),
        badge('calm-7', '🧘', 'Тиждень спокою', bestRun >= 7, '7 днів поспіль без ресторанів, таксі, розваг і речей'),
        badge('calm-30', '🗿', 'Місяць спокою', bestRun >= 30, '30 спокійних днів поспіль'),
        badge('plus', '➕', 'Перший місяць у плюсі', events.some(e => e.id.startsWith('plus-')), 'Доходи більші за витрати'),
        badge('budgets', '🎯', 'Усі бюджети за місяць', events.some(e => e.every), 'Встанови бюджети й утримайся в них')
    ];
    badges.filter(b => b.done).forEach(b => events.push({ id: b.id, title: `${b.icon} ${b.title}`, xp: 50 }));

    const earned = events.filter(e => !stored.has(e.id)).map(({ id, title, xp }) => ({ id, title, xp }));
    const xp = [...stored.values()].reduce((sum, a) => sum + a.xp, 0) + earned.reduce((sum, e) => sum + e.xp, 0) + liveXp;

    const current = months[months.length - 1] || { calm: 0, kept: 0, pending: 0, income: 0, spent: 0, invested: false };
    const balance = current.income - current.spent;
    const quests = [
        { icon: '🧘', title: `${CALM_TARGET} спокійних днів`, value: Math.min(current.calm, CALM_TARGET), target: CALM_TARGET, text: `${current.calm} з ${CALM_TARGET}` },
        { icon: '🌱', title: 'Внесок в інвестиції', value: current.invested ? 1 : 0, target: 1, text: current.invested ? 'є' : 'будь-яка сума' },
        budgetNames.length
            ? { icon: '🎯', title: 'Втриматися в бюджетах', value: current.kept, target: budgetNames.length, text: `зараз ${current.kept} з ${budgetNames.length}`, monthly: true }
            : { icon: '🎯', title: 'Встановити бюджет', value: 0, target: 1, text: 'Стат → категорія' },
        { icon: '📥', title: 'Inbox розібраний', value: current.pending ? 0 : 1, target: 1, text: current.pending ? `лишилось ${current.pending}` : 'чисто' },
        { icon: '➕', title: 'Місяць у плюсі', value: balance > 0 ? 1 : 0, target: 1, text: current.income ? `${balance >= 0 ? '+' : '−'}${Math.abs(balance).toFixed(0)} PLN` : 'ще без доходу', monthly: true }
    ];

    return {
        xp, pet: petLevel(xp), earned, badges, quests, horizon, waitingForPko: horizon < yesterday,
        calmStreak: run, investStreak: streak.current, averageExpense: average, cushionMonths
    };
}

if (typeof module !== 'undefined') module.exports = { computeGame, petLevel, capitalLevel, monthsToTarget, requiredMonthly, investStreaks };
