'use strict';

// ===================== Інвестиції: лише підрахунки =====================
// Дані приходять із сервера: операції (суми в доларах на день операції), значення по днях і поточні.

const INVEST_SECTIONS = ['crypto', 'stocks'];

const invIso = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const invSum = (list, pick) => list.reduce((sum, item) => sum + (pick(item) || 0), 0);

function sectionOf(data, assetId) {
    if (assetId === '@crypto') return 'crypto';
    if (assetId === '@stocks') return 'stocks';
    return data.assets.find(a => a.id === assetId)?.section || '';
}

const opsOf = (data, sections) => data.ops.filter(op => sections.includes(sectionOf(data, op.assetId)));
// Гроші, що вийшли з біржі: виведення та дивіденди, які прийшли на гаманець.
const isMoneyOut = op => op.kind === 'withdraw' || (op.kind === 'income' && Boolean(op.account));

const valueNow = (data, sections) => invSum(sections, name => data.sections[name].valueUSD);
const valueOfDay = (row, sections) => invSum(sections, name => name === 'crypto' ? row.cryptoUSD : row.stocksUSD);

// Скільки було вкладено на кінець дня. «Вкладено до обліку» діє з самого початку.
function investedAt(data, sections, day) {
    return invSum(sections, name => {
        const ops = opsOf(data, [name]);
        const upTo = ops.filter(op => op.date <= day);
        const base = data.sections[name].baselineUSD ?? invSum(upTo.filter(op => op.kind === 'start'), op => op.amountUSD);
        return base + invSum(upTo.filter(op => op.kind === 'deposit'), op => op.amountUSD) - invSum(upTo.filter(isMoneyOut), op => op.amountUSD);
    });
}

// Скільки заплачено за те, що з цієї монети чи паперу лишалось на кінець дня.
function assetCostAt(data, assetId, day) {
    let qty = 0;
    let cost = 0;
    data.ops.filter(op => op.assetId === assetId && op.date <= day)
        .map((op, i) => [op, i]).sort((a, b) => a[0].date.localeCompare(b[0].date) || a[1] - b[1])
        .forEach(([op]) => {
            if (op.kind === 'buy' || op.kind === 'start') { qty += op.quantity; cost += op.amountUSD; }
            else if (op.kind === 'sell' && qty > 0) {
                const sold = Math.min(op.quantity, qty);
                cost -= cost / qty * sold;
                qty -= sold;
            }
        });
    return qty > 1e-8 ? cost : 0;
}

// Верхня таблиця розділу: скільки занесено й забрано за період і скільки там грошей.
function periodMoney(data, sections, period, range) {
    if (period.type === 'all') {
        return {
            deposited: invSum(sections, name => data.sections[name].baseUSD + data.sections[name].depositedUSD),
            withdrawn: invSum(sections, name => data.sections[name].withdrawnUSD)
        };
    }
    const [from, to] = [invIso(range.start), invIso(range.end)];
    const inside = opsOf(data, sections).filter(op => op.date >= from && op.date <= to);
    return {
        deposited: invSum(inside.filter(op => op.kind === 'deposit'), op => op.amountUSD),
        withdrawn: invSum(inside.filter(isMoneyOut), op => op.amountUSD)
    };
}

// Прибуток чи збиток за період. Поповнення — не ріст, а виведення — не падіння.
// «Весь час» рахується від вкладеного; інші періоди — від значення на початку.
function periodResult(data, sections, period, range, now = new Date()) {
    const today = invIso(now);
    const live = valueNow(data, sections);
    if (period.type === 'all') {
        const invested = invSum(sections, name => data.sections[name].investedUSD);
        const result = live - invested;
        return { kind: 'all', value: live, result, percent: invested > 0 ? result / invested : null };
    }
    const [from, to] = [invIso(range.start), invIso(range.end)];
    const before = data.daily.filter(row => row.date < from).pop();
    const inside = data.daily.filter(row => row.date >= from && row.date <= to);
    const first = before || inside[0];
    const lastRow = inside[inside.length - 1];
    const end = to >= today && from <= today ? { date: today, value: live } : lastRow && { date: lastRow.date, value: valueOfDay(lastRow, sections) };
    // Без значення на початку порівнювати нема з чим.
    if (!first || !end || first.date >= end.date) return { kind: 'none', value: end ? end.value : null, since: data.daily[0]?.date || today };
    const flows = opsOf(data, sections).filter(op => op.recorded > first.date && op.recorded <= end.date).map(op => op.flowUSD || 0);
    const start = valueOfDay(first, sections);
    const result = end.value - start - invSum(flows, f => f);
    const base = start + invSum(flows, f => Math.max(0, f));
    return { kind: 'period', value: end.value, result, percent: base > 0 ? result / base : null, partial: before ? '' : first.date };
}

