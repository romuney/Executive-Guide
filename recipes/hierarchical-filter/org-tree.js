// Рецепт «Иерархический фильтр» — ядро без DOM: дерево, выбор, поиск, разметка.
// ES5, вставляется в блок 8 основного чарта (templates/main.chart.js). Образец на бою:
// romuney/adoption, ветка custom-ca, Виджеты/pa-head.chart.js (orgRows, orgUnder, data-cack).
//
// Данные (контракт DS-01): строки section='org', g=полный путь «A › B › C», k=короткое имя,
// parent=путь родителя ('' у корня), n=число под узлом (уникальные считает SQL, не сумма детей).
// Выбор хранится как список путей; выбранный узел = всё его поддерево (новые подразделения внутри
// попадут в фильтр сами). В маску уходит колонка org_f со списком путей.
var ORG = {
  SEP: ' › ',
  MAX_DEPTH: 5,      // глубже SQL не принимает (защита от мусора в фильтре)
  LIST_MAX: 200,     // больше строк не рисуем: «и ещё N — уточни поиск»

  under: function (path, node) { return path === node || path.indexOf(node + ORG.SEP) === 0; },
  parts: function (path) { return path ? path.split(ORG.SEP) : []; },

  // rows → { kids: {путь родителя: [пути]}, n: {путь: число}, name: {путь: имя} }
  model: function (rows) {
    var m = { kids: {}, n: {}, name: {} };
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (r.section !== 'org' || !r.g) continue;
      var g = String(r.g), par = String(r.parent || '');
      if (m.n[g] == null) (m.kids[par] || (m.kids[par] = [])).push(g);
      m.n[g] = +r.n || 0;
      m.name[g] = String(r.k || ORG.parts(g).slice(-1)[0] || g);
    }
    return m;
  },

  // Выбрать узел: потомки становятся лишними (узел = всё поддерево).
  // Снять узел: убирается только он сам (галочки потомков недоступны, пока выбран предок).
  toggle: function (sel, path, on) {
    var out = sel.filter(function (x) { return x !== path; });
    if (on) {
      out = out.filter(function (x) { return !ORG.under(x, path); });
      out.push(path);
    }
    return out;
  },

  chosenBy: function (sel, path) {
    for (var i = 0; i < sel.length; i++) if (ORG.under(path, sel[i])) return sel[i];
    return null;
  },

  // Узел виден, если под ним кто-то есть, или он выбран, или он на пути к выбранному
  // (иначе галочку нельзя было бы снять). Нули скрыты.
  live: function (m, sel, path) {
    if (m.n[path]) return true;
    for (var i = 0; i < sel.length; i++) if (ORG.under(sel[i], path)) return true;
    return false;
  },

  // Плоский список строк для рисования: дерево с раскрытыми узлами, либо результаты поиска.
  // Строка: { path, name, n, depth, kids, open, checked, disabled, sub }
  rows: function (m, sel, open, q) {
    var out = [], byN = function (a, b) { return (m.n[b] || 0) - (m.n[a] || 0) || (a < b ? -1 : 1); };
    var live = function (p) { return ORG.live(m, sel, p); };
    var row = function (p, depth, sub) {
      var ch = ORG.chosenBy(sel, p), kids = (m.kids[p] || []).filter(live).length > 0;
      return { path: p, name: m.name[p], n: m.n[p] || 0, depth: depth, kids: kids && !q, open: !!open[p],
               checked: !!ch, disabled: !!ch && ch !== p, sub: sub || '' };
    };
    q = String(q || '').toLowerCase();
    if (q) {
      var all = [], walk = function (par) { (m.kids[par] || []).forEach(function (k) { all.push(k); walk(k); }); };
      walk('');
      all.filter(function (p) { return live(p) && m.name[p].toLowerCase().indexOf(q) >= 0; }).sort(byN)
        .forEach(function (p) { out.push(row(p, 0, ORG.parts(p).slice(0, -1).join(ORG.SEP))); });
      return out;
    }
    (function tree(par, depth) {
      (m.kids[par] || []).filter(live).sort(byN).forEach(function (p) {
        out.push(row(p, depth));
        if (open[p]) tree(p, depth + 1);
      });
    })('', 0);
    return out;
  },

  // Разметка списка. esc, nf — из ctx() основного чарта.
  html: function (list, x) {
    var h = '';
    for (var i = 0; i < list.length && i < ORG.LIST_MAX; i++) {
      var r = list[i];
      h += '<div class="cd-org-row' + (r.checked && !r.disabled ? ' on' : '') + '" style="padding-left:' + (r.depth * 16) + 'px">' +
        (r.kids ? '<button type="button" class="cd-org-car" data-cd-org-open="' + x.esc(r.path) + '" aria-label="' +
          (r.open ? 'Свернуть' : 'Раскрыть') + '">' + (r.open ? '▾' : '▸') + '</button>' : '<span class="cd-org-car"></span>') +
        '<label><input type="checkbox" data-cd-org="' + x.esc(r.path) + '"' + (r.checked ? ' checked' : '') +
        (r.disabled ? ' disabled' : '') + '><span>' + x.esc(r.name) + (r.sub ? '<small>' + x.esc(r.sub) + '</small>' : '') +
        '</span></label><i>' + x.nf(r.n) + '</i></div>';
    }
    if (list.length > ORG.LIST_MAX) h += '<div class="cd-org-empty">и ещё ' + x.nf(list.length - ORG.LIST_MAX) + ' — уточни поиск</div>';
    return h || '<div class="cd-org-empty">Ничего не найдено — уточни поиск</div>';
  },

  // Пилюли выбранного (TT-09 считает их вместе с остальными фильтрами).
  chips: function (sel, m, x) {
    return sel.map(function (p) {
      return '<span class="cd-pill">' + x.esc(m.name[p] || ORG.parts(p).slice(-1)[0]) +
        '<button type="button" data-cd-org-off="' + x.esc(p) + '" aria-label="Снять фильтр">×</button></span>';
    }).join('');
  },

  // Маска для request(): полная (DL-03), пустой выбор — колонки нет.
  mask: function (sel) { return sel.length ? [{ column: 'org_f', operator: 'IN', value: sel.slice() }] : []; }
};
if (typeof module !== 'undefined') module.exports = ORG;
