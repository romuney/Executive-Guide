{#- ═══════════════════════════════════════════════════════════════════════════
    <prefix>_<part> — датасет части «<что показывает>» отчёта «<название>».
    Виртуальный датасет Proteus, ClickHouse. Читает только витрины <schema>.<prefix>_*.

    КОНТРАКТ ОТВЕТА (STANDARD 03, DS-01): ровно 5 колонок, все строки — секции.
      section  String  — тип строки: бизнес-секции ('row', 'kpi', …) + служебные ниже
      g        String  — ключ/группа (id объекта, гранулярность, имя части)
      k        String  — текст/значение/упакованная строка
      parent   String  — родитель/статус (для служебных — 'ready'|'loading')
      n        Int64   — число
    Служебные секции (обязательны, НЕ фильтровать в чарте):
      <prefix>_version  g=<part>  k=run_id  parent=ready|loading  n=1|0
      <prefix>_request  g=<источник>  k=токен из фильтра <prefix>_<источник>_req  (эхо, n=0)

    ФИЛЬТРЫ (filter_values — значения кросс-фильтров из областей JSON 10):
      period_param  — от основного чарта: d|w|m|q
      sel_f         — от загрузчика каталога: id выбранных объектов
      <prefix>_main_req, <prefix>_<part>_req — токены запросов (только эхо, в расчёт не идут)

    Настройки датасета: Cache timeout 60 с (не 0/пусто — наследует долгий кэш).
    Настройки чарта на нём: тип eCharts/react_sanbbox, «Измерения» — все 5 колонок,
    без метрик, сортировки, временного фильтра; лимит строк 50 000.
    ═══════════════════════════════════════════════════════════════════════════ -#}

{#- 1. Разбор фильтров. Всегда: белый список значений, дефолт, пустые строки отброшены,
       длина ограничена. Список строится циклом: при сохранении датасета filter_values
       возвращает «всегда истинный» объект, а не список. -#}
{%- set PERIOD = filter_values('period_param')|first|default('d', true)|string -%}
{%- set PERIOD = PERIOD if PERIOD in ['d', 'w', 'm', 'q'] else 'd' -%}
{%- set SEL = [] -%}
{%- for v in (filter_values('sel_f') or []) -%}{%- if v|string != '' and (v|string)|length < 2000 -%}{%- set _ = SEL.append(v|string) -%}{%- endif -%}{%- endfor -%}
{#- Экранирование строкового литерала: сначала \ → \\, потом ' → '' (никогда не \'). -#}
{%- macro lit(s) -%}'{{ s|string|replace("\\", "\\\\")|replace("'", "''") }}'{%- endmacro -%}

WITH
  {#- 2. Бизнес-расчёт. Фильтр — как можно раньше и по ключу ORDER BY витрины.
         На кластере: множество для IN считать скалярным подзапросом, не IN (подзапрос) —
         иначе GLOBAL IN/JOIN рассылает данные по шардам (STANDARD 03, DS-09). -#}
  base AS (
    SELECT dashboard_id, any(name) AS name, sum(views) AS views
    FROM <schema>.<prefix>_dash_day
    WHERE grain = {{ lit(PERIOD) }}
    {%- if SEL %}
      AND toString(dashboard_id) IN ({% for s in SEL %}{{ lit(s) }}{{ ', ' if not loop.last }}{% endfor %})
    {%- endif %}
    GROUP BY dashboard_id
  )
SELECT 'row' AS section, toString(dashboard_id) AS g, toString(name) AS k, '' AS parent, toInt64(views) AS n
FROM base

{#- 3. Версия данных. ready — только если в manifest ровно одна запись ready И у всех
       непустых витрин датасета штамп _<prefix>_run совпадает с ней. Иначе loading:
       интерфейс покажет «Идёт обновление», а не смесь старых и новых чисел. -#}
UNION ALL
SELECT '<prefix>_version' AS section, '<part>' AS g, mf.run AS k,
  if(mf.ok AND chk.bad = 0, 'ready', 'loading') AS parent, toInt64(parent = 'ready') AS n
FROM (SELECT any(toString(run_id)) AS run, count() = 1 AND countIf(state = 'ready') = 1 AS ok
      FROM <schema>.<prefix>_manifest) AS mf
CROSS JOIN (
  SELECT count() AS bad FROM (
    SELECT _<prefix>_run AS r FROM <schema>.<prefix>_dash_day
    {#- UNION ALL SELECT _<prefix>_run AS r FROM <каждая витрина, которую читает датасет> -#}
  ) WHERE ifNull(r, '') != (SELECT any(run_id) FROM <schema>.<prefix>_manifest)
) AS chk

{#- 4. Эхо токенов запроса — по строке на КАЖДЫЙ источник фильтров (main и все части). -#}
{%- for src in ['main', 'cat', 'one'] %}
{%- set REQ = namespace(v='') -%}
{%- for item in filter_values('<prefix>_' ~ src ~ '_req') -%}{%- if not REQ.v -%}{%- set REQ.v = item|string -%}{%- endif -%}{%- endfor %}
UNION ALL
SELECT '<prefix>_request' AS section, '{{ src }}' AS g, {{ lit(REQ.v) }} AS k, '' AS parent, toInt64(0) AS n
{%- endfor %}
