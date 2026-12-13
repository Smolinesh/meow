'use strict';

// ===================== Банка з камінцями (екран «Капітал») =====================
// Тут лише графіка й геометрія, без DOM. Позиція портфеля стає одним чи кількома камінцями:
// розмір каменя = сума, форма = тип активу, колір = одна з трьох найбільших позицій.
// Три банки (етапи 20%, 50% і 100% цілі) мають однакову форму і різну площу 1 : 2,5 : 5,
// а каміння в них однакове, тому велика банка просто вміщує те саме каміння з запасом.

const JAR_FILL = 0.85;      // яку частку площі банки першого етапу займає каміння, коли етап пройдено
const JAR_SHOULDER = 32;    // наскільки вгору по плечах банки може лягати каміння
const JAR_TRIES = 10;       // скільки місць пробуємо для кожного каменя
const JAR_MAX_STONES = 160; // коли капітал далеко за межами банки, зайве каміння не малюємо
const JAR_SCALE = [1, Math.sqrt(2.5), Math.sqrt(5)];

const JAR_PALETTE = {
    c1: ['#f9a949', '#c56d0a'], c2: ['#8aa2ff', '#3f55c9'], c3: ['#4fd1b0', '#1d8a73'],
    crypto: ['#c4a58b', '#7e6650'], etf: ['#aab0d6', '#646a91'], stock: ['#9db4ba', '#5e747a'], free: ['#9aa3b5', '#5f6880']
};
const JAR_TOP_COLORS = ['c1', 'c2', 'c3'];

// ---------- Етапи ----------

// Проміжні етапи: 20% і 50% головної цілі, потім сама ціль. Для $50 000 це $10k, $25k, $50k.
function jarStages(goalUsd) {
    const round = value => Math.max(1, Math.round(value / 100) * 100);
    return [round(goalUsd * 0.2), round(goalUsd * 0.5), goalUsd];
}

// Перший етап, якого ще не досягнуто (індекс 0..2). Коли ціль досягнута, лишається останній.
function jarCurrentStage(net, stages) {
    const index = stages.findIndex(value => net < value);
    return index === -1 ? 2 : index;
}

// «$10k», «$12,5k», «$800»: коротка підпис суми для вузлів і підказок.
function jarShort(value) {
    if (value < 1000) return '$' + Math.round(value);
    return '$' + String(Math.round(value / 100) / 10).replace('.', ',') + 'k';
}

// ---------- Випадкові числа ----------

