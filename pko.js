'use strict';

// ===================== Імпорт виписки PKO (CSV) =====================
// Файл читається на телефоні; на сервер ідуть лише дати, суми та назви, без номерів рахунків і адрес.

// PKO віддає windows-1250; файл, пересохранений вручну, може бути в UTF-8.
function decodeStatement(buffer) {
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^﻿/, '');
    } catch {
        return new TextDecoder('windows-1250').decode(buffer);
    }
}

function parseCsv(text) {
    const header = text.slice(0, text.indexOf('\n') >>> 0);
    const delimiter = header.split(';').length > header.split(',').length ? ';' : ',';
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (quoted) {
            if (ch !== '"') cell += ch;
            else if (text[i + 1] === '"') { cell += '"'; i++; }
            else quoted = false;
        } else if (ch === '"') quoted = true;
        else if (ch === delimiter) { row.push(cell); cell = ''; }
        else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
        else if (ch !== '\r') cell += ch;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(r => r.some(c => c.trim()));
}

const statementNumber = value => {
    const cleaned = String(value || '').replace(/\s/g, '').replace(',', '.');
    return /^[+-]?\d+(\.\d+)?$/.test(cleaned) ? Number(cleaned) : null;
};

function statementDay(value) {
    const text = String(value || '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
    const dotted = text.match(/^(\d{2})[.-](\d{2})[.-](\d{4})$/);
    return dotted ? `${dotted[3]}-${dotted[2]}-${dotted[1]}` : '';
}

// Довгі ланцюжки цифр (номери рахунків і карток) не залишаємо в описах.
const stripNumbers = text => String(text || '').replace(/\d(?:[ *]?\d){11,}/g, '').replace(/\s{2,}/g, ' ').trim();

// Колонки опису в PKO не мають заголовків: кожна клітинка виглядає як «Поле: значення».
function parseDetails(cells) {
    const details = { merchant: '', party: '', title: '', done: '' };
    const free = [];
    cells.map(c => c.trim()).filter(Boolean).forEach(cell => {
        let found;
        if ((found = cell.match(/^Lokalizacja:\s*(?:Kraj:.*?)?(?:Adres:\s*)?(.*?)(?:\s+Miasto:|\s+Kraj:|$)/i))) details.merchant = stripNumbers(found[1]);
        else if ((found = cell.match(/^Nazwa (?:odbiorcy|nadawcy):\s*(.*)$/i))) details.party = stripNumbers(found[1]);
        else if ((found = cell.match(/^Tytuł:\s*(.*)$/i))) {
            // У карткових операцій «Tytuł» це технічний номер.
            const title = found[1].trim();
            if (!/^[A-Z]{0,3}[\d ]{8,}/.test(title)) details.title = stripNumbers(title);
        } else if ((found = cell.match(/^Data wykonania operacji:\s*(\S+)/i))) details.done = statementDay(found[1]);
        else if (!/^[^:]{2,40}:/.test(cell)) free.push(stripNumbers(cell));
    });
    if (!details.title && free.length) details.title = free.join(' ');
    return details;
}

function parseStatement(text) {
    const rows = parseCsv(text);
    const header = (rows[0] || []).map(c => c.trim().toLowerCase());
    const column = name => header.indexOf(name.toLowerCase());
    const at = {
        booked: column('Data operacji'), value: column('Data waluty'), type: column('Typ transakcji'),
        amount: column('Kwota'), currency: column('Waluta'), saldo: column('Saldo po transakcji'),
        details: column('Opis transakcji')
    };
    if (Object.values(at).some(index => index < 0)) throw new Error('Це не схоже на виписку PKO у форматі CSV.');
    return rows.slice(1).map(row => {
        const amount = statementNumber(row[at.amount]);
        if (amount === null) return null;
        return {
            booked: statementDay(row[at.booked]),
            value: statementDay(row[at.value]),
            type: (row[at.type] || '').trim(),
            amount,
            currency: (row[at.currency] || '').trim(),
            saldo: statementNumber(row[at.saldo]),
            ...parseDetails(row.slice(at.details))
        };
    }).filter(Boolean);
}

// Рядки у файлі йдуть не зовсім по порядку, тому кінцевий залишок шукаємо по ланцюжку:
// це той «залишок після», з якого не починалася жодна інша операція.
function closingBalance(rows) {
    const booked = rows.filter(r => r.booked && r.saldo !== null);
    if (!booked.length) return null;
    const before = new Map();
    booked.forEach(r => {
        const key = Math.round((r.saldo - r.amount) * 100);
        before.set(key, (before.get(key) || 0) + 1);
    });
    const ends = booked.filter(r => {
        const key = Math.round(r.saldo * 100);
        if (!before.get(key)) return true;
        before.set(key, before.get(key) - 1);
        return false;
    });
    const latest = list => list.reduce((best, r) => !best || r.booked > best.booked ? r : best, null);
    const end = latest(ends) || latest(booked);
    return { saldo: end.saldo, date: booked.reduce((max, r) => r.booked > max ? r.booked : max, '') };
}

// ===================== Екран імпорту =====================

const pkoState = { rows: null, closing: null, plan: null, selected: new Set(), autosave: true, correct: false };

function openPkoModal() {
    Object.assign(pkoState, { rows: null, closing: null, plan: null, selected: new Set(), autosave: true, correct: false });
    $('pko-file').value = '';
    $('pko-status').textContent = '';
    $('pko-result').innerHTML = '';
    show($('pko-footer'), false);
    show($('pko-modal'), true);
}

const closePkoModal = () => show($('pko-modal'), false);

async function loadPkoFile(file) {
    if (!file) return;
    if (!onlineOnly()) return;
    $('pko-result').innerHTML = '';
    show($('pko-footer'), false);
    try {
        if (file.size > 1024 * 1024) throw new Error('Файл завеликий. Вивантаж виписку за коротший період.');
        const rows = parseStatement(decodeStatement(await file.arrayBuffer()));
        if (!rows.length) throw new Error('У виписці немає операцій.');
        $('pko-status').textContent = 'Перевіряю операції…';
        const plan = await api({ action: 'pkoPreview', rows });
        pkoState.rows = rows;
        pkoState.closing = closingBalance(rows);
        pkoState.plan = plan;
        pkoState.selected = new Set(plan.items.filter(i => i.status === 'new' && !i.autosave).map(i => i.key));
        $('pko-status').textContent = '';
        renderPko();
    } catch (error) {
        $('pko-status').textContent = '';
        if (error instanceof ServerError) return handleError(error);
        alert(error.message || 'Не вдалося прочитати файл.');
    }
}

const shortDay = day => day.slice(8, 10) + '.' + day.slice(5, 7);

function pkoRowHtml(item, selectable) {
    const checked = pkoState.selected.has(item.key);
    const category = currentCategory(item.category);
    const title = item.type === 'Transfer' ? `${item.accountFrom} → ${item.accountTo}` : category;
    const note = item.match ? `<span class="block text-[11px] text-sumwarn mt-1 truncate">вже є: ${shortDay(item.match.date)} · ${esc(currentCategory(item.match.category))} · ${esc(item.match.description)}</span>` : '';
    const box = selectable ? `<input type="checkbox" data-pko="${esc(item.key)}" ${checked ? 'checked' : ''} class="w-5 h-5 shrink-0">` : '';
    return `
    <label class="flex items-center gap-3 bg-sumbg rounded-xl px-3 py-2">
        ${box}
        <span class="flex-1 min-w-0">
            <span class="flex items-center gap-1.5 text-sm font-medium text-sumink min-w-0"><span class="shrink-0">${iconSvg(getIcon(item.type === 'Transfer' ? 'Переказ' : category), txColor({ ...item, category }), 18)}</span><span class="truncate">${esc(item.description)}</span></span>
            <span class="block text-[11px] text-sumtext truncate">${shortDay(item.date)} · ${esc(title)}</span>
            ${note}
        </span>
        <span class="text-sm font-bold shrink-0 ${item.amount > 0 ? 'text-sumgood' : 'text-sumink'}">${item.amount > 0 ? '+' : ''}${fmtNumber(item.amount)}</span>
    </label>`;
}

function pkoSection(title, items, selectable = true) {
    if (!items.length) return '';
    return `<div class="space-y-2"><h3 class="text-xs font-bold text-sumtext uppercase tracking-widest ml-1">${title} (${items.length})</h3>${items.map(i => pkoRowHtml(i, selectable)).join('')}</div>`;
}

// Що вийде після імпорту з поточними галочками.
function pkoOutcome() {
    const items = pkoState.plan.items;
    const savings = pkoState.autosave ? items.filter(i => i.autosave && i.status === 'new') : [];
    const chosen = items.filter(i => pkoState.selected.has(i.key)).concat(savings);
    const balance = round2(chosen.reduce((sum, i) => sum + i.amount, pkoState.plan.balance));
    return { count: pkoState.selected.size + (savings.length ? 1 : 0), balance };
}

const statementIsFresh = () => pkoState.closing && (!pkoState.plan.lastDate || pkoState.plan.lastDate <= pkoState.closing.date);

function renderPko() {
    const items = pkoState.plan.items;
    const by = status => items.filter(i => i.status === status && !i.autosave);
    const savings = items.filter(i => i.autosave && i.status === 'new');
    const pending = items.filter(i => i.status === 'pending');
    const done = items.filter(i => i.status === 'imported' || i.status === 'repeat').length;
    const other = by('unsupported').length;
    const savingsSum = round2(-savings.reduce((sum, i) => sum + i.amount, 0));

    const savingsHtml = savings.length ? `
        <label class="flex items-center gap-3 bg-sumbg rounded-xl px-3 py-3">
            <input type="checkbox" id="pko-autosave" ${pkoState.autosave ? 'checked' : ''} class="w-5 h-5 shrink-0">
            <span class="flex-1 text-sm text-sumink">🏦 Автозаощадження (${savings.length}) одним переказом у Скарбничку</span>
            <span class="text-sm font-bold text-sumink shrink-0">${fmtNumber(savingsSum)}</span>
        </label>` : '';

    const notes = [
        done && `Уже імпортовані раніше: ${done}.`,
        pending.length && `Ще в обробці банку: ${pending.length} на ${fmt(Math.abs(pending.reduce((s, i) => s + i.amount, 0)))}. Прийдуть із наступною випискою.`,
        other && `Пропущені (інша валюта або нуль): ${other}.`
    ].filter(Boolean).map(t => `<p class="text-xs text-sumtext">${t}</p>`).join('');

    $('pko-result').innerHTML = [
        pkoSection('Нові', by('new')),
        savingsHtml,
        pkoSection('Схожі вже є в таблиці', by('duplicate')),
        pkoSection('Видалені тобою раніше', by('removed')),
        notes
    ].join('') || '<p class="text-sm text-sumtext text-center">Нічого нового.</p>';
    renderPkoFooter();
}

function renderPkoFooter() {
    const outcome = pkoOutcome();
    const closing = pkoState.closing;
    const diff = closing ? round2(closing.saldo - outcome.balance) : 0;
    let html = `<p>PKO після імпорту: <b class="text-sumink">${fmt(outcome.balance)}</b></p>`;
    if (closing) html += `<p>Залишок у виписці (${shortDay(closing.date)}): <b class="text-sumink">${fmt(closing.saldo)}</b></p>`;
    const canCorrect = Boolean(diff) && statementIsFresh();
    if (canCorrect) {
        html += `<label class="flex items-center gap-3 mt-2"><input type="checkbox" id="pko-correct" ${pkoState.correct ? 'checked' : ''} class="w-5 h-5 shrink-0"><span>Вирівняти PKO до виписки (корекція ${diff > 0 ? '+' : ''}${fmt(diff)})</span></label>`;
    }
    $('pko-balance').innerHTML = html;
    const total = pkoState.plan.items.filter(i => i.status === 'duplicate').length;
    const fix = canCorrect && pkoState.correct;
    $('btn-pko-import').textContent = outcome.count ? `Імпортувати (${outcome.count})` : fix ? 'Вирівняти баланс' : total ? 'Запам’ятати як вже внесені' : 'Нічого додавати';
    $('btn-pko-import').disabled = !outcome.count && !fix && !total;
    show($('pko-footer'), true);
}

function onPkoChange(event) {
    const box = event.target;
    if (box.id === 'pko-autosave') pkoState.autosave = box.checked;
    else if (box.id === 'pko-correct') pkoState.correct = box.checked;
    else if (box.dataset.pko) {
        if (box.checked) pkoState.selected.add(box.dataset.pko);
        else pkoState.selected.delete(box.dataset.pko);
    } else return;
    renderPkoFooter();
}

function submitPkoImport() {
    if (!onlineOnly()) return;
    const correct = pkoState.correct && statementIsFresh() ? pkoState.closing.saldo : null;
    let result;
    runAction($('btn-pko-import'), async () => {
        // Імпорт записує багато рядків і може тривати довше за звичайний запит.
        result = await api({
            action: 'pkoImport', rows: pkoState.rows, selected: [...pkoState.selected],
            autosave: pkoState.autosave, correctTo: correct
        }, undefined, 120 * 1000);
    }, () => {
        closePkoModal();
        alert([
            `Додано операцій: ${result.added}`,
            result.autosaved ? `У Скарбничку: ${fmt(result.autosaved)}` : '',
            result.correction ? `Корекція: ${fmt(result.correction)}` : '',
            `PKO тепер: ${fmt(result.balance)}`
        ].filter(Boolean).join('\n'));
    });
}

if (typeof module !== 'undefined') module.exports = { decodeStatement, parseCsv, parseDetails, parseStatement, closingBalance };
