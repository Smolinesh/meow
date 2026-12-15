#!/bin/bash
# Швидка перевірка: синтаксис усіх JS, збірка Tailwind, юніт-тести.
set -e
cd "$(dirname "$0")/.."
T=tools
[ -d $T/node_modules ] || (cd $T && npm install --silent)
node -e "const fs=require('fs'),vm=require('vm');new vm.Script(['theme.js','icons.js','game.js','period.js','invest-math.js','recap.js','pko.js','cat.js','capital.js','achievements.js','jar.js','invest.js','app.js'].map(f=>fs.readFileSync(f,'utf8').replace(/'use strict';/g,'')).join('\n;\n'))"
NODE_PATH=$T/node_modules $T/node_modules/.bin/tailwindcss -c tailwind.config.js -i tailwind.css -o styles.css --minify 2>&1 | tail -2
grep -o "url([^)]*)" styles.css || true
for t in game invest backend pko release math jar recap; do TZ=Europe/Kyiv node $T/$t.test.js 2>&1 | tail -2; done
TZ=Europe/Warsaw node $T/period.test.js 2>&1 | tail -2
