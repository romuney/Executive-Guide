# Рецепт: иерархический фильтр (оргструктура, каталог разделов, география)

**Статус:** проверен в бою · **Версия:** 1 · **Образец:** `romuney/adoption`, ветка `custom-ca`,
`Виджеты/pa-head.chart.js` (`orgRows`, `orgUnder`, обработчик `data-cack`) и `Виджеты/pa-audience.data.sql`
(`ca_org_f`).

## Когда брать

Значения фильтра образуют дерево глубиной до 5 уровней, и пользователь выбирает **ветку целиком**:
«весь Блок», «Департамент и всё под ним». Плоский мультивыбор здесь не годится: сотни значений и
новые подразделения, которые надо было бы добавлять руками.

## Что видит пользователь

```
[ Поиск подразделения         ]
▾ ☑ Компания                    2 968
    ▸ ☑ Блок А  (недоступна)    1 940     ← отмечена родителем
    ▸ ☑ Блок Б  (недоступна)    1 028
```
- Каретка `▸/▾` — отдельная цель 28×28 (DZ-06), клик по названию = клик по галочке.
- Выбор узла = всё его поддерево; галочки потомков отмечены и недоступны.
- Узлы без людей скрыты, кроме выбранных и узлов на пути к ним.
- Сортировка по числу; число — сколько людей будет **при остальных фильтрах**.
- Поиск превращает дерево в плоский список, второй строкой — путь (`Компания › Блок А`).
- Больше 200 строк — «и ещё N — уточни поиск».
- Выбранное — пилюлями в строке фильтров (TT-09).

## Контракт

| Где | Что |
|---|---|
| Helicopter | колонка `org_path String` — путь через `' › '`, не глубже 5 уровней |
| Колонка фильтра | `org_f` — в `columns` той части, чей загрузчик её отправляет |
| Секция датасета | `section='org'`, `g`=путь, `k`=имя, `parent`=путь родителя, `n`=`uniqExact` под узлом |
| Маска | `[{column:'org_f', operator:'IN', value:[пути]}]`, пустой выбор — колонки нет |

## Внедрение

1. **Данные.** Добавь `org_path` в витрину (DH-03 штамп — как у остальных таблиц).
2. **SQL.** Из [`org-filter.sql`](org-filter.sql): разбор `org_f` → в раздел 1 датасета; условие
   `arrayExists(…)` → в WHERE бизнес-CTE всех частей, которые фильтруются оргструктурой; секция
   `'org'` → в датасет части, где живёт фильтр, **без** условия по `org_f`.
3. **Конфиг.** `"columns": {"<часть>": [..., "org_f"]}` → пересобери генератором (DL-08).
4. **JS.** Вставь [`org-tree.js`](org-tree.js) в блок 8 основного чарта (без последней строки
   `module.exports`). В рендерере части:
   ```js
   var m = ORG.model(rows);
   html += '<input class="cd-org-q" data-cd-org-q placeholder="Поиск подразделения">' +
           '<div class="cd-org-list">' + ORG.html(ORG.rows(m, ST.ui.org || [], ST.ui.orgOpen || {}, ST.ui.orgQ), x) + '</div>';
   ```
5. **Клики** (в `onClick`, селектор дополни `[data-cd-org],[data-cd-org-open],[data-cd-org-off]`):
   ```js
   if (t.hasAttribute('data-cd-org-open')) { var p = t.getAttribute('data-cd-org-open');
     ST.ui.orgOpen = ST.ui.orgOpen || {}; ST.ui.orgOpen[p] = !ST.ui.orgOpen[p]; paint('<часть>'); }
   else if (t.hasAttribute('data-cd-org')) {
     ST.ui.org = ORG.toggle(ST.ui.org || [], t.getAttribute('data-cd-org'), t.checked);
     paint('<часть>'); request('<часть>', fullMask()); }   // fullMask = ORG.mask(...) + прочие фильтры части (DL-03)
   ```
   Поиск — `input` на `[data-cd-org-q]`: `ST.ui.orgQ = value; paint(...)`; запрос не уходит.
6. **CSS** (в строку CSS оболочки, блок 2):
   ```
   .cd-org-row{display:flex;align-items:center;gap:4px;min-height:32px;font-size:var(--fs-body)}
   .cd-org-row.on{color:var(--act-ink);font-weight:700}
   .cd-org-row i{margin-left:auto;font-style:normal;color:var(--muted);font-variant-numeric:tabular-nums}
   .cd-org-row small{display:block;font-size:var(--fs-cap);color:var(--muted)}
   .cd-org-car{width:28px;height:28px;flex:none;border:0;background:none;color:var(--muted);cursor:pointer}
   .cd-org-empty{padding:10px 12px;font-size:var(--fs-note);color:var(--muted)}
   ```
7. **Проверка:** `node recipes/hierarchical-filter/test.cjs` (8 проверок ядра) + в тест шины отчёта —
   сценарий «выбор ветки → маска с `org_f` → панель пересчитана».

## Подводные камни

- Разделитель — одинаковый везде. Путь с `' › '` внутри имени подразделения сломает дерево:
  в Helicopter заменяй его в именах на `' > '`.
- `startsWith(path, node + ' › ')`, а не `startsWith(path, node)`: иначе «Блок А» захватит «Блок АБ».
- Счётчики узлов — `uniqExact` по узлу; сумма детей завышает (DH-06).
- Секцию дерева нельзя фильтровать самим `org_f` — пропадут невыбранные ветви.

## Какие правила стандарта затрагивает

DS-03, DS-06 (разбор и экранирование `org_f`), DH-06 (уникальные по узлу), DL-03 (полная маска),
DZ-06 (каретка 28×28), TT-07 («Ничего не найдено — уточни поиск»), TT-09 (пилюли).
