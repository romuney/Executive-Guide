#!/usr/bin/env bash
# Полная проверка гайда: сборка примера, синтаксис JS, шина в Chromium, CSS борда.
# Нужны Python 3.9+, Node 18+ и Playwright с Chromium (require('playwright')).
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=build/example
python3 tools/build_board.py examples/board.example.json --out "$OUT" >/dev/null
python3 tools/build_board.py examples/board.example.json --out "$OUT" --check
for f in "$OUT"/*.js; do node --check "$f"; done
echo "PASS: JS поставки синтаксически корректен"
node tools/test_bus.cjs "$OUT"
node tools/test_board_css.cjs "$OUT"
python3 tools/build_board.py examples/shell-only.example.json --out build/shell --shell-only >/dev/null
node tools/test_board_css.cjs build/shell
node recipes/hierarchical-filter/test.cjs
python3 tools/build_board.py examples/tab-board.example.json --out build/tab >/dev/null
for f in build/tab/*.js; do node --check "$f"; done
node tools/test_board_css.cjs build/tab
python3 tools/check_scopes.py build/example build/tab
node tools/test_targets.cjs build/example
node tools/test_targets.cjs build/tab
node tools/test_board_check.cjs build/example
node tools/test_board_check.cjs build/tab