// Покупки як «лоти» у порядку дат: з них у банці складається каміння (найстаріше внизу). Вартість лота — частка
// поточної вартості позиції за кількістю, що лишилась від цієї покупки; продажі списують найстаріше першим.
// Сума лотів збігається з вартістю позиції. З endDay — на кінець того дня за записаними значеннями (без запису повертає []).
function jarLots(data, sections, endDay = '', now = new Date()) {
    const row = endDay ? data.daily.filter(r => r.date <= endDay).pop() : null;
    if (endDay && !row) return [];
    const fallback = endDay || invIso(now);
    const byTime = ops => ops.map((op, i) => [op, i]).sort((a, b) => a[0].date.localeCompare(b[0].date) || a[1] - b[1]).map(pair => pair[0]);
    const lots = [];
    const spend = (held, amount) => {
        let left = amount;
        while (left > 1e-9 && held.length) {
            const take = Math.min(held[0].amount, left);
            held[0].amount -= take;
            left -= take;
            if (held[0].amount <= 1e-9) held.shift();
        }
    };
    // Лишок розподіляється так, щоб сума лотів дорівнювала вартості: ліпше трохи зсунути розміри, ніж загубити гроші.
    const share = (held, total, key, cls) => {
        const sum = held.reduce((acc, h) => acc + h.amount, 0);
        if (!sum) return lots.push({ key, cls, date: fallback, value: total });
        held.forEach(h => lots.push({ key, cls, date: h.date, value: total * h.amount / sum }));
    };
    data.assets.filter(a => sections.includes(a.section)).forEach(asset => {
        const total = endDay ? row.values?.[asset.id]?.[0] ?? 0 : asset.archived ? 0 : asset.valueUSD || 0;
        if (!(total > 0)) return;
        const held = [];
        byTime(data.ops.filter(op => op.assetId === asset.id && op.date <= fallback)).forEach(op => {
            if (op.kind === 'buy' || op.kind === 'start') held.push({ date: op.date, amount: op.quantity });
            else if (op.kind === 'sell') spend(held, op.quantity);
        });
        share(held, total, asset.id, asset.cls);
    });
    sections.forEach(name => {
        const total = endDay ? row.values?.['@' + name] ?? 0 : data.sections[name].cashUSD || 0;
        if (!(total > 0.005)) return;
        const held = [];
        let balance = 0;
        byTime(opsOf(data, [name]).filter(op => op.date <= fallback)).forEach(op => {
            const usd = op.amountUSD || 0;
            const before = balance;
            if (op.kind === 'cash') balance = usd;
            else if (op.kind === 'deposit' || op.kind === 'sell' || (op.kind === 'income' && !op.account)) balance += usd;
            else if (op.kind === 'withdraw' || op.kind === 'buy') balance -= usd;
            else return;
            if (balance > before) held.push({ date: op.date, amount: balance - before });
            else spend(held, before - balance);
        });
        share(held, total, '@' + name, 'free');
    });
    return lots.sort((a, b) => a.date.localeCompare(b.date));
}

// Що змінилось за період у кожній позиції (і у вільних грошах): вартість на кінець мінус вартість на початку.
// Продаж не вважається втратою: виручку додаємо назад. Без запису вартості на початку, а також для «Весь час» повертає null.
function periodMoves(data, sections, period, range, now = new Date()) {
    if (period.type === 'all') return null;
    const today = invIso(now);
    const [from, to] = [invIso(range.start), invIso(range.end)];
    const before = data.daily.filter(row => row.date < from).pop();
    const inside = data.daily.filter(row => row.date >= from && row.date <= to);
    const first = before || inside[0];
    const lastRow = inside[inside.length - 1];
    const live = to >= today && from <= today;
    const endDate = live ? today : lastRow && lastRow.date;
    if (!first || !endDate || first.date >= endDate) return null;
    const moves = [];
    data.assets.filter(a => sections.includes(a.section)).forEach(asset => {
        const start = first.values?.[asset.id]?.[0] ?? 0;
        const end = live ? (asset.archived ? 0 : asset.valueUSD || 0) : lastRow.values?.[asset.id]?.[0] ?? 0;
        const sold = invSum(data.ops.filter(op => op.assetId === asset.id && op.kind === 'sell' && op.date > first.date && op.date <= endDate), op => op.amountUSD);
        moves.push({ key: asset.id, cls: asset.cls, asset, delta: end - start + sold });
    });
    sections.forEach(name => {
        const start = first.values?.['@' + name] ?? 0;
        const end = live ? data.sections[name].cashUSD || 0 : lastRow.values?.['@' + name] ?? 0;
        moves.push({ key: '@' + name, cls: 'free', asset: null, delta: end - start });
    });
    return moves;
}

