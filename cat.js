'use strict';

// ===================== Кіт та його речі =====================
// Намальований кодом: росте з рівнем і носить те, що здобуто за особливі досягнення.

const ACCESSORIES = {
    party: { slot: 'head', title: 'Святковий ковпак', box: '80 0 62 46' },
    nightcap: { slot: 'head', title: 'Нічний ковпак', box: '62 8 128 76' },
    crown: { slot: 'head', title: 'Корона', box: '74 0 72 46' },
    glasses: { slot: 'face', title: 'Окуляри', box: '68 56 84 40' },
    monocle: { slot: 'face', title: 'Монокль', box: '108 56 52 66' },
    bowtie: { slot: 'neck', title: 'Метелик', box: '86 106 48 32' },
    scarf: { slot: 'neck', title: 'Шарф', box: '66 104 88 68' },
    chain: { slot: 'neck', title: 'Золотий ланцюг', box: '76 108 68 54' },
    cape: { slot: 'back', title: 'Плащ', box: '36 100 148 92' }
};

const ACCESSORY_ART = {
    party: `<g transform="rotate(-9 111 40)"><path d="M92 41L112 5l19 36q-20 8-39 0z" fill="#5b5fd9"/><path d="M101 25q11 4 21 0l4 8q-15 6-29 0zM108 12q4 2 8 0l2 5q-6 3-12 0z" fill="#f2c46c"/><circle cx="112" cy="6" r="5.5" fill="#ff8a7e"/></g>`,
    nightcap: `<path d="M72 52C76 22 108 15 132 24c22 7 40 18 46 40l-12 4c-6-14-14-19-22-19l5 11z" fill="#4a63cf"/><path d="M86 31q20-9 40-6M148 33q9 7 15 16" fill="none" stroke="#8ea0ee" stroke-width="5" stroke-linecap="round"/><path d="M70 54q40-24 80 0" fill="none" stroke="#eef0f8" stroke-width="10" stroke-linecap="round"/><circle cx="173" cy="69" r="9" fill="#eef0f8"/>`,
    crown: `<path d="M84 42L79 12l17 13 14-21 14 21 17-13-5 30q-26-9-52 0z" fill="#f2c14e" stroke="#c9952a" stroke-width="2" stroke-linejoin="round"/><circle cx="110" cy="27" r="4" fill="#e0524a"/><circle cx="94" cy="32" r="3" fill="#54b8d6"/><circle cx="126" cy="32" r="3" fill="#54b8d6"/><circle cx="79" cy="11" r="3.5" fill="#f2c14e"/><circle cx="110" cy="4" r="3.5" fill="#f2c14e"/><circle cx="141" cy="11" r="3.5" fill="#f2c14e"/>`,
    glasses: `<g fill="#bfe4ff" fill-opacity=".18" stroke="#4a56c8" stroke-width="3.5"><circle cx="90" cy="76" r="15"/><circle cx="130" cy="76" r="15"/></g><path d="M105 74q5-5 10 0M75 73l-15-5M145 73l15-5" fill="none" stroke="#4a56c8" stroke-width="3.5" stroke-linecap="round"/>`,
    monocle: `<circle cx="130" cy="76" r="15" fill="#bfe4ff" fill-opacity=".2" stroke="#e0b44a" stroke-width="3.5"/><path d="M142 85q14 14 3 34" fill="none" stroke="#e0b44a" stroke-width="2" stroke-dasharray="1 4" stroke-linecap="round"/>`,
    bowtie: `<path d="M108 121L89 110q-4 11 0 23zM112 121l19-11q4 11 0 23z" fill="#e0524a" stroke="#a9342f" stroke-width="1.5" stroke-linejoin="round"/><rect x="104" y="115" width="12" height="13" rx="4" fill="#b8403a"/>`,
    scarf: `<path d="M72 109q38 22 76 0l3 13q-41 25-82 0z" fill="#1f9c88"/><path d="M128 125l19-5 6 42-18 5z" fill="#1f9c88"/><path d="M131 140l18-4M133 152l18-4M89 121l-2 13M109 125v13" fill="none" stroke="#a8ead9" stroke-width="3" stroke-linecap="round"/>`,
    chain: `<path d="M81 113q29 40 58 0" fill="none" stroke="#f2c14e" stroke-width="6" stroke-linecap="round" stroke-dasharray="4 6"/><circle cx="110" cy="144" r="12" fill="#f2c14e" stroke="#c9952a" stroke-width="2"/><path d="M110 136v16M115 140q-5-3-9 0t4 4 4 4-9 0" fill="none" stroke="#8a6414" stroke-width="2" stroke-linecap="round"/>`,
    cape: `<path d="M82 112C48 128 38 166 40 189q35-9 70 0 35-9 70 0c2-23-8-61-42-77z" fill="#a8324f"/><path d="M82 112C60 128 56 164 58 185M138 112c22 16 26 52 24 73" fill="none" stroke="#d35a74" stroke-width="4" stroke-linecap="round"/>`
};

function accessorySvg(name, size = 44) {
    const item = ACCESSORIES[name];
    return `<svg width="${size}" height="${size}" viewBox="${item.box}" aria-hidden="true">${ACCESSORY_ART[name]}</svg>`;
}

const catCoins = (x, count) => Array.from({ length: count }, (_, i) =>
    `<ellipse cx="${x}" cy="${187 - i * 7}" rx="15" ry="5.5" fill="#f2c14e" stroke="#b9871f" stroke-width="1.5"/>`).join('');
