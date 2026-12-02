// Проверка CSS борда на модели DOM Superset 2.1.0 (классы и data-test — из исходника upstream).
// Это модель, а не живой Proteus: на бою CSS дополнительно оборачивается в @scope (см. STANDARD 05).
//   node tools/test_board_css.cjs build/example [screenshot.png]
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const dir = process.argv[2] || 'build/example';
const shot = process.argv[3];
const files = fs.readdirSync(dir);
const css = fs.readFileSync(path.join(dir, files.find((f) => /^9\. CSS/.test(f))), 'utf8');
// ID берём из шапки собранного CSS («Основной чарт N; загрузчики a, b»): тест проверяет любой отчёт.
const idm = /Основной чарт (\d+); загрузчики ([\d, ]*)\./.exec(css);
if (!idm) throw new Error('В 9. CSS нет строки «Основной чарт …; загрузчики …» — файл собран не генератором?');
const MAIN = +idm[1];
const LOADERS = idm[2].split(',').map((x) => x.trim()).filter(Boolean).map(Number);
const L0 = LOADERS[0];
const TABS = +((/--cd-tabs-height:(\d+)px/.exec(css) || [0, 0])[1]);   // полоса вкладок над отчётом (tabs_height)
const md = fs.readFileSync(path.join(dir, files.find((f) => /^14\. /.test(f))), 'utf8');
const links = md.trim().split('\n').map((l) => {
  const m = /^\[([^\]]+)\]\((#\S+)(?: "([^"]+)")?\)$/.exec(l);
  return `<a href="${m[2]}"${m[3] ? ` title="${m[3]}"` : ''}>${m[1]}</a>`;
}).join('<br>');

const holder = (id, inner) => `<div class="resizable-container" style="height:420px;width:300px"><div class="dashboard-component-chart-holder dashboard-chart-id-${id}" style="padding:16px;border:1px solid #ccc">
  <div class="chart-header" data-test="slice-header"><div class="header-title">Чарт ${id}</div><div class="header-controls">⋯</div></div>
  <div class="dashboard-chart"><div class="chart-container"><div class="slice_container"><div><div class="react_sanbbox"><iframe srcdoc="${inner}" style="width:300px;height:300px"></iframe></div></div></div></div></div></div></div>`;
const row = (inner) => `<div class="dragdroppable-row"><div class="with-popover-menu"><div class="grid-row">${inner}</div></div></div>`;
const cell = (inner) => `<div class="dragdroppable"><div class="with-popover-menu">${inner}</div></div>`;

const page = (editing) => `<!doctype html><html><head><style>body{margin:0;font:14px Arial}.grid-container{margin:8px}</style><style>${css}</style></head><body>
<div id="app">
  <header id="main-menu" style="height:48px;background:#223">меню Proteus</header>
  <div class="dashboard${editing ? ' dashboard--editing' : ''}">
    <div class="dragdroppable" style="margin-left:-32px"><div class="dashboard-header-container" style="height:65px;background:#eef">Штатная шапка <button id="edit">Редактировать</button></div></div>
    <div class="dashboard-content">
      <div class="grid-container">
        ${row(cell(`<div class="dashboard-markdown dashboard-component-markdown"><p>${links}</p></div>`))}
        ${LOADERS.length ? row(LOADERS.map((id) => cell(holder(id, 'загрузчик'))).join('')) : ''}
        ${row(cell(holder(MAIN, '<body style=margin:0>отчёт</body>')))}
      </div>
    </div>
  </div>
</div></body></html>`;

let failed = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : ' — ' + detail)); if (!ok) failed++; }

