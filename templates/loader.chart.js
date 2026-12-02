// Чарт-загрузчик (служебный). Ничего не считает и не рисует: отдаёт строки своего
// датасета основному чарту и по его команде вызывает applyCrossFilter.
// __CONFIG__ подставляет tools/build_board.py: {part, id, main, channel, columns}.
// Руками ID не править — пересобрать генератором (STANDARD 04, правило DL-08).
// ES5: Proteus сжимает и исполняет код чарта как скрипт без модулей.
(function () {
  var C = __CONFIG__, V = 1, TYPE = 'CDBUS_V1';
  // Состояние живёт на window: Proteus повторно исполняет JS в том же iframe
  // при каждом новом ответе датасета. Старый обработчик снимаем, instance храним.
  var S = window.__cdLoader || (window.__cdLoader = { n: 0, instance: String(Date.now()) + '-' + String(Math.random()).slice(2) });
  var rows = typeof data !== 'undefined' && Array.isArray(data) ? data : [];
  S.stats = S.stats || { asks: 0, rowsSent: 0, suppressed: 0 };
  S.n++;
  S.rows = rows;
  if (S.on) window.removeEventListener('message', S.on);
  (S.timers || []).forEach(clearTimeout);
  function send(target, kind, extra) {
    var d = { type: TYPE, channel: C.channel, v: V, kind: kind, part: C.part, chart: C.id, to: C.main, serial: S.n, instance: S.instance };
    Object.keys(extra || {}).forEach(function (k) { d[k] = extra[k]; });
    try { target.postMessage(d, '*'); } catch (ignore) { /* получатель пересоздаётся */ }
  }
  // Основной чарт может смонтироваться позже или раньше: объявляемся всем фреймам страницы.
  function hello() {
    try { (function walk(w, depth) {
      if (depth > 5) return;
      for (var i = 0; i < w.frames.length; i++) {
        var f = w.frames[i]; if (f !== window) send(f, 'HELLO');
        try { walk(f, depth + 1); } catch (ignore) { /* чужой фрейм */ }
      }
    })(window.top, 0); } catch (ignore) { /* отсоединён */ }
  }
  // Принимаем только маску своих колонок, оператор IN, непустые строки разумной длины.
  function validMask(mask) {
    if (!Array.isArray(mask)) return false;
    return mask.every(function (f) {
      return f && C.columns.indexOf(f.column) >= 0 && f.operator === 'IN' && Array.isArray(f.value) && f.value.length > 0 &&
        f.value.every(function (v) { return typeof v === 'string' && v.length < 2000; });
    });
  }
  S.on = function (ev) {
    var d = ev.data;
    if (!d || d.type !== TYPE || d.v !== V || d.channel !== C.channel || d.chart !== C.main || d.to !== C.id || !ev.source) return;
    if (d.kind === 'ASK') {
      S.main = ev.source; S.session = d.session; S.stats.asks++;
      // Тот же неизменный ответ уже у основного чарта — не пересылаем мегабайты повторно.
      if (d.knownInstance === S.instance && d.knownSerial === S.n) { S.stats.suppressed++; return; }
      S.stats.rowsSent++;
      send(ev.source, 'ROWS', { session: d.session, rows: S.rows });
      return;
    }
    if (d.kind !== 'COMMAND' || ev.source !== S.main || d.session !== S.session || !validMask(d.mask)) return;
    if (S.commandSession !== d.session) { S.commandSession = d.session; S.seq = 0; }
    // Команды идемпотентны: повтор того же seq только подтверждаем.
    if (d.seq > S.seq) {
      if (typeof applyCrossFilter !== 'function') { send(ev.source, 'ERROR', { session: d.session, seq: d.seq, message: 'Открой отчёт на дашборде: фильтры недоступны.' }); return; }
      try { applyCrossFilter(d.mask); }
      catch (ignore) { send(ev.source, 'ERROR', { session: d.session, seq: d.seq, message: 'Не удалось отправить запрос. Попробуй ещё раз.' }); return; }
      S.seq = d.seq;
    }
    send(ev.source, 'ACK', { session: d.session, seq: d.seq });
  };
  window.addEventListener('message', S.on);
  hello(); S.timers = [setTimeout(hello, 600), setTimeout(hello, 2500)];
})();
// Холст ECharts пустой: загрузчик невидим (CSS борда сжимает его ячейку до 2 px).
option = { animation: false, xAxis: { show: false, type: 'value' }, yAxis: { show: false, type: 'value' }, series: [{ type: 'scatter', data: [] }] };
