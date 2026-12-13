// Стилі зібрані заздалегідь у styles.css. Після змін класів у index.html чи в .js:
// npx tailwindcss@3.4 -c tailwind.config.js -i tailwind.css -o styles.css --minify
module.exports = {
    content: ['./index.html', './app.js', './icons.js', './pko.js', './capital.js', './invest.js', './period.js', './achievements.js', './cat.js'],
    theme: {
        extend: {
            colors: {
                // Кольори беруться зі змінних (див. <style> у index.html): темна й світла теми мають свої значення.
                sumbg: 'rgb(var(--sumbg) / <alpha-value>)',        // тло
                sumcard: 'rgb(var(--sumcard) / <alpha-value>)',    // картки
                sumsoft: 'rgb(var(--sumsoft) / <alpha-value>)',    // заглиблення, натиснуте
                sumline: 'rgb(var(--sumline) / <alpha-value>)',    // рамки
                sumink: 'rgb(var(--sumink) / <alpha-value>)',      // основний текст
                sumtext: 'rgb(var(--sumtext) / <alpha-value>)',    // другорядний текст
                sumacc: 'rgb(var(--sumacc) / <alpha-value>)',      // акцент інтерфейсу (заливка)
                sumgood: 'rgb(var(--sumgood) / <alpha-value>)',    // увімкнені «Доходи»
                sumbad: 'rgb(var(--sumbad) / <alpha-value>)',      // видалення
                sumexp: 'rgb(var(--sumexp) / <alpha-value>)',      // увімкнені «Витрати»
                sumwarn: 'rgb(var(--sumwarn) / <alpha-value>)',    // увага
                sumwarnbg: 'rgb(var(--sumwarnbg) / <alpha-value>)'
            },
            // Кольоровий текст: на темному тлі світліший за заливку того самого кольору, на світлому темніший.
            textColor: {
                sumacc: 'rgb(var(--sumacc-text) / <alpha-value>)',
                sumgood: 'rgb(var(--sumgood-text) / <alpha-value>)',
                sumbad: 'rgb(var(--sumbad-text) / <alpha-value>)'
            },
            fontFamily: { sans: ['Onest', 'ui-sans-serif', 'system-ui', '-apple-system', 'sans-serif'] }
        }
    }
};
