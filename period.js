'use strict';

// ===================== Проміжок часу: спільний для «Стату» та інвестицій =====================

const UK_MONTHS = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
const UK_MONTHS_NOM = ['Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень', 'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень'];
const FIRST_PICK_YEAR = 2020;

// type: all | year | month | week | day | custom. offset — на скільки періодів назад (0 — поточний).
const newPeriod = (type = 'month') => ({ type, offset: 0, day: '', from: '', to: '' });

const isoDay = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const fromIso = text => new Date(text + 'T00:00:00');
const startOfDay = date => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const endOfDay = date => new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999);
const addDays = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
const mondayOf = date => addDays(date, -((date.getDay() + 6) % 7));
const dayNumber = date => Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 864e5);

const longDay = date => `${date.getDate()} ${UK_MONTHS[date.getMonth()]}`;
const shortDate = date => `${date.getDate()}.${date.getMonth() + 1}.${String(date.getFullYear()).slice(-2)}`;

function weekLabel(start, end, now) {
    const year = end.getFullYear() === now.getFullYear() ? '' : ` ${end.getFullYear()}`;
    return (start.getMonth() === end.getMonth() ? `${start.getDate()} - ${longDay(end)}` : `${longDay(start)} - ${longDay(end)}`) + year;
}

function periodRange(period, now = new Date()) {
    const today = startOfDay(now);
    const [y, m] = [now.getFullYear(), now.getMonth()];
    const offset = period.offset;
    switch (period.type) {
        case 'all':
            return { start: new Date(2000, 0, 1), end: new Date(2100, 0, 1), label: 'Весь час' };
        case 'year':
            return { start: new Date(y + offset, 0, 1), end: endOfDay(new Date(y + offset, 11, 31)), label: `${y + offset} рік` };
        case 'week': {
            const start = addDays(mondayOf(today), offset * 7);
            const end = endOfDay(addDays(start, 6));
            return { start, end, label: weekLabel(start, end, now) };
        }
        case 'day': {
            let start = addDays(period.day ? fromIso(period.day) : today, offset);
            if (start > today) start = today;
            return { start, end: endOfDay(start), label: `${longDay(start)} ${start.getFullYear()}` };
        }
        case 'custom': {
            const last = isoDay(today);
            const clamp = value => value > last ? last : value;
            let [from, to] = [clamp(period.from || '2000-01-01'), clamp(period.to || last)];
            if (from > to) [from, to] = [to, from];
            const start = fromIso(from);
            const end = endOfDay(fromIso(to));
            return { start, end, label: `${shortDate(start)} - ${shortDate(end)}` };
        }
        default: {
            const start = new Date(y, m + offset, 1);
            return { start, end: endOfDay(new Date(y, m + offset + 1, 0)), label: `${UK_MONTHS_NOM[start.getMonth()]} ${start.getFullYear()}` };
        }
    }
}

const isFixedPeriod = period => period.type === 'all' || period.type === 'custom';

// Уперед можна гортати лише доти, доки не дійдеш до поточного періоду.
function canGoForward(period, now = new Date()) {
    if (isFixedPeriod(period)) return false;
    if (period.type === 'day') return isoDay(periodRange(period, now).start) < isoDay(now);
    return period.offset < 0;
}

// День, «довкола якого» ти зараз дивишся. Новий тип періоду відкривається саме там:
// із жовтня «Тиждень» дає перший тиждень жовтня, а не теперішній.
function anchorDate(period, now = new Date()) {
    const { start, end } = periodRange(period, now);
    if (period.type === 'all' || (start <= now && now <= end)) return startOfDay(now);
    // Тиждень належить місяцю, у якому його четвер.
    return period.type === 'week' ? addDays(start, 3) : start;
}

// Тиждень, місяць або рік, що містить цей день (але не з майбутнього).
function periodAt(type, date, now = new Date()) {
    const offset = type === 'week' ? Math.round((dayNumber(mondayOf(date)) - dayNumber(mondayOf(now))) / 7)
        : type === 'month' ? (date.getFullYear() - now.getFullYear()) * 12 + date.getMonth() - now.getMonth()
            : type === 'year' ? date.getFullYear() - now.getFullYear() : 0;
    return { ...newPeriod(type), offset: Math.min(0, offset) };
}

