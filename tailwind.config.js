// Стилі зібрані заздалегідь у styles.css. Після змін класів у index.html чи в .js:
// npx tailwindcss@3.4 -c tailwind.config.js -i tailwind.css -o styles.css --minify
module.exports = {
    content: ['./index.html', './app.js', './icons.js', './pko.js', './capital.js', './invest.js', './period.js'],
    theme: {
        extend: {
            colors: {
                sumbg: '#e8ebf6',      // тло
                sumcard: '#ffffff',    // картки
                sumsoft: '#dce0f0',    // заглиблення, натиснуте
                sumline: '#d3d8ea',    // рамки
                sumink: '#1f2133',     // основний текст
                sumtext: '#555a70',    // другорядний текст
                sumacc: '#5154d4',     // акцент інтерфейсу
                sumgood: '#1d7249',    // дохід, плюс
                sumbad: '#b93a2f',     // мінус, видалення
                sumexp: '#c24a33',     // увімкнені «Витрати»
                sumwarn: '#845400',    // увага
                sumwarnbg: '#ffecb8'
            },
            fontFamily: { sans: ['Onest', 'ui-sans-serif', 'system-ui', '-apple-system', 'sans-serif'] }
        }
    }
};