function jarRandom(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function jarHash(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    return h >>> 0;
}

// ---------- Геометрія банки ----------

// Банка з коефіцієнтом f: усі розміри, крім відступу знизу, ростуть разом з ним.
function jarGeometry(f) {
    const g = { f, m: 36 * f, Wo: 168 * f, VBW: 240 * f, nw: 56 * f, ys: 92 * f, rb: 30 * f };
    g.cx = g.VBW / 2;
    g.yb = g.ys + 174 * f;
    g.VBH = Math.floor(g.yb + 35);
    g.xl = g.m;
    g.xr = g.m + g.Wo;
    g.x0 = g.xl + 3 * f;
    g.x1 = g.xr - 3 * f;
    const y1 = g.yb - 3 * f;
    const r = g.rb - 2 * f;
    g.ytop = g.ys - JAR_SHOULDER * f;
    g.floor = y1;

    // Плечі: крива Безьє від горла до стінки, за нею шукаємо ширину на кожному рядку.
    const nl = g.cx - g.nw / 2;
    const curve = [];
    for (let i = 0; i <= 60; i++) {
        const t = i / 60;
        const u = 1 - t;
        curve.push([u ** 3 * nl + 3 * u * u * t * nl + 3 * u * t * t * g.xl + t ** 3 * g.xl,
            u ** 3 * 38 * f + 3 * u * u * t * 46 * f + 3 * u * t * t * 50 * f + t ** 3 * g.ys]);
    }
    const shoulderLeft = y => {
        for (let i = 1; i < curve.length; i++) {
            if (curve[i][1] >= y) {
                const [xa, ya] = curve[i - 1];
                const [xb, yb] = curve[i];
                return xa + (xb - xa) * (yb === ya ? 0 : (y - ya) / (yb - ya));
            }
        }
        return g.xl;
    };

    // Межі всередині банки на кожному цілому рядку.
    g.rowL = [];
    g.rowR = [];
    g.area = 0;
    for (let y = 0; y < g.VBH; y++) {
        const yc = y + 0.5;
        if (yc < g.ytop || yc > y1) { g.rowL.push(NaN); g.rowR.push(NaN); continue; }
        let left = yc < g.ys ? shoulderLeft(yc) + 3 * f : g.x0;
        let right = 2 * g.cx - left;
        const dy = yc - (y1 - r);
        if (dy > 0) {
            const half = Math.sqrt(Math.max(0, r * r - dy * dy));
            left = Math.max(left, g.x0 + r - half);
            right = Math.min(right, g.x1 - r + half);
        }
        g.rowL.push(left);
        g.rowR.push(right);
        g.area += Math.max(0, right - left);
    }

    // Дно: на якій висоті лежить перший камінь у кожному стовпчику.
    g.base = [];
    for (let x = 0; x < Math.ceil(g.VBW); x++) {
        const xc = x + 0.5;
        let y = y1;
        if (xc < g.x0 + r) y = y1 - r + Math.sqrt(Math.max(0, r * r - (g.x0 + r - xc) ** 2));
        else if (xc > g.x1 - r) y = y1 - r + Math.sqrt(Math.max(0, r * r - (xc - (g.x1 - r)) ** 2));
        g.base.push(y);
    }
    return g;
}

// ---------- Форми каміння ----------

// Багатокутник заданої площі: кристал (крипта), круглий камінь (фонд), плаский овал (акція).
function jarBlob(area, kind, random) {
    const between = (lo, hi) => lo + random() * (hi - lo);
    let n, jitter, stretch;
    if (kind === 'crypto') { n = [6, 7, 8][Math.floor(random() * 3)]; jitter = 0.14; stretch = between(1.0, 1.2); }
    else if (kind === 'etf') { n = 12; jitter = 0.04; stretch = between(1.0, 1.12); }
    else { n = 11; jitter = 0.07; stretch = between(1.55, 1.9); }
    const base = Math.sqrt(area / Math.PI);
    const spread = kind === 'crypto' ? 0.18 : 0.08;
    const angles = Array.from({ length: n }, (_, i) => 2 * Math.PI * i / n + between(-spread, spread)).sort((a, b) => a - b);
    const points = angles.map(a => [
        Math.cos(a) * base * (1 + between(-jitter, jitter)) * stretch,
        Math.sin(a) * base * (1 + between(-jitter, jitter)) / stretch ** 0.75
    ]);
    let doubled = 0;
    points.forEach((p, i) => { const q = points[(i + 1) % n]; doubled += p[0] * q[1] - q[0] * p[1]; });
    const k = Math.sqrt(area / (Math.abs(doubled) / 2));
    return points.map(([x, y]) => [x * k, y * k]);
}

const jarRotate = (poly, angle) => {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return poly.map(([x, y]) => [x * c - y * s, x * s + y * c]);
};

// Верх і низ каменя в кожному вертикальному стовпчику й краї в кожному рядку (центр каменя в нулі).
function jarProfile(poly) {
    const slice = (axis) => {
        const other = 1 - axis;
        const lo = Math.min(...poly.map(p => p[axis]));
        const hi = Math.max(...poly.map(p => p[axis]));
        const first = Math.floor(lo);
        const out = { first, min: [], max: [] };
        for (let i = first; i < Math.ceil(hi); i++) {
            const at = i + 0.5;
            let a = Infinity;
            let b = -Infinity;
            for (let j = 0; j < poly.length; j++) {
                const p = poly[j];
                const q = poly[(j + 1) % poly.length];
                if ((p[axis] <= at) === (q[axis] <= at)) continue;
                const v = p[other] + (q[other] - p[other]) * (at - p[axis]) / (q[axis] - p[axis]);
                if (v < a) a = v;
                if (v > b) b = v;
            }
            out.min.push(a);
            out.max.push(b);
        }
        return out;
    };
    return { cols: slice(0), rows: slice(1) };
}

// ---------- Розкладання ----------

function jarLay(geo, stones, scale, seed) {
    const random = jarRandom(seed);
    const surface = geo.base.slice();
    const placed = [];
    for (const stone of stones.slice(0, JAR_MAX_STONES)) {
        const poly0 = jarBlob(stone.value * scale, stone.kind, random);
        let best = null;
        for (let attempt = 0; attempt < JAR_TRIES; attempt++) {
            const poly = jarRotate(poly0, random() * Math.PI);
            const profile = jarProfile(poly);
            const half = Math.ceil(Math.max(...poly.map(p => Math.abs(p[0])))) + 2;
            const room = geo.x1 - geo.x0 - 2 * half;
            if (room <= 0) continue;
            const rest = cx => {
                let cy = Infinity;
                const { cols } = profile;
                for (let i = 0; i < cols.min.length; i++) {
                    if (cols.max[i] === -Infinity) continue;
                    const x = cx + cols.first + i;
                    if (x < 0 || x >= surface.length) return null;
                    cy = Math.min(cy, surface[x] - cols.max[i]);
                }
                const { rows } = profile;
                for (let j = 0; j < rows.min.length; j++) {
                    if (rows.max[j] === -Infinity) continue;
                    const y = Math.floor(cy + rows.first + j + 0.5);
                    if (y < 0 || y >= geo.rowL.length || Number.isNaN(geo.rowL[y])) return null;
                    if (cx + rows.min[j] < geo.rowL[y] - 0.5 || cx + rows.max[j] > geo.rowR[y] + 0.5) return null;
                }
                return cy;
            };
            let cx = Math.floor(geo.x0 + half + random() * room);
            let cy = rest(cx);
            // Камінь скочується в сусідню низину, якщо вона нижча.
            for (let step = 0; step < 30 && cy !== null; step++) {
                let moved = false;
                for (const d of [-3, -2, -1, 1, 2, 3]) {
                    const next = rest(cx + d);
                    if (next !== null && next > cy + 0.5) { cx += d; cy = next; moved = true; break; }
                }
                if (!moved) break;
            }
            if (cy !== null && (!best || cy > best.cy)) best = { cx, cy, poly, profile };
        }
        if (!best) continue;
        const { cx, cy, poly, profile } = best;
        const { cols } = profile;
        for (let i = 0; i < cols.min.length; i++) {
            if (cols.min[i] === Infinity) continue;
            const x = cx + cols.first + i;
            surface[x] = Math.min(surface[x], cy + cols.min[i]);
        }
        placed.push({ ...stone, poly: poly.map(([x, y]) => [x + cx, y + cy]), cx, cy, r: Math.sqrt(stone.value * scale / Math.PI) });
    }
    return placed;
}

// ---------- Із покупок у каміння ----------

// lots: [{ key, cls, date, value }] у доларах, за датами: найстаріше лягає першим і опиняється внизу.
// unit: скільки доларів у «звичайному» камені (1% цілі). Менше за пів-одиниці злипається з наступною покупкою
// того ж активу, більше за дві з половиною розбивається на кілька рівних каменів одного кольору.
// moves: зміни за період, звідти беремо лише просідання (пунктирні камені). labels: підписи для легенди.
const JAR_MIN_UNITS = 0.5;
const JAR_MAX_UNITS = 2.5;
const JAR_WANTED = 150;

function jarStones(lots, unit, moves = [], labels = {}) {
    const totals = new Map();
    lots.forEach(lot => { if (lot.cls !== 'free' && lot.value > 0) totals.set(lot.key, (totals.get(lot.key) || 0) + lot.value); });
    const ranked = [...totals].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, JAR_TOP_COLORS.length);
    const rank = new Map(ranked.map(([key], i) => [key, JAR_TOP_COLORS[i]]));
    const kindOf = cls => cls === 'crypto' ? 'crypto' : cls === 'stock' ? 'stock' : 'etf';
    const mutedOf = cls => cls === 'crypto' ? 'crypto' : cls === 'stock' || cls === 'other' ? 'stock' : cls === 'free' ? 'free' : 'etf';
    const step = unit / 10;
    const ordered = lots.map((lot, i) => [lot, i]).filter(pair => pair[0].value > 0)
        .sort((a, b) => a[0].date.localeCompare(b[0].date) || a[1] - b[1]).map(pair => pair[0]);

    let stones = [];
    // Каменів не більше ніж можна покласти: якщо їх забагато, укрупнюємо, а не відкидаємо найновіші.
    for (let factor = 1; factor < 1e4; factor *= 1.5) {
        const [lo, hi] = [unit * JAR_MIN_UNITS * factor, unit * JAR_MAX_UNITS * factor];
        const pending = new Map();
        stones = [];
        const emit = (lot, value) => {
            const count = Math.max(1, Math.ceil(value / hi - 1e-9));
            const each = Math.max(step, Math.round(value / count / step) * step);
            for (let i = 0; i < count; i++) {
                stones.push({ key: lot.key, kind: kindOf(lot.cls), color: rank.get(lot.key) || mutedOf(lot.cls), value: each, date: lot.date });
            }
        };
        ordered.forEach(lot => {
            const value = lot.value + (pending.get(lot.key) || 0);
            if (value < lo) return pending.set(lot.key, value);
            pending.delete(lot.key);
            emit(lot, value);
        });
        // Дрібниця, що лишилась, показується, лише якщо це помітно.
        ordered.slice().reverse().forEach(lot => {
            if (pending.has(lot.key)) {
                if (pending.get(lot.key) > unit / 20) emit(lot, pending.get(lot.key));
                pending.delete(lot.key);
            }
        });
        stones.sort((a, b) => a.date.localeCompare(b.date));
        if (stones.length <= JAR_WANTED) break;
    }

    // Просідання за період: порожні каміння з пунктиром лягають зверху, на місці того, що втрачено.
    const ghosts = [];
    moves.forEach(move => {
        if (move.delta > -unit / 2) return;
        const count = Math.min(4, Math.max(1, Math.round(-move.delta / unit)));
        const value = Math.max(step, Math.round(-move.delta / count / step) * step);
        for (let i = 0; i < count; i++) {
            ghosts.push({ key: move.key, kind: kindOf(move.cls), color: rank.get(move.key) || mutedOf(move.cls), value, ghost: true });
        }
    });
    ghosts.sort((a, b) => b.value - a.value || (a.key < b.key ? -1 : 1));
    const legend = ranked.map(([key]) => ({ color: rank.get(key), label: labels[key] || '' }));
    const hasRest = lots.some(lot => lot.value > 0 && !rank.has(lot.key));
    return { stones, ghosts, legend, hasRest };
}