(async () => {
  const browser = await chromium.launch();
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await p.setContent(page(false));
  const box = (sel) => p.locator(sel).first().boundingBox();
  const style = (sel, prop) => p.locator(sel).first().evaluate((n, pr) => getComputedStyle(n)[pr], prop);
  const mainBox = await box('.dashboard-chart-id-' + MAIN + '');

  check('основной чарт во всю ширину (поля 24 px)', Math.abs(mainBox.width - (1440 - 48)) <= 1, mainBox.width);
  check(`высота по окну: 900 − 48 меню − ${TABS} вкладки − 34 поля = ${818 - TABS} (шапка скрыта)`, Math.abs(mainBox.height - (818 - TABS)) <= 1, mainBox.height);
  check('шапки чартов скрыты', (await style('.dashboard-chart-id-' + MAIN + ' .chart-header', 'display')) === 'none', 'видна');
  if (L0) {
    const LS = '.dashboard-chart-id-' + L0;
    const l = await box(LS);
    check('загрузчик 2 px и прозрачен, но не display:none',
      l.height === 2 && (await style(LS, 'opacity')) === '0' && (await style(LS, 'display')) !== 'none', JSON.stringify(l));
    check('iframe загрузчика жив (2×2, visible)', (await style(LS + ' iframe', 'visibility')) === 'visible', 'hidden');
  } else console.log('SKIP загрузчики: оболочка без загрузчиков (--shell-only)');
  const mdBox = await box('.dashboard-markdown');
  check('ряд Markdown со ссылками занимает 0 px', mdBox === null || mdBox.height === 0, JSON.stringify(mdBox));
  check('штатная шапка свёрнута', (await style('.dashboard-header-container', 'clip-path')) !== 'none', 'видна');
  check('холодный старт: CROSS DATA фоном ячейки', /data:image\/webp/.test(await style('.dashboard-chart-id-' + MAIN + ' .dashboard-chart', 'backgroundImage')), 'нет фона');
  check('отрицательный отступ предка шапки снят', (await style('.dashboard > .dragdroppable', 'marginLeft')) === '0px', 'остался');

  // Полоса раскрытия: правый угол под меню, 112×8.
  const opener = await box('a[title="Открыть шапку дашборда"]');
  check('полоса раскрытия 112×8 справа под меню', opener.width === 112 && opener.height === 8 && opener.y === 48 && Math.round(opener.x + opener.width) === 1440 - 24, JSON.stringify(opener));
  await p.mouse.click(opener.x + 56, opener.y + 4);
  await p.waitForTimeout(50);
  const opened = await box('.dashboard-chart-id-' + MAIN + '');
  check('клик: шапка в потоке, отчёт ниже и короче на 65 px', (await style('.dashboard-header-container', 'position')) === 'relative' && Math.abs(opened.height - (753 - TABS)) <= 1, opened.height);
  const closer = await p.locator('a[href^="#cd-header-closed"]').evaluate((n) => getComputedStyle(n, '::after').content);
  check('в открытой шапке есть «Свернуть ↑»', /Свернуть/.test(closer), closer);
  if (shot) await p.screenshot({ path: shot });
  await p.locator('a[href^="#cd-header-closed"]').click({ position: { x: 56, y: 30 }, force: true });
  await p.waitForTimeout(50);
  check('«Свернуть»: шапка снова скрыта', (await style('.dashboard-header-container', 'clip-path')) !== 'none', 'видна');

  // Редактор: ни одно правило не действует.
  await p.setContent(page(true));
  check('редактор: шапки чартов видны', (await style('.dashboard-chart-id-' + MAIN + ' .chart-header', 'display')) !== 'none', 'скрыты');
  if (L0) check('редактор: загрузчики обычного размера', (await box('.dashboard-chart-id-' + L0)).height > 100, 'сжаты');
  check('редактор: штатная шапка видна', (await style('.dashboard-header-container', 'clip-path')) === 'none', 'скрыта');

  // Fail-open: без пары ссылок шапка остаётся штатной.
  await p.setContent(page(false).replace(links, 'текст'));
  check('нет ссылок управления — штатная шапка видна (fail-open)', (await style('.dashboard-header-container', 'clip-path')) === 'none', 'скрыта');

  await browser.close();
  console.log(failed ? `\n${failed} проверок упало` : '\nВсе проверки прошли');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
