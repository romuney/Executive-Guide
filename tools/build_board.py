#!/usr/bin/env python3
"""Сборка поставки борда по стандарту: один конфиг → все файлы, согласованные по ID.

    python3 tools/build_board.py examples/board.example.json --out build/example
    python3 tools/build_board.py examples/board.example.json --out build/example --check
    python3 tools/build_board.py examples/shell-only.example.json --out build/shell --shell-only

Пишет в папку поставки:
    4. JS — основной чарт.js         (templates/main.chart.js + конфиг + CROSS DATA)
    6. JS — загрузчик <part>.js      (templates/loader.chart.js, по одному на часть)
    9. CSS — дашборд.css             (растяжка, скрытые шапки, ряд загрузчиков, холодный старт, шапка-шторка)
    10. JSON — области фильтров.json (фрагмент JSON-метаданных дашборда)
    14. Markdown — управление шапкой.md
    15. DevTools — проверка борда.js  (сверка борда с поставкой через API Proteus, BJ-08)

ID вручную в готовых файлах не правят: меняют конфиг и пересобирают (STANDARD 04, DL-08).
"""
import argparse
import base64
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TPL = ROOT / 'templates'
BRAND = ROOT / 'assets' / 'cross-data-accent.webp'
NAV_H = 48      # верхнее меню Proteus, px (замер на бою 14.11.2026)
HEADER_H = 65   # штатная шапка дашборда, px


def load_config(path, shell_only=False):
    cfg = json.loads(Path(path).read_text(encoding='utf-8'))
    if shell_only:
        cfg.setdefault('parts', {})
        cfg.setdefault('columns', {})
        cfg.setdefault('channel', 'shell-only')
    for key in ('prefix', 'title', 'main', 'parts', 'channel', 'columns'):
        if key not in cfg:
            raise SystemExit(f'В конфиге нет поля {key!r}')
    if not re.fullmatch(r'[a-z][a-z0-9_]{1,15}', cfg['prefix']):
        raise SystemExit('prefix: латиница в нижнем регистре, цифры, _, 2–16 символов (пример: rpt, hr_exec)')
    ids = [cfg['main']] + list(cfg['parts'].values())
    if any(not isinstance(i, int) or not 0 < i < 2 ** 53 for i in ids):
        raise SystemExit('ID чартов — положительные целые')
    if len(set(ids)) != len(ids):
        raise SystemExit('ID чартов должны различаться')
    if not cfg['parts'] and not shell_only:
        raise SystemExit('Нужна хотя бы одна часть с загрузчиком (parts)')
    for part in cfg['parts']:
        if not re.fullmatch(r'[a-z][a-z0-9]{0,11}', part):
            raise SystemExit(f'Имя части {part!r}: латиница/цифры, до 12 символов')
        if part not in cfg['columns']:
            raise SystemExit(f'columns: нет списка колонок фильтров для части {part!r}')
    if not cfg['channel'].strip():
        raise SystemExit('channel не может быть пустым')
    th = cfg.get('tabs_height', 0)
    if not isinstance(th, int) or not 0 <= th <= 200:
        raise SystemExit('tabs_height: высота полосы вкладок над отчётом в px, 0–200 (замер — STANDARD 12, BJ-03)')
    root = cfg.get('root', 'ROOT_ID')
    if root != 'ROOT_ID' and not re.fullmatch(r'TAB-[A-Za-z0-9_-]{4,40}', root):
        raise SystemExit('root: ROOT_ID (весь борд) или ID вкладки вида TAB-xxxxxxxx (STANDARD 12, BJ-03)')
    oth = cfg.get('other_charts', [])
    if any(not isinstance(i, int) or i <= 0 or i in ids for i in oth) or len(set(oth)) != len(oth):
        raise SystemExit('other_charts: ID прочих чартов области — положительные целые, без повторов и без наших чартов')
    names = {'main', *cfg['parts']}
    for src, tg in cfg.get('targets', {}).items():
        if src not in names or not isinstance(tg, list) or any(t not in names for t in tg):
            raise SystemExit(f'targets[{src!r}]: источник и получатели — main или имена частей {sorted(names)}')
        if 'main' in tg:
            raise SystemExit(f'targets[{src!r}]: основной чарт не получает фильтров (DS-07): его данные — шапка и версия')
    return cfg