// Тижні (з понеділка), які зачіпають місяць.
function weeksOfMonth(year, month) {
    const weeks = [];
    for (let start = mondayOf(new Date(year, month, 1)); start <= new Date(year, month + 1, 0); start = addDays(start, 7)) {
        weeks.push(Array.from({ length: 7 }, (_, i) => addDays(start, i)));
    }
    return weeks;
}

if (typeof module !== 'undefined') module.exports = { newPeriod, periodRange, anchorDate, periodAt, canGoForward, isFixedPeriod, weeksOfMonth, isoDay };

// ===================== Панель і вікно вибору =====================

// Кожна панель на екрані має власний вибраний період і дію після зміни.
const periodBars = {};
const periodUi = { bar: null, view: 'main', input: '', year: 0, month: 0 };

const ARROW_LEFT = '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7"></path></svg>';
const ARROW_RIGHT = '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"></path></svg>';

function registerPeriodBar(name, period, onChange) {
    periodBars[name] = { period, onChange };
}

function periodBarHtml(name) {
    const { period } = periodBars[name];
    const step = (direction, arrow, enabled, label) =>
        `<button type="button" data-step="${direction}" aria-label="${label}" ${enabled ? '' : 'disabled'} class="p-3 text-sumtext active:bg-[#1e2433] rounded-xl ${enabled ? '' : 'opacity-30'}">${arrow}</button>`;
    return `<div class="flex items-center justify-between bg-sumcard rounded-[20px] p-1" data-bar="${name}">
        ${step(-1, ARROW_LEFT, !isFixedPeriod(period), 'Попередній період')}
        <button type="button" data-open-period class="flex-1 py-3 text-sm font-bold text-center flex items-center justify-center gap-2 active:bg-[#1e2433] rounded-xl text-white">
            <span data-period-label>${periodRange(period).label}</span><svg class="w-4 h-4 text-sumtext" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"></path></svg>
        </button>
        ${step(1, ARROW_RIGHT, canGoForward(period), 'Наступний період')}
    </div>`;
}

function setPeriod(name, changes) {
    const bar = periodBars[name];
    Object.assign(bar.period, changes);
    closePeriodModal();
    bar.onChange();
}

function stepPeriod(name, direction) {
    const { period } = periodBars[name];
    if (isFixedPeriod(period) || (direction > 0 && !canGoForward(period))) return;
    setPeriod(name, { offset: period.offset + direction });
}

function openPeriodModal(name) {
    Object.assign(periodUi, { bar: name, view: 'main', input: '' });
    renderPeriodModal();
    show($('period-modal'), true);
}

function closePeriodModal() {
    show($('period-modal'), false);
}

const periodIcon = text => `<span class="relative mb-1 w-7 h-7 flex items-center justify-center"><svg class="absolute inset-0 w-full h-full" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3M3 9h18M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"></path></svg><span class="${text.length > 2 ? 'text-[9px]' : 'text-xs'} font-bold relative top-[4px]">${text}</span></span>`;
const PERIOD_TILE = 'bg-[#1c212b] border border-[#2a2f3a] rounded-2xl text-white';

function periodTile(attributes, icon, title, subtitle, active) {
    return `<button type="button" ${attributes} class="${PERIOD_TILE} ${active ? '!border-sumblue' : ''} p-3 flex flex-col items-center gap-0.5 active:bg-[#232936]">${icon}<span class="text-sm font-medium">${title}</span><span class="text-[11px] text-sumtext leading-tight">${subtitle}</span></button>`;
}

