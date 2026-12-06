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

if (typeof module !== 'undefined') module.exports = { sectionOf, opsOf, investedAt, assetCostAt, periodMoney, periodResult, chartSeries, allocation };