def brand_data_url():
    return 'data:image/webp;base64,' + base64.b64encode(BRAND.read_bytes()).decode('ascii')


def main_js(cfg):
    conf = {'main': cfg['main'], 'parts': cfg['parts'], 'channel': cfg['channel'], 'prefix': cfg['prefix'], 'title': cfg['title'],
            'targets': {**default_targets(cfg), **cfg.get('targets', {})}}
    text = (TPL / 'main.chart.js').read_text(encoding='utf-8')
    return text.replace('__CONFIG__', json.dumps(conf, ensure_ascii=False)).replace('__BRAND_DATA__', json.dumps(brand_data_url()))


def loader_js(cfg, part):
    p = cfg['prefix']
    conf = {'part': part, 'id': cfg['parts'][part], 'main': cfg['main'], 'channel': cfg['channel'],
            'columns': list(cfg['columns'][part]) + [f'{p}_{part}_req']}
    return (TPL / 'loader.chart.js').read_text(encoding='utf-8').replace('__CONFIG__', json.dumps(conf, ensure_ascii=False))


def shared(cfg):
    """Борд общий: отчёт живёт на вкладке или рядом с чужими чартами (STANDARD 12, BJ-03).
    Тогда файлы поставки трогают только своё: JSON — свои записи chart_configuration,
    CSS — свой блок между метками."""
    return cfg.get('root', 'ROOT_ID') != 'ROOT_ID' or bool(cfg.get('other_charts'))


def default_targets(cfg):
    """Кто кого пересчитывает по умолчанию (STANDARD 12, BJ-04): основной → все части, часть X → остальные части."""
    names = list(cfg['parts'])
    t = {'main': names}
    for part in names:
        t[part] = [n for n in names if n != part]
    return t


def scopes_json(cfg):
    """Области кросс-фильтров. Для каждого чарта: chartsInScope — кого он пересчитывает,
    excluded — все остальные чарты области (и он сам, если не фильтрует себя). Proteus по умолчанию
    исключает чарт из его собственного фильтра; самофильтрация — только явным targets (BJ-05)."""
    ids = {'main': cfg['main'], **cfg['parts']}
    root = cfg.get('root', 'ROOT_ID')
    others = list(cfg.get('other_charts', []))
    everyone = list(ids.values()) + others
    targets = {**default_targets(cfg), **cfg.get('targets', {})}
    conf = {}
    for name, cid in ids.items():
        ins = [ids[t] for t in targets.get(name, [])]
        conf[str(cid)] = {'id': cid, 'crossFilters': {'scope': {'rootPath': [root], 'excluded': [i for i in everyone if i not in ins]},
                                                       'chartsInScope': ins}}
    if shared(cfg):
        # Общий борд: глобальная настройка и native filters принадлежат всем вкладкам — их не трогаем.
        # chart_configuration здесь — только наши записи: их ДОБАВЛЯЮТ/ЗАМЕНЯЮТ по ключам (BJ-07).
        meta = {'cross_filters_enabled': True, 'chart_configuration': conf}
    else:
        meta = {'cross_filters_enabled': True, 'chart_configuration': conf,
                'global_chart_configuration': {'scope': {'rootPath': ['ROOT_ID'], 'excluded': []},
                                               'chartsInScope': list(ids.values())},
                'show_native_filters': False, 'native_filter_configuration': []}
    return json.dumps(meta, ensure_ascii=False, indent=2) + '\n'


