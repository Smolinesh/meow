'use strict';

// ===================== Підсумок місяця: лише підрахунки =====================
// Порівнюємо витрати минулого місяця з тим, що було перед ним, і дивимось, скільки відкладено в інвестиції.

// Зміна відносно попереднього значення: частка (0,12 = на 12% більше) або null, якщо порівнювати нема з чим.
const recapChange = (value, before) => before > 0 ? (value - before) / before : null;

// Топ категорій: батьківська категорія → сума цього місяця, сума попереднього й зміна. Лишаємо перші `limit`.
// Операції — масиви {category, amount}; parentOf дістає батьківську категорію з назви.
function recapCategories(current, before, parentOf, limit = 3) {
    const sum = list => {
        const totals = new Map();
        list.forEach(tx => totals.set(parentOf(tx.category), (totals.get(parentOf(tx.category)) || 0) + Number(tx.amount)));
        return totals;
    };
    const [now, prev] = [sum(current), sum(before)];
    return [...now].sort((a, b) => b[1] - a[1]).slice(0, limit)
        .map(([name, value]) => ({ name, value, before: prev.get(name) || 0, change: recapChange(value, prev.get(name) || 0) }));
}

// Що вважається потребою у правилі 50/30/20 і що фіксованим. Рядок без підкатегорії охоплює всю категорію.
const RECAP_NEEDS = ['Житло', 'Їжа: Магазини', 'Транспорт: Громадський', 'Підписки: Зв\'язок'];
const RECAP_FIXED = ['Житло: Оренда', 'Транспорт: Громадський', 'Підписки: Зв\'язок'];
const recapIn = (category, list) => list.some(item => category === item || String(category).indexOf(item + ': ') === 0);
const recapSum = list => list.reduce((sum, tx) => sum + Number(tx.amount), 0);

// Усе про гроші місяця: витрати, дохід, що лишилось, норма заощаджень, 50/30/20 і фіксоване. days — днів у місяці.
function recapSpending({ spent, prevSpent, income, days = 30 }, parentOf) {
    const total = recapSum(spent);
    const before = recapSum(prevSpent);
    const earned = recapSum(income);
    const needs = recapSum(spent.filter(tx => recapIn(tx.category, RECAP_NEEDS)));
    const fixed = recapSum(spent.filter(tx => recapIn(tx.category, RECAP_FIXED)));
    const share = value => earned > 0 ? value / earned : null;
    const left = earned - total;
    return {
        total, before, earned, left,
        change: recapChange(total, before),
        categories: recapCategories(spent, prevSpent, parentOf, 5),
        needs, wants: total - needs, needsShare: share(needs), wantsShare: share(total - needs),
        saved: left, rate: share(left),
        fixed, variable: total - fixed, fixedShare: total > 0 ? fixed / total : 0,
        perDay: days > 0 ? (total - fixed) / days : 0
    };
}

// Скільки чистих грошей занесено в інвестиції за місяць (з contributions) і чи вистачило на потрібне.
function recapInvested(flows, from, to, need = 0) {
    const usd = flows.filter(f => f.date >= from && f.date <= to).reduce((sum, f) => sum + f.usd, 0);
    return { usd, need, met: need > 0 ? usd >= need : null };
}

if (typeof module !== 'undefined') module.exports = { recapChange, recapCategories, recapSpending, recapInvested };
