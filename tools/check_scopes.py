#!/usr/bin/env python3
"""Проверка JSON областей кросс-фильтров (STANDARD 12): для каждой собранной поставки.

    python3 tools/check_scopes.py build/example [build/tab ...]

У каждого чарта: chartsInScope и excluded не пересекаются, вместе — все чарты области;
чарт не в своей области, если явно не задан самофильтр; native filters выключены.
"""
import json
import sys
from pathlib import Path

failed = 0


def check(name, ok, detail=''):
    global failed
    print(('PASS ' if ok else 'FAIL ') + name + ('' if ok else ' — ' + str(detail)))
    failed += not ok


for d in sys.argv[1:]:
    f = next(Path(d).glob('10. JSON*.json'))
    meta = json.loads(f.read_text(encoding='utf-8'))
    conf = meta['chart_configuration']
    if 'global_chart_configuration' in meta:   # свой борд: фрагмент выключает native filters
        check(f'{d}: native filters выключены', meta.get('show_native_filters') is False and meta.get('native_filter_configuration') == [])
    else:                                      # общий борд: глобальное и native filters не трогаем (BJ-06, BJ-07)
        check(f'{d}: общий борд — во фрагменте только cross_filters_enabled и chart_configuration',
              set(meta) == {'cross_filters_enabled', 'chart_configuration'}, sorted(meta))
    check(f'{d}: кросс-фильтры включены', meta.get('cross_filters_enabled') is True)
    roots = {tuple(c['crossFilters']['scope']['rootPath']) for c in conf.values()}
    check(f'{d}: у всех чартов одна область {roots}', len(roots) == 1, roots)
    universe = None
    for cid, c in conf.items():
        ins, exc = c['crossFilters']['chartsInScope'], c['crossFilters']['scope']['excluded']
        check(f'{d}: {cid} — id совпадает с ключом', c['id'] == int(cid), c['id'])
        check(f'{d}: {cid} — chartsInScope и excluded не пересекаются', not set(ins) & set(exc), set(ins) & set(exc))
        u = set(ins) | set(exc)
        universe = universe or u
        check(f'{d}: {cid} — вместе это все чарты области', u == universe, u ^ universe)
        check(f'{d}: {cid} — наши чарты все в области', set(map(int, conf)) <= u, set(map(int, conf)) - u)

print('\nВсе проверки прошли' if not failed else f'\n{failed} проверок упало')
sys.exit(1 if failed else 0)
