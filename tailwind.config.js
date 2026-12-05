// Стилі зібрані заздалегідь у styles.css. Після змін класів у index.html чи app.js:
// npx tailwindcss@3.4 -c tailwind.config.js -i tailwind.css -o styles.css --minify
module.exports = {
    darkMode: 'class',
    content: ['./index.html', './app.js', './pko.js', './capital.js', './invest.js', './period.js'],
    theme: { extend: { colors: { sumbg: '#0b0e14', sumcard: '#151923', sumblue: '#2d63f5', sumtext: '#7a8294' } } }
};