// Зміна однієї монети чи паперу за період: вартість на кінець мінус вартість на початку мінус те, що докуплено (плюс продане).
// Дивіденди — це дохід, тому з результату не віднімаються. Без запису вартості на початку повертає null.
function assetPeriod(data, asset, period, range, now = new Date()) {
    const today = invIso(now);
    if (period.type === 'all') {
        const rate = asset.value ? (asset.valueUSD || 0) / asset.value : 0;
        if (asset.pnl === null || asset.pnl === undefined || !rate) return null;
        const cost = (asset.cost || 0) * rate;
        const result = asset.pnl * rate + (asset.realized || 0) * rate;
        return { result, percent: cost > 0 ? result / cost : null };
    }
    const [from, to] = [invIso(range.start), invIso(range.end)];
    const before = data.daily.filter(row => row.date < from).pop();
    const inside = data.daily.filter(row => row.date >= from && row.date <= to);
    const first = before || inside[0];
    const lastRow = inside[inside.length - 1];
    const end = to >= today && from <= today ? { date: today, value: asset.valueUSD || 0 } : lastRow && { date: lastRow.date, value: lastRow.values?.[asset.id]?.[0] ?? 0 };
    if (!first || !end || first.date >= end.date) return null;
    const start = first.values?.[asset.id]?.[0] ?? 0;
    const moves = data.ops.filter(op => op.assetId === asset.id && op.date > first.date && op.date <= end.date);
    const bought = invSum(moves.filter(op => op.kind === 'buy' || op.kind === 'start'), op => op.amountUSD);
    const sold = invSum(moves.filter(op => op.kind === 'sell'), op => op.amountUSD);
    const result = end.value - start - bought + sold;
    const base = start + bought;
    return { result, percent: base > 0 ? result / base : null };
}

// Скільки чистих грошей занесено в крипту й акції (внесено мінус виведено) за кожну операцію.
function contributions(data, sections = INVEST_SECTIONS) {
    return opsOf(data, sections).filter(op => op.kind === 'deposit' || isMoneyOut(op))
        .map(op => ({ date: op.date, usd: op.kind === 'deposit' ? op.amountUSD || 0 : -(op.amountUSD || 0) }));
}

const addMonths = (day, months) => {
    const date = new Date(day + 'T12:00:00');
    date.setMonth(date.getMonth() + months);
    return invIso(date);
};

// План до цілі: скільки лишилось, скільки треба відкладати, чи вистачає плану і коли буде ціль у нинішньому темпі.
// Ріст вартості не враховується: це лише про те, що ти відкладаєш.
function goalPlan(goal, net, flows, now = new Date()) {
    const today = invIso(now);
    const remaining = Math.max(0, goal.usd - net);
    const plan = Number(goal.monthly) || 0;
    const monthStart = today.slice(0, 8) + '01';
    const thisMonth = invSum(flows.filter(f => f.date >= monthStart && f.date <= today), f => f.usd);
    const prevStart = invIso(new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 2, 1, 12));
    const prevMonth = invSum(flows.filter(f => f.date >= prevStart && f.date < monthStart), f => f.usd);
    // Темп: чисте відкладене за останні 90 днів, але не менше місяця історії.
    const firstDay = flows.length ? flows.map(f => f.date).sort()[0] : today;
    const span = Math.min(90, Math.max(30, (Date.parse(today) - Date.parse(firstDay)) / 864e5));
    const recent = invSum(flows.filter(f => f.date > invIso(new Date(now.getTime() - span * 864e5)) && f.date <= today), f => f.usd);
    const pace = flows.length ? Math.max(0, recent / (span / 30.44)) : 0;
    const eta = remaining > 0 && pace > 0 ? addMonths(today, Math.min(1200, Math.ceil(remaining / pace))) : '';
    const out = { remaining, progress: goal.usd > 0 ? Math.min(1, net / goal.usd) : 0, plan, thisMonth, prevMonth, pace, eta, status: 'done', need: 0, gap: 0 };
    if (remaining <= 0) return out;
    if (!goal.deadline) return { ...out, status: 'nodate' };
    const months = (Date.parse(goal.deadline) - Date.parse(today)) / 864e5 / 30.44;
    if (months <= 0) return { ...out, status: 'overdue', need: remaining };
    out.need = remaining / months;
    if (!plan) return { ...out, status: 'noplan' };
    const ratio = (net + plan * months) / goal.usd;
    out.gap = Math.max(0, out.need - plan);
    out.status = ratio >= 1.1 ? 'ahead' : ratio >= 1 ? 'on' : ratio >= 0.8 ? 'behind' : 'risk';
    return out;
}