// ---------- SVG ----------

const jarPath = poly => `M${poly.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`;
function jarSmooth(poly) {
    const n = poly.length;
    let d = '';
    for (let i = 0; i < n; i++) {
        const [, p2, p3] = [poly[i], poly[(i + 1) % n], poly[(i + 2) % n]];
        if (i === 0) d += `M${((poly[0][0] + p2[0]) / 2).toFixed(1)} ${((poly[0][1] + p2[1]) / 2).toFixed(1)}`;
        d += `Q${p2[0].toFixed(1)} ${p2[1].toFixed(1)} ${((p2[0] + p3[0]) / 2).toFixed(1)} ${((p2[1] + p3[1]) / 2).toFixed(1)}`;
    }
    return d + 'Z';
}

function jarOutlineD(g) {
    const f = g.f;
    const nl = g.cx - g.nw / 2;
    const nr = g.cx + g.nw / 2;
    return `M${nl.toFixed(1)} ${22 * f}V${38 * f}C${nl.toFixed(1)} ${46 * f} ${g.xl} ${50 * f} ${g.xl} ${g.ys}V${g.yb - g.rb}Q${g.xl} ${g.yb} ${g.xl + g.rb} ${g.yb}H${g.xr - g.rb}Q${g.xr} ${g.yb} ${g.xr} ${g.yb - g.rb}V${g.ys}C${g.xr} ${50 * f} ${nr.toFixed(1)} ${46 * f} ${nr.toFixed(1)} ${38 * f}V${22 * f}`;
}

