'use strict';

// ===================== Інвестиції: екрани піддодатка =====================
// Підрахунки лежать в invest-math.js, завантаження даних і досягнення — у capital.js.

const ASSET_CLASS_UI = {
    cash: { label: 'Готівка', icon: 'cash', color: '#23854c' },
    account: { label: 'Рахунок', icon: 'bank', color: '#2b57a8' },
    bond: { label: 'Облігації', icon: 'paper', color: '#6d727c' },
    etf: { label: 'ETF / фонд', icon: 'trend', color: '#4a63cf' },
    stock: { label: 'Акція', icon: 'trend', color: '#8855cc' },
    crypto: { label: 'Крипта', icon: 'coin', color: '#d6701a' },
    other: { label: 'Інше', icon: 'box', color: '#6d727c' }
};
const CURRENCIES = ['PLN', 'USD', 'EUR', 'UAH', 'GBP', 'CHF'];
const PRICE_SOURCE = { live: 'біржова ціна', last: 'остання відома ціна', manual: 'ціна вручну', cost: 'ціни немає, рахую за купівлею', unit: '' };
const COINS = ['BTC', 'ETH', 'SOL'];
const NEW_ASSET = '+';

const SECTION_UI = {
    crypto: { tab: 'inv-crypto', title: 'Крипта', icon: 'coin', color: '#d6701a', classes: ['crypto'], free: 'Вільні на біржі', to: 'на біржу', from: 'з біржі', held: 'Монети', newOne: '＋ Нова монета', currency: 'USD' },
    stocks: { tab: 'inv-stocks', title: 'Акції', icon: 'trend', color: '#4a63cf', classes: ['etf', 'stock', 'other'], free: 'Вільні в брокера', to: 'брокеру', from: 'від брокера', held: 'Папери', newOne: '＋ Новий папір', currency: 'PLN' }
};
const STOCK_GROUPS = { etf: 'ETF і фонди', stock: 'Акції', other: 'Інше' };
const PIE_COLORS = ['#4a63cf', '#d6701a', '#138a7a', '#8855cc', '#cf4283', '#a3760a', '#1f86b8', '#d0443a', '#8a6850', '#727780'];
const INVESTED_COLOR = '#8b8f96';

const invUi = { charts: [], statsSection: 'crypto', subMode: 'stats', op: null, value: null, stale: false };

const usdRate = () => capUi.data?.fx.rates.USD || 0;
const plnHint = value => usdRate() ? `≈ ${money(Math.round(value * usdRate()))}` : '';
const END_OF_PERIOD = { day: 'На кінець дня', week: 'На кінець тижня', month: 'На кінець місяця', year: 'На кінець року' };
const pastRange = range => range.end < startOfDay(new Date());
const inRange = (day, range) => day >= isoDay(range.start) && day <= isoDay(range.end);
const actionButton = (action, text, extra = 'text-sumink bg-sumsoft', section = '') =>
    `<button type="button" data-inv-action="${action}" data-section="${section}" class="py-3 text-sm font-semibold rounded-xl ${extra}">${text}</button>`;

// ---------- Графіки ----------

function drawInvChart(id, config) {
    if (window.Chart && $(id)) invUi.charts.push(new Chart($(id), config));
}

const legendItem = (color, label, dashed = false) => `<span class="flex items-center gap-1.5"><span class="inline-block w-4 ${dashed ? 'border-t-2 border-dashed' : 'h-[3px] rounded-full'}" style="${dashed ? 'border-color' : 'background-color'}: ${color}"></span>${label}</span>`;

const lineChartHtml = (id, legend, note = '') => `
    <div class="flex flex-wrap gap-3 text-[11px] text-sumtext">${legend}</div>
    <div class="relative h-52"><canvas id="${id}"></canvas></div>
    ${note ? `<p class="text-[11px] text-sumtext">${note}</p>` : ''}`;