// Точки графіка за період: вартість (де вона записана) та вкладене.
function chartSeries(data, sections, period, range, { assetId = '', now = new Date() } = {}) {
    const today = invIso(now);
    const ops = assetId ? data.ops.filter(op => op.assetId === assetId) : opsOf(data, sections);
    const known = ops.map(op => op.date).concat(data.daily.map(row => row.date)).sort();
    let from = period.type === 'all' ? known[0] || today : invIso(range.start);
    const to = invIso(range.end) < today ? invIso(range.end) : today;
    if (from > to) from = to;

    const days = [];
    for (let d = new Date(from + 'T12:00:00'); invIso(d) <= to; d.setDate(d.getDate() + 1)) days.push(invIso(d));
    const step = Math.max(1, Math.ceil(days.length / 60));
    const points = days.filter((day, i) => (days.length - 1 - i) % step === 0);

    const asset = assetId && data.assets.find(a => a.id === assetId);
    const lines = assetId ? [assetId] : sections;
    const liveOf = key => key === assetId ? asset.valueUSD || 0 : data.sections[key].valueUSD;
    const rowValue = (row, key) => key === assetId ? row.values?.[key]?.[0] ?? 0 : valueOfDay(row, [key]);
    const values = Object.fromEntries(lines.map(key => [key, points.map((day, i) => {
        if (day === today) return liveOf(key);
        const previous = i ? points[i - 1] : '';
        const row = data.daily.filter(r => r.date <= day && (previous ? r.date > previous : r.date === day)).pop();
        return row ? rowValue(row, key) : null;
    })]));
    return {
        days: points,
        values,
        invested: points.map(day => assetId ? assetCostAt(data, assetId, day) : investedAt(data, sections, day))
    };
}

// Частки портфеля: кожна монета чи папір і вільні гроші. З day — на кінець того дня за записаними значеннями.
function allocation(data, sections, day = '') {
    let parts;
    if (day) {
        const row = data.daily.filter(r => r.date <= day).pop();
        if (!row) return [];
        const values = row.values || {};
        parts = data.assets.filter(a => sections.includes(a.section) && Array.isArray(values[a.id]) && values[a.id][0] > 0)
            .map(a => ({ key: a.id, name: a.name, cls: a.cls, section: a.section, value: values[a.id][0] }));
        sections.forEach(name => {
            if (values['@' + name] > 0.005) parts.push({ key: '@' + name, name: name === 'crypto' ? 'Вільні на біржі' : 'Вільні в брокера', cls: 'free', section: name, value: values['@' + name] });
        });
    } else {
        parts = data.assets.filter(a => sections.includes(a.section) && !a.archived && a.valueUSD > 0)
            .map(a => ({ key: a.id, name: a.name, cls: a.cls, section: a.section, value: a.valueUSD }));
        sections.forEach(name => {
            const cash = data.sections[name].cashUSD;
            if (cash > 0.005) parts.push({ key: '@' + name, name: name === 'crypto' ? 'Вільні на біржі' : 'Вільні в брокера', cls: 'free', section: name, value: cash });
        });
    }
    const total = invSum(parts, p => p.value);
    return parts.sort((a, b) => b.value - a.value).map(p => ({ ...p, share: total ? p.value / total : 0 }));
}

if (typeof module !== 'undefined') module.exports = { sectionOf, opsOf, investedAt, assetCostAt, periodMoney, periodResult, periodMoves, jarLots, chartSeries, allocation, assetPeriod, contributions, goalPlan };
