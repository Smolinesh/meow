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

// Усе про гроші місяця: витрати, дохід, що лишилось, і порівняння з попереднім.
function recapSpending({ spent, prevSpent, income }, parentOf) {
    const total = spent.reduce((sum, tx) => sum + Number(tx.amount), 0);
    const before = prevSpent.reduce((sum, tx) => sum + Number(tx.amount), 0);
    const earned = income.reduce((sum, tx) => sum + Number(tx.amount), 0);
    return {
        total, before, earned,
        change: recapChange(total, before),
        left: earned - total,
        categories: recapCategories(spent, prevSpent, parentOf)
    };
}

// Скільки чистих грошей занесено в інвестиції за місяць (з contributions) і чи вистачило на потрібне.
function recapInvested(flows, from, to, need = 0) {
    const usd = flows.filter(f => f.date >= from && f.date <= to).reduce((sum, f) => sum + f.usd, 0);
    return { usd, need, met: need > 0 ? usd >= need : null };
}

if (typeof module !== 'undefined') module.exports = { recapChange, recapCategories, recapSpending, recapInvested };