def board_check_js(cfg):
    """Сниппет DevTools (контекст «top»): читает борд через API Proteus и сверяет с поставкой —
    области (файл 10), раскладку, чужие чарты на вкладке, native filters, CSS-блок (BJ-08)."""
    meta = json.loads(scopes_json(cfg))
    names = {str(cfg['main']): 'основной'}
    names.update({str(i): f'загрузчик {p}' for p, i in cfg['parts'].items()})
    conf = {'expect': meta['chart_configuration'], 'names': names, 'shared': shared(cfg),
            'others': list(cfg.get('other_charts', [])), 'root': cfg.get('root', 'ROOT_ID'),
            'prefix': cfg['prefix'], 'main': cfg['main']}
    return (TPL / 'board-check.devtools.js').read_text(encoding='utf-8').replace('__CONFIG__', json.dumps(conf, ensure_ascii=False))


def header_markdown(cfg):
    return (f'[Открыть шапку дашборда](#app "Открыть шапку дашборда")\n'
            f'[Закрыть шапку дашборда](#cd-header-closed-{cfg["main"]})\n')


def header_css(cfg):
    """Штатная шапка Proteus скрыта; раскрывается кликом по невидимой полосе 112×8 px в правом углу.
    Две обычные Markdown-ссылки + :target. Iframe не трогает родительский DOM. Fail-open:
    нет пары ссылок или режим редактирования — шапка штатная."""
    main = cfg['main']
    holder = f'.dashboard-component-chart-holder.dashboard-chart-id-{main}'
    same = ':is(:not([target]),[target="_self"])'
    open_link = f'a[href$="#app"][title="Открыть шапку дашборда"]{same}'
    close_link = f'a[href$="#cd-header-closed-{main}"]{same}'
    any_link = f':is({open_link},{close_link})'
    app_present = ':is(#app,:has(#app),#app *)'
    app_target = ':is(#app:target,:has(#app:target),#app:target *)'
    # Proteus оборачивает CSS борда в @scope: явный :scope работает и там, и в обычной таблице стилей.
    board = (f':scope:is(:has({holder}),:has({open_link}){app_present}):has({open_link}):has({close_link})'
             ':not(.dashboard--editing):not(:has(.dashboard--editing)):not(.dashboard--editing *)')
    enabled = board + f':has({open_link}){app_present}'
    opened = enabled + (':is(:has(.dashboard-header-container:focus-within),:has(.dashboard-header-container .ant-dropdown-open),'
                        f':has(.dashboard-header-container [aria-expanded="true"]),:has({open_link}){app_target})')
    row = (f'.dragdroppable-row:has(> .with-popover-menu > .grid-row > .dragdroppable:only-child > .with-popover-menu {any_link})'
           ':not(:has(.dashboard-chart)):not(:has(.dragdroppable-row))')
    comp = (f':is(.dashboard-markdown,.dashboard-component-markdown,.resizable-container,.dashboard-component-chart-holder)'
            f':has({any_link}):not(:has(.dashboard-chart))')
    return f'''/* Шапка-шторка (STANDARD 05, BS-07). Закрыто: шапки нет, невидимая полоса 112×8 px справа под меню.
   Клик — шапка в потоке, отчёт сдвигается вниз на {HEADER_H}px; справа «Свернуть ↑». Наведение ничего не делает.
   Редактор и сломанная пара ссылок — штатная шапка (fail-open). */
@supports selector(:has(*)) and selector(:focus-within) and (clip-path:inset(100% 0 0 0)){{
{enabled} .grid-container:has({holder}){{--cd-board-header-height:0px}}
{opened} .grid-container:has({holder}){{--cd-board-header-height:{HEADER_H}px}}
{enabled} .dashboard-header-container{{position:fixed!important;top:var(--cd-nav-height,{NAV_H}px)!important;left:0!important;right:0!important;width:auto!important;height:{HEADER_H}px!important;min-height:{HEADER_H}px!important;box-sizing:border-box!important;margin:0!important;overflow:visible!important;z-index:100!important;transform:translateY(-100%)!important;clip-path:inset(100% 0 0 0)!important;transition:none!important}}
{opened} .dashboard-header-container{{position:relative!important;top:auto!important;left:auto!important;right:auto!important;width:100%!important;padding-right:152px!important;background:#fff!important;transform:none!important;clip-path:none!important}}
{board} {comp},{board} p:has({any_link}){{height:0!important;min-height:0!important;max-height:0!important;padding:0!important;margin:0!important;border:0!important;overflow:visible!important;font-size:0!important;line-height:0!important}}
{board} {row},{board} {row} *:not(a){{height:0!important;min-height:0!important;max-height:0!important;margin:0!important;padding:0!important;border:0!important;gap:0!important;overflow:visible!important;font-size:0!important;line-height:0!important}}
{board} {any_link}{{position:fixed!important;top:var(--cd-nav-height,{NAV_H}px)!important;left:auto!important;right:24px!important;width:112px!important;height:8px!important;padding:0!important;margin:0!important;border:0!important;background:transparent!important;color:transparent!important;font-size:0!important;line-height:0!important;text-decoration:none!important;z-index:101!important}}
{board} {close_link}{{visibility:hidden!important;pointer-events:none!important}}
{opened} {open_link}{{pointer-events:none!important}}
{opened} {close_link}{{visibility:visible!important;pointer-events:auto!important}}
{opened} {close_link}::after{{content:"Свернуть ↑";position:absolute!important;top:16px!important;right:0!important;width:112px!important;height:32px!important;box-sizing:border-box!important;display:flex!important;align-items:center!important;justify-content:center!important;border:1px solid #e7e9ee!important;border-radius:6px!important;background:#fff!important;color:#454b55!important;font:12px Arial,Helvetica,sans-serif!important;white-space:nowrap!important;cursor:pointer!important}}
{opened} {close_link}:hover::after{{color:#245fd4!important;border-color:#c5d2ed!important}}
{board} {any_link}:focus-visible{{outline:2px solid #245fd4!important;outline-offset:-2px!important}}
}}
'''


