// Стилі зібрані заздалегідь у styles.css. Після змін класів у index.html чи в .js:
// npx tailwindcss@3.4 -c tailwind.config.js -i tailwind.css -o styles.css --minify
module.exports = {
    content: ['./index.html', './app.js', './icons.js', './pko.js', './capital.js', './invest.js', './period.js', './achievements.js', './cat.js'],
    theme: {
        extend: {
            colors: {
                sumbg: '#181a24',      // тло
                sumcard: '#232635',    // картки
                sumsoft: '#2f3347',    // заглиблення, натиснуте
                sumline: '#3a3f56',    // рамки
                sumink: '#eef0f8',     // основний текст
                sumtext: '#a6abc3',    // другорядний текст
                sumacc: '#5b5fd9',     // акцент інтерфейсу (заливка)
                sumgood: '#22835a',    // увімкнені «Доходи»
                sumbad: '#c2483e',     // видалення
                sumexp: '#bd4d38',     // увімкнені «Витрати»
                sumwarn: '#f2c46c',    // увага
                sumwarnbg: '#383021'
            },
            // На темному тлі кольоровий текст має бути світлішим за заливку того самого кольору.
            textColor: { sumacc: '#aaadff', sumgood: '#5ed29b', sumbad: '#ff8a7e' },
            fontFamily: { sans: ['Onest', 'ui-sans-serif', 'system-ui', '-apple-system', 'sans-serif'] }
        }
    }
};
