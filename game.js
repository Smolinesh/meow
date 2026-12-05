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

const xpFloor = level => 100 * level * (level - 1);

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
const gameNum = value => Math.round(value).toLocaleString('uk-UA');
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
function repeated({ times, progress, text, ...info }) {
    return { ...info, kind: 'repeat', times, count: times.length, progress: Math.max(0, Math.min(1, progress)), text };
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
    const contributions = ops.filter(isContribution).map(o => ({
        day: o.date, month: o.date.slice(0, 7),
        usd: o.amountUSD || (usdRate ? (o.amountPLN || 0) / usdRate : 0)
    }));

    const monthSums = key => {
        const income = incomes.filter(tx => tx.month === key);
        return {
            spent: gameSum(expenses.filter(tx => tx.month === key), tx => tx.amount),
            income: gameSum(income, tx => tx.amount),
            sources: new Set(income.filter(tx => tx.amount && tx.category !== 'Повернення').map(tx => tx.category)).size
        };
    };
    const history = [...new Set(all.map(tx => tx.month))].filter(key => key <= current).sort();

    const budgetNames = Object.keys(budgets);
    const months = [];
    for (let d = new Date(start); monthKey(d) <= current; d.setMonth(d.getMonth() + 1)) {
        const key = monthKey(d);
        const inMonth = all.filter(tx => tx.month === key);
        const spentBy = parent => gameSum(expenses.filter(tx => tx.month === key && tx.parent === parent), tx => tx.amount);
        const kept = budgetNames.filter(parent => spentBy(parent) <= budgets[parent]);
        const pending = inMonth.filter(isPending).length;
        const lastDay = dayKey(new Date(d.getFullYear(), d.getMonth() + 1, 0));
        const own = contributions.filter(c => c.month === key);
        months.push({
            key, ...monthSums(key), pending, count: inMonth.length, kept: kept.length,
            tight: kept.some(parent => spentBy(parent) > 0 && budgets[parent] - spentBy(parent) <= 20),
            invested: own.length > 0, investedUSD: gameSum(own, c => c.usd),
            previous: monthSums(monthKey(new Date(d.getFullYear(), d.getMonth() - 1, 1))),
            // Місяць підбиваємо, коли він минув, дані дійшли до його кінця і все розібрано.
            closed: key < current && horizon >= lastDay && !pending && inMonth.length > 0
        });
    }
    const month = months[months.length - 1] || { key: current, spent: 0, income: 0, kept: 0, pending: 0, invested: false, investedUSD: 0, previous: monthSums('') };
    const closed = months.filter(m => m.closed);

    // Записи XP. draft: нове досягнення, поки список не погоджено, на сервер не пишеться.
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
    const occurrence = (id, title, key, xp) => ({ id: `q-${id}-${key}`, title: `${title} · ${monthName(key)}`, xp, draft: true, when: monthName(key) });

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

    // ---------- Відкладання ----------
    const saving = [];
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
    hamster.filter(h => h.bonus).forEach(h => add(`q-hamster-${h.key}`, `Хомʼяк: ${h.medal} · ${monthName(h.key)}`, h.bonus, { draft: true }));
    saving.push(repeated({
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
    const cheaper = closed.filter(m => m.previous.spent > 0 && m.spent <= m.previous.spent * 0.9).map(m => occurrence('cheaper', 'Дешевший за себе', m.key, 80));
    const limit = month.previous.spent * 0.9;
    saving.push(repeated({
        key: 'cheaper', once: true, short: !limit ? 'ще нема з чим' : month.spent > limit ? 'ліміт вийшов' : `запас ${gameZl(limit - month.spent)}`, icon: 'down', color: '#1f86b8', title: 'Дешевший за себе',
        story: 'Переможений головний суперник: ти місяць тому.', how: 'Витрать за місяць щонайменше на 10% менше, ніж за попередній.',
        reward: '+80 XP щоразу', times: cheaper, over: limit > 0 && month.spent > limit,
        progress: limit ? month.spent / limit : 0, text: limit ? `витрачено ${gameNum(month.spent)} з ${gameZl(limit)}` : 'потрібен попередній місяць'
    }));
    const everyBudget = new Set(events.filter(e => e.every).map(e => e.id)).size;
    saving.push(tiered(stored, {
        key: 'ninja', icon: 'target', color: '#8855cc', title: 'Бюджетний ніндзя',
        story: 'Прийшов, не перевитратив, зник.', how: 'Місяці, коли ти вклався в усі свої бюджети.',
        value: everyBudget, format: v => `${gameNum(v)} міс.`,
        tiers: [['b-budgets', 1, 150], ['q-ninja-3', 3, 250], ['q-ninja-6', 6, 400], ['q-ninja-12', 12, 800]].map(([id, goal, xp]) => ({ id, goal, xp }))
    }));
    saving.push(repeated({
        key: 'close', once: true, short: budgetNames.length ? 'в кінці місяця' : 'потрібен бюджет', icon: 'bolt', color: '#a3760a', title: 'Впритул',
        story: 'Кажи всім, що так і планував.', how: 'Закрий місяць, вклавшись у якийсь бюджет із залишком до 20 zł.',
        reward: '+80 XP і окуляри', accessory: 'glasses', times: closed.filter(m => m.tight).map(m => occurrence('close', 'Впритул', m.key, 80)),
        progress: 0, text: budgetNames.length ? 'перевіриться в кінці місяця' : 'спершу встанови бюджет'
    }));
    saving.push(tiered(stored, {
        key: 'jar', icon: 'jar', color: '#6c8f2f', title: 'Трилітрова банка',
        story: 'Огірки почекають, тут дещо цінніше.', how: 'Гроші на рахунку «Скарбничка».',
        value: capital?.ledger ? Math.max(0, capital.ledger['Скарбничка'] || 0) : null, format: gameZl,
        tiers: [[500, 50], [2000, 100], [5000, 200], [10000, 400]].map(([goal, xp]) => ({ id: `q-jar-${goal}`, goal, xp }))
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
    investing.push(repeated({
        key: 'green', icon: 'cash', color: '#23854c', title: 'Зелена сотка',
        story: 'Франклін схвально киває.', how: 'Внески за місяць від $100 (мідь), $250 (срібло) або $500 (золото).',
        reward: '+50 / 100 / 150 XP за місяць', times: green,
        progress: month.investedUSD / 100, short: `${gameUsd(month.investedUSD)} з $100`, text: `цього місяця ${gameUsd(month.investedUSD)} з $100`
    }));
    const salaryDays = incomes.filter(tx => tx.category === 'Зарплата' && tx.amount).map(tx => gameDayNumber(tx.day));
    const quick = months.filter(m => contributions.some(c => c.month === m.key && salaryDays.some(day => gameDayNumber(c.day) - day >= 0 && gameDayNumber(c.day) - day <= 2)));
    const lastSalary = salaryDays.filter(day => day <= gameDayNumber(today)).sort((a, b) => b - a)[0];
    const left = lastSalary === undefined ? -1 : lastSalary + 2 - gameDayNumber(today);
    investing.push(repeated({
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
    earning.push(repeated({
        key: 'side', once: true, short: sideNow ? gameZl(sideNow) : 'чекає', icon: 'briefcase', color: '#138a7a', title: 'Друга труба',
        story: 'Зарплата вперше відчула конкуренцію.', how: 'Отримай за місяць дохід із категорією «Підробіток».',
        reward: '+100 XP за місяць', times: sideMonths.map(m => occurrence('side', 'Друга труба', m.key, 100)),
        progress: sideNow ? 1 : 0, text: sideNow ? `цього місяця ${gameZl(sideNow)}` : 'цього місяця ще нічого'
    }));
    const earlier = key => history.filter(k => k < key).map(k => monthSums(k).income);
    const records = closed.filter(m => earlier(m.key).length >= 3 && m.income > Math.max(...earlier(m.key)));
    const before = earlier(current);
    const best = before.length ? Math.max(...before) : 0;
    earning.push(repeated({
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
    earning.push(repeated({
        key: 'boomerang', once: true, short: returned.some(m => m.key === current) ? 'прилетіло' : 'чекає', icon: 'back', color: '#8855cc', title: 'Бумеранг',
        story: 'Гроші, які знають дорогу додому.', how: 'Отримай повернення грошей (категорія «Повернення»).',
        reward: '+20 XP за місяць', times: returned.map(m => occurrence('boomerang', 'Бумеранг', m.key, 20)),
        progress: returned.some(m => m.key === current) ? 1 : 0, text: returned.some(m => m.key === current) ? 'цього місяця прилетіло' : 'чекає'
    }));

    // ---------- Особливі ----------
    const special = [];
    const decembers = closed.filter(m => m.key.endsWith('-12') && m.income > m.spent);
    special.push(repeated({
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
    const weekOf = from => {
        const first = dayKey(from);
        const last = dayKey(gameAddDays(from, 6));
        const inside = tx => tx.day >= first && tx.day <= last;
        return {
            first, last, rows: all.filter(inside).length,
            light: gameSum(expenses.filter(tx => inside(tx) && tx.parent !== 'Житло'), tx => tx.amount),
            invested: contributions.some(c => c.day >= first && c.day <= last)
        };
    };
    // Орієнтир: середнє за чотири попередні тижні з записами.
    const usual = from => {
        const weeks = [1, 2, 3, 4].map(n => weekOf(gameAddDays(from, -7 * n))).filter(w => w.rows);
        return weeks.length >= 2 ? gameSum(weeks, w => w.light) / weeks.length : 0;
    };
    const light = [];
    const coins = [];
    for (let from = gameWeekStart(start); from <= monday; from = gameAddDays(from, 7)) {
        if (dayKey(from) < dayKey(start)) continue;
        const week = weekOf(from);
        const when = `тиждень з ${week.first.slice(8)}.${week.first.slice(5, 7)}`;
        const base = usual(from);
        if (week.last <= horizon && week.rows && base && week.light < base) light.push({ id: `q-light-${week.first}`, title: `Тиждень-лайт · ${when}`, xp: 40, draft: true, when });
        if (week.invested) coins.push({ id: `q-coin-${week.first}`, title: `Копійка в діло · ${when}`, xp: 30, draft: true, when });
    }
    const week = weekOf(monday);
    const base = usual(monday);
    const pendingAll = all.filter(isPending).length;
    const pressDone = Boolean(lastPko) && lastPko >= week.first;
    const deskDone = !pendingAll && week.rows > 0;
    if (pressDone) add(`q-press-${week.first}`, 'Свіжа преса', 20, { draft: true });
    if (deskDone) add(`q-desk-${week.first}`, 'Чистий стіл', 20, { draft: true });
    const weekly = [
        { key: 'press', icon: 'paper', color: '#d0443a', title: 'Свіжа преса', story: 'PKO сам не прийде. Перевіряли.', how: 'Імпортуй виписку PKO з операціями цього тижня.', xp: 20, progress: pressDone ? 1 : 0, done: pressDone, text: pressDone ? 'виписка свіжа' : 'виписки за цей тиждень ще нема' },
        { key: 'desk', icon: 'spray', color: '#1f86b8', title: 'Чистий стіл', story: 'Можна кликати гостей.', how: 'Жодної нерозібраної операції в Inbox.', xp: 20, progress: deskDone ? 1 : 0, done: deskDone, text: pendingAll ? `лишилось розібрати: ${pendingAll}` : week.rows ? 'чисто' : 'чекає на операції' },
        { key: 'light', icon: 'feather', color: '#138a7a', title: 'Тиждень-лайт', story: 'Гаманець схуд менше, ніж зазвичай.', how: 'Витрать за тиждень (без житла) менше, ніж у середньому за чотири попередні.', xp: 40, count: light.length, progress: base ? week.light / base : 0, done: false, limit: true, over: base > 0 && week.light >= base, text: base ? `витрачено ${gameNum(week.light)} з ${gameZl(base)}` : 'потрібно два тижні історії' },
        { key: 'coin', icon: 'coin', color: '#a3760a', title: 'Копійка в діло', story: 'Маленька, а вже при роботі.', how: 'Будь-який внесок в інвестиції чи подушку за тиждень.', xp: 30, count: coins.length, progress: week.invested ? 1 : 0, done: week.invested, text: week.invested ? 'є внесок' : 'будь-яка сума' }
    ];

    // ---------- Місяць ----------
    const balance = month.income - month.spent;
    const monthly = [
        { icon: 'trend', color: '#4a63cf', title: 'Внесок в інвестиції', xp: '150', progress: month.invested ? 1 : 0, done: month.invested, text: month.invested ? 'є' : 'будь-яка сума' },
        { icon: 'jar', color: '#cf6a14', title: 'Відкласти 20% доходу', xp: '100', progress: rate / 0.2, done: false, text: month.income ? `зараз ${Math.round(rate * 100)}%` : 'ще без доходу' },
        { icon: 'up', color: '#23854c', title: 'Місяць у плюсі', xp: '100', progress: balance > 0 ? 1 : 0, done: false, text: month.income ? `${balance >= 0 ? '+' : '−'}${gameZl(Math.abs(balance))}` : 'ще без доходу' },
        budgetNames.length
            ? { icon: 'target', color: '#8855cc', title: 'Втриматися в бюджетах', xp: `до ${40 * budgetNames.length + 100}`, progress: month.kept / budgetNames.length, done: false, text: `зараз ${month.kept} з ${budgetNames.length}` }
            : { icon: 'target', color: '#8855cc', title: 'Встановити бюджет', xp: '', progress: 0, done: false, text: 'Стат → категорія' },
        { icon: 'box', color: '#6d727c', title: 'Підбити місяць', xp: '50', progress: month.pending ? 0 : 1, done: false, text: month.pending ? `в Inbox: ${month.pending}` : 'Inbox чистий' }
    ];

    // Колекціонер рахує все здобуте, крім себе.
    const everything = [road, ...saving, ...investing, ...earning, ...special];
    const collected = gameSum(everything, a => a.kind === 'repeat' ? a.count : a.done);
    special.push(tiered(stored, {
        key: 'collector', icon: 'star', color: '#cf4283', title: 'Колекціонер',
        story: 'Нагорода за те, що збираєш нагороди.', how: 'Здобуті сходинки й повтори всіх інших досягнень.',
        value: collected, accessory: 'party', accessoryAt: 'q-collector-5',
        tiers: [[5, 100], [15, 200], [30, 400], [60, 800]].map(([goal, xp]) => ({ id: `q-collector-${goal}`, goal, xp }))
    }));

    const groups = [
        { title: 'Відкладання', items: saving },
        { title: 'Інвестиції', items: investing },
        { title: 'Дохід', items: earning },
        { title: 'Особливі', items: special }
    ];
    const items = [road, ...groups.flatMap(g => g.items)];

    // Сходинки й повтори теж дають XP.
    items.forEach(a => {
        if (a.kind === 'tiers') a.steps.filter(t => t.done).forEach(t => add(t.id, `${a.title} · ${t.label}`, t.xp, { draft: !t.id.startsWith('b-') }));
        else a.times.filter(t => t.xp).forEach(t => add(t.id, t.title, t.xp, { draft: true }));
    });
    light.concat(coins).forEach(e => add(e.id, e.title, e.xp, { draft: true }));

    // Аксесуари: які вже здобуті і за що даються інші.
    const accessories = {};
    items.forEach(a => {
        if (a.accessory) {
            const step = a.kind === 'tiers' && a.steps.find(t => t.id === a.accessoryAt);
            accessories[a.accessory] = { owned: step ? step.done : a.count > 0, from: a.key, hint: step ? `${a.title} · ${step.label}` : a.title };
        }
        (a.steps || []).filter(t => t.accessory).forEach(t => { accessories[t.accessory] = { owned: t.done, from: a.key, hint: `${a.title} · ${t.label}` }; });
    });

    const unique = [...new Map(events.map(e => [e.id, e])).values()];
    const earned = unique.filter(e => !e.draft && !stored.has(e.id)).map(({ id, title, xp }) => ({ id, title, xp }));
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