def board_css(cfg):
    main = cfg['main']
    helpers = ','.join(f'.dashboard-chart-id-{i}' for i in cfg['parts'].values())
    # Без загрузчиков (--shell-only) селекторы загрузчиков указывают на заведомо несуществующий чарт.
    helpers = helpers or '.dashboard-chart-id-0'
    mh = f'.dashboard-component-chart-holder.dashboard-chart-id-{main}'
    board = f'body:has({mh}):not(:has(.dashboard--editing))'
    grid = f'.grid-container:not(.dashboard--editing *):has({mh})'
    mainrow = f'.dragdroppable-row:not(.dashboard--editing *):has({mh}):not(:has(.dragdroppable-row {mh}))'
    helperrow = (f'.dragdroppable-row:not(.dashboard--editing *):has(.dashboard-component-chart-holder:is({helpers}))'
                 f':not(:has(.dashboard-component-chart-holder:not(:is({helpers}))))')
    brand = brand_data_url()
    tabs = int(cfg.get('tabs_height', 0))
    where = ('ОБЩИЙ БОРД: заменить ТОЛЬКО блок между метками «cd:' + cfg['prefix'] + '» (если его ещё нет — дописать в конец);\n'
             '   чужие правила не трогать.' if shared(cfg) else 'вставлять ЦЕЛИКОМ вместо всего CSS борда, не дописывать к старому.')
    css = f'''/* ==== cd:{cfg["prefix"]} begin ==== */
/* CSS борда «{cfg["title"]}» — собран tools/build_board.py; {where}
   Основной чарт {main}; загрузчики {", ".join(str(i) for i in cfg["parts"].values())}.
   Просмотр: отчёт во всю ширину и высоту окна, шапки чартов и native filters скрыты,
   загрузчики живут в ряду высотой 2 px, CROSS DATA на холодном старте, штатная шапка — шторкой.
   Редактор (.dashboard--editing): ни одно правило не действует. */
{board} [data-test="dashboard-filters-panel"],
{board} [data-test="filter-bar"],
{board} .sidebar-resizer{{display:none!important}}
/* Superset при закрытой панели native filters даёт предку шапки margin-left:-32px. */
{board} .dragdroppable:has(.dashboard-header-container){{margin-left:0!important}}
{board} .dashboard-content:has({mh}){{margin-left:0!important}}
{grid}{{--cd-nav-height:{NAV_H}px;--cd-board-header-height:{HEADER_H}px;--cd-tabs-height:{tabs}px;margin:16px 24px!important;padding:0!important}}
body:not(:has(.dashboard-header-container)) {grid}{{--cd-board-header-height:0px}}
{mainrow}{{margin:0!important;padding:0!important}}
/* Высота = окно − меню − шапка − полоса вкладок (tabs_height) − поля (16+16) − ряд загрузчиков (2). */
.resizable-container:not(.dashboard--editing *):has({mh}):not(:has(.resizable-container {mh})){{height:max(320px,calc(100vh - var(--cd-nav-height,{NAV_H}px) - var(--cd-board-header-height,{HEADER_H}px) - var(--cd-tabs-height,0px) - 34px))!important;height:max(320px,calc(100dvh - var(--cd-nav-height,{NAV_H}px) - var(--cd-board-header-height,{HEADER_H}px) - var(--cd-tabs-height,0px) - 34px))!important;width:100%!important;min-height:0!important}}
{mh}{{padding:0!important;border:0!important;box-shadow:none!important;background:transparent!important;overflow:hidden!important;display:flex!important;flex-direction:column!important;height:100%!important;min-height:0!important}}
.dashboard-component-chart-holder:not(.dashboard--editing *):is(.dashboard-chart-id-{main},{helpers}) :is(.chart-header,[data-test="slice-header"],.header-title,.header-controls){{display:none!important}}
.dashboard-chart-id-{main} :is(.chart-slice,.dashboard-chart,.chart-container,.slice_container,.slice_container>div,.react_sanbbox){{display:flex!important;flex-direction:column!important;flex:1 1 auto!important;height:100%!important;min-height:0!important;padding:0!important}}
.dashboard-chart-id-{main} iframe{{display:block!important;flex:1 1 auto!important;width:100%!important;height:100%!important;min-height:0!important;border:0!important}}
.dashboard-chart-id-{main} .dashboard-chart>div:not(.chart-container){{height:100%!important;width:100%!important}}
/* Холодный старт: CROSS DATA и бегущая линия по центру окна, пока отчёт не закрасит фон. */
{mh}:not(.dashboard--editing *){{isolation:isolate}}
{mh}:not(.dashboard--editing *) .dashboard-chart:not(:has([role="alert"],.alert,.error-container)){{background-color:#fff;background-image:linear-gradient(rgba(255,255,255,.35),rgba(255,255,255,.35)),url("{brand}");background-attachment:fixed,fixed;background-position:0 0,calc(50vw - 110px) calc(50vh - 12.666667px);background-size:100vw 100vh,220px auto;background-repeat:no-repeat;position:relative}}
{mh}:not(.dashboard--editing *) .dashboard-chart>.chart-container{{position:relative;z-index:1}}
{mh}:not(.dashboard--editing *) :is(img.loading,[data-test="loading-indicator"],[aria-label="Loading"]){{opacity:0!important}}
{mh}:not(.dashboard--editing *) .dashboard-chart:not(:has([role="alert"],.alert,.error-container))::after{{content:"";position:fixed;pointer-events:none;z-index:0;left:50vw;top:calc(50vh + 68px);margin-left:-56px;width:112px;height:2px;border-radius:2px;background:linear-gradient(90deg,#e9edf4 0%,#e9edf4 30%,#245fd4 50%,#e9edf4 70%,#e9edf4 100%);animation:cd-boot 2s ease-in-out infinite}}
@keyframes cd-boot{{0%,100%{{opacity:.35}}50%{{opacity:1}}}}
@media(prefers-reduced-motion:reduce){{{mh} .dashboard-chart::after{{animation:none!important;opacity:1}}}}
/* Повторный запрос: штатный индикатор Proteus не закрывает живой iframe, у отчёта своя загрузка. */
{mh}:not(.dashboard--editing *):has(.react_sanbbox iframe) :is(img.loading,[data-test="loading-indicator"],[aria-label="Loading"]){{display:none!important}}
{mh}:not(.dashboard--editing *):has(.react_sanbbox iframe):has(img.loading,[data-test="loading-indicator"],[aria-label="Loading"]) *:not(iframe):not(:has(iframe)){{pointer-events:none!important}}
{mh}:not(.dashboard--editing *):has(.react_sanbbox iframe) iframe{{pointer-events:auto!important}}
/* Загрузчики: НЕ display:none — их скрипты и обмен сообщениями должны работать. 2 px, прозрачные. */
.resizable-container:not(.dashboard--editing *):has(> .dashboard-component-chart-holder:is({helpers})),
.dashboard-component-chart-holder:not(.dashboard--editing *):is({helpers}){{height:2px!important;min-height:2px!important;max-height:2px!important;overflow:hidden!important;opacity:0!important;pointer-events:none!important;padding:0!important;border:0!important;margin:0!important}}
{helperrow},{helperrow}>.with-popover-menu>.grid-row{{height:2px!important;min-height:0!important;max-height:2px!important;margin:0!important;padding:0!important;gap:0!important;overflow:hidden!important}}
.dashboard-component-chart-holder:not(.dashboard--editing *):is({helpers}) iframe{{display:block!important;visibility:visible!important;width:2px!important;height:2px!important;min-width:2px!important;min-height:2px!important}}
'''
    return css + header_css(cfg) + f'/* ==== cd:{cfg["prefix"]} end ==== */\n'


