'use strict';

// ===================== Двоколірні значки =====================
// Кожен значок — це заливка (напівпрозора) і лінії поверх неї, обидві в кольорі категорії.

const circlePath = (x, y, r) => `M${x} ${y - r}a${r} ${r} 0 100 ${r * 2} ${r} ${r} 0 000-${r * 2}z`;

const ICONS = {
    apple: ['M12 8c-2-2-7-1.5-7 4 0 4 3 8.5 5 8.5 1 0 1-.5 2-.5s1 .5 2 .5c2 0 5-4.5 5-8.5 0-5.5-5-6-7-4z', 'M12 8c0-2.5 1-4 3-4.5'],
    cart: ['M6.2 7H20l-2.4 8H7.9z', `M3 4h2.4l2.5 11${circlePath(9.5, 19.5, 1.2)}${circlePath(16.5, 19.5, 1.2)}`],
    burger: ['M4 10a8 6 0 0116 0zM5 16h14v1a3 3 0 01-3 3H8a3 3 0 01-3-3z', 'M4 13h16'],
    bus: ['M7 4h10a2 2 0 012 2v11H5V6a2 2 0 012-2z', 'M5 11h14M8 17v3M16 17v3M8.5 14h.01M15.5 14h.01'],
    taxi: ['M5 17v-5l2-5h10l2 5v5z', 'M5 12h14M7 17v2.5M17 17v2.5M10 7V4.5h4V7M8 14.5h.01M16 14.5h.01'],
    house: ['M4 11l8-7 8 7v9H4z', 'M10 20v-5h4v5'],
    key: [circlePath(8, 15.5, 4.5), 'M11.2 12.3L20 4M16.5 7.5L19 10M14 10l2 2'],
    bulb: ['M12 3a6 6 0 013.5 10.9c-.6.4-1 1.1-1 1.9V16h-5v-.2c0-.8-.4-1.5-1-1.9A6 6 0 0112 3z', 'M9.5 19h5M10.5 21.5h3'],
    spray: ['M8 10h7a2 2 0 012 2v8a1 1 0 01-1 1H9a1 1 0 01-1-1z', 'M10 10V6h4v4M10 6H8M17 4h.01M19.5 6h.01M17 8h.01'],
    sofa: ['M3 12a2 2 0 014 0v2h10v-2a2 2 0 014 0v6H3z', 'M6 10V8a2 2 0 012-2h8a2 2 0 012 2v2M5 18v2M19 18v2'],
    phone: ['M8 3h8a1 1 0 011 1v16a1 1 0 01-1 1H8a1 1 0 01-1-1V4a1 1 0 011-1z', 'M11 18h2'],
    ticket: ['M4 7h16v3a2 2 0 000 4v3H4v-3a2 2 0 000-4z', 'M14 7v10'],
    gamepad: ['M8 8h8a5 5 0 015 5c0 3-1 5-2.5 5s-2-2.5-4-2.5h-5C7.5 15.500 7 18 5.500 18S3 16 3 13a5 5 0 015-5z', 'M8 11v3M6.5 12.5h3M15.5 11.5h.01M17.5 13.5h.01'],
    film: ['M4 9h16v10a1 1 0 01-1 1H5a1 1 0 01-1-1z', 'M4 9l.8-4.5L19 5l1 4M9 5L7.8 9M15 5l-1.2 4'],
    scissors: [`${circlePath(6, 7, 3)}${circlePath(6, 17, 3)}`, 'M8.5 8.5L20 18M8.5 15.5L20 6'],
    bottle: ['M8 10h8v9a2 2 0 01-2 2h-4a2 2 0 01-2-2z', 'M10 10V7h4v3M12 7V3.5h4'],
    comb: ['M4 6h16v5H4z', 'M6 11v7M9 11v5M12 11v7M15 11v5M18 11v7'],
    heart: ['M12 20s-8-4.7-8-10.5A4.5 4.5 0 0112 7a4.5 4.5 0 018 2.5C20 15.3 12 20 12 20z', ''],
    pill: ['M13.5 4.5a4.2 4.2 0 016 6L15 15 9 9z', 'M9 9l-4.5 4.5a4.2 4.2 0 006 6L15 15'],
    medic: ['M9 4h6v5h5v6h-5v5H9v-5H4V9h5z', ''],
    shirt: ['M8 4L3 7l2 4 2-1v10h10V10l2 1 2-4-5-3c-1 1.5-2.5 2-4 2s-3-.5-4-2z', ''],
    laptop: ['M5 5h14v11H5z', 'M2.5 19h19'],
    gift: ['M4 9h16v4H4zM5 13h14v7H5z', 'M12 9v11M12 9c-1-4-6-5-6-2 0 2 4 2 6 2zM12 9c1-4 6-5 6-2 0 2-4 2-6 2z'],
    box: ['M4 8l8-4 8 4v8l-8 4-8-4z', 'M4 8l8 4 8-4M12 12v8'],
    cash: ['M3 7h18v10H3z', circlePath(12, 12, 2.5)],
    trend: ['M3 20v-5l6-5 4 4 8-8v14z', 'M3 15l6-6 4 4 8-8M15 5h6v6'],
    back: ['', 'M9 7l-5 5 5 5M4 12h11a5 5 0 015 5v1'],
    swap: ['', 'M7 4L3 8l4 4M3 8h14M17 12l4 4-4 4M21 16H7'],
    wrench: ['M14.5 4a5 5 0 00-4.6 7L4 17l3 3 6-5.900a5 5 0 006.5-6.500L16 11l-3-3 3.400-3.500z', ''],
    hourglass: ['M7 4h10c0 4-3 6-5 8-2-2-5-4-5-8zM7 20h10c0-4-3-6-5-8-2 2-5 4-5 8z', 'M5 4h14M5 20h14'],
    question: [circlePath(12, 12, 9), 'M9.5 9.5a2.5 2.5 0 115 0c0 1.8-2.5 2-2.5 4M12 17h.01'],
    card: ['M3 6h18v12H3z', 'M3 10h18'],
    jar: ['M8 8h8l2 3v8a2 2 0 01-2 2H8a2 2 0 01-2-2v-8z', 'M7 3h10M9 3v5M15 3v5M10 15h4'],
    coin: [circlePath(12, 12, 9), 'M15 9.5a4 4 0 100 5'],
    bank: ['M3 9l9-5 9 5z', 'M5 12v6M10 12v6M14 12v6M19 12v6M3 21h18'],
    paper: ['M6 3h9l4 4v14H6z', 'M9 11h7M9 15h7']
};