function periodMainHtml(period) {
    const anchor = anchorDate(period);
    const target = type => periodRange(periodAt(type, anchor)).label;
    // «Тиждень» і «Місяць» одразу відкривають найближчий, а нижня кнопка — будь-який інший.
    const withPicker = (type, icon, title, pick) => `
        <div class="${PERIOD_TILE} ${period.type === type ? '!border-sumblue' : ''} flex flex-col overflow-hidden">
            <button type="button" data-set="${type}" class="flex-1 p-3 flex flex-col items-center gap-0.5 active:bg-[#232936]">${icon}<span class="text-sm font-medium">${title}</span><span class="text-[11px] text-sumtext leading-tight">${target(type)}</span></button>
            <button type="button" data-view="${pick.view}" class="py-2.5 text-xs font-semibold text-sumblue border-t border-[#2a2f3a] active:bg-[#232936]">${pick.text} ›</button>
        </div>`;
    const input = (label, id, value) => `<label class="flex items-center gap-3"><span class="text-sumtext text-sm w-10">${label}</span><input type="date" id="${id}" value="${value}" max="${isoDay(new Date())}" class="flex-1 min-w-0 bg-sumbg border border-[#2a2f3a] rounded-xl px-3 py-2 text-base text-white focus:outline-none"></label>`;
    const range = periodRange(period);
    const known = period.type !== 'all';
    const inputs = !periodUi.input ? '' : `<div class="flex flex-col gap-3 bg-[#1c212b] border border-[#2a2f3a] p-4 rounded-2xl">
        ${periodUi.input === 'day' ? input('Дата', 'date-single', isoDay(anchor))
            : input('Від', 'date-start', known ? isoDay(range.start) : isoDay(new Date(anchor.getFullYear(), anchor.getMonth(), 1))) + input('До', 'date-end', known && range.end < new Date() ? isoDay(range.end) : isoDay(new Date()))}
        <button type="button" data-apply="${periodUi.input}" class="w-full bg-sumblue text-white font-bold py-3 rounded-xl">Застосувати</button>
    </div>`;
    return `<div class="grid grid-cols-2 gap-3">
        ${withPicker('week', periodIcon('7'), 'Тиждень', { view: 'weeks', text: 'Вибрати тиждень' })}
        ${withPicker('month', periodIcon('30'), 'Місяць', { view: 'months', text: 'Вибрати місяць' })}
        ${periodTile('data-set="year"', periodIcon('365'), 'Рік', target('year'), period.type === 'year')}
        ${periodTile('data-set="all"', '<span class="text-[22px] leading-7 mb-1">∞</span>', 'Весь час', 'уся історія', period.type === 'all')}
        ${periodTile('data-input="day"', periodIcon('1'), 'Обрати день', period.type === 'day' ? range.label : 'один день', period.type === 'day' || periodUi.input === 'day')}
        ${periodTile('data-input="custom"', periodIcon('↔'), 'Діапазон дат', period.type === 'custom' ? range.label : 'від і до', period.type === 'custom' || periodUi.input === 'custom')}
    </div>${inputs}`;
}

function pickerHeader(title, previous, next, titleView) {
    const arrow = (action, icon, label) => `<button type="button" ${action ? `data-shift="${action}"` : 'disabled'} aria-label="${label}" class="p-3 text-sumtext rounded-xl active:bg-[#1e2433] ${action ? '' : 'opacity-30'}">${icon}</button>`;
    return `<div class="flex items-center justify-between bg-sumbg rounded-2xl p-1">
        ${arrow(previous, ARROW_LEFT, 'Назад')}
        ${titleView ? `<button type="button" data-view="${titleView}" class="flex-1 py-2 text-sm font-bold text-white">${title} ▾</button>` : `<span class="flex-1 text-center text-sm font-bold text-white">${title}</span>`}
        ${arrow(next, ARROW_RIGHT, 'Вперед')}
    </div>`;
}

// Сітка місяців із перемиканням років. jump — це швидкий перехід усередині вибору тижня.
function monthPickerHtml(period, jump) {
    const now = new Date();
    const { year } = periodUi;
    const selected = period.type === 'month' ? periodRange(period).start : null;
    const months = UK_MONTHS_NOM.map((name, month) => {
        const future = new Date(year, month, 1) > now;
        const chosen = selected && selected.getFullYear() === year && selected.getMonth() === month;
        const current = year === now.getFullYear() && month === now.getMonth();
        return `<button type="button" ${future ? 'disabled' : `data-month="${month}"`} class="py-4 rounded-2xl text-sm font-medium border ${chosen ? 'bg-sumblue border-sumblue text-white' : current ? 'border-sumblue text-white bg-[#1c212b]' : 'border-[#2a2f3a] text-white bg-[#1c212b]'} ${future ? 'opacity-25' : 'active:opacity-70'}">${name}</button>`;
    }).join('');
    return pickerHeader(String(year), year > FIRST_PICK_YEAR && 'year-', year < now.getFullYear() && 'year+') +
        `<div class="grid grid-cols-3 gap-2" ${jump ? 'data-jump' : ''}>${months}</div>`;
}

