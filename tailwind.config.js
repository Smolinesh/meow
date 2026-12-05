// Стилі зібрані заздалегідь у styles.css. Після змін класів у index.html чи в .js:
// npx tailwindcss@3.4 -c tailwind.config.js -i tailwind.css -o styles.css --minify
module.exports = {
    content: ['./index.html', './app.js', './icons.js', './pko.js', './capital.js', './invest.js', './period.js'],
    theme: {
        extend: {
            colors: {
                sumbg: '#ecebe8',      // тло
                sumcard: '#fafaf8',    // картки
                sumsoft: '#e5e4df',    // заглиблення, натиснуте
                sumline: '#dddcd6',    // рамки
                sumink: '#222427',     // основний текст
                sumtext: '#5a5e64',    // другорядний текст
                sumacc: '#5154d4',     // акцент інтерфейсу
                sumgood: '#1d7249',    // дохід, плюс
                sumbad: '#b93a2f',     // мінус, видалення
                sumexp: '#c24a33',     // увімкнені «Витрати»
                sumwarn: '#845400',    // увага
                sumwarnbg: '#f6ebcb'
            },
            fontFamily: { sans: ['Onest', 'ui-sans-serif', 'system-ui', '-apple-system', 'sans-serif'] }
        }
    }
};
