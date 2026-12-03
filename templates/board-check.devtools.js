// Проверка борда по поставке — DevTools (F12) → Console, контекст «top» → вставить → Enter.
// Читает борд через API Proteus так же, как его видит Proteus, и сверяет с файлами 9 и 10 поставки:
// области кросс-фильтров, где стоят чарты, чужие чарты на вкладке, native filters, CSS-блок отчёта.
// Ничего не меняет. Ответ — блок «ПРОВЕРКА БОРДА»: скопировать целиком и прислать (STANDARD 12, BJ-08).
// __CONFIG__ подставляет tools/build_board.py — руками не править.
(function () {
  var C = __CONFIG__;
  var name = function (id) { return (C.names[id] || 'чарт') + ' ' + id; };
  var m = /\/dashboard\/([^/?#]+)/.exec(location.pathname);
  if (!m || m[1] === 'p') { console.log('Открой сам борд (адрес …/superset/dashboard/<id>/) и вставь сниппет ещё раз; контекст Console — «top».'); return; }
  var same = function (a, b) { return (a || []).map(Number).sort().join() === (b || []).map(Number).sort().join(); };
  fetch('/api/v1/dashboard/' + m[1], { credentials: 'same-origin' }).then(function (r) {
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }).then(function (j) {
    var d = j.result || {}, out = [], bad = 0, meta = {}, pos = {};
    var say = function (ok, t) { if (!ok) bad++; out.push((ok ? '✓ ' : '✗ ') + t); };
    var note = function (t) { out.push('· ' + t); };
    try { meta = JSON.parse(d.json_metadata || '{}'); } catch (e) { say(false, 'JSON-метаданные не читаются: ' + e.message); }
    try { pos = JSON.parse(d.position_json || '{}'); } catch (e) { say(false, 'раскладка борда не читается: ' + e.message); }
    out.push('Борд ' + d.id + ' «' + (d.dashboard_title || '') + '»' + (C.shared ? ' — общий (вкладка ' + C.root + ')' : ''));
    say(meta.cross_filters_enabled === true, 'кросс-фильтры включены (cross_filters_enabled: ' + meta.cross_filters_enabled + ')');
    var nf = (meta.native_filter_configuration || []).length;
    if (C.shared) note('native filters на борде: ' + nf + ' — на общем борде решение по ним из 00. ВНЕДРИТЬ (BJ-06)');
    else {
      say(!nf, 'native filters удалены (сейчас ' + nf + ')');
      say(meta.show_native_filters === false, 'show_native_filters: false (сейчас ' + meta.show_native_filters + ')');
    }
    // Где стоят чарты: ближайшая вкладка-предок каждой ячейки.
    var tabOf = {}, cells = {};
    Object.keys(pos).forEach(function (k) {
      var c = pos[k]; if (!c || c.type !== 'CHART' || !c.meta) return;
      var id = String(c.meta.chartId); (cells[id] = cells[id] || []).push(k);
      var tabs = (c.parents || []).filter(function (p) { return /^TAB-/.test(p); });
      tabOf[id] = tabs[tabs.length - 1] || 'ROOT_ID';
    });
    var cfg = meta.chart_configuration || {};
    Object.keys(C.expect).forEach(function (id) {
      var e = C.expect[id].crossFilters, g = (cfg[id] || {}).crossFilters;
      out.push('— ' + name(id));
      say(!!cells[id], cells[id] ? 'на борде' + (tabOf[id] !== 'ROOT_ID' ? ', вкладка ' + tabOf[id] : '') + (cells[id].length > 1 ? ' — ячеек ' + cells[id].length + ' (дважды!)' : '') : 'чарта нет на борде: пересоздан? пришли новый ID и пересобери поставку');
      if (cells[id] && C.root !== 'ROOT_ID') say(tabOf[id] === C.root, 'стоит на вкладке области ' + C.root);
      if (!g) { say(false, 'записи в chart_configuration нет — вставь её из файла 10 (BJ-07)'); return; }
      var ok = ((g.scope && g.scope.rootPath) || []).join() === e.scope.rootPath.join();
      say(ok, 'rootPath ' + JSON.stringify(g.scope && g.scope.rootPath) + (ok ? '' : ', нужно ' + JSON.stringify(e.scope.rootPath)));
      ok = same(g.scope && g.scope.excluded, e.scope.excluded);
      say(ok, 'excluded ' + JSON.stringify(g.scope && g.scope.excluded) + (ok ? '' : ', нужно ' + JSON.stringify(e.scope.excluded)));
      ok = same(g.chartsInScope, e.chartsInScope);
      say(ok, 'chartsInScope ' + JSON.stringify(g.chartsInScope) + (ok ? '' : ', нужно ' + JSON.stringify(e.chartsInScope) + ' — не открывай настройку областей в интерфейсе (BJ-07)'));
    });
    // Чужие чарты в области: если их нет в other_charts — они не исключены и получат фильтры отчёта.
    var known = Object.keys(C.expect).concat(C.others.map(String));
    var area = Object.keys(tabOf).filter(function (id) { return C.root === 'ROOT_ID' || tabOf[id] === C.root; });
    var strangers = area.filter(function (id) { return known.indexOf(id) < 0; });
    say(!strangers.length, strangers.length ? 'в области чужие чарты ' + strangers.join(', ') + ' — допиши в other_charts конфига и пересобери (BJ-03)' : 'чужих чартов в области нет (или все в other_charts)');
    var gone = C.others.filter(function (id) { return !tabOf[String(id)]; });
    if (gone.length) note('other_charts ' + gone.join(', ') + ' на борде не найдены — можно убрать из конфига');
    // CSS отчёта: блок между метками, с ID основного чарта.
    var css = String(d.css || ''), mark = '/* ==== cd:' + C.prefix + ' begin ==== */';
    var n = css.split(mark).length - 1;
    say(n === 1, n ? (n > 1 ? 'CSS-блок отчёта вставлен ' + n + ' раза — оставь один (BS-08)' : 'CSS-блок отчёта на месте') : 'CSS-блока отчёта нет — вставь файл 9 (BS-08)');
    if (n) say(css.indexOf('dashboard-chart-id-' + C.main) >= 0, 'CSS собран под этот основной чарт (' + C.main + ')');
    out.push(bad ? 'итог: не так — ' + bad + ' (строки с ✗)' : 'итог: борд настроен как в поставке');
    console.log('ПРОВЕРКА БОРДА — скопируй блок целиком:\n\n' + out.join('\n'));
    return out;
  }).catch(function (e) { console.log('Не удалось прочитать борд через API: ' + e.message + '. Открой борд в этой вкладке и запусти снова.'); });
})();
