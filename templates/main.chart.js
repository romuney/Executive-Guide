// Основной чарт отчёта: ЕДИНСТВЕННЫЙ видимый интерфейс борда.
// Данные шапки (период, справочники, версия) — из своего датасета (`data`).
// Данные частей (каталог, панель, …) — от чартов-загрузчиков по postMessage.
//
// Что фиксировано стандартом и не меняется от отчёта к отчёту:
//   БЛОК 1  конфиг и состояние, переживающее повторный запуск JS
//   БЛОК 2  CROSS DATA и токены дизайн-системы (STANDARD 06, 07)
//   БЛОК 3  шина с загрузчиками: HELLO/ASK/ROWS/COMMAND/ACK/ERROR (STANDARD 04)
//   БЛОК 4  очередь запросов: один запрос на получателя, склейка быстрых кликов
//   БЛОК 5  приём ответа: версия данных + эхо токенов запроса
//   БЛОК 6  состояния: загрузка, ошибка, ежедневное обновление (STANDARD 10)
//   БЛОК 7  тултип: один делегированный контроллер (STANDARD 09)
// Что пишется под бизнес-задачу:
//   LAYOUT  раскладка: какие области видны и из каких частей (блок 1, сразу после конфига)
//   БЛОК 8  RENDERERS — разметка областей из принятых строк
//   БЛОК 9  обработчики кликов → request(источник, маска)
//
// __CONFIG__ и __BRAND_DATA__ подставляет tools/build_board.py. ES5, без модулей.
(function () {
  // ───────── БЛОК 1: конфиг и состояние ─────────
  var C = __CONFIG__;               // {main, parts:{cat:ID,…}, channel, prefix, title, help}
  var V = 1, TYPE = 'CDBUS_V1', P = C.prefix, PARTS = Object.keys(C.parts);
  // ЗАМЕНИТЬ под задачу: раскладка не задана стандартом (DZ-05).
  // areas — видимые области слева направо: имя области → части, чьи строки ей нужны (первая — основная).
  // Часть может не иметь своей области (словари, деревья): её строки читают области через x.rows(часть).
  // Пример ниже — каталог + разбор (эталон Adoption). Панель фильтров + список:
  //   { columns: 'minmax(280px,420px) minmax(0,1fr)', areas: { filters: ['codes', 'trees'], list: ['list'] } }
  var LAYOUT = { columns: 'minmax(300px,38fr) minmax(450px,62fr)', areas: {} };
  if (!Object.keys(LAYOUT.areas).length) PARTS.forEach(function (p) { LAYOUT.areas[p] = [p]; });
  var AREAS = Object.keys(LAYOUT.areas);
  var ST = window.__cdMain || (window.__cdMain = {
    session: String(Date.now()) + '-' + String(Math.random()).slice(2),
    peers: {}, accepted: {}, got: {}, flight: {}, queue: {}, pending: {}, masks: {}, tokens: {},
    seq: 0, known: {}, error: {}, stale: {}, retry: {}, ui: {}
  });
  ST.apply = typeof applyCrossFilter === 'function' ? applyCrossFilter : null;
  var headRows = typeof data !== 'undefined' && Array.isArray(data) ? data : [];
  ST.head = headRows;
  ST.generation = version(headRows);
  if (ST.on) window.removeEventListener('message', ST.on);
  (ST.timers || []).forEach(clearTimeout); ST.timers = [];

  // ───────── БЛОК 2: CROSS DATA и токены ─────────
  var BRAND = __BRAND_DATA__;
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  // В шапке: 120 px, прозрачность .60. В загрузке: 110 px, .65, над ним сообщение и бегущая линия.
  function brandImage(header) {
    return '<img class="cd-brand' + (header ? ' cd-brand-header' : '') + '" src="' + BRAND + '" width="' + (header ? 120 : 110) +
      '" height="' + (header ? 33 : 28) + '" ' + (header ? 'alt="CROSS DATA Analytics"' : 'alt="" aria-hidden="true"') + '>';
  }
  function brandLoading(title, detail) {
    return '<div class="cd-loading" role="status"><span>' + esc(title) + '</span>' + (detail ? '<small>' + esc(detail) + '</small>' : '') +
      '<div class="cd-progress" aria-hidden="true"><i></i></div>' + brandImage(false) + '</div>';
  }
  var CSS = [
    // Токены профиля Proteus (STANDARD 07). Значения не менять; новые — только из шкал.
    '.cd-shell{--bg:#f6f6f6;--card:#fff;--line:#e7e9ee;--line2:#eef0f3;--ink:#23272e;--ink2:#454b55;--muted:#8a909c;--muted2:#aab0bb;',
    '--act:#245FD4;--act-ink:#1B4AA8;--blue-bg:#EAF0FC;--act-line:#C3D4F5;--green-bg:#bff2cd;--green-tx:#0a8f3c;--red-bg:#ffcccc;--red-tx:#d11414;',
    '--fs-cap:10.5px;--fs-note:11.5px;--fs-ctl:12px;--fs-body:12.5px;--fs-title:14.5px;--fs-report:18px;--fs-hero:24px;--ctl-h:34px;--r-card:12px;--r-ctl:9px;',
    'position:absolute;inset:0;display:flex;flex-direction:column;gap:12px;background:var(--bg);color:var(--ink);font:14px Arial,Helvetica,sans-serif;',
    'box-sizing:border-box;overflow-x:hidden;overflow-y:auto;font-variant-numeric:tabular-nums}',
    '.cd-shell *{box-sizing:border-box}.cd-shell button{font-family:inherit}',
    '.cd-head{display:flex;align-items:center;gap:8px;flex:0 0 auto;min-height:var(--ctl-h)}',
    '.cd-title{margin:0;font-size:var(--fs-report);font-weight:700;line-height:1.35}',
    '.cd-sp{flex:1}',
    '.cd-brand{display:block;width:110px;height:28px;object-fit:cover;opacity:.65;flex:none}',
    '.cd-brand-header{width:120px;height:32.75px;flex:0 0 120px;margin-left:10px;opacity:.60}',
    '.cd-btn{height:var(--ctl-h);padding:0 12px;border:1px solid var(--line);border-radius:var(--r-ctl);background:var(--card);color:var(--ink2);font-size:var(--fs-note);cursor:pointer}',
    '.cd-btn:hover{border-color:var(--act-line);color:var(--act)}',
    '.cd-seg{display:inline-flex;gap:3px;padding:2px;height:var(--ctl-h);border-radius:var(--r-ctl);background:#eef0f3}',
    '.cd-seg button{border:0;background:transparent;padding:0 12px;border-radius:7px;font-size:var(--fs-ctl);color:var(--ink2);cursor:pointer}',
    '.cd-seg button[aria-pressed=true]{background:var(--card);color:var(--ink);font-weight:700}',
    '.cd-body{display:grid;grid-template-columns:minmax(300px,38fr) minmax(450px,62fr);gap:12px;flex:1 1 auto;min-height:0}',
    '.cd-part{position:relative;min-width:0;min-height:240px;border-radius:var(--r-card);background:var(--card);overflow:auto;container-type:inline-size}',
    '.cd-stale{display:contents}',
    '.cd-part-h{padding:14px 16px 0;font-size:var(--fs-title);font-weight:700}',
    '.cd-part-s{display:block;margin-top:2px;font-size:var(--fs-note);font-weight:400;color:var(--muted)}',
    '.cd-part-b{padding:14px 16px}',
    '.cd-cover{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:24px;background:var(--card);z-index:5}',
    '.cd-loading{display:flex;flex-direction:column;align-items:center;gap:16px;max-width:360px;color:var(--ink2);font:13px/1.5 Arial,Helvetica,sans-serif;text-align:center}',
    '.cd-loading>small{margin-top:-12px;font-size:var(--fs-note);color:var(--muted)}',
    '.cd-progress{position:relative;width:108px;height:2px;border-radius:4px;overflow:hidden;background:#e9edf4}',
    '.cd-progress>i{position:absolute;inset:0;left:-45%;width:45%;border-radius:4px;background:var(--act);animation:cd-line 1.8s cubic-bezier(.4,0,.2,1) infinite}',
    '@keyframes cd-line{0%{transform:translateX(0)}100%{transform:translateX(340%)}}',
    '.cd-error{display:flex;flex-direction:column;align-items:center;gap:12px;color:var(--ink2);font-size:13px;text-align:center}',
    '.cd-update{position:absolute;inset:0;z-index:50;display:flex;justify-content:center;align-items:flex-start;padding:64px 24px;background:rgba(246,246,246,.97)}',
    '.cd-update-card{display:flex;flex-direction:column;align-items:center;gap:12px;max-width:460px;padding:28px;border-radius:var(--r-card);background:var(--card);text-align:center;color:var(--ink2);font-size:13px;line-height:1.5}',
    '.cd-update-card h2{margin:0;font-size:var(--fs-title);color:var(--ink)}.cd-update-card p{margin:0}',
    '.cd-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:12px}',
    '.cd-kpi{padding:12px 14px;border:1px solid var(--line2);border-radius:var(--r-card)}',
    '.cd-kpi-l{font-size:var(--fs-note);color:var(--muted)}.cd-kpi-v{margin-top:4px;font-size:var(--fs-hero);font-weight:700;letter-spacing:-.4px;line-height:1.15}',
    '.cd-table{width:100%;border-collapse:collapse;font-size:var(--fs-body);color:var(--ink2)}',
    '.cd-table th{position:sticky;top:0;background:var(--card);padding:9px 8px;font-size:var(--fs-cap);font-weight:400;color:var(--muted);text-transform:uppercase;letter-spacing:.3px;text-align:right;border-bottom:1px solid var(--line2)}',
    '.cd-table td{padding:6px 8px;height:38px;text-align:right;border-bottom:1px solid var(--line2)}',
    '.cd-table .txt{text-align:left;padding-left:12px}',
    '.cd-table td.txt{color:#111318;-webkit-text-stroke:.25px currentColor}',
    '.cd-table tr[role=button]{cursor:pointer}.cd-table tr[role=button]:hover{background:#fafbfc}',
    '.cd-table tr[aria-selected=true]{background:var(--blue-bg)}.cd-table tr[aria-selected=true] td.txt{color:var(--act-ink);font-weight:700;-webkit-text-stroke:0;box-shadow:inset 3px 0 0 var(--act)}',
    '.cd-shell :focus-visible{outline:2px solid var(--act);outline-offset:2px}',
    '.cd-tip{position:fixed;left:0;top:0;z-index:400;display:none;pointer-events:none;width:max-content;max-width:min(260px,calc(100vw - 12px));padding:7px 10px;',
    'border:1px solid var(--line,#e7e9ee);border-radius:9px;background:#fff;box-shadow:0 10px 30px rgba(24,33,50,.18),0 2px 6px rgba(24,33,50,.08);',
    'font:11.5px/1.45 Arial,Helvetica,sans-serif;color:#454b55;font-variant-numeric:tabular-nums}',
    '.cd-tip .t-h{display:block;margin-bottom:4px;font-size:10px;text-transform:uppercase;letter-spacing:.3px;color:#8a909c}',
    '.cd-tip .t-r{display:flex;gap:8px;align-items:baseline}.cd-tip .t-l{color:#8a909c;font-size:11px}',
    '.cd-tip .t-v{margin-left:auto;font-size:12.5px;color:#23272e;white-space:nowrap}',
    '.cd-tip .t-n{display:block;margin-top:6px;padding-top:5px;border-top:1px solid #eef0f3;font-size:10.5px;color:#8a909c}',
    '@media(prefers-reduced-motion:reduce){.cd-shell *,.cd-tip{animation:none!important;transition:none!important}.cd-progress>i{left:25%}}'
  ].join('');

  // Монтаж: холст ECharts остаётся пустым, интерфейс — свой слой поверх хоста.
  var hosts = document.querySelectorAll('[_echarts_instance_]'), host = hosts.length ? hosts[hosts.length - 1] : null;
  if (!host) return;
  document.documentElement.style.overflow = 'hidden';
  if (document.body) document.body.style.overflow = 'hidden';
  // Хосту нужен контекст позиционирования; уже заданный (absolute/fixed) не трогаем — иначе он схлопнется.
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  host.style.overflow = 'hidden';
  var shell = host.querySelector('.cd-shell');
  if (!shell) {
    Array.prototype.forEach.call(host.querySelectorAll('canvas'), function (c) { c.style.display = 'none'; });
    shell = document.createElement('div'); shell.className = 'cd-shell';
    shell.innerHTML = '<style data-cd-css></style>' +
      '<header class="cd-head"><h1 class="cd-title"></h1><div class="cd-filters"></div><span class="cd-sp"></span>' +
      '<button type="button" class="cd-btn" data-cd-help>Как работать</button>' + brandImage(true) + '</header>' +
      '<div class="cd-body" style="grid-template-columns:' + LAYOUT.columns + '">' + AREAS.map(function (a) {
        return '<section class="cd-part" data-part="' + a + '" aria-live="polite"></section>';
      }).join('') + '</div>';
    host.appendChild(shell);
  }
  // Повторный запуск JS (новый ответ датасета шапки) переиспользует DOM: стили — заменить.
  shell.querySelector('style[data-cd-css]').textContent = CSS;
  shell.querySelector('.cd-title').textContent = C.title;
  ST.shell = shell;

  // ───────── БЛОК 3: шина с загрузчиками ─────────
  function send(part, kind, extra) {
    var peer = ST.peers[part]; if (!peer) return;
    var d = { type: TYPE, v: V, channel: C.channel, kind: kind, chart: C.main, to: C.parts[part], session: ST.session };
    if (kind === 'ASK' && ST.known[part]) { d.knownInstance = ST.known[part].instance; d.knownSerial = ST.known[part].serial; }
    Object.keys(extra || {}).forEach(function (k) { d[k] = extra[k]; });
    try { peer.postMessage(d, '*'); } catch (ignore) { /* загрузчик пересоздаётся */ }
  }
  function broadcastAsk() {
    try { (function walk(w, depth) {
      if (depth > 5) return;
      for (var i = 0; i < w.frames.length; i++) {
        var f = w.frames[i];
        if (f !== window) PARTS.forEach(function (p) {
          try { f.postMessage({ type: TYPE, v: V, channel: C.channel, kind: 'ASK', chart: C.main, to: C.parts[p], session: ST.session }, '*'); } catch (ignore) { /* */ }
        });
        try { walk(f, depth + 1); } catch (ignore) { /* чужой фрейм */ }
      }
    })(window.top, 0); } catch (ignore) { /* отсоединён */ }
  }
  ST.on = function (ev) {
    var d = ev.data, part = null;
    if (!d || d.type !== TYPE || d.v !== V || d.channel !== C.channel || d.to !== C.main || !ev.source) return;
    PARTS.forEach(function (p) { if (C.parts[p] === d.chart && d.part === p) part = p; });
    if (!part) return;
    if (d.kind === 'HELLO') {
      ST.peers[part] = ev.source; send(part, 'ASK');
      if (ST.pending[part]) send(part, 'COMMAND', ST.pending[part]);
      return;
    }
    if (d.session !== ST.session) return;
    if (d.kind === 'ROWS') { ST.peers[part] = ev.source; ST.known[part] = { instance: d.instance, serial: d.serial }; receive(part, d.rows || []); return; }
    if (d.kind === 'ACK' && ST.pending[part] && d.seq >= ST.pending[part].seq) { delete ST.pending[part]; return; }
    // ERROR — загрузчик-источник не смог выполнить команду: ждавшие её части получают ошибку и «Повторить».
    if (d.kind === 'ERROR') { delete ST.pending[part]; fail(part, ST.tokens[part], d.message || 'Не удалось отправить запрос.'); }
  };
  window.addEventListener('message', ST.on);

  // ───────── БЛОК 4: очередь запросов ─────────
  // Источник 'main' — фильтры шапки: applyCrossFilter основного чарта, влияет на ВСЕ части.
  // Источник-часть — фильтр, который задаёт часть: уходит командой её загрузчику и влияет
  // на ОСТАЛЬНЫЕ части (самовлияние выключено областями в JSON-метаданных).
  // Маска источника каждый раз ПОЛНАЯ: applyCrossFilter заменяет прежние фильтры этого чарта.
  // Кого пересчитывает фильтр источника — те же направления, что в JSON областей (генератор кладёт их в C.targets).
  function targets(src) {
    if (C.targets && C.targets[src]) return C.targets[src].slice();
    return src === 'main' ? PARTS.slice() : PARTS.filter(function (p) { return p !== src; });
  }
  function request(src, mask) { ST.queue[src] = mask || []; flush(); }
  // SE-06: ни вечной линии загрузки, ни вечной очереди. Нет ACK на команду — загрузчик не получил её;
  // нет ответа данных — запрос потерялся или SQL упал молча. Части получают ошибку с «Повторить запрос».
  var TO = C.timeouts || { ack: 15000, rows: 90000 };
  function fail(src, token, text) {
    targets(src).forEach(function (p) {
      if (!ST.flight[p] || ST.flight[p].token !== token) return;
      delete ST.flight[p]; ST.error[p] = text; ST.retry[p] = src; paint(p);
    });
    flush();
  }
  function watch(src, token, seq) {
    if (seq) setTimeout(function () {
      if (ST.pending[src] && ST.pending[src].seq === seq) { delete ST.pending[src]; fail(src, token, 'Не удалось передать запрос. Повтори.'); }
    }, TO.ack);
    setTimeout(function () { fail(src, token, 'Не дождались данных. Повтори запрос.'); }, TO.rows);
  }
  function flush() {
    ['main'].concat(PARTS).forEach(function (src) {
      if (!ST.queue[src]) return;
      if (src !== 'main' && ST.queue.main) return;                       // сначала шапка
      if (targets(src).some(function (p) { return ST.flight[p] || !ST.got[p]; })) return; // получатель занят или ещё молчит
      var mask = ST.queue[src]; delete ST.queue[src];
      var token = ST.session + '-' + (++ST.seq), column = P + '_' + src + '_req';
      mask = mask.filter(function (f) { return f.column !== column; }).concat([{ column: column, operator: 'IN', value: [token] }]);
      ST.masks[src] = mask; ST.tokens[src] = token;
      targets(src).forEach(function (p) { ST.flight[p] = { src: src, token: token, at: Date.now() }; delete ST.error[p]; paint(p); });
      if (src === 'main') {
        if (ST.apply) { ST.apply(mask); watch(src, token, 0); }
        else targets(src).forEach(function (p) { ST.error[p] = 'Открой отчёт на дашборде: фильтры недоступны.'; delete ST.flight[p]; paint(p); });
      } else {
        ST.pending[src] = { seq: ST.seq, mask: mask }; send(src, 'COMMAND', ST.pending[src]); watch(src, token, ST.seq);
      }
    });
  }
  ST.request = request;

  // ───────── БЛОК 5: приём ответа ─────────
  function version(rows) {
    var v = rows.filter(function (r) { return r.section === P + '_version'; });
    return v.length === 1 && +v[0].n === 1 && v[0].parent === 'ready' ? String(v[0].k) : '';
  }
  function echoed(rows) {
    var o = {}; rows.forEach(function (r) { if (r.section === P + '_request') o[r.g] = String(r.k || ''); }); return o;
  }
  function sourcesOf(part) { return ['main'].concat(PARTS).filter(function (s) { return targets(s).indexOf(part) >= 0; }); }
  function receive(part, rows) {
    var e = echoed(rows), f = ST.flight[part];
    ST.got[part] = true;
    // Ответ на последний запрос к этой части завершает «полёт», даже если он уже не текущий.
    if (f && e[f.src] === f.token) delete ST.flight[part];
    // Показываем только ответ, совпадающий с ТЕКУЩИМИ токенами всех источников части.
    var current = sourcesOf(part).every(function (s) { return (e[s] || '') === (ST.tokens[s] || ''); });
    var g = version(rows);
    if (current) {
      // Нет версии — витрины перезаливаются; версия есть, но не как у шапки — шапку обновит только перезагрузка страницы.
      // Часть, которую не пересчитывает ни один фильтр основного чарта, опросом не перезапросить — только перезагрузкой.
      if (!g || g !== ST.generation) ST.stale[part] = g || !reachable(part) ? 'refresh' : 'loading';
      else { ST.accepted[part] = rows; delete ST.error[part]; delete ST.stale[part]; }
      staleWindow();
      paint(part);
    }
    flush();
  }

  // ───────── БЛОК 6: состояния ─────────
  // Часть изменилась → перерисовать области, которые от неё зависят.
  function paint(part) { AREAS.forEach(function (a) { if (LAYOUT.areas[a].indexOf(part) >= 0) paintArea(a); }); }
  function paintArea(area) {
    var node = shell.querySelector('[data-part="' + area + '"]'); if (!node) return;
    var parts = LAYOUT.areas[area], cover = '', bad = null, ready = true, busy = false;
    parts.forEach(function (p) { if (ST.error[p] && !bad) bad = p; if (!ST.accepted[p]) ready = false; if (ST.flight[p]) busy = true; });
    if (bad) {
      cover = '<div class="cd-error"><span>' + esc(ST.error[bad]) + '</span><button type="button" class="cd-btn" data-cd-retry="' + bad + '">Повторить запрос</button></div>';
    } else if (!ready || busy) {
      cover = brandLoading(ready ? 'Пересчитываем…' : 'Загружаем данные…', '');
    }
    var body = ready ? RENDERERS[area](ST.accepted[parts[0]], ctx()) : '';
    // Устаревшие числа под покрытием недоступны ни мыши, ни клавиатуре, ни скринридеру (SE-02).
    // inert — только на обёртке старых чисел: inert предка выключил бы и кнопку «Повторить запрос» в покрытии.
    var html = '<div class="cd-stale"' + (cover ? ' inert' : '') + '>' + body + '</div>' +
      (cover ? '<div class="cd-cover">' + cover + '</div>' : '');
    if (node.__html !== html) { node.innerHTML = html; node.__html = html; }
    node.setAttribute('data-state', bad ? 'error' : cover ? 'loading' : 'ready');
  }
  function paintAll() { AREAS.forEach(paintArea); }
  // Данные перезаливаются (manifest = loading) или части из разных загрузок.
  // Не смешиваем старые и новые цифры: экран обновления и повторный запрос по расписанию.
  var RETRY = [4000, 15000, 30000, 60000];
  function updateWindow(phase) {
    var el = shell.querySelector('.cd-update');
    if (!phase) { ST.update = null; if (el) el.parentNode.removeChild(el); return; }
    if (!ST.update) ST.update = { tries: 0 };
    ST.update.phase = phase;
    if (!el) { el = document.createElement('div'); el.className = 'cd-update'; el.setAttribute('role', 'status'); shell.appendChild(el); }
    el.innerHTML = '<div class="cd-update-card">' + (phase === 'refresh'
      ? '<h2>Свежие данные готовы</h2><p>Обнови страницу — <b>Cmd+R</b> или <b>F5</b>. Отчёт откроется с новыми цифрами.</p>'
      : '<h2>Идёт ежедневное обновление данных</h2><p>Пока загрузка идёт, цифры не показываем, чтобы не смешать старые и новые. ' +
        '<b>Вкладку можно не закрывать</b> — отчёт сам проверит готовность.</p><div class="cd-progress" aria-hidden="true"><i></i></div>' +
        '<button type="button" class="cd-btn" data-cd-probe>Проверить сейчас</button>') + brandImage(false) + '</div>';
    if (phase === 'loading' && !ST.update.timer) {
      ST.update.timer = setTimeout(function () { if (ST.update) { ST.update.timer = null; ST.update.tries++; probe(); } },
        RETRY[Math.min(ST.update.tries, RETRY.length - 1)]);
    }
  }
  // Экран обновления держится, пока шапка без версии или есть хоть одна часть не той версии.
  function staleWindow() {
    var ph = ST.generation ? null : 'loading';
    PARTS.forEach(function (p) { if (ST.stale[p] === 'refresh') ph = 'refresh'; else if (ST.stale[p] && !ph) ph = 'loading'; });
    updateWindow(ph);
  }
  function reachable(part) { return targets('main').indexOf(part) >= 0; }
  function probe() { request('main', (ST.masks.main || []).slice()); }

  // ───────── БЛОК 7: тултип ─────────
  // Один узел в body, один делегированный обработчик. Подсказка: data-tip="<html от tipHtml>".
  function tipHtml(o) {
    var s = '';
    if (o.title) s += '<span class="t-h">' + esc(o.title) + '</span>';
    if (o.text) s += '<span>' + esc(o.text) + '</span>';
    (o.rows || []).forEach(function (r) { s += '<span class="t-r"><span class="t-l">' + esc(r[0]) + '</span><b class="t-v">' + esc(r[1]) + '</b></span>'; });
    if (o.note) s += '<span class="t-n">' + esc(o.note) + '</span>';
    return s;
  }
  function tip(o) { return ' data-tip="' + esc(tipHtml(o)) + '"'; }
  if (!ST.tipNode) { ST.tipNode = document.createElement('div'); ST.tipNode.className = 'cd-tip'; ST.tipNode.setAttribute('role', 'tooltip'); document.body.appendChild(ST.tipNode); }
  var tipNode = ST.tipNode, tipCur = null;
  function tipHide() { tipNode.style.display = 'none'; tipCur = null; }
  function tipMove(ev) {
    var t = ev.target && ev.target.closest ? ev.target.closest('[data-tip]') : null;
    if (!t || !shell.contains(t)) { if (tipCur) tipHide(); return; }
    if (tipCur !== t) { tipCur = t; tipNode.innerHTML = t.getAttribute('data-tip'); tipNode.style.display = 'block'; }
    var w = tipNode.offsetWidth, h = tipNode.offsetHeight, x = ev.clientX + 14, y = ev.clientY + 18;
    if (x + w > window.innerWidth - 6) x = ev.clientX - w - 14;
    if (y + h > window.innerHeight - 6) y = ev.clientY - h - 14;
    tipNode.style.transform = 'translate3d(' + Math.max(6, Math.round(x)) + 'px,' + Math.max(6, Math.round(y)) + 'px,0)';
  }

  // ───────── БЛОК 8: RENDERERS — ПИШЕТСЯ ПОД БИЗНЕС-ЗАДАЧУ ─────────
  // Ключ — имя ОБЛАСТИ из LAYOUT.areas. rows — строки её первой части; другие части — x.rows(часть).
  // Каждая часть получает строки своего датасета (контракт section,g,k,parent,n) и
  // возвращает строку разметки. Не трогает DOM, не шлёт фильтры: только рисует.
  function nf(n) { return String(Math.round(+n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); }
  function ctx() { return { ui: ST.ui, nf: nf, esc: esc, tip: tip, rows: function (p) { return ST.accepted[p] || []; } }; }
  var RENDERERS = {
    // ЗАМЕНИТЬ: пример каталога — строки section='row' (g=id, k=название, n=значение).
    cat: function (rows, x) {
      var list = rows.filter(function (r) { return r.section === 'row'; });
      return '<div class="cd-part-h">Каталог<span class="cd-part-s">клик по строке фильтрует панель</span></div>' +
        '<div class="cd-part-b"><table class="cd-table"><thead><tr><th class="txt">Отчёт</th><th>Просмотры</th></tr></thead><tbody>' +
        list.map(function (r) {
          var sel = x.ui.sel === String(r.g);
          return '<tr role="button" tabindex="0" data-cd-sel="' + x.esc(r.g) + '" aria-selected="' + sel + '"' +
            // Тултип не повторяет ячейку (TT-04): название в ячейке обрезается до 3 строк — в тултипе полное.
            x.tip({ title: 'Отчёт', text: r.k }) + '><td class="txt">' + x.esc(r.k) + '</td><td>' + x.nf(r.n) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
  };
  AREAS.forEach(function (p) {
    // ЗАМЕНИТЬ: пример панели — карточки KPI из строк section='kpi' (k=подпись, n=значение).
    if (!RENDERERS[p]) RENDERERS[p] = function (rows, x) {
      return '<div class="cd-part-h">Показатели</div><div class="cd-part-b"><div class="cd-kpis">' +
        rows.filter(function (r) { return r.section === 'kpi'; }).map(function (r) {
          return '<div class="cd-kpi"><div class="cd-kpi-l">' + x.esc(r.k) + '</div><div class="cd-kpi-v">' + x.nf(r.n) + '</div></div>';
        }).join('') + '</div></div>';
    };
  });
  // Фильтры шапки — из СВОЕГО датасета (ST.head). ЗАМЕНИТЬ под отчёт.
  function headHtml() {
    var periods = headRows.filter(function (r) { return r.section === 'period'; });
    var cur = ST.ui.period || (periods[0] && String(periods[0].g)) || '';
    return '<div class="cd-seg" role="group" aria-label="Период">' + periods.map(function (r) {
      return '<button type="button" data-cd-period="' + esc(r.g) + '" aria-pressed="' + (String(r.g) === cur) + '">' + esc(r.k) + '</button>';
    }).join('') + '</div>';
  }

  // ───────── БЛОК 9: обработчики — ПИШЕТСЯ ПОД БИЗНЕС-ЗАДАЧУ ─────────
  function onClick(ev) {
    var t = ev.target.closest ? ev.target.closest('[data-cd-sel],[data-cd-period],[data-cd-retry],[data-cd-probe],[data-cd-help]') : null;
    if (!t || !shell.contains(t)) return;
    tipHide();
    if (t.hasAttribute('data-cd-period')) {
      ST.ui.period = t.getAttribute('data-cd-period');
      shell.querySelector('.cd-filters').innerHTML = headHtml();
      request('main', [{ column: 'period_param', operator: 'IN', value: [ST.ui.period] }]);
    } else if (t.hasAttribute('data-cd-sel')) {
      var id = t.getAttribute('data-cd-sel');
      ST.ui.sel = ST.ui.sel === id ? null : id;
      paint('cat');
      // Выбор в каталоге уходит загрузчиком каталога → меняет остальные части, не сам каталог.
      request('cat', ST.ui.sel ? [{ column: 'sel_f', operator: 'IN', value: [ST.ui.sel] }] : []);
    } else if (t.hasAttribute('data-cd-retry')) {
      var part = t.getAttribute('data-cd-retry'), rs = ST.retry[part]; delete ST.error[part]; delete ST.retry[part];
      if (rs && ST.masks[rs]) { request(rs, ST.masks[rs].slice()); return; }  // повторить сам запрос (новый токен)
      PARTS.forEach(function (src) { if (ST.pending[src]) send(src, 'COMMAND', ST.pending[src]); });
      send(part, 'ASK'); paint(part);
    } else if (t.hasAttribute('data-cd-probe')) {
      probe();
    } else if (t.hasAttribute('data-cd-help')) {
      // ЗАМЕНИТЬ: тур «Как работать» (recipes/README.md — бэклог рецептов).
    }
  }
  function onKey(ev) {
    // Строки с role=button: Enter и Space работают как клик (STANDARD 07, доступность).
    var n = ev.target;
    if (ev.key === 'Escape') { tipHide(); return; }
    if (!n || n.getAttribute('role') !== 'button' || /^(BUTTON|A|INPUT)$/.test(n.tagName) || (ev.key !== 'Enter' && ev.key !== ' ')) return;
    ev.preventDefault(); n.click();
  }
  if (ST.handlers) { shell.removeEventListener('click', ST.handlers.click); shell.removeEventListener('keydown', ST.handlers.key); document.removeEventListener('mousemove', ST.handlers.move); }
  ST.handlers = { click: onClick, key: onKey, move: tipMove };
  shell.addEventListener('click', onClick); shell.addEventListener('keydown', onKey);
  document.addEventListener('mousemove', tipMove, { passive: true });
  shell.addEventListener('scroll', tipHide, true);

  // Старт: шапка из своего датасета, части — по мере ответов загрузчиков.
  shell.querySelector('.cd-filters').innerHTML = headHtml();
  staleWindow();
  paintAll();
  broadcastAsk();
  ST.timers = [setTimeout(broadcastAsk, 600), setTimeout(broadcastAsk, 2500)];
})();
option = { animation: false, series: [] };