def outputs(cfg, shell_only=False):
    if shell_only:
        return {'9. CSS — дашборд.css': board_css(cfg), '14. Markdown — управление шапкой.md': header_markdown(cfg)}
    out = {'4. JS — основной чарт.js': main_js(cfg)}
    for n, part in enumerate(cfg['parts']):
        out[f'6.{n + 1} JS — загрузчик {part}.js'] = loader_js(cfg, part)
    out['9. CSS — дашборд.css'] = board_css(cfg)
    out['10. JSON — области фильтров.json'] = scopes_json(cfg)
    out['14. Markdown — управление шапкой.md'] = header_markdown(cfg)
    out['15. DevTools — проверка борда.js'] = board_check_js(cfg)
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('config')
    ap.add_argument('--out', required=True)
    ap.add_argument('--check', action='store_true', help='не писать, а сверить с уже собранными файлами')
    ap.add_argument('--shell-only', action='store_true',
                    help='только оболочка борда (файлы 9 и 14) для существующего отчёта без загрузчиков; '
                         'в конфиге достаточно prefix, title, main')
    a = ap.parse_args()
    cfg = load_config(a.config, a.shell_only)
    out = Path(a.out)
    stale = []
    for name, text in outputs(cfg, a.shell_only).items():
        path = out / name
        if a.check:
            if not path.exists() or path.read_text(encoding='utf-8') != text:
                stale.append(name)
        else:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding='utf-8')
            print(f'{name}: {len(text.encode("utf-8")) / 1024:.1f} КиБ')
    if a.check:
        if stale:
            sys.exit('УСТАРЕЛО: ' + ', '.join(stale))
        print('PASS: поставка совпадает с конфигом и шаблонами')


if __name__ == '__main__':
    main()
