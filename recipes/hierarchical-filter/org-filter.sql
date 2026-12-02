{#- Рецепт «Иерархический фильтр» — две вставки в датасет по templates/dataset.template.sql.
    Витрина хранит путь подразделения строкой: org_path = 'Компания › Блок › Департамент'.
    Разделитель ' › ' (с пробелами) одинаковый в Helicopter, SQL и JS (ORG.SEP). -#}

{#- А. Разбор фильтра org_f (в раздел 1 «Разбор фильтров»): белый список формы,
       не глубже 5 уровней, длина ограничена. -#}
{%- set ORGF = [] -%}
{%- for v in (filter_values('org_f') or []) -%}
  {%- if v|string != '' and (v|string)|length < 2000 and (v|string).split(' › ')|length <= 5 -%}{%- set _ = ORGF.append(v|string) -%}{%- endif -%}
{%- endfor -%}

{#- Условие (в WHERE бизнес-CTE): выбранный узел = всё его поддерево.
    Работает для подразделений, которых не было в момент выбора. -#}
{%- if ORGF %}
  AND arrayExists(pz -> org_path = pz OR startsWith(org_path, concat(pz, ' › ')),
                  [{% for s in ORGF %}{{ lit(s) }}{{ ', ' if not loop.last }}{% endfor %}])
{%- endif %}

{#- Б. Секция 'org' — дерево со счётчиками (в датасет той части, где живёт фильтр).
       Каждый человек засчитывается во все узлы своего пути; uniqExact по узлу, НЕ сумма детей
       (один человек в двух подразделениях — один раз у общего предка, DH-06).
       Сам фильтр org_f в эту секцию не применяется (иначе пропадут невыбранные ветви),
       остальные фильтры — применяются: счётчики показывают «сколько будет, если выбрать». -#}
UNION ALL
SELECT 'org' AS section,
       node AS g,
       arrayElement(splitByString(' › ', node), -1) AS k,
       arrayStringConcat(arraySlice(splitByString(' › ', node), 1, length(splitByString(' › ', node)) - 1), ' › ') AS parent,
       toInt64(uniqExact(person_id)) AS n
FROM people_without_org_filter
ARRAY JOIN arrayMap(i -> arrayStringConcat(arraySlice(splitByString(' › ', org_path), 1, i), ' › '),
                    range(1, least(length(splitByString(' › ', org_path)), 5) + 1)) AS node
GROUP BY node