// Банка зі склом, кришкою й камінням. style: положення в обгортці (задає сторінка).
function jarSvg(geo, placed, label, style = '') {
    const f = geo.f;
    const lid = geo.nw + 12;
    const defs = Object.entries(JAR_PALETTE).map(([key, [a, b]]) =>
        `<linearGradient id="jg-${key}" x1="0.15" y1="0" x2="0.85" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`).join('')
        + '<radialGradient id="jg-shadow" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#000" stop-opacity=".45"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>'
        + '<linearGradient id="jg-glass" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity=".1"/><stop offset=".5" stop-color="#fff" stop-opacity=".02"/><stop offset="1" stop-color="#fff" stop-opacity=".08"/></linearGradient>';
    const stones = placed.map(s => {
        const [cx, cy] = [s.cx, s.cy];
        const outline = s.kind === 'crypto' ? jarPath(s.poly) : jarSmooth(s.poly);
        if (s.ghost) return `<path d="${outline}" fill="none" stroke="${JAR_PALETTE[s.color][0]}" stroke-opacity=".9" stroke-width="1.6" stroke-dasharray="4 3.5" stroke-linejoin="round"/>`;
        let out = `<path d="${outline}" fill="url(#jg-${s.color})" stroke="${s.lit ? '#fff' : '#000'}" stroke-opacity="${s.lit ? '.85' : '.28'}" stroke-width="${s.lit ? 1.6 : .8}" stroke-linejoin="round"/>`;
        if (s.kind === 'crypto') {
            const top = s.poly.slice().sort((p, q) => p[1] - q[1]).slice(0, 2);
            out += `<path d="M${top[0][0].toFixed(1)} ${top[0][1].toFixed(1)}L${cx.toFixed(1)} ${cy.toFixed(1)}L${top[1][0].toFixed(1)} ${top[1][1].toFixed(1)}Z" fill="#fff" fill-opacity=".2"/>`;
        } else {
            const hx = (cx - s.r * 0.25).toFixed(1);
            const hy = (cy - s.r * 0.35).toFixed(1);
            out += `<ellipse cx="${hx}" cy="${hy}" rx="${(s.r * 0.42).toFixed(1)}" ry="${(s.r * 0.2).toFixed(1)}" fill="#fff" fill-opacity=".22" transform="rotate(-24 ${hx} ${hy})"/>`;
        }
        return s.dim ? `<g opacity=".32">${out}</g>` : out;
    }).join('');
    return `<svg viewBox="0 0 ${geo.VBW.toFixed(0)} ${geo.VBH}" role="img" aria-label="${label}" style="display:block;${style}"><defs>${defs}</defs>`
        + `<ellipse cx="${geo.cx.toFixed(1)}" cy="${(geo.yb + 4 * f).toFixed(1)}" rx="${(geo.Wo * 0.51).toFixed(1)}" ry="${8 * f}" fill="url(#jg-shadow)"/>`
        + `<rect x="${(geo.cx - lid / 2).toFixed(1)}" y="${5 * f}" width="${lid.toFixed(1)}" height="${17 * f}" rx="${5 * f}" fill="${(typeof window !== 'undefined' && window.IS_LIGHT) ? '#b4b2aa' : '#3a3f56'}"/><rect x="${(geo.cx - lid / 2).toFixed(1)}" y="${5 * f}" width="${lid.toFixed(1)}" height="${5 * f}" rx="${2.5 * f}" fill="#fff" fill-opacity=".12"/>`
        + `<path d="${jarOutlineD(geo)}" fill="url(#jg-glass)" stroke="#6a7190" stroke-width="${(2.6 * f).toFixed(1)}" stroke-linejoin="round"/>${stones}`
        + `<path d="M${(geo.xl + 14 * f).toFixed(1)} ${(geo.ys + 16 * f).toFixed(1)}V${(geo.yb - 44 * f).toFixed(1)}" stroke="#fff" stroke-opacity=".22" stroke-width="${4 * f}" stroke-linecap="round"/>`
        + `<path d="M${(geo.xr - 14 * f).toFixed(1)} ${(geo.ys + 16 * f).toFixed(1)}V${(geo.ys + 70 * f).toFixed(1)}" stroke="#fff" stroke-opacity=".1" stroke-width="${3 * f}" stroke-linecap="round"/></svg>`;
}

