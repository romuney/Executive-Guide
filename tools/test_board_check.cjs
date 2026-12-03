// Проверка сниппета «15. DevTools — проверка борда.js»: подставной Proteus отдаёт борд через API,
// сниппет должен сказать «настроен как в поставке» на правильном борде и найти каждую поломку.
//   node tools/test_board_check.cjs <папка поставки>
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const dir = process.argv[2] || 'build/example';
const files = fs.readdirSync(dir);
const read = (re) => fs.readFileSync(path.join(dir, files.find((f) => re.test(f))), 'utf8');
const snippet = read(/^15\. /);
const css = read(/^9\. /);
const frag = JSON.parse(read(/^10\. /));
const C = JSON.parse(/var C = (\{[\s\S]*?\});\n/.exec(snippet)[1]);
const ids = Object.keys(C.expect).map(Number);
const tab = C.root === 'ROOT_ID' ? null : C.root;

// Раскладка как в position_json Superset: ряды → ячейки CHART с parents до ROOT_ID (и вкладки).
function board(o) {
  o = o || {};
  const pos = {}, parents = ['ROOT_ID', 'GRID_ID'].concat(tab ? ['TABS-1', tab] : []);
  ids.concat(C.others).concat(o.extra || []).filter((id) => id !== o.drop).forEach((id, i) => {
    pos['CHART-' + i] = { type: 'CHART', id: 'CHART-' + i, meta: { chartId: id }, parents: parents.concat(['ROW-' + i]) };
  });
  const meta = JSON.parse(JSON.stringify(frag));
  if (o.breakExcluded) meta.chart_configuration[String(C.main)].crossFilters.scope.excluded = [];
  if (o.noEntry) delete meta.chart_configuration[String(C.main)];
  if (o.nativeLeft) meta.native_filter_configuration = [{ id: 'NATIVE_FILTER-1' }];
  return { result: { id: 42, dashboard_title: 'Тест', json_metadata: JSON.stringify(meta), position_json: JSON.stringify(pos),
    css: o.noCss ? '' : o.doubleCss ? css + css : css } };
}

let failed = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : ' — ' + detail)); if (!ok) failed++; }

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  let current = board();
  await page.route('http://proteus.test/**', (r) => {
    const u = r.request().url();
    if (/\/api\/v1\/dashboard\/42$/.test(u)) return r.fulfill({ contentType: 'application/json', body: JSON.stringify(current) });
    return r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Proteus</title>' });
  });
  await page.goto('http://proteus.test/superset/dashboard/42/');
  const run = async (o) => {
    current = board(o);
    const logs = [];
    const h = (m) => logs.push(m.text());
    page.on('console', h);
    await page.evaluate(snippet);
    await page.waitForFunction(() => true);
    for (let i = 0; i < 40 && !logs.some((l) => /ПРОВЕРКА БОРДА|Не удалось/.test(l)); i++) await page.waitForTimeout(50);
    page.off('console', h);
    return logs.join('\n');
  };
  const ok = (t) => /итог: борд настроен как в поставке/.test(t);

  let t = await run();
  check('правильный борд: «настроен как в поставке»', ok(t), t);
  t = await run({ breakExcluded: true });
  check('испорчен excluded основного чарта — найдено', !ok(t) && /✗ excluded/.test(t), t);
  t = await run({ noEntry: true });
  check('нет записи в chart_configuration — найдено', !ok(t) && /записи в chart_configuration нет/.test(t), t);
  t = await run({ extra: [999001] });
  check('чужой чарт в области без other_charts — найдено', !ok(t) && /чужие чарты 999001/.test(t), t);
  t = await run({ drop: C.main });
  check('основного чарта нет на борде — найдено', !ok(t) && /чарта нет на борде/.test(t), t);
  t = await run({ noCss: true });
  check('CSS-блока нет — найдено', !ok(t) && /CSS-блока отчёта нет/.test(t), t);
  t = await run({ doubleCss: true });
  check('CSS-блок вставлен дважды — найдено', !ok(t) && /вставлен 2 раза/.test(t), t);
  t = await run({ nativeLeft: true });
  if (C.shared) check('общий борд: native filters — пометка, не ошибка', ok(t) && /native filters на борде: 1/.test(t), t);
  else check('свой борд: оставшиеся native filters — найдено', !ok(t) && /native filters удалены \(сейчас 1\)/.test(t), t);

  await browser.close();
  console.log(failed ? `\n${failed} проверок упало` : '\nВсе проверки прошли');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