const catSpark = (x, y, r) => `<path d="M${x} ${y - r}q${r * .18} ${r * .82} ${r} ${r}-${r * .82} ${r * .18}-${r} ${r}-${r * .18}-${r * .82}-${r}-${r} ${r * .82}-${r * .18} ${r}-${r}z" fill="#ffe29a"/>`;

// worn: { head, face, neck, back } з назвами речей або порожньо.
function catSvg(level, worn = {}, size = 200) {
    const fur = '#f2a24a';
    const dark = '#d67d2b';
    const cream = '#ffe9cb';
    const ink = '#2a2233';
    const scale = level < 3 ? 0.84 : level < 5 ? 0.92 : 1;
    const eye = level < 3 ? 1.18 : 1;
    const eyeAt = x => `<ellipse cx="${x}" cy="76" rx="${7.5 * eye}" ry="${9.5 * eye}" fill="${ink}"/><circle cx="${x + 2.8}" cy="72" r="${3.1 * eye}" fill="#fff"/><circle cx="${x - 2.5}" cy="80" r="1.6" fill="#fff"/>`;
    const art = name => name ? ACCESSORY_ART[name] || '' : '';
    // Чим вищий рівень, тим багатше довкола.
    const around = [
        level >= 8 ? '<circle cx="110" cy="95" r="94" fill="#f2c14e" opacity=".14"/>' : '<circle cx="110" cy="100" r="88" fill="#fff" opacity=".05"/>',
        level >= 4 ? '<ellipse cx="110" cy="186" rx="78" ry="11" fill="#5b5fd9"/><ellipse cx="110" cy="183" rx="70" ry="7" fill="#7a7ee8"/>' : '<ellipse cx="110" cy="188" rx="62" ry="7" fill="#000" opacity=".22"/>',
        level >= 7 ? catSpark(30, 52, 10) + catSpark(194, 34, 7) + catSpark(185, 104, 5) : ''
    ].join('');
    const treasure = (level >= 5 ? catCoins(36, level >= 6 ? 4 : 2) : '') + (level >= 6 ? catCoins(190, 3) : '');
    return `<svg width="${size}" height="${Math.round(size * 200 / 220)}" viewBox="0 0 220 200" role="img" aria-label="Твій кіт">${around}
        <g transform="translate(110 188) scale(${scale}) translate(-110 -188)">
            ${art(worn.back)}
            <path d="M146 172c34 8 54-12 45-38-3-10-13-14-19-9" fill="none" stroke="${fur}" stroke-width="17" stroke-linecap="round"/>
            <path d="M189 149l9-3M187 135l8-7M172 177l3 9" fill="none" stroke="${dark}" stroke-width="6" stroke-linecap="round"/>
            <path d="M110 94c-35 0-48 42-48 65 0 20 18 27 48 27s48-7 48-27c0-23-13-65-48-65z" fill="${fur}"/>
            <path d="M65 146l13 3M66 160l12 1M155 146l-13 3M154 160l-12 1" stroke="${dark}" stroke-width="5" stroke-linecap="round"/>
            <ellipse cx="110" cy="152" rx="26" ry="30" fill="${cream}"/>
            <ellipse cx="93" cy="181" rx="15" ry="9" fill="${cream}"/><ellipse cx="127" cy="181" rx="15" ry="9" fill="${cream}"/>
            <path d="M88 181v6M97 181v6M123 181v6M132 181v6" stroke="${dark}" stroke-width="2" stroke-linecap="round"/>
            <path d="M65 68L63 23q1-7 7-3l32 22zM155 68l2-45q-1-7-7-3l-32 22z" fill="${fur}"/>
            <path d="M71 52l-1-23 18 14zM149 52l1-23-18 14z" fill="#f78f9d"/>
            <ellipse cx="110" cy="79" rx="53" ry="44" fill="${fur}"/>
            <path d="M110 37v14M97 39l3 11M123 39l-3 11M59 81l12 1M61 93l11-2M161 81l-12 1M159 93l-11-2" stroke="${dark}" stroke-width="5" stroke-linecap="round"/>
            <ellipse cx="110" cy="99" rx="26" ry="16" fill="${cream}"/>
            ${eyeAt(90)}${eyeAt(130)}
            <ellipse cx="75" cy="95" rx="8" ry="5" fill="#f7707f" opacity=".45"/><ellipse cx="145" cy="95" rx="8" ry="5" fill="#f7707f" opacity=".45"/>
            <path d="M104.5 90q5.5-3 11 0l-5.5 6.500z" fill="#e8687a"/>
            <path d="M110 96v4q-5 7-11 2M110 100q5 7 11 2" fill="none" stroke="${ink}" stroke-width="2" stroke-linecap="round"/>
            <path d="M82 98l-30-3M83 104l-27 6M138 98l30-3M137 104l27 6" stroke="#fff3df" stroke-width="1.6" stroke-linecap="round" opacity=".85"/>
            ${art(worn.neck)}${art(worn.face)}${art(worn.head)}
        </g>${treasure}</svg>`;
}

// Що кіт носить: обране тобою, а де не обирав, найцінніше зі здобутого (воно в списку нижче).
function catOutfit(accessories, choice = {}) {
    const worn = {};
    Object.entries(ACCESSORIES).forEach(([name, item]) => {
        if (choice[item.slot] === undefined && accessories[name]?.owned) worn[item.slot] = name;
    });
    Object.entries(choice).forEach(([slot, name]) => {
        if (accessories[name]?.owned) worn[slot] = name;
    });
    return worn;
}

if (typeof module !== 'undefined') module.exports = { catSvg, catOutfit, accessorySvg, ACCESSORIES };
