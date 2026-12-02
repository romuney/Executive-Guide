// node recipes/hierarchical-filter/test.cjs — проверка ядра рецепта без браузера.
const ORG = require('./org-tree.js');
const assert = require('assert');
const S = ORG.SEP;
const rows = [
  { section: 'org', g: 'К', k: 'К', parent: '', n: 10 },
  { section: 'org', g: 'К' + S + 'А', k: 'А', parent: 'К', n: 6 },
  { section: 'org', g: 'К' + S + 'Б', k: 'Б', parent: 'К', n: 4 },
  { section: 'org', g: 'К' + S + 'А' + S + 'А1', k: 'А1', parent: 'К' + S + 'А', n: 6 },
  { section: 'org', g: 'К' + S + 'В', k: 'В', parent: 'К', n: 0 },
  { section: 'row', g: 'x', k: 'x', parent: '', n: 1 },
];
const x = { esc: (s) => String(s), nf: (n) => String(n) };
const m = ORG.model(rows);
let ok = 0; const t = (name, fn) => { fn(); ok++; console.log('PASS ' + name); };

t('поддерево: узел покрывает себя и потомков, но не соседа с общим префиксом', () => {
  assert(ORG.under('К' + S + 'А' + S + 'А1', 'К' + S + 'А'));
  assert(ORG.under('К' + S + 'А', 'К' + S + 'А'));
  assert(!ORG.under('К' + S + 'АБ', 'К' + S + 'А'));
});
t('выбор предка убирает выбранных потомков', () => {
  let sel = ORG.toggle([], 'К' + S + 'А' + S + 'А1', true);
  sel = ORG.toggle(sel, 'К' + S + 'А', true);
  assert.deepStrictEqual(sel, ['К' + S + 'А']);
});
t('дерево: нули скрыты, сортировка по числу, раскрытие', () => {
  const list = ORG.rows(m, [], { 'К': true }, '');
  assert.deepStrictEqual(list.map((r) => r.name), ['К', 'А', 'Б']);
  assert.strictEqual(list[1].depth, 1);
  assert(list[0].kids && list[0].open && list[1].kids && !list[1].open);
});
t('нулевой узел виден, если выбран', () => {
  const list = ORG.rows(m, ['К' + S + 'В'], { 'К': true }, '');
  assert(list.some((r) => r.name === 'В' && r.checked && !r.disabled));
});
t('потомки выбранного — отмечены и недоступны', () => {
  const list = ORG.rows(m, ['К' + S + 'А'], { 'К': true, ['К' + S + 'А']: true }, '');
  const a1 = list.find((r) => r.name === 'А1');
  assert(a1.checked && a1.disabled);
});
t('поиск плоский, с путём подписью, без кареток', () => {
  const list = ORG.rows(m, [], {}, 'а1');
  assert.strictEqual(list.length, 1);
  assert.strictEqual(list[0].sub, 'К' + S + 'А');
  assert(!list[0].kids);
});
t('маска — полная, пустой выбор без колонки', () => {
  assert.deepStrictEqual(ORG.mask([]), []);
  assert.deepStrictEqual(ORG.mask(['К']), [{ column: 'org_f', operator: 'IN', value: ['К'] }]);
});
t('разметка: каретка, недоступная галочка, лимит списка', () => {
  const h = ORG.html(ORG.rows(m, ['К'], { 'К': true }, ''), x);
  assert(/data-cd-org-open="К"/.test(h) && /disabled/.test(h));
  const many = Array.from({ length: ORG.LIST_MAX + 5 }, (_, i) => ({ path: 'p' + i, name: 'p' + i, n: 1, depth: 0 }));
  assert(/и ещё 5 — уточни поиск/.test(ORG.html(many, x)));
  assert(/Ничего не найдено/.test(ORG.html([], x)));
});
console.log(`\nВсе проверки прошли (${ok})`);
