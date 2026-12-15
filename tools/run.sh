#!/bin/bash
# Запуск Playwright-скрипта з мок-сервером: bash tools/run.sh e2e.py
cd "$(dirname "$0")"
pkill -f "node server.js" || true; sleep 0.5
(TZ=Europe/Kyiv nohup node server.js > server.log 2>&1 &); sleep 1
TZ=Europe/Warsaw timeout 150 python3 "$@"