// Ледь помітний пунктирний контур більшої банки за поточною.
function jarOutlineSvg(geo, style = '') {
    const f = geo.f;
    const lid = geo.nw + 12;
    return `<svg aria-hidden="true" viewBox="0 0 ${geo.VBW.toFixed(0)} ${geo.VBH}" style="display:block;pointer-events:none;${style}">`
        + `<rect x="${(geo.cx - lid / 2).toFixed(1)}" y="${5 * f}" width="${lid.toFixed(1)}" height="${17 * f}" rx="${5 * f}" fill="none" stroke="#6a7190" stroke-opacity=".28" stroke-width="${2 * f}"/>`
        + `<path d="${jarOutlineD(geo)}" fill="none" stroke="#6a7190" stroke-opacity=".28" stroke-width="${(2.4 * f).toFixed(1)}" stroke-linejoin="round" stroke-dasharray="${7 * f} ${6 * f}"/></svg>`;
}

// Банка потрібного етапу (0..2) з камінням. stages: суми етапів, unit: скільки доларів у звичайному камені (1% цілі).
// Результат кешується, щоб не перераховувати розкладку при кожному перемальовуванні екрана.
const jarCache = new Map();
const jarGeoCache = [];
const jarGeoOf = stage => jarGeoCache[stage] || (jarGeoCache[stage] = jarGeometry(JAR_SCALE[stage]));
function jarBuild(stage, lots, unit, stages, { moves = [], lit = null, labels = {} } = {}) {
    const stones = jarStones(lots, unit, moves, labels);
    const signature = [stage, unit, stages.join(','), ...stones.stones.map(s => `${s.key}${s.value}`), ...stones.ghosts.map(s => `~${s.key}${s.value}`)].join('|');
    let hit = jarCache.get(signature);
    if (!hit) {
        const geo = jarGeoOf(stage);
        const scale = jarGeoOf(0).area * JAR_FILL / (stages[0] || 1);
        hit = { geo, placed: jarLay(geo, stones.stones.concat(stones.ghosts), scale, jarHash(signature)) };
        if (jarCache.size > 12) jarCache.delete(jarCache.keys().next().value);
        jarCache.set(signature, hit);
    }
    // Підсвічуємо камені, додані за період (lit: { from, to }), бо вони лежать зверху. Решта тьмяніє.
    const real = hit.placed.filter(stone => !stone.ghost);
    const inside = stone => !!lit && stone.date >= lit.from && stone.date <= lit.to;
    const litCount = real.filter(inside).length;
    // Якщо додано все (або нічого), виділяти нема що.
    const placed = litCount > 0 && litCount < real.length
        ? hit.placed.map(stone => stone.ghost ? stone : { ...stone, lit: inside(stone), dim: !inside(stone) })
        : hit.placed;
    const marks = { lit: placed !== hit.placed, ghosts: hit.placed.some(stone => stone.ghost) };
    return { geo: hit.geo, placed, legend: stones.legend, hasRest: stones.hasRest, marks };
}

if (typeof module !== 'undefined') module.exports = { jarStages, jarCurrentStage, jarShort, jarGeometry, jarLay, jarStones, jarSvg, jarOutlineSvg, jarBuild, jarGeoOf, jarRandom, jarHash, JAR_SCALE };
