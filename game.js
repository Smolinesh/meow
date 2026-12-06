'use strict';

// ===================== Гейміфікація: лише підрахунки =====================
// Нагороджуємо відкладання, внески, дохід і порядок у даних.
// Не нагороджуємо за прибуток від курсу чи кількість угод. Записане не забирається.

const PET_LEVELS = ['Кошеня', 'Домашній кіт', 'Спритний кіт', 'Мисливець', 'Кіт-скарбник', 'Пан Кіт', 'Кіт-магнат', 'Легенда'];
const GAME_SKIP = ['Корекція', 'Корекція балансу'];
const GAME_PENDING = ['Нерозподілене', '⚠️ Очікує конвертації'];
const GAME_MONTHS = ['січень', 'лютий', 'березень', 'квітень', 'травень', 'червень', 'липень', 'серпень', 'вересень', 'жовтень', 'листопад', 'грудень'];
const SIDE_INCOME = 'Підробіток';
const ROAD_STEP = 2500;
const ROAD_GOAL = 50000;

const xpFloor = level => 150 * level * (level - 1);

function petLevel(xp) {
    let level = 1;
    while (xpFloor(level + 1) <= xp) level++;
    const title = PET_LEVELS[Math.min(level, PET_LEVELS.length) - 1];
    const floor = xpFloor(level);
    const next = xpFloor(level + 1);
    return { level, title, xp, next, progress: (xp - floor) / (next - floor) };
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
// Один форматувач на всі підписи: створювати його щоразу дорого, а підписів сотні.
const gameFormat = new Intl.NumberFormat('uk-UA');
const gameNum = value => gameFormat.format(Math.round(value));
const gameZl = value => `${gameNum(value)} zł`;
const gameUsd = value => `$${gameNum(value)}`;
const gameSum = (list, pick) => list.reduce((total, item) => total + pick(item), 0);
// Понеділок тижня, у якому цей день.
const gameWeekStart = date => new Date(date.getFullYear(), date.getMonth(), date.getDate() - (date.getDay() + 6) % 7);
const gameAddDays = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
const gameDayNumber = day => Math.round(Date.UTC(day.slice(0, 4), day.slice(5, 7) - 1, day.slice(8, 10)) / 864e5);

// Досягнення зі сходинками: кожна сходинка зараховується один раз.
// value показує прогрес, proven (якщо відрізняється) вирішує, чи зараховувати.
function tiered(stored, { value, proven = value, tiers, format = gameNum, ...info }) {
    const steps = tiers.map(t => ({ ...t, done: stored.has(t.id) || (proven !== null && proven >= t.goal) }));
    const next = steps.find(t => !t.done);
    const shown = value === null ? 0 : value;
    let text = 'усі сходинки пройдено';
    if (next) text = value === null ? 'ще немає даних' : `${format(shown)} з ${format(next.goal)}`;
    if (next && value !== null && shown >= next.goal) text += ' · зарахується з кінцем місяця';
    let short = 'пройдено';
    if (next && value === null) short = 'немає даних';
    else if (next) short = shown >= next.goal ? 'з кінцем місяця' : `ще ${format(Math.round((next.goal - shown) * 100) / 100)}`;
    return {
        ...info, short, kind: 'tiers', steps: steps.map(t => ({ ...t, label: t.label || format(t.goal) })),
        done: steps.filter(t => t.done).length, total: steps.length, next,
        progress: next ? Math.max(0, Math.min(1, shown / next.goal)) : 1, text
    };
}

// Повторюване досягнення: count показує, скільки разів уже виконано.
function repeated(stored, { times, progress, text, ...info }) {
    // Записані раніше повтори лишаються, навіть якщо дані відтоді змінились.
    const known = new Set(times.map(t => t.id));
    const past = [...stored.values()].filter(a => a.id.startsWith(`q-${info.key}-`) && !known.has(a.id) && info.key !== 'hamster')
        .map(a => ({ id: a.id, title: a.title, xp: a.xp, when: a.title.split(' · ').pop() }));
    const all = [...past, ...times];
    return { ...info, kind: 'repeat', times: all, count: all.length, progress: Math.max(0, Math.min(1, progress)), text };
}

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
        return { ...tx, amount: Number(tx.amount) || 0, day: dayKey(date), month: monthKey(date), parent: String(tx.category).split(': ')[0] };
    }).filter(tx => !GAME_SKIP.includes(tx.category));
    const expenses = all.filter(tx => tx.type === 'Expense');
    const incomes = all.filter(tx => tx.type === 'Income' && tx.category !== 'Переказ');
    // Операції один раз розкладаємо за місяцями: далі кожен місяць бере свій шматок, а не перебирає все.
    const groupBy = (list, field) => {
        const groups = new Map();
        list.forEach(item => {
            if (!groups.has(item[field])) groups.set(item[field], []);
            groups.get(item[field]).push(item);
        });
        return groups;
    };
    const allBy = groupBy(all, 'month');
    const expensesBy = groupBy(expenses, 'month');
    const incomesBy = groupBy(incomes, 'month');
    const ops = capital?.ops || [];
    const stored = new Map((capital?.awards || []).map(a => [a.id, a]));
    const totals = capital?.totals;
    const known = Boolean(totals) && !totals.missing.length;
    const usdRate = capital?.fx?.rates?.USD || 0;

    const startText = capital?.settings?.gameStart || `${monthKey(now)}-01`;
    const start = new Date(Number(startText.slice(0, 4)), Number(startText.slice(5, 7)) - 1, 1);
    const today = dayKey(now);
    const current = monthKey(now);

    // Виписка PKO приходить із запізненням: дні після останньої операції PKO ще невідомі.
    const yesterday = dayKey(gameAddDays(now, -1));
    const lastPko = all.filter(tx => tx.accountFrom === 'PKO' || tx.accountTo === 'PKO')
        .reduce((max, tx) => tx.day > max ? tx.day : max, '');
    const horizon = lastPko && lastPko < yesterday ? lastPko : yesterday;
    const isPending = tx => GAME_PENDING.includes(tx.category) || (tx.type !== 'Transfer' && !tx.amount);

    // Внески в доларах: на біржу чи брокеру вже в доларах, у подушку з банку переводимо за курсом.
    const sectionOf = new Map((capital?.assets || []).map(a => [a.id, a.section]));
    const contributions = ops.filter(isContribution).map(o => ({
        day: o.date, month: o.date.slice(0, 7), section: sectionOf.get(o.assetId) || '',
        usd: o.amountUSD || (usdRate ? (o.amountPLN || 0) / usdRate : 0)
    }));

    // Суми місяця рахуються один раз: їх питають десятки досягнень і порівнянь із попередніми місяцями.
    const sums = new Map();
    const monthSums = key => {
        if (sums.has(key)) return sums.get(key);
        const income = incomesBy.get(key) || [];
        const spending = expensesBy.get(key) || [];
        const sumOf = (list, test) => {
            const cache = new Map();
            return name => {
                if (!cache.has(name)) cache.set(name, gameSum(list.filter(tx => test(tx) === name), tx => tx.amount));
                return cache.get(name);
            };
        };
        const result = {
            parent: sumOf(spending, tx => tx.parent), category: sumOf(spending, tx => tx.category), from: sumOf(income, tx => tx.category),
            spent: gameSum(spending, tx => tx.amount),
            income: gameSum(income, tx => tx.amount),
            sources: new Set(income.filter(tx => tx.amount && tx.category !== 'Повернення').map(tx => tx.category)).size
        };
        sums.set(key, result);
        return result;
    };
    const history = [...new Set(all.map(tx => tx.month))].filter(key => key <= current).sort();

    const budgetNames = Object.keys(budgets);
    const contributionsBy = groupBy(contributions, 'month');
    const buildMonth = d => {
        const key = monthKey(d);
        const inMonth = allBy.get(key) || [];
        const spentBy = monthSums(key).parent;
        const kept = budgetNames.filter(parent => spentBy(parent) <= budgets[parent]);
        const pending = inMonth.filter(isPending).length;
        const lastDay = dayKey(new Date(d.getFullYear(), d.getMonth() + 1, 0));
        const own = contributionsBy.get(key) || [];
        return {
            key, ...monthSums(key), pending, count: inMonth.length, kept: kept.length,
            tight: kept.some(parent => spentBy(parent) > 0 && budgets[parent] - spentBy(parent) <= 20),
            invested: own.length > 0, investedUSD: gameSum(own, c => c.usd),
            previous: monthSums(monthKey(new Date(d.getFullYear(), d.getMonth() - 1, 1))),
            // Місяць підбиваємо, коли він минув, дані дійшли до його кінця і все розібрано.
            closed: key < current && horizon >= lastDay && !pending && inMonth.length > 0
        };
    };
    const months = [];
    for (let d = new Date(start); monthKey(d) <= current; d.setMonth(d.getMonth() + 1)) months.push(buildMonth(d));
    // Початок гри може бути «з майбутнього» (на мить розходяться Київ і Польща) чи записаний криво: тоді береться порожній поточний місяць.
    const month = months[months.length - 1] || buildMonth(new Date(now.getFullYear(), now.getMonth(), 1));
    const closed = months.filter(m => m.closed);

    // Записи XP: усе здобуте зберігається в аркуші Achievements, звідти історія нагород.
    const events = [];
    const add = (id, title, xp, extra = {}) => events.push({ id, title, xp, ...extra });
    months.forEach(m => {
        const name = monthName(m.key);
        if (m.invested) add(`inv-${m.key}`, `Внесок в інвестиції · ${name}`, 150);
        if (!m.closed) return;
        add(`done-${m.key}`, `Місяць розібраний · ${name}`, 50);
        if (m.income > m.spent) add(`plus-${m.key}`, `Місяць у плюсі · ${name}`, 100);
        if (m.income > 0 && (m.income - m.spent) / m.income >= 0.2) add(`save20-${m.key}`, `Відкладено 20% доходу · ${name}`, 100);
        if (m.kept) {
            const every = m.kept === budgetNames.length;
            add(`budget-${m.key}`, `${every ? 'Усі бюджети' : `Бюджетів: ${m.kept}`} · ${name}`, 40 * m.kept + (every ? 100 : 0), { every });
        }
    });
    // Місяці, за які нагороду вже записано, лишаються зарахованими, навіть якщо дані змінились.
    const monthsWith = prefix => new Set([...events.map(e => e.id), ...stored.keys()].filter(id => id.startsWith(prefix)).map(id => id.slice(prefix.length)));
    const occurrence = (id, title, key, xp) => ({ id: `q-${id}-${key}`, title: `${title} · ${monthName(key)}`, xp, when: monthName(key) });

    // Серії.
    const streak = investStreaks(ops, now);
    const plusMonths = monthsWith('plus-');
    const index = key => Number(key.slice(0, 4)) * 12 + Number(key.slice(5, 7));
    let plusRun = 0;
    let plusBest = 0;
    let previousPlus = 0;
    [...plusMonths].sort().forEach(key => {
        plusRun = index(key) - previousPlus === 1 ? plusRun + 1 : 1;
        previousPlus = index(key);
        plusBest = Math.max(plusBest, plusRun);
    });
    const plusNow = previousPlus && index(current) - previousPlus <= 1 ? plusRun : 0;

    const average = averageExpense(expenses, now);
    const cushionPLN = known ? totals.cushionPLN : null;
    const cushionMonths = known && average ? totals.cushionPLN / average : 0;
    const cushionGoal = capital?.cushion?.goalPLN || capital?.settings?.cushionGoal || 0;
    const net = known && totals.netUSD !== null ? totals.netUSD || 0 : null;

    const savedClosed = gameSum(closed, m => m.income - m.spent);
    const savedLive = savedClosed + gameSum(months.filter(m => !m.closed), m => m.income - m.spent);
    const rate = month.income > 0 ? (month.income - month.spent) / month.income : 0;

    // ---------- Відкладання та витрати ----------
    const saving = [];
    const spending = [];
    const balanceNow = () => month.income - month.spent;
    if (cushionGoal) {
        saving.push(tiered(stored, {
            key: 'mattress', icon: 'sofa', color: '#138a7a', title: 'Матрац товщає',
            story: 'Спати ще твердо, але вже є на чому.', how: `Назбирай подушку. Кожні 10% цілі (${gameZl(cushionGoal)}) — нова сходинка.`,
            value: cushionPLN, format: gameZl, accessory: 'nightcap', accessoryAt: 'q-mattress-100',
            tiers: [10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map(p => ({ id: `q-mattress-${p}`, goal: cushionGoal * p / 100, xp: p === 100 ? 300 : 40, label: `${p}%` }))
        }));
    }
    saving.push(tiered(stored, {
        key: 'ring', icon: 'ring', color: '#d0443a', title: 'Рятувальний круг',
        story: 'Якщо зарплата зникне в тумані, ти якийсь час навіть не помітиш.', how: 'Скільки місяців твоїх середніх витрат покриває подушка.',
        value: known && average ? cushionMonths : null, format: v => `${(Math.floor(v * 10) / 10).toLocaleString('uk-UA')} міс.`,
        tiers: [{ id: 'b-cushion-1', goal: 1, xp: 100 }, { id: 'b-cushion-3', goal: 3, xp: 200 }, { id: 'b-cushion-6', goal: 6, xp: 400 }]
    }));
    saving.push(tiered(stored, {
        key: 'pig', icon: 'pig', color: '#cf4283', title: 'Свинка поправилась',
        story: 'Рохкає задоволено. Просить не розбивати.', how: 'Доходи мінус витрати, сумарно з початку гри. Сходинка зараховується, коли місяць підбито.',
        value: months.length ? Math.max(0, savedLive) : null, proven: savedClosed, format: gameZl,
        tiers: [[1000, 100], [5000, 200], [10000, 300], [25000, 500], [50000, 800]].map(([goal, xp]) => ({ id: `q-pig-${goal}`, goal, xp }))
    }));
    const hamster = [...monthsWith('save20-')].sort().map(key => {
        const m = months.find(x => x.key === key);
        const share = m && m.income ? (m.income - m.spent) / m.income : 0.2;
        const medal = share >= 0.5 ? 'золото' : share >= 0.35 ? 'срібло' : 'мідь';
        return { id: `save20-${key}`, key, medal, when: `${monthName(key)} · ${medal}`, bonus: share >= 0.5 ? 100 : share >= 0.35 ? 50 : 0 };
    });
    hamster.filter(h => h.bonus).forEach(h => add(`q-hamster-${h.key}`, `Хомʼяк: ${h.medal} · ${monthName(h.key)}`, h.bonus));
    saving.push(repeated(stored, {
        key: 'hamster', icon: 'jar', color: '#cf6a14', title: 'Хомʼяк',
        story: 'Щоки повні. У колесі не бігав, просто не витратив.', how: 'Відклади за місяць 20% доходу (мідь), 35% (срібло) або 50% (золото).',
        reward: '+100 / 150 / 200 XP за місяць', times: hamster.map(h => ({ id: h.id, when: h.when })),
        progress: rate / 0.2, text: month.income ? `зараз ${Math.round(rate * 100)}% з 20%` : 'чекає на дохід', short: month.income ? `${Math.round(rate * 100)}% з 20%` : 'чекає на дохід'
    }));
    saving.push(tiered(stored, {
        key: 'plus', icon: 'trend', color: '#23854c', title: 'Плюсовий характер',
        story: 'Мінус дзвонив. Ти не взяв.', how: 'Місяці поспіль, коли доходи більші за витрати.',
        value: plusNow, proven: plusBest, format: v => `${gameNum(v)} міс.`, accessory: 'scarf', accessoryAt: 'q-plus-3',
        tiers: [['b-plus', 1, 100], ['q-plus-2', 2, 100], ['q-plus-3', 3, 200], ['q-plus-6', 6, 400], ['q-plus-12', 12, 800]].map(([id, goal, xp]) => ({ id, goal, xp }))
    }));
    saving.push(tiered(stored, {
        key: 'jar', icon: 'jar', color: '#6c8f2f', title: 'Трилітрова банка',
        story: 'Огірки почекають, тут дещо цінніше.', how: 'Гроші на рахунку «Скарбничка».',
        value: capital?.ledger ? Math.max(0, capital.ledger['Скарбничка'] || 0) : null, format: gameZl,
        tiers: [[500, 50], [2000, 100], [5000, 200], [10000, 400]].map(([goal, xp]) => ({ id: `q-jar-${goal}`, goal, xp }))
    }));

    const cheaper = closed.filter(m => m.previous.spent > 0 && m.spent <= m.previous.spent * 0.9).map(m => occurrence('cheaper', 'Дешевший за себе', m.key, 80));
    const limit = month.previous.spent * 0.9;
    spending.push(repeated(stored, {
        key: 'cheaper', once: true, short: !limit ? 'ще нема з чим' : month.spent > limit ? 'ліміт вийшов' : `запас ${gameZl(limit - month.spent)}`, icon: 'down', color: '#1f86b8', title: 'Дешевший за себе',
        story: 'Переможений головний суперник: ти місяць тому.', how: 'Витрать за місяць щонайменше на 10% менше, ніж за попередній.',
        reward: '+80 XP щоразу', times: cheaper, over: limit > 0 && month.spent > limit,
        progress: limit ? month.spent / limit : 0, text: limit ? `витрачено ${gameNum(month.spent)} з ${gameZl(limit)}` : 'потрібен попередній місяць'
    }));
    const everyBudget = new Set(events.filter(e => e.every).map(e => e.id)).size;
    spending.push(tiered(stored, {
        key: 'ninja', icon: 'target', color: '#8855cc', title: 'Бюджетний ніндзя',
        story: 'Прийшов, не перевитратив, зник.', how: 'Місяці, коли ти вклався в усі свої бюджети.',
        value: everyBudget, format: v => `${gameNum(v)} міс.`,
        tiers: [['b-budgets', 1, 150], ['q-ninja-3', 3, 250], ['q-ninja-6', 6, 400], ['q-ninja-12', 12, 800]].map(([id, goal, xp]) => ({ id, goal, xp }))
    }));
    spending.push(repeated(stored, {
        key: 'close', once: true, short: budgetNames.length ? 'в кінці місяця' : 'потрібен бюджет', icon: 'bolt', color: '#a3760a', title: 'Впритул',
        story: 'Кажи всім, що так і планував.', how: 'Закрий місяць, вклавшись у якийсь бюджет із залишком до 20 zł.',
        reward: '+80 XP і окуляри', accessory: 'glasses', times: closed.filter(m => m.tight).map(m => occurrence('close', 'Впритул', m.key, 80)),
        progress: 0, text: budgetNames.length ? 'перевіриться в кінці місяця' : 'спершу встанови бюджет'
    }));
    // ---------- Інвестиції ----------
    const investing = [];
    investing.push(tiered(stored, {
        key: 'first', once: true, icon: 'brick', color: '#8a6850', title: 'Перший камінь',
        story: 'Фундамент закладено. До піраміди ще трохи.', how: 'Запиши перше поповнення в інвестиціях або подушці.',
        value: Math.min(1, streak.best), tiers: [{ id: 'b-first-invest', goal: 1, xp: 50, label: 'перший внесок' }]
    }));
    investing.push(tiered(stored, {
        key: 'rent', icon: 'calendar', color: '#4a63cf', title: 'Як за оренду',
        story: 'Собі платиш так само чесно, як за кімнату.', how: 'Місяці поспіль із внеском. Сума будь-яка.',
        value: streak.current, proven: streak.best, format: v => `${gameNum(v)} міс.`, accessory: 'crown', accessoryAt: 'b-invest-12',
        tiers: [['b-invest-3', 3, 150], ['b-invest-6', 6, 300], ['b-invest-12', 12, 600]].map(([id, goal, xp]) => ({ id, goal, xp }))
    }));
    const green = months.filter(m => m.investedUSD >= 99.5).map(m => {
        const medal = m.investedUSD >= 499.5 ? 'золото' : m.investedUSD >= 249.5 ? 'срібло' : 'мідь';
        return { ...occurrence('green', `Зелена сотка: ${medal}`, m.key, medal === 'золото' ? 150 : medal === 'срібло' ? 100 : 50), when: `${monthName(m.key)} · ${medal}` };
    });
    investing.push(repeated(stored, {
        key: 'green', icon: 'cash', color: '#23854c', title: 'Зелена сотка',
        story: 'Франклін схвально киває.', how: 'Внески за місяць від $100 (мідь), $250 (срібло) або $500 (золото).',
        reward: '+50 / 100 / 150 XP за місяць', times: green,
        progress: month.investedUSD / 100, short: `${gameUsd(month.investedUSD)} з $100`, text: `цього місяця ${gameUsd(month.investedUSD)} з $100`
    }));
    const salaryDays = incomes.filter(tx => tx.category === 'Зарплата' && tx.amount).map(tx => gameDayNumber(tx.day));
    const quick = months.filter(m => contributions.some(c => c.month === m.key && salaryDays.some(day => gameDayNumber(c.day) - day >= 0 && gameDayNumber(c.day) - day <= 2)));
    const lastSalary = salaryDays.filter(day => day <= gameDayNumber(today)).sort((a, b) => b - a)[0];
    const left = lastSalary === undefined ? -1 : lastSalary + 2 - gameDayNumber(today);
    investing.push(repeated(stored, {
        key: 'salary', once: true, short: quick.some(m => m.key === current) ? 'виконано' : left >= 0 ? (left ? `ще ${left} дн.` : 'сьогодні') : 'після зарплати', icon: 'hourglass', color: '#d0443a', title: 'Не встиг отямитись',
        story: 'Гроші думали, що погуляють.', how: 'Зроби внесок у день зарплати або протягом двох наступних днів.',
        reward: '+100 XP і метелик', accessory: 'bowtie', times: quick.map(m => occurrence('salary', 'Не встиг отямитись', m.key, 100)),
        progress: 0, text: quick.some(m => m.key === current) ? 'цього місяця виконано' : left >= 0 ? (left ? `встигнути за ${left} дн.` : 'сьогодні останній день') : 'чекає на зарплату'
    }));
    investing.push(tiered(stored, {
        key: 'bricks', icon: 'bricks', color: '#bd4d38', title: 'Цеглина до цеглини',
        story: 'Стіна росте. Сусіди питають, що будуєш.', how: 'Сума всіх твоїх внесків за весь час.',
        value: capital ? gameSum(contributions, c => c.usd) : null, format: gameUsd,
        tiers: [[500, 100], [2000, 200], [5000, 300], [10000, 500], [25000, 800]].map(([goal, xp]) => ({ id: `q-bricks-${goal}`, goal, xp }))
    }));
    investing.push(tiered(stored, {
        key: 'baskets', icon: 'basket', color: '#cf6a14', title: 'Три кошики',
        story: 'Яйця розкладені. Курка пишається.', how: 'Одночасно мати гроші в крипті, в акціях і в подушці.',
        value: known ? [capital.sections?.crypto?.valueUSD, capital.sections?.stocks?.valueUSD, totals.cushionPLN].filter(v => v > 0).length : null,
        tiers: [{ id: 'q-baskets-3', goal: 3, xp: 100, label: 'усі три' }]
    }));

    // ---------- Дохід ----------
    const earning = [];
    const sideMonths = months.filter(m => incomes.some(tx => tx.month === m.key && tx.category === SIDE_INCOME && tx.amount));
    const sideNow = gameSum(incomes.filter(tx => tx.month === current && tx.category === SIDE_INCOME), tx => tx.amount);
    earning.push(repeated(stored, {
        key: 'side', once: true, short: sideNow ? gameZl(sideNow) : 'чекає', icon: 'briefcase', color: '#138a7a', title: 'Друга труба',
        story: 'Зарплата вперше відчула конкуренцію.', how: 'Отримай за місяць дохід із категорією «Підробіток».',
        reward: '+100 XP за місяць', times: sideMonths.map(m => occurrence('side', 'Друга труба', m.key, 100)),
        progress: sideNow ? 1 : 0, text: sideNow ? `цього місяця ${gameZl(sideNow)}` : 'цього місяця ще нічого'
    }));
    const earlier = key => history.filter(k => k < key).map(k => monthSums(k).income);
    const records = closed.filter(m => earlier(m.key).length >= 3 && m.income > Math.max(...earlier(m.key)));
    const before = earlier(current);
    const best = before.length ? Math.max(...before) : 0;
    earning.push(repeated(stored, {
        key: 'record', short: before.length >= 3 && best ? `${Math.round(month.income / best * 100)}% рекорду` : `${before.length} з 3 міс.`, icon: 'trophy', color: '#a3760a', title: 'Особистий рекорд',
        story: 'Минулий ти просить поділитися секретом.', how: 'Заробити за місяць більше, ніж у будь-який попередній. Потрібно щонайменше три місяці для порівняння.',
        reward: '+150 XP і ланцюг', accessory: 'chain', times: records.map(m => occurrence('record', 'Особистий рекорд', m.key, 150)),
        progress: before.length >= 3 && best ? month.income / best : before.length / 3,
        text: before.length >= 3 && best ? `${gameNum(month.income)} з ${gameZl(best)}` : `місяців для порівняння: ${before.length} з 3`
    }));
    const topIncome = Math.max(0, ...months.map(m => m.income));
    earning.push(tiered(stored, {
        key: 'ceiling', icon: 'up', color: '#4a63cf', title: 'Стелю підняли',
        story: 'Тепер можна стрибати вище.', how: 'Найбільший дохід за один місяць з початку гри.',
        value: months.length ? topIncome : null, format: gameZl,
        tiers: [[5000, 100], [7500, 150], [10000, 250], [15000, 400], [20000, 600]].map(([goal, xp]) => ({ id: `q-ceiling-${goal}`, goal, xp }))
    }));
    const interest = gameSum(incomes.filter(tx => tx.category === 'Відсотки'), tx => tx.amount);
    earning.push(tiered(stored, {
        key: 'interest', icon: 'coin', color: '#a3760a', title: 'Гроші ходять на роботу',
        story: 'Ти спав. Вони ні.', how: 'Відсотки, отримані за весь час (дохід із категорією «Відсотки»).',
        value: interest, format: gameZl,
        tiers: [[50, 50], [200, 100], [1000, 300], [5000, 600]].map(([goal, xp]) => ({ id: `q-interest-${goal}`, goal, xp }))
    }));
    earning.push(tiered(stored, {
        key: 'taps', icon: 'swap', color: '#1f86b8', title: 'Кілька кранів',
        story: 'Уже не один кран, а ціла водопровідна система.', how: 'Різні категорії доходу в одному місяці. Перекази й повернення не рахуються.',
        value: month.sources || 0, proven: Math.max(0, ...months.map(m => m.sources)),
        tiers: [{ id: 'q-taps-2', goal: 2, xp: 80 }, { id: 'q-taps-3', goal: 3, xp: 150 }]
    }));
    const returned = months.filter(m => incomes.some(tx => tx.month === m.key && tx.category === 'Повернення' && tx.amount));
    earning.push(repeated(stored, {
        key: 'boomerang', once: true, short: returned.some(m => m.key === current) ? 'прилетіло' : 'чекає', icon: 'back', color: '#8855cc', title: 'Бумеранг',
        story: 'Гроші, які знають дорогу додому.', how: 'Отримай повернення грошей (категорія «Повернення»).',
        reward: '+20 XP за місяць', times: returned.map(m => occurrence('boomerang', 'Бумеранг', m.key, 20)),
        progress: returned.some(m => m.key === current) ? 1 : 0, text: returned.some(m => m.key === current) ? 'цього місяця прилетіло' : 'чекає'
    }));

    // ---------- Особливі ----------
    const special = [];
    const decembers = closed.filter(m => m.key.endsWith('-12') && m.income > m.spent);
    special.push(repeated(stored, {
        key: 'december', once: true, short: now.getMonth() === 11 ? (month.income > month.spent ? 'поки в плюсі' : 'поки в мінусі') : 'у грудні', icon: 'tree', color: '#23854c', title: 'Грудень пережитий',
        story: 'Ялинка стоїть, гаманець теж.', how: 'Заверши грудень у плюсі. Раз на рік.',
        reward: '+200 XP', times: decembers.map(m => occurrence('december', 'Грудень пережитий', m.key, 200)),
        progress: now.getMonth() === 11 ? now.getDate() / 31 : 0,
        text: now.getMonth() === 11 ? `${month.income > month.spent ? 'поки в плюсі' : 'поки в мінусі'} · ${now.getDate()} з 31 дня` : 'чекає на грудень'
    }));
    special.push(tiered(stored, {
        key: 'archive', icon: 'box', color: '#6d727c', title: 'Архіваріус',
        story: 'Кожна копійка на своїй поличці.', how: 'Підбиті місяці: минув, виписка дійшла до кінця, в Inbox порожньо.',
        value: monthsWith('done-').size, format: v => `${gameNum(v)} міс.`,
        tiers: [[1, 50], [3, 100], [6, 200], [12, 400]].map(([goal, xp]) => ({ id: `q-archive-${goal}`, goal, xp }))
    }));
    special.push(tiered(stored, {
        key: 'chronicle', icon: 'paper', color: '#8a6850', title: 'Літописець',
        story: 'Нащадки дізнаються, скільки коштував хліб.', how: 'Місяці, за які в тебе є записи.',
        value: history.length, format: v => `${gameNum(v)} міс.`,
        tiers: [[3, 50], [6, 100], [12, 250], [24, 500]].map(([goal, xp]) => ({ id: `q-chronicle-${goal}`, goal, xp }))
    }));


    // ---------- Ще досягнення ----------
    // Раз за кожен місяць, що підходить під умову.
    const monthly_ = (list, test, { xp, ...info }) => repeated(stored, {
        reward: `+${xp} XP за місяць`, once: true, progress: 0, ...info,
        times: list.filter(test).map(m => occurrence(info.key, info.title, m.key, xp))
    });
    const steps = (key, list) => list.map(([goal, xp, label]) => ({ id: `q-${key}-${goal}`, goal, xp, label }));
    const ladder = ({ tiers, ...info }) => tiered(stored, { ...info, tiers: steps(info.key, tiers) });
    const percentOf = (part, whole) => `${Math.round(part / whole * 100)}%`;
    const bestOf = list => Math.max(0, ...list);
    // Скільки останніх підбитих місяців поспіль кожен був кращим за попередній.
    const runs = better => {
        let run = 0;
        let best = 0;
        closed.forEach(m => {
            run = better(m) ? run + 1 : 0;
            best = Math.max(best, run);
        });
        return { run, best };
    };
    const cushionQty = slot => known ? gameSum((capital.cushion?.items || []).filter(i => i.slot === slot), i => i.qty || 0) : null;

    // Відкладання
    const savedBest = bestOf(closed.map(m => m.income - m.spent));
    saving.push(ladder({
        key: 'big', icon: 'bolt', color: '#2f9e6e', title: 'Жирний місяць', story: 'Один місяць, а гаманець наївся на квартал.',
        how: 'Скільки лишилось від доходу за один місяць.', value: months.length ? Math.max(savedBest, balanceNow(), 0) : null, proven: savedBest, format: gameZl,
        tiers: [[1000, 80], [2000, 150], [3000, 250], [5000, 500]]
    }));
    const lastThree = closed.slice(-3);
    const normShare = lastThree.length === 3 && gameSum(lastThree, m => m.income) ? Math.max(0, 100 * gameSum(lastThree, m => m.income - m.spent) / gameSum(lastThree, m => m.income)) : null;
    saving.push(ladder({
        key: 'norm', icon: 'target', color: '#138a7a', title: 'Стабільна норма', story: 'Це вже не ривок, а характер.',
        how: 'Середня частка відкладеного за три останні підбиті місяці.', value: normShare, format: v => `${Math.floor(v)}%`,
        tiers: [[20, 100], [30, 200], [40, 350], [50, 500]]
    }));
    saving.push(ladder({
        key: 'usd', icon: 'cash', color: '#23854c', title: 'Конверт із Франкліном', story: 'Дядько Бен тихо дрімає в конверті.',
        how: 'Готівка в доларах у подушці.', value: cushionQty('usd'), format: gameUsd, tiers: [[500, 50], [1000, 100], [3000, 250], [5000, 400]]
    }));
    saving.push(ladder({
        key: 'eur', icon: 'coin', color: '#4a63cf', title: 'Євротур удома', story: 'Нікуди не їдеш, а євро вже є.',
        how: 'Готівка в євро у подушці.', value: cushionQty('eur'), format: v => `€${gameNum(v)}`, tiers: [[500, 50], [1000, 100], [3000, 250], [5000, 400]]
    }));
    saving.push(ladder({
        key: 'bonds', icon: 'bank', color: '#1f86b8', title: 'Тиха гавань', story: 'Шторми десь там, а тут штиль.',
        how: 'Гроші в рядку «Під облігації» в подушці.', value: cushionQty('bonds'), format: gameZl, tiers: [[1000, 50], [5000, 150], [10000, 250], [20000, 400]]
    }));
    saving.push(ladder({
        key: 'wallet', icon: 'card', color: '#8855cc', title: 'Не все витрачено', story: 'Гаманець зітхає з полегшенням.',
        how: 'Сума на всіх рахунках: PKO, Monobank, готівка й скарбничка.', value: totals ? Math.max(0, totals.ledgerPLN || 0) : null, format: gameZl,
        tiers: [[5000, 50], [10000, 100], [20000, 200], [40000, 400]]
    }));
    saving.push(ladder({
        key: 'pluses', icon: 'star', color: '#6c8f2f', title: 'Колекція плюсів', story: 'Кожен плюс на своїй поличці.',
        how: 'Скільки всього було місяців у плюсі. Не обов’язково поспіль.', value: plusMonths.size, format: v => `${gameNum(v)} міс.`,
        tiers: [[3, 80], [6, 150], [12, 300], [24, 600]]
    }));

    // Витрати
    const keptTotal = gameSum(closed, m => m.kept);
    spending.push(ladder({
        key: 'word', icon: 'flag', color: '#4a63cf', title: 'Тримаю слово', story: 'Сказав, зробив, не переплатив.',
        how: 'Скільки разів бюджет категорії дожив до кінця місяця.', value: keptTotal, tiers: [[3, 80], [10, 150], [25, 300], [50, 600]]
    }));
    spending.push(ladder({
        key: 'planner', icon: 'paper', color: '#1f86b8', title: 'Спочатку план', story: 'Спершу ліміт, потім чек.',
        how: 'Скільки категорій мають бюджет.', value: budgetNames.length, tiers: [[1, 30], [3, 60], [5, 100]]
    }));
    const food = month.parent('Їжа');
    spending.push(monthly_(closed, m => m.parent('Їжа') > 0 && m.category('Їжа: Ресторани') <= 0.1 * m.parent('Їжа'), {
        key: 'kitchen', icon: 'apple', color: '#cf6a14', title: 'Домашня кухня', story: 'Плита тебе нарешті впізнає.',
        how: 'Ресторани займають не більше 10% витрат на їжу за місяць.', xp: 60,
        short: food ? `ресторани ${percentOf(month.category('Їжа: Ресторани'), food)}` : 'чекає', text: food ? `цього місяця ресторани: ${percentOf(month.category('Їжа: Ресторани'), food)} їжі` : 'чекає на витрати'
    }));
    // Менше, ніж місяцем раніше, щонайменше на задану частку.
    const lower = (pick, cut) => m => pick(m.previous) > 0 && pick(m) <= pick(m.previous) * (1 - cut);
    const against = pick => {
        const before = pick(month.previous);
        const now_ = pick(month);
        return { short: before ? `${gameNum(now_)} / ${gameZl(before)}` : 'ще нема з чим', text: before ? `цього місяця ${gameNum(now_)}, минулого ${gameZl(before)}` : 'потрібен попередній місяць', over: before > 0 && now_ > before };
    };
    const groceries = m => m.category('Їжа: Магазини');
    spending.push(monthly_(closed, m => groceries(m) > 0 && lower(groceries, 0.05)(m), {
        key: 'cart', icon: 'cart', color: '#a3760a', title: 'Той самий холодильник', story: 'Холодильник той самий, а чек менший.',
        how: 'Продукти за місяць щонайменше на 5% дешевші, ніж за попередній.', xp: 60, ...against(groceries)
    }));
    const transport = m => m.parent('Транспорт');
    spending.push(monthly_(closed, lower(transport, 0.1), {
        key: 'wheels', icon: 'bus', color: '#138a7a', title: 'Колеса в нормі', story: 'Ноги передають привіт.',
        how: 'Транспорт за місяць щонайменше на 10% дешевший, ніж за попередній.', xp: 50, ...against(transport)
    }));
    const subscriptions = m => m.parent('Підписки');
    spending.push(monthly_(closed, lower(subscriptions, 0.01), {
        key: 'subs', icon: 'scissors', color: '#cf4283', title: 'Підписки під ніж', story: 'Хтось тихо списував гроші. Уже менше.',
        how: 'Підписки за місяць дешевші, ніж за попередній.', xp: 60, ...against(subscriptions)
    }));
    const shareRule = (part, whole, limit_) => m => whole(m) > 0 && part(m) <= whole(m) * limit_;
    const shareNow = (part, whole, empty) => whole(month) > 0
        ? { short: `зараз ${percentOf(part(month), whole(month))}`, text: `зараз ${percentOf(part(month), whole(month))}` }
        : { short: 'чекає', text: empty };
    const fun = m => m.parent('Розваги');
    spending.push(monthly_(closed, shareRule(fun, m => m.spent, 0.05), {
        key: 'fun', icon: 'ticket', color: '#8855cc', title: 'Весело, але пораховано', story: 'Реготав голосно, платив тихо.',
        how: 'Розваги займають не більше 5% витрат за місяць.', xp: 50, ...shareNow(fun, m => m.spent, 'чекає на витрати')
    }));
    const home = m => m.parent('Житло');
    spending.push(monthly_(closed, m => home(m) > 0 && shareRule(home, x => x.income, 0.3)(m), {
        key: 'roof', icon: 'house', color: '#4a63cf', title: 'Дах без драми', story: 'Є де жити, і ще лишилось на що.',
        how: 'Житло забирає не більше 30% доходу за місяць.', xp: 80, ...shareNow(home, m => m.income, 'чекає на дохід')
    }));
    const unnamed = m => m.parent('Інше');
    spending.push(monthly_(closed, shareRule(unnamed, m => m.spent, 0.05), {
        key: 'named', icon: 'box', color: '#6d727c', title: 'Усе має ім’я', story: '«Інше» нудиться без роботи.',
        how: 'У категорії «Інше» не більше 5% витрат за місяць.', xp: 50, ...shareNow(unnamed, m => m.spent, 'чекає на витрати')
    }));
    const slope = runs(m => m.previous.spent > 0 && m.spent < m.previous.spent);
    spending.push(ladder({
        key: 'slope', icon: 'down', color: '#138a7a', title: 'З гірки', story: 'Витрати котяться вниз. Не лови.',
        how: 'Місяці поспіль, коли кожен дешевший за попередній.', value: slope.run, proven: slope.best, format: v => `${gameNum(v)} міс.`,
        tiers: [[2, 100], [3, 200], [4, 350]]
    }));

    // Інвестиції
    const contributed = list => list.filter(m => contributions.some(c => c.month === m.key));
    investing.push(monthly_(months, m => contributions.some(c => c.month === m.key && Number(c.day.slice(8)) <= 5), {
        key: 'early', icon: 'calendar', color: '#2f9e6e', title: 'Спочатку собі', story: 'Усі інші почекають у черзі.',
        how: 'Внесок із 1 по 5 число місяця.', xp: 60, short: now.getDate() <= 5 ? 'ще можна' : 'з 1 по 5 число', text: now.getDate() <= 5 ? 'цього місяця ще можна встигнути' : 'наступна нагода на початку місяця'
    }));
    const investedBefore = m => gameSum(contributions.filter(c => c.month === monthKey(new Date(m.key.slice(0, 4), Number(m.key.slice(5)) - 2, 1))), c => c.usd);
    investing.push(monthly_(contributed(months), m => investedBefore(m) > 0 && m.investedUSD >= 2 * investedBefore(m), {
        key: 'double', icon: 'up', color: '#cf6a14', title: 'Подвійна порція', story: 'Минулий місяць думав, що старався.',
        how: 'Внески за місяць удвічі більші, ніж за попередній.', xp: 80, once: false,
        progress: investedBefore(month) ? month.investedUSD / (2 * investedBefore(month)) : 0,
        short: investedBefore(month) ? `${gameUsd(month.investedUSD)} з ${gameUsd(2 * investedBefore(month))}` : 'ще нема з чим', text: investedBefore(month) ? `${gameUsd(month.investedUSD)} з ${gameUsd(2 * investedBefore(month))}` : 'потрібен внесок минулого місяця'
    }));
    investing.push(ladder({
        key: 'heavy', icon: 'bolt', color: '#bd4d38', title: 'Важка артилерія', story: 'Один постріл, а чути здалеку.',
        how: 'Найбільший окремий внесок.', value: capital ? bestOf(contributions.map(c => c.usd)) : null, format: gameUsd, tiers: [[300, 80], [1000, 200], [3000, 400]]
    }));
    investing.push(ladder({
        key: 'habit', icon: 'star', color: '#4a63cf', title: 'Календар із хрестиками', story: 'Ще трохи, і це вже традиція.',
        how: 'Скільки всього місяців були внески. Не обов’язково поспіль.', value: new Set(contributions.map(c => c.month)).size, format: v => `${gameNum(v)} міс.`,
        tiers: [[3, 80], [6, 150], [12, 300], [24, 500], [36, 800]]
    }));
    const into = section => capital ? gameSum(contributions.filter(c => c.section === section), c => c.usd) : null;
    investing.push(ladder({
        key: 'crypto', icon: 'coin', color: '#cf6a14', title: 'Цифровий фермер', story: 'Посіяв. Тепер головне не викопувати щодня.',
        how: 'Сума внесків у крипту за весь час.', value: into('crypto'), format: gameUsd, tiers: [[500, 60], [2000, 120], [5000, 250], [10000, 400]]
    }));
    investing.push(ladder({
        key: 'stocks', icon: 'trend', color: '#1f86b8', title: 'Шматочок компанії', story: 'Десь рада директорів уже нервує.',
        how: 'Сума внесків в акції за весь час.', value: into('stocks'), format: gameUsd, tiers: [[500, 60], [2000, 120], [5000, 250], [10000, 400]]
    }));
    const firstIn = contributions.map(c => c.day).sort()[0];
    const lastOut = ops.filter(o => o.kind === 'withdraw').map(o => o.date).sort().pop() || '';
    const calmFrom = firstIn ? (lastOut > firstIn ? lastOut : firstIn) : '';
    const untouched = calmFrom ? Math.max(0, (now.getFullYear() - Number(calmFrom.slice(0, 4))) * 12 + now.getMonth() + 1 - Number(calmFrom.slice(5, 7)) - (now.getDate() < Number(calmFrom.slice(8, 10)) ? 1 : 0)) : 0;
    investing.push(ladder({
        key: 'nerves', icon: 'ring', color: '#6d727c', title: 'Залізні нерви', story: 'Свербіло. Не чіпав.',
        how: 'Місяці без виведення грошей з інвестицій.', value: capital ? untouched : null, format: v => `${gameNum(v)} міс.`,
        tiers: [[3, 80], [6, 150], [12, 300], [24, 600]]
    }));
    investing.push(ladder({
        key: 'drip', icon: 'pill', color: '#138a7a', title: 'Крап-крап', story: 'Капає. Відро не прибирай.',
        how: 'Дивіденди, стейкінг та інші доходи з активів за весь час.', value: capital ? gameSum(ops.filter(o => o.kind === 'income'), o => o.amountUSD || 0) : null, format: gameUsd,
        tiers: [[1, 30], [10, 60], [100, 200], [500, 400]]
    }));
    const yearly = (list, number) => list.filter(m => Number(m.key.slice(5)) === number);
    investing.push(monthly_(contributed(yearly(months, 1)), () => true, {
        key: 'january', icon: 'gift', color: '#cf4283', title: 'Обіцянка вижила', story: 'У всіх новорічні плани скінчились, а в тебе внесок.',
        how: 'Внесок у січні.', xp: 100, reward: '+100 XP раз на рік', short: 'у січні', text: 'чекає на січень'
    }));

    // Дохід
    const sideAll = gameSum(incomes.filter(tx => tx.category === SIDE_INCOME), tx => tx.amount);
    earning.push(ladder({
        key: 'sidetotal', icon: 'wrench', color: '#2f9e6e', title: 'Труба товщає', story: 'Уже не струмок, а пристойний напір.',
        how: 'Увесь дохід із категорією «Підробіток».', value: sideAll, format: gameZl, tiers: [[500, 80], [2000, 150], [5000, 300], [20000, 600]]
    }));
    earning.push(ladder({
        key: 'river', icon: 'up', color: '#1f86b8', title: 'Річка грошей', story: 'Крізь тебе пройшло стільки, що аж страшно.',
        how: 'Увесь дохід за весь час записів.', value: gameSum(incomes, tx => tx.amount), format: gameZl, tiers: [[10000, 50], [50000, 150], [100000, 300], [250000, 600]]
    }));
    const usualIncome = key => {
        const three = earlier(key).slice(-3);
        return three.length === 3 ? gameSum(three, v => v) / 3 : 0;
    };
    earning.push(monthly_(closed, m => usualIncome(m.key) > 0 && m.income >= 1.1 * usualIncome(m.key), {
        key: 'above', icon: 'trend', color: '#8855cc', title: 'Вище середнього', story: 'Середнє тепер заздрить.',
        how: 'Дохід за місяць щонайменше на 10% вищий за середній з трьох попередніх.', xp: 80, once: false,
        progress: usualIncome(current) ? month.income / (1.1 * usualIncome(current)) : before.length / 3,
        short: usualIncome(current) ? `${percentOf(month.income, 1.1 * usualIncome(current))} шляху` : `${before.length} з 3 міс.`, text: usualIncome(current) ? `${gameNum(month.income)} з ${gameZl(1.1 * usualIncome(current))}` : `місяців для порівняння: ${before.length} з 3`
    }));
    const salaryMonths = new Set(incomes.filter(tx => tx.category === 'Зарплата' && tx.amount).map(tx => tx.month));
    earning.push(ladder({
        key: 'steady', icon: 'hourglass', color: '#4a63cf', title: 'Як годинник', story: 'Тік-так, зарплата на місці.',
        how: 'Місяці, у які прийшла зарплата.', value: salaryMonths.size, format: v => `${gameNum(v)} міс.`, tiers: [[3, 50], [6, 100], [12, 250], [24, 500]]
    }));
    const salary = m => m.from('Зарплата');
    earning.push(monthly_(closed, m => salary(m.previous) > 0 && salary(m) >= 1.05 * salary(m.previous), {
        key: 'raise', icon: 'star', color: '#cf6a14', title: 'Пахне підвищенням', story: 'Підвищення, премія чи удача. Усе підходить.',
        how: 'Зарплата за місяць щонайменше на 5% більша, ніж за попередній.', xp: 80, short: salary(month) ? gameZl(salary(month)) : 'чекає', text: salary(month) ? `цього місяця ${gameZl(salary(month))}` : 'чекає на зарплату'
    }));
    const flag = (test, yes, no) => ({ short: test ? yes : no, text: test ? yes : no });
    earning.push(monthly_(months, m => m.from('Подарунок') > 0, {
        key: 'gift', icon: 'gift', color: '#cf4283', title: 'Хтось тебе любить', story: 'Грошима, але ж любить.',
        how: 'Отримай гроші в подарунок.', xp: 20, ...flag(month.from('Подарунок') > 0, 'прилетіло', 'чекає')
    }));
    const growth = runs(m => m.previous.income > 0 && m.income > m.previous.income);
    earning.push(ladder({
        key: 'growth', icon: 'flag', color: '#23854c', title: 'Сходами вгору', story: 'Ліфт не працював, пішов пішки. Угору.',
        how: 'Місяці поспіль, коли дохід кожного вищий за попередній.', value: growth.run, proven: growth.best, format: v => `${gameNum(v)} міс.`,
        tiers: [[2, 100], [3, 200], [4, 350]]
    }));
    const engine = m => m.from(SIDE_INCOME);
    earning.push(monthly_(closed, m => m.income > 0 && engine(m) >= 0.1 * m.income, {
        key: 'engine', icon: 'bolt', color: '#138a7a', title: 'Другий двигун', story: 'Мопед уже тягне.',
        how: 'Підробіток дав щонайменше 10% доходу за місяць.', xp: 100, ...shareNow(engine, m => m.income, 'чекає на дохід')
    }));

    // Особливі
    special.push(monthly_(yearly(closed, 1), m => m.income > m.spent, {
        key: 'winter', icon: 'house', color: '#1f86b8', title: 'Січень пережитий', story: 'Після свят і в плюсі. Диво.',
        how: 'Заверши січень у плюсі.', xp: 150, reward: '+150 XP раз на рік', short: 'у січні', text: 'чекає на січень'
    }));
    special.push(monthly_(closed.filter(m => ['06', '07', '08'].includes(m.key.slice(5))), m => m.income > m.spent, {
        key: 'summer', icon: 'ticket', color: '#cf6a14', title: 'Літо в плюсі', story: 'Морозиво було, гроші теж лишились.',
        how: 'Заверши літній місяць у плюсі.', xp: 80, short: 'влітку', text: 'чекає на літо'
    }));
    special.push(monthly_(closed, m => m.income > 0 && Math.abs(m.income - m.spent) <= 50, {
        key: 'zero', icon: 'swap', color: '#6d727c', title: 'Нуль в нуль', story: 'Бухгалтерія в захваті. Ти не дуже.',
        how: 'Різниця між доходами й витратами за місяць не більша за 50 zł.', xp: 50, short: 'в кінці місяця', text: 'перевіриться в кінці місяця'
    }));
    const played = expenses.filter(tx => tx.day >= dayKey(start));
    const lucky = (key, test, info) => tiered(stored, {
        key, once: true, value: played.some(tx => test(Math.round(tx.amount * 100))) ? 1 : 0, ...info,
        tiers: [{ id: `q-${key}-1`, goal: 1, xp: info.xp, label: 'спіймано' }]
    });
    special.push(lucky('round', cents => cents === 10000, {
        icon: 'coin', color: '#a3760a', title: 'Касир у захваті', story: 'Рівно сотка. Без здачі, без драми.', how: 'Витрата рівно на 100,00 zł.', xp: 30
    }));
    special.push(lucky('sevens', cents => [777, 7777, 77700, 77777].includes(cents), {
        icon: 'gamepad', color: '#bd4d38', title: 'Джекпот навпаки', story: 'Сімки випали, а платив ти.', how: 'Витрата на 7,77, 77,77, 777 або 777,77 zł.', xp: 50
    }));
    special.push(lucky('mirror', cents => cents >= 10000 && String(cents) === [...String(cents)].reverse().join(''), {
        icon: 'comb', color: '#8855cc', title: 'Дзеркальний чек', story: 'Читається з обох боків, болить однаково.', how: 'Витрата від 100 zł, цифри якої читаються однаково з обох боків, наприклад 123,21.', xp: 50
    }));
    const present = m => m.parent('Подарунки');
    special.push(monthly_(months, m => present(m) > 0, {
        key: 'generous', icon: 'heart', color: '#d0443a', title: 'Щедра душа', story: 'Гаманець схуд, а хтось усміхнувся.',
        how: 'Подаруй комусь щось (витрата в категорії «Подарунки»).', xp: 30, ...flag(present(month) > 0, 'зроблено', 'чекає')
    }));
    const currencies = known ? [cushionQty('card') + cushionQty('bonds'), cushionQty('usd'), cushionQty('eur')].filter(v => v > 0).length : null;
    special.push(ladder({
        key: 'trio', icon: 'swap', color: '#2f9e6e', title: 'Три валюти', story: 'Три валюти, нуль паніки.',
        how: 'У подушці одночасно є злоті, долари та євро.', value: currencies, tiers: [[3, 100, 'усі три']]
    }));

    // Дорога капіталу: крипта й акції разом.
    const road = tiered(stored, {
        key: 'road', icon: 'flag', color: '#4a63cf', title: 'Дорога капіталу',
        story: 'Двадцять зупинок до п’ятдесяти тисяч. Таксі туди не їздить.', how: 'Крипта й акції разом, у доларах. Подушка не рахується.',
        value: net === null ? null : Math.max(0, net), format: gameUsd,
        tiers: [[1000, 100], [2500, 100], [5000, 200], [10000, 300], [25000, 500], [50000, 1000], [100000, 1500], [200000, 2000]]
            .map(([goal, xp]) => ({ id: goal === 2500 ? 'q-net-2500' : `b-net-${goal}`, goal, xp, accessory: goal === 10000 ? 'monocle' : goal === 50000 ? 'cape' : '' }))
    });
    const goal = net !== null && net >= ROAD_GOAL ? 200000 : ROAD_GOAL;
    const level = capitalLevel(net || 0, ROAD_STEP);
    Object.assign(road, {
        net, goal, stops: goal / ROAD_STEP, stop: Math.min(level.level, goal / ROAD_STEP), toStop: level.toNext
    });

    // ---------- Тиждень ----------
    const monday = gameWeekStart(now);
    // Спершу підсумки по днях, щоб тиждень збирався з семи днів, а не з перебору всіх операцій.
    const dayTotals = new Map();
    all.forEach(tx => {
        const total = dayTotals.get(tx.day) || { rows: 0, light: 0 };
        total.rows++;
        if (tx.type === 'Expense' && tx.parent !== 'Житло') total.light += tx.amount;
        dayTotals.set(tx.day, total);
    });
    const weekOf = from => {
        const days = Array.from({ length: 7 }, (_, i) => dayKey(gameAddDays(from, i)));
        const inside = days.map(day => dayTotals.get(day)).filter(Boolean);
        return { first: days[0], last: days[6], rows: gameSum(inside, d => d.rows), light: gameSum(inside, d => d.light) };
    };
    // Орієнтир: середнє за чотири попередні тижні з записами.
    const usual = from => {
        const weeks = [1, 2, 3, 4].map(n => weekOf(gameAddDays(from, -7 * n))).filter(w => w.rows);
        return weeks.length >= 2 ? gameSum(weeks, w => w.light) / weeks.length : 0;
    };
    const light = [];
    for (let from = gameWeekStart(start); from <= monday; from = gameAddDays(from, 7)) {
        if (dayKey(from) < dayKey(start)) continue;
        const week = weekOf(from);
        const when = `тиждень з ${week.first.slice(8)}.${week.first.slice(5, 7)}`;
        const base = usual(from);
        if (week.last <= horizon && week.rows && base && week.light < base) light.push({ id: `q-light-${week.first}`, title: `Тиждень-лайт · ${when}`, xp: 40, when });
    }
    const week = weekOf(monday);
    const base = usual(monday);
    const pendingAll = all.filter(isPending).length;
    const pressDone = Boolean(lastPko) && lastPko >= week.first;
    const deskDone = !pendingAll && week.rows > 0;
    if (pressDone) add(`q-press-${week.first}`, 'Свіжа преса', 20);
    if (deskDone) add(`q-desk-${week.first}`, 'Чистий стіл', 20);
    const weekly = [
        { key: 'press', icon: 'paper', color: '#d0443a', title: 'Свіжа преса', story: 'PKO сам не прийде. Перевіряли.', how: 'Імпортуй виписку PKO з операціями цього тижня.', xp: 20, progress: pressDone ? 1 : 0, done: pressDone, text: pressDone ? 'виписка свіжа' : 'виписки за цей тиждень ще нема' },
        { key: 'desk', icon: 'spray', color: '#1f86b8', title: 'Чистий стіл', story: 'Можна кликати гостей.', how: 'Жодної нерозібраної операції в Inbox.', xp: 20, progress: deskDone ? 1 : 0, done: deskDone, text: pendingAll ? `лишилось розібрати: ${pendingAll}` : week.rows ? 'чисто' : 'чекає на операції' },
        { key: 'light', icon: 'feather', color: '#138a7a', title: 'Тиждень-лайт', story: 'Гаманець схуд менше, ніж зазвичай.', how: 'Витрать за тиждень (без житла) менше, ніж у середньому за чотири попередні.', xp: 40, count: new Set([...light.map(e => e.id), ...[...stored.keys()].filter(id => id.startsWith('q-light-'))]).size, progress: base ? week.light / base : 0, done: false, limit: true, over: base > 0 && week.light >= base, text: base ? `витрачено ${gameNum(week.light)} з ${gameZl(base)}` : 'потрібно два тижні історії' },
    ];

    // ---------- Місяць ----------
    const balance = month.income - month.spent;
    const monthly = [
        { key: 'm-invest', story: 'Раз на місяць, і совість чиста.', how: 'Будь-який внесок в інвестиції чи подушку цього місяця. XP зараховується одразу.', icon: 'trend', color: '#4a63cf', title: 'Внесок в інвестиції', xp: '150', progress: month.invested ? 1 : 0, done: month.invested, text: month.invested ? 'є' : 'будь-яка сума' },
        { key: 'm-save', story: 'П’ята частина лишається вдома.', how: 'Доходи мінус витрати мають бути щонайменше 20% доходу. XP зараховується, коли місяць підбито.', icon: 'jar', color: '#cf6a14', title: 'Відкласти 20% доходу', xp: '100', progress: rate / 0.2, done: false, text: month.income ? `зараз ${Math.round(rate * 100)}%` : 'ще без доходу' },
        { key: 'm-plus', story: 'Заробив більше, ніж витратив.', how: 'Доходи за місяць більші за витрати. XP зараховується, коли місяць підбито.', icon: 'up', color: '#23854c', title: 'Місяць у плюсі', xp: '100', progress: balance > 0 ? 1 : 0, done: false, text: month.income ? `${balance >= 0 ? '+' : '−'}${gameZl(Math.abs(balance))}` : 'ще без доходу' },
        budgetNames.length
            ? { key: 'm-budget', story: 'Ліміти кажуть дякую.', how: 'Кожен бюджет, у який вклався за місяць, дає 40 XP, а всі разом ще 100. XP зараховується, коли місяць підбито.', icon: 'target', color: '#8855cc', title: 'Втриматися в бюджетах', xp: `до ${40 * budgetNames.length + 100}`, progress: month.kept / budgetNames.length, done: false, text: `зараз ${month.kept} з ${budgetNames.length}` }
            : { key: 'm-budget', story: 'Без ліміту немає й перемоги.', how: 'У «Стат» натисни на категорію й задай місячний бюджет.', icon: 'target', color: '#8855cc', title: 'Встановити бюджет', xp: '', progress: 0, done: false, text: 'Стат → категорія' },
        { key: 'm-close', story: 'Папку закрито, можна жити далі.', how: 'Місяць підбивається, коли він минув, виписка PKO дійшла до його кінця і в Inbox порожньо. Тоді нараховується все за місяць.', icon: 'box', color: '#6d727c', title: 'Підбити місяць', xp: '50', progress: month.pending ? 0 : 1, done: false, text: month.pending ? `в Inbox: ${month.pending}` : 'Inbox чистий' }
    ];

    // Колекціонер рахує все здобуте, крім себе.
    const everything = [road, ...saving, ...spending, ...investing, ...earning, ...special];
    const collected = gameSum(everything, a => a.kind === 'repeat' ? a.count : a.done);
    special.push(tiered(stored, {
        key: 'collector', icon: 'star', color: '#cf4283', title: 'Колекціонер',
        story: 'Нагорода за те, що збираєш нагороди.', how: 'Здобуті сходинки й повтори всіх інших досягнень.',
        value: collected, accessory: 'party', accessoryAt: 'q-collector-5',
        tiers: [[5, 100], [15, 200], [30, 400], [60, 800], [100, 1500]].map(([goal, xp]) => ({ id: `q-collector-${goal}`, goal, xp, label: `${goal} нагород` }))
    }));

    const groups = [
        { key: 'saving', title: 'Відкладання', items: saving },
        { key: 'spending', title: 'Витрати', items: spending },
        { key: 'investing', title: 'Інвестиції', items: investing },
        { key: 'earning', title: 'Дохід', items: earning },
        { key: 'special', title: 'Особливі', items: special }
    ];
    const items = [road, ...groups.flatMap(g => g.items)];

    // Сходинки й повтори теж дають XP.
    items.forEach(a => {
        if (a.kind === 'tiers') a.steps.filter(t => t.done).forEach(t => add(t.id, `${a.title} · ${t.label}`, t.xp));
        else a.times.filter(t => t.xp).forEach(t => add(t.id, t.title, t.xp));
    });
    light.forEach(e => add(e.id, e.title, e.xp));

    // Аксесуари: які вже здобуті і за що даються інші.
    const accessories = {};
    items.forEach(a => {
        if (a.accessory) {
            const step = a.kind === 'tiers' && a.steps.find(t => t.id === a.accessoryAt);
            accessories[a.accessory] = { owned: step ? step.done : a.count > 0, from: a.key, hint: step ? `${a.title} · ${step.label}` : a.title };
        }
        (a.steps || []).filter(t => t.accessory).forEach(t => { accessories[t.accessory] = { owned: t.done, from: a.key, hint: `${a.title} · ${t.label}` }; });
    });

    const dressed = tiered(stored, {
        key: 'wardrobe', icon: 'shirt', color: '#8a6850', title: 'Кіт-модник', story: 'Шафа вже не зачиняється.', how: 'Скільки речей здобуто для кота.',
        value: Object.values(accessories).filter(a => a.owned).length, tiers: [1, 3, 6, 9].map((goal, i) => ({ id: `q-wardrobe-${goal}`, goal, xp: [50, 100, 200, 500][i], label: ['1 річ', '3 речі', '6 речей', '9 речей'][i] }))
    });
    special.push(dressed);
    dressed.steps.filter(t => t.done).forEach(t => add(t.id, `${dressed.title} · ${t.label}`, t.xp));

    const unique = [...new Map(events.map(e => [e.id, { ...e, title: e.title.slice(0, 80) }])).values()];
    const earned = unique.filter(e => !stored.has(e.id)).map(({ id, title, xp }) => ({ id, title, xp }));
    // Записане не забирається. Ручні перки з попередньої версії більше не рахуються.
    const computed = new Map(unique.map(e => [e.id, e.xp]));
    const kept = [...stored.values()].filter(a => !a.id.startsWith('perk-'));
    const xp = gameSum(kept, a => a.id.startsWith('b-') && computed.has(a.id) ? computed.get(a.id) : a.xp)
        + gameSum(unique.filter(e => !stored.has(e.id)), e => e.xp);

    return {
        xp, pet: petLevel(xp), earned, road, weekly, monthly, groups, accessories,
        done: collected, horizon, waitingForPko: horizon < yesterday,
        investStreak: streak.current, averageExpense: average, cushionMonths
    };
}

if (typeof module !== 'undefined') module.exports = { computeGame, petLevel, capitalLevel, monthsToTarget, requiredMonthly, investStreaks };