function iconSvg(name, color, size = 22) {
    const [fill, line] = ICONS[name] || ICONS.card;
    return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">`
        + (fill ? `<path d="${fill}" fill="${color}" fill-opacity=".34"/>` : '')
        + (line ? `<path d="${line}"/>` : '') + '</svg>';
}

// Значок на світлій плитці того самого кольору.
// Світліший відтінок того самого кольору, щоб значок читався на темному.
function lighten(color, amount = 0.35) {
    const channel = at => parseInt(color.slice(at, at + 2), 16);
    return '#' + [1, 3, 5].map(at => Math.round(channel(at) + (255 - channel(at)) * amount).toString(16).padStart(2, '0')).join('');
}

function iconTile(name, color, size = 44) {
    return `<span class="shrink-0 flex items-center justify-center" style="width: ${size}px; height: ${size}px; border-radius: ${Math.round(size * 0.34)}px; background-color: ${color}33">${iconSvg(name, lighten(color), Math.round(size * 0.64))}</span>`;
}

// Банківські картки замість букв: червона PKO зі смугами і чорна Monobank зі значком безконтактної оплати.
const CARD_ART = {
    pko: { base: '#c3242c', edge: '#e2646a', art: '<path d="M25 1h7L21 25h-7z" fill="#fff" opacity=".18"/><path d="M35 1h2.5L27 25h-4z" fill="#fff" opacity=".12"/>' },
    mono: { base: '#0b0b0e', edge: '#7b8095', art: '<path d="M27.5 9.5a5 5 0 010 7M30.5 7.5a8.5 8.5 0 010 11M33.5 5.5a12 12 0 010 15" fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round" opacity=".85"/>' }
};

function cardArt(bank, width = 40) {
    const card = CARD_ART[bank];
    return `<svg width="${width}" height="${Math.round(width * 0.65)}" viewBox="0 0 40 26" aria-hidden="true"><rect x=".6" y=".6" width="38.8" height="24.8" rx="5" fill="${card.base}" stroke="${card.edge}" stroke-width="1.2"/>${card.art}<rect x="5" y="7" width="9" height="7" rx="1.8" fill="#e8c56b"/><rect x="5" y="18" width="13" height="2.2" rx="1.1" fill="#fff" opacity=".6"/></svg>`;
}

// Суцільна плитка з білим значком: для того, що має виділятися серед сусідів.
function solidTile(name, color, size = 44) {
    return `<span class="shrink-0 flex items-center justify-center" style="width: ${size}px; height: ${size}px; border-radius: ${Math.round(size * 0.34)}px; background-color: ${color}">${iconSvg(name, '#ffffff', Math.round(size * 0.62))}</span>`;
}

// Темна картка, ледь підфарбована в колір того, що на ній, щоб сусідні не зливалися.
const tintStyle = color => `background-color: #232635; background-image: linear-gradient(${color}1f, ${color}1f); border-color: ${color}55`;
// Приглушений кольоровий блок із білим текстом. Перший колір лишається, якщо телефон не вміє color-mix.
const heroStyle = color => `background-color: ${color}; background-image: linear-gradient(135deg, color-mix(in srgb, ${color} 70%, #181a24), color-mix(in srgb, ${color} 38%, #181a24))`;

// Значки, що стоять прямо в розмітці сторінки: <span data-icon="cash" data-color="#23854c">.
if (typeof document !== 'undefined') {
    document.querySelectorAll('[data-card]').forEach(element => { element.innerHTML = cardArt(element.dataset.card, 44); });
    document.querySelectorAll('[data-icon]').forEach(element => { element.innerHTML = iconTile(element.dataset.icon, element.dataset.color, Number(element.dataset.size) || 40); });
}