function drawLines(id, series, lines) {
    const long = series.days.length && series.days[0].slice(0, 4) !== series.days[series.days.length - 1].slice(0, 4);
    const labels = series.days.map(day => long ? `${day.slice(5, 7)}.${day.slice(2, 4)}` : `${day.slice(8, 10)}.${day.slice(5, 7)}`);
    drawInvChart(id, {
        type: 'line',
        data: {
            labels,
            datasets: lines.map(line => {
                const points = line.data.filter(v => v !== null).length;
                return {
                    label: line.label, data: line.data, borderColor: line.color, backgroundColor: line.color,
                    borderWidth: 2, borderDash: line.dashed ? [6, 4] : [], spanGaps: true, tension: 0,
                    pointRadius: !line.dashed && points < 12 ? 3 : 0, pointHitRadius: 12
                };
            })
        },
        options: {
            maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
            plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${usd(ctx.parsed.y)}` } } },
            scales: {
                x: { ticks: { color: '#a6abc3', maxTicksLimit: 5, maxRotation: 0 }, grid: { display: false } },
                y: { beginAtZero: true, ticks: { color: '#a6abc3', maxTicksLimit: 5, callback: v => usd(v) }, grid: { color: '#3a3f56' } }
            }
        }
    });
}

function pieHtml(id, parts, colors = parts.map((p, i) => PIE_COLORS[i % PIE_COLORS.length])) {
    const rows = parts.map((part, i) => `
        <div class="flex justify-between items-center gap-3 text-sm">
            <span class="flex items-center gap-2 min-w-0"><span class="w-2.5 h-2.5 shrink-0 rounded-full" style="background-color: ${colors[i]}"></span><span class="text-sumink truncate">${esc(part.name)}</span></span>
            <span class="shrink-0 text-sumtext">${usd(part.value)} · <b class="text-sumink">${percent(part.share)}</b></span>
        </div>`).join('');
    return `<div class="relative w-44 h-44 mx-auto"><canvas id="${id}"></canvas></div><div class="space-y-2">${rows}</div>`;
}

function drawPie(id, parts, colors = parts.map((p, i) => PIE_COLORS[i % PIE_COLORS.length])) {
    drawInvChart(id, {
        type: 'doughnut',
        data: { labels: parts.map(p => p.name), datasets: [{ data: parts.map(p => p.value), backgroundColor: colors, borderWidth: 0, spacing: parts.length > 1 ? 3 : 0 }] },
        options: { maintainAspectRatio: false, animation: false, cutout: '68%', plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => `${ctx.label}: ${usd(ctx.parsed)}` } } } }
    });
}

// ---------- Загальний рендер ----------

function renderInvest() {
    const tab = state.tab;
    if (tab === 'asset') return renderAsset();
    if (!INVEST_TABS[tab] && tab !== 'invstats') return;
    const body = $(tab === 'invstats' ? 'inv-stats-body' : `${tab}-body`);
    $('btn-add-invest').classList.toggle('invisible', !(capUi.data && INVEST_TABS[tab] && tab !== 'inv-cushion'));
    // Поки вписуєш суму в подушку, екран не перемальовуємо, щоб не збити клавіатуру.
    if (tab === 'inv-cushion' && document.activeElement?.tagName === 'INPUT' && body.contains(document.activeElement)) {
        invUi.stale = true;
        return;
    }
    invUi.stale = false;
    invUi.charts.splice(0).forEach(chart => chart.destroy());
    if (!capUi.data) {
        body.innerHTML = `<p class="text-sm text-sumtext text-center mt-10 px-4">${capitalMessage()}</p>`;
        return;
    }
    if (tab === 'inv-capital') renderTotal(body, capUi.data);
    else if (tab === 'inv-cushion') renderCushion(body, capUi.data);
    else if (tab === 'invstats') renderStats(body, capUi.data);
    else renderSection(body, capUi.data, tab === 'inv-crypto' ? 'crypto' : 'stocks');
}

function warningsHtml(data) {
    const lines = [];
    if (data.totals.missing.length) lines.push(`Без курсу, тому не пораховано: ${esc(data.totals.missing.join(', '))}`);
    if (!usdRate()) lines.push('Курс долара зараз недоступний.');
    return lines.map(text => `<p class="text-[11px] text-sumwarn text-center">${text}</p>`).join('');
}

// ---------- Капітал ----------

const arrowOf = value => value > 0.005 ? '▲ ' : value < -0.005 ? '▼ ' : '';

// Зміна за період у маленькій плашці: сума, відсоток і з якого часу.
function changeChipHtml(result) {
    if (result.kind === 'none') return '<p class="text-[11px] leading-tight text-sumtext max-w-[9rem]">Зміна з’явиться, коли набереться даних</p>';
    const share = result.percent === null ? '' : ` · ${percentText(result.percent)}`;
    const when = result.kind === 'all' ? 'за весь час' : result.partial ? `з ${dayText(result.partial).slice(0, 5)}` : 'за період';
    return `<div class="bg-sumcard rounded-2xl px-3 py-2 text-center"><p class="text-sm font-bold whitespace-nowrap ${pnlColor(result.result)}">${arrowOf(result.result)}${usd(Math.abs(result.result))}${share}</p><p class="text-[10px] text-sumtext">${when}</p></div>`;
}

function changeHtml(result) {
    if (result.kind === 'none') {
        return `<p class="text-xs text-sumtext">Значення по днях записуються з ${dayText(result.since)}. Зміна за цей період з’явиться, коли набереться даних.</p>`;
    }
    const share = result.percent === null ? '' : ` (${percentText(result.percent)})`;
    const when = result.kind === 'all' ? 'за весь час' : result.partial ? `з ${dayText(result.partial)}` : 'за період';
    return `<p class="text-lg font-bold ${pnlColor(result.result)}">${signedUsd(result.result)}${share}</p><p class="text-[11px] text-sumtext">${when} · поповнення й виведення не рахуються як ріст</p>`;
}

// Низька головна картка: підпис, сума і гроші зліва, зміна справа.
function compactHero(color, label, value, result) {
    return `<div class="p-4 rounded-[24px] text-white flex items-center justify-between gap-3" style="${heroStyle(color)}">
        <div class="min-w-0"><p class="text-xs font-medium opacity-90">${label}</p>
            <p class="text-[34px] leading-tight font-bold">${value === null ? '—' : usd(value)}</p>
            <p class="text-xs opacity-90">${value === null ? '' : plnHint(value)}</p></div>
        <div class="shrink-0">${changeChipHtml(result)}</div>
    </div>`;
}

const PLAN_STATUS = {
    done: ['🏆 Переможено', 'text-sumgood'], ahead: ['🚀 Випереджаєш', 'text-sumgood'], on: ['✅ За планом', 'text-sumgood'],
    behind: ['⚠️ Відстаєш', 'text-sumwarn'], risk: ['🔥 Не встигаєш', 'text-sumbad'], overdue: ['⏰ Термін минув', 'text-sumbad'],
    noplan: ['Постав план', 'text-sumtext'], nodate: ['Постав дату', 'text-sumtext']
};
const monthYear = day => `${UK_MONTHS_NOM[Number(day.slice(5, 7)) - 1].toLowerCase()} ${day.slice(0, 4)}`;

function planAdvice(goal, plan) {
    const need = usd(Math.ceil(plan.need));
    const until = goal.deadline ? dayText(goal.deadline) : '';
    return {
        done: 'Ціль досягнута. Можна ставити нову.',
        nodate: 'Постав дату цілі, і я порахую, скільки треба відкладати.',
        overdue: `Дата минула, лишилось ${usd(plan.remaining)}. Зсунь дату або суму.`,
        noplan: `Щоб встигнути до ${until}, треба ${need} на місяць. Постав свій план.`,
        on: `До ${until} достатньо ${need} на місяць, твій план ${usd(plan.plan)}.`,
        ahead: `До ${until} достатньо ${need} на місяць, а ти плануєш ${usd(plan.plan)}.`,
        behind: `Щоб встигнути до ${until}, треба ${need} на місяць, на ${usd(Math.ceil(plan.gap))} більше за план.`,
        risk: `Щоб встигнути до ${until}, треба ${need} на місяць, на ${usd(Math.ceil(plan.gap))} більше за план.`
    }[plan.status];
}

// Ціль як бос: його «здоров’я» спадає, коли капітал росте. Тут же видно, чи тримаєшся плану.
function goalCardHtml(data) {
    const goals = data.settings.goals;
    const net = data.totals.netUSD || 0;
    const index = Math.max(0, goals.findIndex(g => net < g.usd));
    const goal = goals[index === -1 ? 0 : index] || goals[goals.length - 1];
    if (!goal) return '';
    const plan = goalPlan(goal, net, contributions(data));
    const [statusText, statusColor] = PLAN_STATUS[plan.status];
    const color = index === 0 ? '#8855cc' : '#cf4283';
    const cell = (label, value, tone = 'text-sumink') => `<div class="bg-sumbg rounded-xl px-3 py-2"><p class="text-[10px] text-sumtext">${label}</p><p class="text-sm font-bold ${tone} leading-tight">${value}</p></div>`;
    const onPace = plan.plan > 0 && plan.thisMonth >= plan.plan;
    return `<div data-inv-action="goals" role="button" tabindex="0" class="p-4 rounded-[20px] border space-y-3 cursor-pointer active:opacity-80" style="${tintStyle(color)}">
        <div class="flex items-center gap-3">
            ${bossArt(color, plan.status === 'done')}
            <div class="min-w-0 flex-1"><p class="text-sm font-bold text-sumink truncate">${esc(goal.title)}</p>
                <p class="text-[11px] text-sumtext">${usd(goal.usd)} · ${goal.deadline ? `до ${dayText(goal.deadline)}` : 'без дати'}</p></div>
            <span class="shrink-0 text-xs font-bold ${statusColor}">${statusText}</span>
        </div>
        <div class="space-y-1">
            <div class="flex justify-between text-[11px] text-sumtext"><span>Здоров’я боса ${Math.round((1 - plan.progress) * 100)}%</span><span>лишилось ${usd(plan.remaining)}</span></div>
            ${bar(1 - plan.progress, '#d0443a')}
        </div>
        <div class="grid grid-cols-2 gap-2">
            ${cell('План на місяць', plan.plan > 0 ? usd(plan.plan) : '—')}
            ${cell('Цього місяця', usd(plan.thisMonth), plan.plan > 0 ? (onPace ? 'text-sumgood' : 'text-sumink') : 'text-sumink')}
            ${cell('Твій темп', plan.pace > 0 ? `${usd(Math.round(plan.pace))}/міс` : '—')}
            ${cell('Ціль у такому темпі', plan.eta ? monthYear(plan.eta) : '—')}
        </div>
        <p class="text-[11px] text-sumtext leading-snug">${planAdvice(goal, plan)} Ріст вартості не враховано.</p>
    </div>`;
}

function renderTotal(body, data) {
    const range = periodRange(capUi.period);
    const result = periodResult(data, INVEST_SECTIONS, capUi.period, range);
    const past = pastRange(range);
    // У минулому періоді показуємо стан на його кінець, а не сьогоднішній.
    const total = past ? result.value : data.totals.netUSD;
    const used = INVEST_SECTIONS.some(name => data.sections[name].used);
    if (!used) {
        body.innerHTML = heroCard('#5154d4', `<p class="text-lg font-semibold">Тут поки порожньо</p>
            <p class="text-[13px] leading-relaxed">Натисни «+» і запиши перше поповнення біржі чи брокера або купівлю. Подушка рахується окремо і сюди не входить.</p>`) + goalCardHtml(data);
        return;
    }
    const sectionValue = name => past ? periodResult(data, [name], capUi.period, range).value : data.sections[name].valueUSD;
    const values = Object.fromEntries(INVEST_SECTIONS.map(name => [name, sectionValue(name)]));
    const sum = INVEST_SECTIONS.reduce((acc, name) => acc + (values[name] || 0), 0);
    const tiles = INVEST_SECTIONS.map(name => {
        const ui = SECTION_UI[name];
        const value = values[name];
        const share = sum > 0 ? value / sum : 0;
        return `<button type="button" data-inv-go="${ui.tab}" class="rounded-[18px] p-3 text-left space-y-1.5 text-white active:opacity-80" style="${heroStyle(ui.color)}">
            <span class="flex justify-between items-center text-xs font-semibold"><span class="flex items-center gap-1.5">${iconSvg(ui.icon, '#ffffff', 18)}${ui.title}</span><span>${(share * 100).toFixed(0)}%</span></span>
            <span class="block text-base font-bold">${value === null ? '—' : usd(value)}</span>
            <span class="block w-full bg-white/30 rounded-full h-[4px]"><span class="block h-[4px] rounded-full bg-white" style="width: ${Math.max(0, Math.min(100, share * 100))}%"></span></span>
        </button>`;
    }).join('');

    body.innerHTML = [
        periodBarHtml('invest'),
        compactHero('#5154d4', past ? END_OF_PERIOD[capUi.period.type] || 'На кінець періоду' : 'Капітал зараз', total, result),
        warningsHtml(data),
        goalCardHtml(data),
        `<div class="grid grid-cols-2 gap-3">${tiles}</div>`,
        `<div class="grid">${actionButton('chart', '📈 Графік і склад', 'text-sumink bg-sumcard')}</div>`
    ].join('');
}

// ---------- Крипта й акції ----------

const sectionAssets = (data, name) => data.assets.filter(a => a.section === name && !a.archived);

function statCell(label, value, hint = '', color = 'text-sumink') {
    return `<div class="bg-sumcard rounded-2xl p-3"><p class="text-[11px] text-sumtext">${label}</p><p class="text-lg font-bold ${color} leading-tight mt-0.5">${value}</p><p class="text-[11px] text-sumtext leading-tight">${hint}</p></div>`;
}

function statsTableHtml(data, name, range) {
    const stats = data.sections[name];
    const flows = periodMoney(data, [name], capUi.period, range);
    const result = periodResult(data, [name], capUi.period, range);
    const past = pastRange(range);
    const value = past ? result.value : stats.valueUSD;
    const resultCell = result.kind === 'none'
        ? statCell('Результат', '—', 'ще немає даних')
        : statCell('Результат', signedUsd(result.result), result.percent === null ? '' : percentText(result.percent), pnlColor(result.result));
    const notes = [
        capUi.period.type !== 'all' ? `Вкладено за весь час: <b>${usd(stats.investedUSD)}</b>` : `Вкладено мінус виведено: <b>${usd(stats.investedUSD)}</b>`,
    ].filter(Boolean).join(' · ');
    return heroCard(SECTION_UI[name].color, `<div class="grid grid-cols-2 gap-2">
            ${statCell('Вкладено', usd(flows.deposited), plnHint(flows.deposited))}
            ${statCell('Виведено', usd(flows.withdrawn), plnHint(flows.withdrawn))}
            ${statCell(past ? END_OF_PERIOD[capUi.period.type] || 'На кінець періоду' : 'Зараз', value === null ? '—' : usd(value), value === null ? 'не записано' : plnHint(value))}
            ${resultCell}
        </div>
        <p class="text-[11px] text-center">${notes}</p>`);
}

const donutColors = (data, parts) => parts.map((part, i) => part.cls === 'free' ? '#23854c'
    : coinColor(data.assets.find(a => a.id === part.key) || { name: part.name }, PIE_COLORS[i % PIE_COLORS.length]));

// Бублик із сумою посередині, як у статистиці витрат.
function donutHtml(id, label, value) {
    return `<div class="relative w-56 h-56 mx-auto"><canvas id="${id}"></canvas>
        <div class="absolute inset-0 flex flex-col items-center justify-center pointer-events-none"><span class="text-[11px] font-semibold uppercase tracking-wider text-sumtext">${label}</span><span class="text-2xl font-bold text-sumink">${value === null ? '—' : usd(value)}</span></div></div>`;
}

function drawDonut(id, parts, colors) {
    drawInvChart(id, {
        type: 'doughnut',
        data: { labels: parts.map(p => p.name), datasets: [{ data: parts.map(p => p.value), backgroundColor: colors, borderWidth: 0, spacing: parts.length > 1 ? 6 : 0 }] },
        options: { maintainAspectRatio: false, animation: false, cutout: '75%', layout: { padding: 4 }, plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => `${ctx.label}: ${usd(ctx.parsed)}` } } } }
    });
}

// Картка монети чи паперу: значок, назва, вартість, частка і зміна за період, як у витратах.
function holdingCardHtml(data, part, color, change, past) {
    const asset = data.assets.find(a => a.id === part.key) || { id: part.key, name: part.name, cls: part.cls };
    const sub = past || !asset.qty ? ASSET_CLASS_UI[asset.cls]?.label || '' : `${num(asset.qty, 8)} · сер. ${money(asset.average, asset.currency)}`;
    const delta = change ? ` · <span class="${pnlColor(change.result)}">${arrowOf(change.result)}${usd(Math.abs(change.result))}</span>` : '';
    return `<button type="button" data-asset="${esc(asset.id)}" class="w-full p-3.5 rounded-[20px] border text-left active:opacity-70" style="${tintStyle(color)}">
        <span class="flex justify-between items-center gap-3 mb-2">
            <span class="flex items-center gap-3 min-w-0">${coinTile(asset, color, 42)}<span class="min-w-0"><span class="block font-semibold text-sumink text-sm truncate">${esc(asset.name)}</span><span class="block text-[11px] text-sumtext truncate">${sub}</span></span></span>
            <span class="text-right shrink-0"><span class="block text-sm font-bold text-sumink">${usd(part.value)}</span><span class="block text-[11px] font-semibold text-sumtext mt-0.5">${percent(part.share)}${delta}</span></span>
        </span>
        ${bar(part.share, color)}
    </button>`;
}

function freeCashHtml(data, name, part, past) {
    const ui = SECTION_UI[name];
    const value = past ? part?.value || 0 : data.sections[name].cashUSD;
    if (past && !part) return '';
    const inner = `<span class="flex items-center gap-3 text-sumink font-medium">${solidTile('cash', '#23854c', 40)}${ui.free}</span><span class="text-sumink font-bold">${usd(value)}${past ? '' : ' <span class="text-sumtext font-normal">✎</span>'}</span>`;
    return past
        ? `<div class="w-full px-3.5 py-3 rounded-[20px] border flex justify-between items-center text-sm" style="${tintStyle('#23854c')}">${inner}</div>`
        : `<button type="button" data-inv-action="cash" data-section="${name}" class="w-full px-3.5 py-3 rounded-[20px] border flex justify-between items-center text-sm active:opacity-70" style="${tintStyle('#23854c')}">${inner}</button>`;
}

function opLabel(data, op) {
    if (op.assetId.startsWith('@')) return { deposit: 'Поповнення', withdraw: 'Виведення', baseline: 'Вкладено до обліку', cash: 'Виставлено вільні гроші' }[op.kind];
    const asset = data.assets.find(a => a.id === op.assetId);
    const income = asset?.cls === 'crypto' ? 'Дохід' : 'Дивіденди';
    const kind = { start: 'Вже маю', buy: 'Купівля', sell: 'Продаж', income, set: 'Залишок', move: 'З банку', deposit: 'Поповнення', withdraw: 'Зняття' }[op.kind];
    return `${kind} · ${asset ? asset.name : 'актив'}`;
}

// Куди пішли чи звідки взялися гроші цієї операції (разом із пов'язаним поповненням чи виведенням).
function moneyTrail(data, op) {
    const children = data.ops.filter(o => o.parent === op.id);
    const wallet = [op, ...children].find(o => o.account);
    const parts = [];
    if (wallet) {
        const out = ['deposit', 'buy', 'move'].includes(wallet.kind);
        parts.push(`${wallet.txId ? '🔗 ' : ''}${out ? 'з' : 'на'} ${ACCOUNTS[wallet.account]?.label || wallet.account} ${money(wallet.amountPLN)}`);
    }
    children.filter(o => !o.account).forEach(o => parts.push(o.kind === 'deposit' ? `поповнення ${usd(o.amountUSD)}` : 'гроші забрано'));
    return parts;
}

// Колір смужки операції: куплене й внесене, продане й забране, отриманий дохід.
const OP_COLORS = { deposit: '#4a63cf', buy: '#4a63cf', start: '#8855cc', move: '#138a7a', income: '#23854c', sell: '#d6701a', withdraw: '#d6701a' };

function opRowHtml(data, op) {
    const asset = data.assets.find(a => a.id === op.assetId);
    const currency = op.currency || asset?.currency || 'PLN';
    const quantity = asset && !asset.unit && op.quantity ? `${num(op.quantity, 8)} · ` : '';
    const detail = [dayText(op.date), ...moneyTrail(data, op), op.note].filter(Boolean).map(esc).join(' · ');
    const tone = OP_COLORS[op.kind] || '#6d727c';
    return `
    <div class="flex justify-between items-center gap-3 rounded-2xl border px-4 py-3" style="${tintStyle(tone)}; border-left: 4px solid ${tone}">
        <div class="min-w-0 flex-1">
            <p class="text-sm font-semibold text-sumink truncate">${esc(opLabel(data, op))}</p>
            <p class="text-[11px] text-sumtext">${quantity}${detail}</p>
        </div>
        <div class="flex items-center gap-1 shrink-0">
            <div class="text-right"><p class="text-sm font-bold text-sumink">${money(op.amount, currency)}</p>${currency === 'USD' || !op.amountUSD ? '' : `<p class="text-[11px] text-sumtext">${usd(op.amountUSD)}</p>`}</div>
            <button type="button" data-op="${esc(op.id)}" aria-label="Видалити" class="text-sumbad px-2 py-2">✕</button>
        </div>
    </div>`;
}

// Нові зверху; пов'язане поповнення чи виведення показується всередині своєї операції.
function sortedOps(data, ops) {
    return ops.filter(op => !op.parent || !data.ops.some(o => o.id === op.parent))
        .map((op, i) => [op, i]).sort((a, b) => b[0].date.localeCompare(a[0].date) || b[1] - a[1]).map(pair => pair[0]);
}

function renderSection(body, data, name) {
    const ui = SECTION_UI[name];
    const range = periodRange(capUi.period);
    const result = periodResult(data, [name], capUi.period, range);
    const past = pastRange(range);
    const value = past ? result.value : data.sections[name].valueUSD;
    const label = past ? END_OF_PERIOD[capUi.period.type] || 'На кінець періоду' : ui.title;
    const hero = compactHero(ui.color, label, value, data.sections[name].used ? result : { kind: 'none' });
    if (!data.sections[name].used) {
        body.innerHTML = [periodBarHtml('invest'), hero, '<p class="text-xs text-sumtext px-1">Поки порожньо. Натисни «+» і запиши перше поповнення.</p>'].join('');
        return;
    }
    const parts = allocation(data, [name], past ? invIso(range.end) : '');
    const colors = donutColors(data, parts);
    const cards = [];
    let free = '';
    parts.forEach((part, i) => {
        if (part.cls === 'free') return void (free = freeCashHtml(data, name, part, past));
        const asset = data.assets.find(a => a.id === part.key);
        cards.push(holdingCardHtml(data, part, colors[i], asset ? assetPeriod(data, asset, capUi.period, range) : null, past));
    });
    if (!past && !free) free = freeCashHtml(data, name, null, false);
    const count = opsOf(data, [name]).filter(op => capUi.period.type === 'all' || inRange(op.date, range)).length;
    body.innerHTML = [
        periodBarHtml('invest'),
        hero,
        warningsHtml(data),
        `<div class="grid grid-cols-2 gap-3">${actionButton('stats', '📈 Графік і підсумки', 'text-white bg-sumacc', name)}${actionButton('history', `🕘 Історія${count ? ` · ${count}` : ''}`, 'text-sumink bg-sumcard', name)}</div>`,
        parts.length ? card(donutHtml(`inv-donut-${name}`, ui.title, value), '!py-5') : '',
        `<div class="space-y-2">${cards.join('')}${free}</div>`
    ].join('');
    if (parts.length) drawDonut(`inv-donut-${name}`, parts, colors);
}

// ---------- Історія операцій ----------

const openHistory = name => openStats(name, 'history');

function renderHistory(body, data, name) {
    $('sub-header-title').textContent = `Історія · ${SECTION_UI[name].title}`;
    const range = periodRange(capUi.period);
    const ops = sortedOps(data, opsOf(data, [name]).filter(op => capUi.period.type === 'all' || inRange(op.date, range)));
    body.innerHTML = [
        periodBarHtml('invest'),
        heading('Операції', ops.length ? String(ops.length) : ''),
        ops.length ? `<div class="space-y-2">${ops.map(op => opRowHtml(data, op)).join('')}</div>`
            : `<p class="text-xs text-sumtext px-1">${capUi.period.type === 'all' ? 'Ще немає операцій.' : 'За цей період операцій немає.'}</p>`
    ].join('');
}

// ---------- Статистика розділу ----------

function openStats(name, mode = 'stats') {
    invUi.statsSection = name;
    invUi.subMode = mode;
    capUi.coin = '';
    state.subView = { type: 'invstats', name, back: name === 'total' ? 'inv-capital' : SECTION_UI[name].tab };
    switchTab('invstats');
}

function renderCapitalChart(body, data) {
    $('sub-header-title').textContent = 'Графік і склад';
    const range = periodRange(capUi.period);
    const result = periodResult(data, INVEST_SECTIONS, capUi.period, range);
    const past = pastRange(range);
    const series = chartSeries(data, INVEST_SECTIONS, capUi.period, range);
    const parts = allocation(data, INVEST_SECTIONS, past ? invIso(range.end) : '');
    const colors = donutColors(data, parts);
    body.innerHTML = [
        periodBarHtml('invest'),
        card(changeHtml(result), 'text-center !space-y-1'),
        card(`<h2 class="text-sm font-medium text-sumink">Динаміка</h2>` + lineChartHtml('inv-line',
            legendItem(INVESTED_COLOR, 'Вкладено', true) + INVEST_SECTIONS.map(name => legendItem(SECTION_UI[name].color, SECTION_UI[name].title)).join(''),
            data.daily.length < 3 ? 'Вартість по днях накопичується від сьогодні, тому спершу тут буде лише кілька точок.' : '')),
        parts.length ? card(`<h2 class="text-sm font-medium text-sumink">Склад</h2>` + pieHtml('inv-pie', parts, colors)) : ''
    ].join('');
    drawLines('inv-line', series, INVEST_SECTIONS.map(name => ({ label: SECTION_UI[name].title, color: SECTION_UI[name].color, data: series.values[name] }))
        .concat({ label: 'Вкладено', color: INVESTED_COLOR, dashed: true, data: series.invested }));
    if (parts.length) drawPie('inv-pie', parts, colors);
}

function renderStats(body, data) {
    const name = invUi.statsSection;
    if (name === 'total') return renderCapitalChart(body, data);
    if (invUi.subMode === 'history') return renderHistory(body, data, name);
    const ui = SECTION_UI[name];
    $('sub-header-title').textContent = `Графік · ${ui.title}`;
    const range = periodRange(capUi.period);
    const assets = sectionAssets(data, name).filter(a => data.ops.some(o => o.assetId === a.id));
    if (!assets.some(a => a.id === capUi.coin)) capUi.coin = '';
    const coin = assets.find(a => a.id === capUi.coin);
    const series = chartSeries(data, [name], capUi.period, range, { assetId: capUi.coin });
    const chips = [{ id: '', name: 'Усе' }, ...assets].map(a =>
        `<button type="button" data-coin="${esc(a.id)}" class="px-3 py-1.5 text-xs font-semibold rounded-lg ${a.id === capUi.coin ? 'bg-sumacc text-white' : 'bg-sumbg text-sumtext'}">${esc(a.name)}</button>`).join('');

    const inPeriod = opsOf(data, [name]).filter(op => capUi.period.type === 'all' || inRange(op.date, range));
    const count = kind => inPeriod.filter(op => op.kind === kind).length;
    const counts = [['deposit', 'поповнень'], ['buy', 'купівель'], ['sell', 'продажів'], ['withdraw', 'виведень']]
        .map(([kind, label]) => `${label}: ${count(kind)}`).join(' · ');

    body.innerHTML = [
        periodBarHtml('invest'),
        statsTableHtml(data, name, range),
        `<p class="text-[11px] text-sumtext text-center">${counts}</p>`,
        card(`<h2 class="text-sm font-medium text-sumink">Ріст${coin ? ` · ${esc(coin.name)}` : ''}</h2>
            ${assets.length ? `<div class="flex flex-wrap gap-2">${chips}</div>` : ''}` +
            lineChartHtml('inv-growth', legendItem(ui.color, 'Вартість') + legendItem(INVESTED_COLOR, coin ? 'Заплачено' : 'Вкладено', true),
                'Пунктир рахується з дат операцій. Вартість по днях накопичується від запуску.'))
    ].join('');
    const key = capUi.coin || name;
    drawLines('inv-growth', series, [
        { label: 'Вартість', color: ui.color, data: series.values[key] },
        { label: coin ? 'Заплачено' : 'Вкладено', color: INVESTED_COLOR, dashed: true, data: series.invested }
    ]);
}

// ---------- Подушка ----------

const cushionOps = data => data.ops.filter(op => !op.assetId.startsWith('@') && !sectionOf(data, op.assetId));

function cushionRowHtml(item) {
    const placeholder = item.slot === 'card' ? '2000' : '0';
    const hint = item.currency !== 'PLN' && item.qty && item.valuePLN !== null ? `≈ ${money(item.valuePLN)}` : '';
    const editable = item.slot || item.unit;
    return `
    <label class="flex items-center justify-between gap-3 py-3 border-b border-sumline last:border-0">
        <span class="min-w-0"><span class="block text-sm font-medium text-sumink truncate">${esc(item.name)}</span><span class="block text-[11px] text-sumtext">${hint}</span></span>
        <span class="flex items-center gap-2 shrink-0">${editable
        ? `<input type="number" inputmode="decimal" value="${item.qty || ''}" placeholder="${placeholder}" data-cushion-slot="${item.slot}" data-cushion-asset="${item.slot ? '' : esc(item.assetId)}" data-before="${item.qty || 0}" class="w-28 bg-sumbg border border-sumline rounded-xl px-3 py-2 text-base text-right font-bold text-sumink focus:outline-none focus:border-sumacc">`
        : `<span class="text-sm font-bold text-sumink">${money(item.qty, item.currency)}</span>`}<span class="w-9 text-xs text-sumtext">${item.currency}</span></span>
    </label>`;
}

function renderCushion(body, data) {
    const { items, totalPLN, goalPLN } = data.cushion;
    const share = goalPLN ? totalPLN / goalPLN : 0;
    const moves = sortedOps(data, cushionOps(data)).slice(0, 10);
    body.innerHTML = [
        heroCard('#12806f', `<div class="text-center space-y-2">
            <p class="text-sm font-medium">Фінансова подушка</p>
            <p class="text-4xl font-bold">${money(Math.round(totalPLN))}</p>
            <button type="button" data-inv-action="cushion-goal" class="text-sm font-semibold bg-white/20 rounded-full px-3 py-1">з ${money(goalPLN)} ✎</button>
            <div class="w-full bg-white/30 rounded-full h-[8px]"><div class="h-[8px] rounded-full bg-white" style="width: ${Math.max(0, Math.min(100, share * 100))}%"></div></div>
            <p class="text-xs">${share >= 1 ? '🏆 Ціль досягнута' : `${(share * 100).toFixed(0)}% · лишилось ${money(Math.ceil(goalPLN - totalPLN))}`}</p>
        </div>`),
        warningsHtml(data),
        card(items.map(cushionRowHtml).join(''), '!space-y-0 !py-1'),
        '<p class="text-[11px] text-sumtext px-1">Просто впиши, скільки зараз є, — збережеться саме. Гроші на карті тримай тут сталою сумою. Гаманці з обліку витрат сюди не входять.</p>',
        `<button type="button" data-inv-action="cushion-link" class="w-full py-3 text-sm font-semibold text-sumacc bg-sumacc/25 rounded-xl">🔗 Банківська витрата була відкладанням</button>`,
        moves.length ? heading('Історія змін') + `<div class="space-y-2">${moves.map(op => opRowHtml(data, op)).join('')}</div>` : ''
    ].join('');
}

async function saveCushionInput(input) {
    const text = input.value.trim();
    const amount = Number(text);
    const before = Number(input.dataset.before);
    // Порожнє поле — не нуль: повертаємо те, що було.
    if (text === '' || !(amount >= 0)) return void (input.value = before || '');
    if (amount === before || !onlineOnly()) return;
    input.dataset.before = amount;
    let saved = false;
    await capAction(null, { action: 'setCushion', slot: input.dataset.cushionSlot || undefined, assetId: input.dataset.cushionAsset || undefined, amount, clientId: newId() }, () => { saved = true; });
    // Не збереглося — показуємо стару суму, щоб поле не вводило в оману.
    if (!saved) {
        input.dataset.before = before;
        input.value = before || '';
    }
}

// ---------- Вікно однієї суми ----------

function openValue({ title, hint, label = '', value = '', currencies = false, link = false, payload }) {
    invUi.value = { payload, currencies, link, clientId: newId() };
    $('value-title').textContent = title;
    $('value-hint').textContent = hint;
    show($('value-link'), link);
    show($('value-amount'), !link);
    $('value-label').textContent = label;
    $('value-input').value = value;
    show($('value-currency'), currencies);
    $('value-currency').value = 'USD';
    show($('value-modal'), true);
}

function openCash(name) {
    openValue({
        title: SECTION_UI[name].free,
        hint: 'Скільки вільних доларів лежить там зараз і нічого на них не куплено. Це не поповнення: на вкладене не впливає.',
        label: 'Сума, USD', value: capUi.data.sections[name].cashUSD || '',
        payload: (amount, currency, clientId) => ({ action: 'addAssetOp', clientId, assetId: '@' + name, kind: 'cash', amount })
    });
}

function openCushionGoal() {
    openValue({
        title: 'Ціль подушки', hint: 'Скільки хочеш мати в подушці.', label: 'Сума, PLN', value: capUi.data.cushion.goalPLN,
        payload: amount => ({ action: 'saveCapitalSettings', settings: { cushionGoal: amount } })
    });
}

// Рухи грошей, які банк уже записав: щоб вони не порахувалися двічі.
function bankCandidates(type, account) {
    const since = Date.now() - 62 * 864e5;
    return state.transactions.filter(tx => Number(tx.amount) > 0 && !tx.id.startsWith('inv-') && tx.type === type
        && (type === 'Expense' ? (account ? tx.accountFrom === account : SPENDING_ACCOUNTS.includes(tx.accountFrom) || tx.accountFrom === 'Скарбничка') : tx.accountTo === account)
        && parseTxDate(tx.date) >= since).slice(0, 60);
}

const bankOption = tx => option(tx.id, `${shortDay(toDateInput(parseTxDate(tx.date)))} · ${fmt(tx.amount)} · ${String(tx.description || tx.category).slice(0, 32)}`);

function openCushionLink() {
    const list = bankCandidates('Expense');
    if (!list.length) return alert('За останні два місяці немає банківських витрат, які можна прив’язати.');
    openValue({
        title: 'Це було відкладання', link: true,
        hint: 'Витрата стане переказом і перестане рахуватися у витратах. Суму в рядку подушки виправ окремо.',
        payload: (amount, currency, clientId) => ({ action: 'linkCushion', clientId, slot: $('value-slot').value, linkTx: $('value-tx').value })
    });
    $('value-slot').innerHTML = capUi.data.cushion.items.filter(i => i.slot).map(i => option(i.slot, i.name)).join('');
    $('value-slot').value = 'bonds';
    $('value-tx').innerHTML = list.map(bankOption).join('');
}

function saveValue() {
    const { payload, link, clientId } = invUi.value;
    const text = $('value-input').value.trim();
    if (!link && (text === '' || !(Number(text) >= 0))) return alert('Введи суму.');
    if (!onlineOnly()) return;
    capAction($('btn-save-value'), payload(Number(text), $('value-currency').value, clientId), () => show($('value-modal'), false));
}

// ---------- Новий запис ----------

const OP_LABELS = { deposit: 'Поповнення', buy: 'Купівля', sell: 'Продаж', withdraw: 'Виведення', income: 'Дивіденди' };
const isCashKind = kind => kind === 'deposit' || kind === 'withdraw';

function openOpSheet(section, assetId = '') {
    if (!capUi.data) return;
    const fixed = Boolean(assetId);
    const kinds = fixed
        ? ['buy', 'sell'].concat(section === 'stocks' ? ['income'] : [])
        : ['deposit', 'buy', 'sell', 'withdraw'].concat(section === 'stocks' ? ['income'] : []);
    invUi.op = { section, assetId, fixed, kinds, kind: '', coin: '', clientId: newId(), assetClientId: newId(), autofill: '' };
    const ui = SECTION_UI[section];
    $('op-title').textContent = fixed ? capUi.data.assets.find(a => a.id === assetId).name : ui.title;
    ['op-quantity', 'op-amount', 'op-pln', 'op-note', 'op-coin', 'op-new-name', 'op-new-symbol', 'op-new-price'].forEach(id => { $(id).value = ''; });
    $('op-date').max = toDateInput(new Date());
    $('op-date').value = toDateInput(new Date());
    $('op-account').innerHTML = option('', 'Не з гаманців') + Object.entries(ACCOUNTS).map(([key, a]) => option(key, a.label)).join('');
    $('op-currency').innerHTML = CURRENCIES.map(c => option(c)).join('');
    $('op-currency').value = readInvestCurrency(section);
    $('op-new-class').innerHTML = SECTION_UI.stocks.classes.map(cls => option(cls, ASSET_CLASS_UI[cls].label)).join('');
    $('op-new-currency').innerHTML = CURRENCIES.map(c => option(c)).join('');
    $('op-new-currency').value = 'USD';
    $('op-link').innerHTML = '';
    setOpKind(sectionAssets(capUi.data, section).length || fixed ? 'buy' : 'deposit');
    show($('op-modal'), true);
}

function readInvestCurrency(section) {
    try { return localStorage.getItem('ft.invcur.' + section) || SECTION_UI[section].currency; } catch { return SECTION_UI[section].currency; }
}

function setOpKind(kind) {
    const op = invUi.op;
    const ui = SECTION_UI[op.section];
    const data = capUi.data;
    op.kind = kind;
    $('op-kinds').innerHTML = op.kinds.map(k => `<button type="button" data-kind="${k}" class="flex-1 px-2 py-2 text-xs font-semibold rounded-lg whitespace-nowrap ${k === kind ? 'bg-sumacc text-white' : 'text-sumtext'}">${k === 'income' && op.section === 'crypto' ? 'Дохід' : OP_LABELS[k]}</button>`).join('');
    $('op-hint').textContent = {
        deposit: `Гроші, які ти заніс ${ui.to}. Це «вкладено», а не прибуток.`,
        buy: 'Купівля: кількість і скільки за все заплатив.',
        sell: 'Продаж: скільки продав і скільки за це отримав.',
        withdraw: `Гроші, які ти забрав ${ui.from}.`,
        income: 'Дивіденди чи відсотки.'
    }[kind];

    const needsAsset = !isCashKind(kind);
    show($('op-asset-row'), needsAsset && !op.fixed);
    if (needsAsset && !op.fixed) {
        const held = sectionAssets(data, op.section).filter(a => kind === 'buy' || a.qty > 0 || kind === 'income');
        const canCreate = kind === 'buy';
        $('op-asset').innerHTML = held.map(a => option(a.id, a.name)).join('') + (canCreate ? option(NEW_ASSET, ui.newOne) : '');
        if (!held.length && !canCreate) $('op-asset').innerHTML = option('', 'Спершу додай купівлю');
        if ([...$('op-asset').options].some(o => o.value === op.assetId)) $('op-asset').value = op.assetId;
        else op.assetId = $('op-asset').value;
    }
    show($('op-currency'), isCashKind(kind));
    show($('op-date-row'), true);
    $('op-account').value = '';
    const funding = kind === 'buy' ? [['free', `З вільних: ${usd(data.sections[op.section].cashUSD)}`], ['new', 'Нове поповнення']]
        : kind === 'sell' || kind === 'income' ? [['keep', `Лишились: ${ui.free.toLowerCase()}`], ['out', 'Забрав собі']] : [];
    $('op-funding').innerHTML = funding.map(([value, label]) => option(value, label)).join('');
    if (kind === 'buy') $('op-funding').value = data.sections[op.section].cashUSD > 0.5 ? 'free' : 'new';
    $('op-funding-label').textContent = kind === 'buy' ? 'Звідки гроші' : 'Що з грошима';
    show($('op-funding-row'), funding.length > 0);
    updateOpAsset();
}

// Монета чи папір, з яким зараз працює форма (новий — ще без запису в таблиці).
function opAsset() {
    const op = invUi.op;
    if (isCashKind(op.kind)) return null;
    if (op.assetId !== NEW_ASSET) return capUi.data.assets.find(a => a.id === op.assetId) || null;
    if (op.section === 'stocks') return { cls: $('op-new-class').value, currency: $('op-new-currency').value, qty: 0 };
    const code = coinCode();
    const same = sectionAssets(capUi.data, 'crypto').find(a => code && (a.symbol === `CURRENCY:${code}USD` || a.name.toUpperCase() === code));
    return same || { cls: 'crypto', currency: 'USD', qty: 0 };
}

const coinCode = () => ($('op-coin').value.trim() || invUi.op.coin).toUpperCase();
const opCurrency = () => isCashKind(invUi.op.kind) ? $('op-currency').value : opAsset()?.currency || 'USD';

function updateOpAsset() {
    const op = invUi.op;
    const creating = !isCashKind(op.kind) && op.assetId === NEW_ASSET;
    show($('op-new'), creating);
    show($('op-new-crypto'), creating && op.section === 'crypto');
    show($('op-new-stock'), creating && op.section === 'stocks');
    if (creating && op.section === 'crypto') renderCoins();
    show($('op-quantity-row'), !isCashKind(op.kind) && op.kind !== 'income');
    const asset = isCashKind(op.kind) ? null : opAsset();
    $('op-quantity-label').textContent = op.kind === 'sell' && asset ? `Кількість (є ${num(asset.qty, 8)})` : 'Кількість';
    updateOpFields();
}

function renderCoins() {
    $('op-coins').innerHTML = COINS.map(code => `<button type="button" data-new-coin="${code}" class="flex-1 py-2.5 text-sm font-semibold rounded-xl border ${coinCode() === code ? 'bg-sumacc border-sumacc text-white' : 'border-sumline text-sumink bg-sumsoft'}">${code}</button>`).join('');
}

// Чи йдуть гроші через гаманець: тоді можна вибрати рахунок і банківський запис.
function walletDirection() {
    const { kind } = invUi.op;
    const funding = $('op-funding').value;
    if (kind === 'deposit' || (kind === 'buy' && funding === 'new')) return 'Expense';
    if (kind === 'withdraw' || ((kind === 'sell' || kind === 'income') && funding === 'out')) return 'Income';
    return '';
}

function updateOpFields() {
    const op = invUi.op;
    const currency = opCurrency();
    $('op-amount-label').textContent = {
        deposit: 'Сума', withdraw: 'Сума', buy: `Скільки заплатив за все (${currency})`, sell: `Скільки отримав за все (${currency})`,
        income: `Сума (${currency})`
    }[op.kind];

    const direction = walletDirection();
    show($('op-account-row'), Boolean(direction));
    $('op-account-label').textContent = direction === 'Expense' ? 'З якого гаманця' : 'На який гаманець';
    const account = direction ? $('op-account').value : '';
    const list = account ? bankCandidates(direction, account) : [];
    const chosen = $('op-link').value;
    $('op-link').innerHTML = option('', 'Ні, створити новий запис') + list.map(bankOption).join('');
    $('op-link').value = list.some(tx => tx.id === chosen) ? chosen : '';
    show($('op-link-row'), list.length > 0);
    const linked = list.find(tx => tx.id === $('op-link').value);
    // Суму з банківського запису підставляємо самі, якщо ти ще не вписав свою.
    if (linked && currency === 'PLN' && ($('op-amount').value === '' || $('op-amount').value === op.autofill)) {
        op.autofill = String(linked.amount);
        $('op-amount').value = op.autofill;
    }
    show($('op-pln-row'), Boolean(account) && !linked && currency !== 'PLN');
    // Дату поповнення, яке вже записав банк, беремо з банку.
    show($('op-date-row'), !(linked && isCashKind(op.kind)));
    updateFundingNote();
}

function updateFundingNote() {
    const op = invUi.op;
    let note = '';
    if (op.kind === 'buy' && $('op-funding').value === 'free') {
        const rates = capUi.data.fx.rates;
        const amount = Number($('op-amount').value) || 0;
        const needed = rates.USD ? amount * (rates[opCurrency()] || 0) / rates.USD : 0;
        if (needed > capUi.data.sections[op.section].cashUSD + 0.01) note = 'Вільних не вистачає: різницю запишу як нове поповнення.';
    }
    $('op-funding-note').textContent = note;
}

function saveOp() {
    const op = invUi.op;
    const kind = op.kind;
    const amount = $('op-amount').value.trim();
    if (!(Number(amount) > 0)) return alert('Введи суму.');
    const direction = walletDirection();
    const account = direction ? $('op-account').value : '';
    const linkTx = account ? $('op-link').value : '';
    const currency = opCurrency();
    if (account && !linkTx && currency !== 'PLN' && !(Number($('op-pln').value) > 0)) return alert('Введи, скільки це в злотих.');
    const payload = {
        action: 'addAssetOp', clientId: op.clientId, kind, amount, account, linkTx,
        amountPLN: $('op-pln').value, note: $('op-note').value, date: ($('op-date').value || toDateInput(new Date())) + 'T12:00:00'
    };
    if (isCashKind(kind)) Object.assign(payload, { assetId: '@' + op.section, currency });
    else {
        const quantity = $('op-quantity').value;
        if (kind !== 'income' && !(Number(quantity) > 0)) return alert('Введи кількість.');
        const asset = opAsset();
        if (!asset) return alert('Вибери, що саме.');
        if (kind === 'buy') payload.funding = $('op-funding').value;
        if (kind === 'sell' || kind === 'income') payload.payout = $('op-funding').value;
        payload.quantity = quantity;
        if (asset.id) payload.assetId = asset.id;
        else if (op.section === 'crypto') {
            const code = coinCode();
            if (!/^[A-Z0-9]{2,10}$/.test(code)) return alert('Вибери монету або впиши її код латиницею.');
            payload.newAsset = { clientId: op.assetClientId, name: code, cls: 'crypto', currency: 'USD', symbol: `CURRENCY:${code}USD` };
        } else {
            const name = $('op-new-name').value.trim();
            if (!name) return alert('Введи назву.');
            payload.newAsset = { clientId: op.assetClientId, name, cls: asset.cls, currency: asset.currency, symbol: $('op-new-symbol').value.trim().toUpperCase(), manualPrice: $('op-new-price').value };
        }
    }
    if (!onlineOnly()) return;
    if (isCashKind(kind)) {
        try { localStorage.setItem('ft.invcur.' + op.section, currency); } catch (error) { console.error(error); }
    }
    capAction($('btn-save-op'), payload, () => show($('op-modal'), false));
}

function deleteOp(id) {
    const op = capUi.data.ops.find(o => o.id === id);
    if (!op) return;
    const group = [op, ...capUi.data.ops.filter(o => o.parent === op.id)];
    const question = group.some(o => o.txId) ? 'Видалити операцію? Банківський запис залишиться і стане звичайним.'
        : group.some(o => o.account) ? 'Видалити операцію разом із записом у гаманці?' : 'Видалити операцію?';
    if (!confirm(question) || !onlineOnly()) return;
    capAction(null, { action: 'deleteAssetOp', id });
}

// ---------- Монета чи папір ----------

function openAsset(id) {
    capUi.assetId = id;
    state.subView = { type: 'asset', name: id, back: state.tab };
    switchTab('asset');
}

function renderAsset() {
    const asset = capUi.data?.assets.find(a => a.id === capUi.assetId);
    if (!asset || asset.archived) return closeSubView();
    $('sub-header-title').textContent = asset.name;
    const line = (label, value, color = 'text-sumink') => `<div class="flex justify-between text-sm gap-3"><span class="text-sumtext">${label}</span><span class="${color} font-semibold text-right">${value}</span></div>`;
    const rows = [
        line('Вартість', money(asset.value, asset.currency)),
        asset.currency !== 'USD' && asset.valueUSD !== null ? line('У доларах', usd(asset.valueUSD)) : '',
        asset.currency !== 'PLN' && asset.valuePLN !== null ? line('У злотих', money(asset.valuePLN)) : '',
        line('Кількість', num(asset.qty, 8)),
        line('Ціна зараз', `${money(asset.price, asset.currency)}<br><span class="text-[11px] text-sumtext">${PRICE_SOURCE[asset.priceSource]}</span>`),
        asset.quoteMismatch ? `<p class="text-xs text-sumwarn">Біржа дає ціну в ${esc(asset.quoteMismatch)}, а тут ${asset.currency}, тому її не беру. Перевір тікер або валюту.</p>` : '',
        line('Середня купівля', money(asset.average, asset.currency)),
        line('Заплачено', money(asset.cost, asset.currency)),
        line('Результат', `${signed(asset.pnl, asset.currency)}${asset.pnlPct === null ? '' : ` (${percentText(asset.pnlPct)})`}`, pnlColor(asset.pnl)),
        asset.realized ? line('Зафіксовано продажами', signed(asset.realized, asset.currency), pnlColor(asset.realized)) : '',
        asset.income ? line('Отримано доходу', money(asset.income, asset.currency)) : '',
        asset.note ? `<p class="text-xs text-sumtext">${esc(asset.note)}</p>` : ''
    ].join('');
    const history = capUi.data.ops.filter(o => o.assetId === asset.id)
        .map((op, i) => [op, i]).sort((a, b) => b[0].date.localeCompare(a[0].date) || b[1] - a[1]).map(([op]) => opRowHtml(capUi.data, op)).join('');
    $('asset-summary').innerHTML = tintCard(ASSET_CLASS_UI[asset.cls].color, rows);
    $('asset-history').innerHTML = history || '<p class="text-xs text-sumtext text-center">Ще немає операцій.</p>';
    show($('btn-add-op'), Boolean(asset.section));
}

function openAssetModal(id) {
    const asset = capUi.data.assets.find(a => a.id === id);
    if (!asset) return;
    capUi.editingAsset = asset;
    $('asset-modal-title').textContent = asset.name;
    const classes = asset.section ? SECTION_UI[asset.section].classes : [asset.cls];
    $('asset-name').value = asset.name;
    $('asset-class').innerHTML = classes.map(cls => option(cls, ASSET_CLASS_UI[cls].label)).join('');
    $('asset-class').value = asset.cls;
    $('asset-currency').innerHTML = CURRENCIES.map(c => option(c)).join('');
    $('asset-currency').value = asset.currency;
    $('asset-symbol').value = asset.symbol;
    $('asset-price').value = asset.manualPrice ?? '';
    $('asset-note').value = asset.note;
    $('asset-symbol').placeholder = asset.cls === 'crypto' ? 'BTC' : 'БІРЖА:ТІКЕР';
    $('asset-symbol-hint').textContent = asset.cls === 'crypto' ? 'Достатньо назви монети: BTC, ETH.' : 'Тікер як у Google Finance. Валюта має збігатися з валютою біржі.';
    show($('asset-modal'), true);
}

function saveAsset() {
    const cls = $('asset-class').value;
    const currency = $('asset-currency').value;
    let symbol = $('asset-symbol').value.trim().toUpperCase();
    if (cls === 'crypto' && /^[A-Z0-9]{2,6}$/.test(symbol)) symbol = `CURRENCY:${symbol}${currency}`;
    const name = $('asset-name').value.trim();
    if (!name) return alert('Введи назву.');
    if (!onlineOnly()) return;
    capAction($('btn-save-asset'), {
        action: 'saveAsset', id: capUi.editingAsset.id, name, cls, currency, symbol,
        manualPrice: $('asset-price').value, note: $('asset-note').value
    }, () => show($('asset-modal'), false));
}

function deleteAsset() {
    if (!confirm('Прибрати з портфеля?') || !onlineOnly()) return;
    capAction($('btn-delete-asset'), { action: 'deleteAsset', id: capUi.editingAsset.id }, () => {
        show($('asset-modal'), false);
        closeSubView();
    });
}

// ---------- Цілі ----------

function openGoals() {
    const field = (label, input) => `<label class="block space-y-1"><span class="text-[11px] text-sumtext">${label}</span>${input}</label>`;
    const style = 'w-full bg-sumcard rounded-lg px-3 py-2 text-base text-sumink focus:outline-none';
    $('set-goals').innerHTML = capUi.data.settings.goals.map(goal => `
        <div class="space-y-2 bg-sumbg rounded-xl p-3 set-goal">
            ${field('Назва', `<input value="${esc(goal.title)}" maxlength="40" class="goal-title ${style}">`)}
            <div class="grid grid-cols-2 gap-2">
                ${field('Сума, $', `<input type="number" inputmode="numeric" value="${goal.usd}" class="goal-usd ${style}">`)}
                ${field('До якої дати', `<input type="date" value="${esc(goal.deadline)}" class="goal-date ${style}">`)}
            </div>
            ${field('Скільки відкладаю на місяць, $', `<input type="number" inputmode="numeric" value="${goal.monthly || ''}" placeholder="0" class="goal-monthly ${style}">`)}
        </div>`).join('');
    show($('capset-modal'), true);
}

function saveGoals() {
    const goals = [...document.querySelectorAll('.set-goal')].map(row => ({
        title: row.querySelector('.goal-title').value.trim(),
        usd: Number(row.querySelector('.goal-usd').value),
        deadline: row.querySelector('.goal-date').value,
        monthly: Number(row.querySelector('.goal-monthly').value) || 0
    }));
    if (goals.some(g => !g.title || !(g.usd > 0) || g.monthly < 0)) return alert('Кожна ціль має назву й суму, а місячний план не може бути від’ємним.');
    if (!onlineOnly()) return;
    capAction($('btn-save-capset'), { action: 'saveCapitalSettings', settings: { goals } }, () => show($('capset-modal'), false));
}

// ---------- Запуск ----------

function openInvest() {
    switchTab(state.investTab || 'inv-capital');
}

function onInvestClick(event) {
    const target = event.target;
    const find = selector => target.closest(selector);
    let hit;
    if ((hit = find('[data-asset]'))) return openAsset(hit.dataset.asset);
    if ((hit = find('[data-op]'))) return deleteOp(hit.dataset.op);
    if ((hit = find('[data-kind]'))) return setOpKind(hit.dataset.kind);
    if ((hit = find('[data-inv-go]'))) return switchTab(hit.dataset.invGo);
    if ((hit = find('[data-coin]'))) {
        capUi.coin = hit.dataset.coin;
        return renderInvest();
    }
    if ((hit = find('[data-new-coin]'))) {
        invUi.op.coin = hit.dataset.newCoin;
        $('op-coin').value = '';
        return updateOpAsset();
    }
    if ((hit = find('[data-pick]'))) {
        show($('pick-modal'), false);
        return openOpSheet(hit.dataset.pick);
    }
    if ((hit = find('[data-inv-action]'))) {
        const { invAction, section } = hit.dataset;
        if (invAction === 'stats') return openStats(section);
        if (invAction === 'history') return openHistory(section);
        if (invAction === 'chart') return openStats('total');
        if (invAction === 'cash') return openCash(section);
        if (invAction === 'goals') return openGoals();
        if (invAction === 'cushion-goal') return openCushionGoal();
        if (invAction === 'cushion-link') return openCushionLink();
    }
}

function initInvest() {
    registerPeriodBar('invest', capUi.period, renderInvest);
    document.addEventListener('click', onInvestClick);
    $('btn-add-invest').onclick = () => {
        if (state.tab === 'inv-capital') return show($('pick-modal'), true);
        openOpSheet(state.tab === 'inv-crypto' ? 'crypto' : 'stocks');
    };
    $('btn-add-op').onclick = () => {
        const asset = capUi.data.assets.find(a => a.id === capUi.assetId);
        if (asset?.section) openOpSheet(asset.section, asset.id);
    };
    $('btn-edit-asset').onclick = () => openAssetModal(capUi.assetId);
    $('btn-save-asset').onclick = saveAsset;
    $('btn-delete-asset').onclick = deleteAsset;
    $('btn-save-op').onclick = saveOp;
    $('btn-save-value').onclick = saveValue;
    $('btn-save-capset').onclick = saveGoals;
    $('op-asset').onchange = () => { invUi.op.assetId = $('op-asset').value; updateOpAsset(); };
    $('op-coin').oninput = () => { invUi.op.coin = ''; renderCoins(); updateOpFields(); };
    $('op-new-currency').onchange = updateOpFields;
    $('op-currency').onchange = updateOpFields;
    $('op-funding').onchange = updateOpFields;
    $('op-account').onchange = updateOpFields;
    $('op-link').onchange = updateOpFields;
    $('op-amount').oninput = updateFundingNote;
    const cushion = $('view-inv-cushion');
    cushion.addEventListener('change', event => { if (event.target.dataset.before !== undefined) saveCushionInput(event.target); });
    cushion.addEventListener('keydown', event => { if (event.key === 'Enter') event.target.blur(); });
    cushion.addEventListener('focusout', () => setTimeout(() => { if (invUi.stale) renderInvest(); }, 200));
}