// Календар місяця, де вибирається цілий рядок-тиждень.
function weekPickerHtml(period) {
    const now = new Date();
    const { year, month } = periodUi;
    const selected = period.type === 'week' ? isoDay(periodRange(period).start) : '';
    const rows = weeksOfMonth(year, month).map(days => {
        const key = isoDay(days[0]);
        const future = days[0] > now;
        const cells = days.map(day => {
            const today = isoDay(day) === isoDay(now);
            const dim = day.getMonth() !== month || day > now;
            return `<span class="py-2.5 text-center text-sm ${today ? 'font-bold text-sumblue' : dim ? 'text-[#4a5263]' : 'text-white'}">${day.getDate()}</span>`;
        }).join('');
        return `<button type="button" ${future ? 'disabled' : `data-week="${key}"`} class="w-full grid grid-cols-7 rounded-2xl border ${key === selected ? 'border-sumblue bg-sumblue/20' : 'border-[#2a2f3a] bg-[#1c212b]'} ${future ? 'opacity-30' : 'active:opacity-70'}">${cells}</button>`;
    }).join('');
    const canBack = year > FIRST_PICK_YEAR || month > 0;
    const canNext = new Date(year, month + 1, 1) <= now;
    return pickerHeader(`${UK_MONTHS_NOM[month]} ${year}`, canBack && 'month-', canNext && 'month+', 'jump') +
        `<div class="grid grid-cols-7 text-center text-[11px] text-sumtext">${['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'].map(d => `<span>${d}</span>`).join('')}</div>
        <div class="space-y-2">${rows}</div>`;
}

function renderPeriodModal() {
    const { period } = periodBars[periodUi.bar];
    const view = periodUi.view;
    $('period-title').textContent = view === 'weeks' ? 'Вибери тиждень' : view === 'months' || view === 'jump' ? 'Вибери місяць' : 'Проміжок часу';
    $('period-body').innerHTML = view === 'weeks' ? weekPickerHtml(period) : view === 'main' ? periodMainHtml(period) : monthPickerHtml(period, view === 'jump');
    $('period-cancel').textContent = view === 'main' ? 'Скасувати' : '‹ Назад';
}

function showPeriodView(view) {
    const { period } = periodBars[periodUi.bar];
    // Вибір відкривається на тому місяці, який ти зараз дивишся.
    if (view !== 'jump' && periodUi.view === 'main') {
        const anchor = anchorDate(period);
        Object.assign(periodUi, { year: anchor.getFullYear(), month: anchor.getMonth() });
    }
    periodUi.view = view;
    renderPeriodModal();
}

function shiftPicker(action) {
    const step = action.endsWith('+') ? 1 : -1;
    if (action.startsWith('year')) periodUi.year += step;
    else {
        const date = new Date(periodUi.year, periodUi.month + step, 1);
        Object.assign(periodUi, { year: date.getFullYear(), month: date.getMonth() });
    }
    renderPeriodModal();
}

function onPeriodClick(event) {
    const target = event.target.closest('button');
    if (!target) return;
    const bar = target.closest('[data-bar]');
    if (bar) {
        if (target.dataset.step) return stepPeriod(bar.dataset.bar, Number(target.dataset.step));
        if (target.hasAttribute('data-open-period')) return openPeriodModal(bar.dataset.bar);
    }
    if (!target.closest('#period-modal')) return;
    const data = target.dataset;
    const name = periodUi.bar;
    const { period } = periodBars[name];
    if (target.id === 'period-cancel') {
        if (periodUi.view === 'main') return closePeriodModal();
        return showPeriodView(periodUi.view === 'jump' ? 'weeks' : 'main');
    }
    if (data.set) return setPeriod(name, periodAt(data.set, anchorDate(period)));
    if (data.view) return showPeriodView(data.view);
    if (data.shift) return shiftPicker(data.shift);
    if (data.month !== undefined) {
        if (target.closest('[data-jump]')) {
            periodUi.month = Number(data.month);
            return showPeriodView('weeks');
        }
        return setPeriod(name, periodAt('month', new Date(periodUi.year, Number(data.month), 1)));
    }
    if (data.week) return setPeriod(name, periodAt('week', fromIso(data.week)));
    if (data.input) {
        periodUi.input = periodUi.input === data.input ? '' : data.input;
        return renderPeriodModal();
    }
    if (data.apply === 'day') return setPeriod(name, { ...newPeriod('day'), day: $('date-single').value });
    if (data.apply === 'custom') return setPeriod(name, { ...newPeriod('custom'), from: $('date-start').value, to: $('date-end').value });
}

if (typeof document !== 'undefined') document.addEventListener('click', onPeriodClick);
