# Карта эталона: где в `romuney/adoption` сделано то, что требует стандарт

Эталон — Proteus Adoption NEXT, ветка `custom-ca`, папка `Параллельный отчёт — pa_next/`.
Это боевой отчёт: в нём есть бизнес-логика, которой в стандарте нет. Код в этот репозиторий
**переносится только через шаблоны** (`templates/`) — обобщённо и с тестом.

| Глава стандарта | Эталон | Шаблон здесь |
|---|---|---|
| 00 Принципы, порядок поставки | `0. Начни здесь.md`, `00. ВНЕДРИТЬ — …md` | `playbooks/` |
| 01 Архитектура | `UI.md`, `DATA.md` | `standard/01-architecture.md` |
| 02 Helicopter | `1. Helicopter — …yaml` | `templates/helicopter.template.yaml` |
| 03 Датасеты | `3. SQL — шапка.sql`, `5.`, `7.` | `templates/dataset.template.sql` |
| 04 Раздельная поставка | `src/main.js` (шина, очередь, версии), `src/loader.js` | `templates/main.chart.js` блоки 3–6, `templates/loader.chart.js` |
| 05 CSS борда | `9. CSS — дашборд.css`, `tools/parallel/build_ui.py`, `tools/parallel/header_reveal.py` | `tools/build_board.py` |
| 05 Шторка | `14. Markdown — управление шапкой.md` | `tools/build_board.py` |
| 06 CROSS DATA | `src/brand.js`, `src/brand.css`, `src/assets/` | `assets/`, блок 2 `main.chart.js` |
| 07 Дизайн-система | `DESIGN_SYSTEM.md` §16 (профиль Proteus), §1–15 (ядро) | блок 2 `main.chart.js` |
| 08 Иконки и анимации | `Виджеты/pa-one.chart.js`, `pa-reports-body.chart.js` (иконки), `src/motion.js`, `src/scrollbars.js` | `standard/08-icons-motion.md` |
| 09 Тултипы | `src/tooltips.js` | блок 7 `main.chart.js` |
| 10 Состояния | `src/main.js` (`updateWindow`, покрытия) | блоки 6–7 `main.chart.js` |
| 11 Приёмка | `Проверки/` эталона | `tools/test_*.cjs` |
| Энциклопедия платформы | `docs/vendor/proteus-playbook/` (17 глав, правила о Superset 2.1, ClickHouse, песочнице) | ссылки в главах |

## Второй образец: детальные списки

`romuney/detail_list` (приватный), папка `Поставка — Детальные списки (по частям)/`: раскладка
«панель фильтров слева + список», один видимый чарт и загрузчики «разной скорости», область — одна вкладка
борда с несколькими вкладками (`rootPath` = `TAB-…`, прочие чарты вкладки — в `excluded`), загрузчики
никого не фильтруют. Пример конфига этой формы — `examples/tab-board.example.json`. Уроки оттуда в
стандарте: BJ-03, BJ-06 (native filters в каждом запросе), BJ-07 (не открывать настройку областей).

## Соответствие имён

| Эталон | Здесь |
|---|---|
| `PA_NEXT_V1` (тип сообщения шины) | `CDBUS_V1` |
| `window.__paNext`, `window.__paNextLoader` | `window.__cdMain`, `window.__cdLoader` |
| части `head` / `cat` / `one` | `main` / любые имена из конфига |
| префикс `pa_next_` | `prefix` из конфига |
| классы `pa-next-*` | `cd-*` |
