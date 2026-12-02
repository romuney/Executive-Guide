// Интеграционная проверка шаблонов: основной чарт + загрузчики в изолированных iframe.
// Модель Proteus: sandbox="allow-scripts" (origin null), JS чарта повторно исполняется
// в том же iframe на каждый новый ответ датасета, applyCrossFilter меняет датасеты
// чартов из области влияния (JSON 10). Датасеты — фейковые, по контракту section,g,k,parent,n.
//
//   python3 tools/build_board.py examples/board.example.json --out build/example
//   node tools/test_bus.cjs build/example [screenshot.png]
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const dir = process.argv[2] || 'build/example';
const shot = process.argv[3];
const files = fs.readdirSync(dir);
const read = (re) => fs.readFileSync(path.join(dir, files.find((f) => re.test(f))), 'utf8');
const code = { main: read(/^4\. /), cat: read(/загрузчик cat/), one: read(/загрузчик one/) };
// Тест привязан к примеру (examples/board.example.json). Для своего отчёта: скопируй, замени IDS, префикс rpt,
// SCOPE и фикстуры dataset() на свои секции, добавь сценарии своих рендереров (STANDARD 11, QA-02).
const IDS = { main: 900001, cat: 900002, one: 900003 };
// JSON внутри <script>: «</script>» и U+2028 в строках не должны рвать разметку.
const js = (x) => JSON.stringify(x).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

const boot = (name) => `<!doctype html><html><body style="margin:0">
<div _echarts_instance_="x" style="position:absolute;inset:0"></div>
<script>
var ID=${IDS[name]};
window.applyCrossFilter=function(mask){parent.postMessage({type:'HARNESS_FILTER',chart:ID,mask:mask},'*');};
window.addEventListener('message',function(e){var d=e.data;if(d&&d.type==='HARNESS_RUN'&&e.source===parent){window.data=d.data;(0,eval)(d.code);}});
parent.postMessage({type:'HARNESS_READY',chart:ID},'*');
</script></body></html>`;

const harness = (preset) => `<!doctype html><html><body style="margin:0;background:#f6f6f6">
<iframe name="cat" sandbox="allow-scripts" style="width:2px;height:2px;border:0;display:block"></iframe>
<iframe name="one" sandbox="allow-scripts" style="width:2px;height:2px;border:0;display:block"></iframe>
<iframe name="main" sandbox="allow-scripts" style="width:1400px;height:820px;border:0;display:block"></iframe>
<script>
var CODE=${js(code)}, IDS=${js(IDS)};
var BY={}; Object.keys(IDS).forEach(function(k){BY[IDS[k]]=k;});
var SCOPE={main:['cat','one'],cat:['one'],one:['cat']};
window.H={filters:{main:[],cat:[],one:[]},runs:{main:0,cat:0,one:0},lat:{main:30,cat:40,one:40},ver:{},parentState:{}};
var PRESET=${js(preset || {})};Object.keys(PRESET).forEach(function(k){H[k]=PRESET[k];});
function vals(srcs,col){var out=[];srcs.forEach(function(s){(H.filters[s]||[]).forEach(function(f){if(f.column===col)out=out.concat(f.value);});});return out;}
function sources(t){return Object.keys(SCOPE).filter(function(s){return SCOPE[s].indexOf(t)>=0;});}
function stamp(t,rows){rows.push({section:'rpt_version',g:t,k:H.ver[t]||'run1',parent:H.parentState[t]||'ready',n:(H.parentState[t]||'ready')==='ready'?1:0});
  ['main','cat','one'].forEach(function(s){rows.push({section:'rpt_request',g:s,k:(vals([s],'rpt_'+s+'_req')[0]||''),parent:'',n:0});});return rows;}
var FACT={d:1,m:12};
function dataset(t){
  if(t==='main') return stamp('main',[{section:'period',g:'d',k:'30 дней',parent:'',n:0},{section:'period',g:'m',k:'12 месяцев',parent:'',n:0}]);
  var src=sources(t), per=vals(src,'period_param')[0]||'d', f=FACT[per];
  if(t==='cat'){var rows=[];for(var i=1;i<=5;i++)rows.push({section:'row',g:String(i),k:'Отчёт '+i,parent:'',n:i*10*f});return stamp('cat',rows);}
  var sel=vals(src,'sel_f')[0];
  return stamp('one',[{section:'kpi',g:'u',k:'Пользователей',parent:'',n:(sel?+sel*100:1000)*f},{section:'kpi',g:'v',k:'Просмотров',parent:'',n:(sel?+sel*300:5000)*f}]);
}
function frame(t){return document.querySelector('iframe[name='+t+']').contentWindow;}
function run(t){var rows=dataset(t);setTimeout(function(){H.runs[t]++;frame(t).postMessage({type:'HARNESS_RUN',data:rows,code:CODE[t]},'*');},H.lat[t]);}
var ready=0;
window.addEventListener('message',function(e){var d=e.data;if(!d)return;
  if(d.type==='HARNESS_READY'){if(++ready===3){run('cat');run('one');run('main');}}
  if(d.type==='HARNESS_FILTER'){var s=BY[d.chart];H.filters[s]=d.mask;SCOPE[s].forEach(run);}
});
['cat','one','main'].forEach(function(t){document.querySelector('iframe[name='+t+']').srcdoc=${js({ cat: boot('cat'), one: boot('one'), main: boot('main') })}[t];});
</script></body></html>`;

let failed = 0;
function check(name, ok, detail) {
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : ' — ' + detail));
  if (!ok) failed++;
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 840 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.setContent(harness());
  const main = () => page.frame({ name: 'main' });
  const state = (p) => main().locator(`[data-part=${p}]`).getAttribute('data-state');
  const kpi = () => main().locator('[data-part=one] .cd-kpi-v').first().textContent();
  const H = () => page.evaluate(() => JSON.parse(JSON.stringify(window.H)));
  const waitReady = async () => {
    await main().waitForSelector('[data-part=cat][data-state=ready]', { timeout: 8000 });
    await main().waitForSelector('[data-part=one][data-state=ready]', { timeout: 8000 });
  };

  await page.waitForFunction(() => window.frames.length === 3);
  await waitReady();
  check('старт: обе части нарисованы из ответов загрузчиков', (await state('cat')) === 'ready' && (await state('one')) === 'ready', 'не ready');
  check('старт: KPI без выбора = 1000', (await kpi()) === '1 000', await kpi());
  check('шапка: CROSS DATA справа в заголовке', (await main().locator('header .cd-brand-header').count()) === 1, 'нет знака');

  let before = await H();
  await main().locator('tr[data-cd-sel="3"]').click();
  await main().waitForFunction(() => document.querySelector('[data-part=one] .cd-kpi-v').textContent === '300');
  await waitReady();
  let after = await H();
  check('выбор в каталоге пересчитал только панель', after.runs.cat === before.runs.cat && after.runs.one === before.runs.one + 1,
    JSON.stringify([before.runs, after.runs]));
  check('выбор ушёл загрузчиком каталога, с токеном запроса', after.filters.cat.some((f) => f.column === 'rpt_cat_req') &&
    after.filters.cat.some((f) => f.column === 'sel_f' && f.value[0] === '3'), JSON.stringify(after.filters.cat));

  await main().locator('[data-cd-period=m]').click();
  await main().waitForFunction(() => document.querySelector('[data-part=one] .cd-kpi-v').textContent === '3 600');
  await waitReady();
  const catFirst = await main().locator('[data-part=cat] tbody tr td:nth-child(2)').first().textContent();
  check('период из шапки пересчитал обе части', catFirst === '120', catFirst);

  // Быстрые клики при медленном SQL: показывается только последний выбор, промежуточные склеены.
  await page.evaluate(() => { window.H.lat.one = 700; });
  before = await H();
  for (const id of ['1', '2', '4']) { await main().locator(`tr[data-cd-sel="${id}"]`).click(); await page.waitForTimeout(60); }
  await main().waitForFunction(() => document.querySelector('[data-part=one] .cd-kpi-v').textContent === '4 800', null, { timeout: 8000 });
  await waitReady();
  after = await H();
  check('быстрые клики: итог по последнему выбору, не больше 2 запросов', after.runs.one - before.runs.one <= 2,
    'запросов: ' + (after.runs.one - before.runs.one));
  check('быстрые клики: выбрана строка 4', (await main().locator('tr[aria-selected=true]').getAttribute('data-cd-sel')) === '4', 'другая строка');
  await page.evaluate(() => { window.H.lat.one = 40; });

  // Части из разных загрузок → экран «обнови страницу», цифры не смешиваются.
  await page.evaluate(() => { window.H.ver.one = 'run2'; });
  await main().locator('tr[data-cd-sel="2"]').click();
  await main().waitForSelector('.cd-update', { timeout: 5000 });
  check('разные версии частей: экран «Свежие данные готовы»', /Свежие данные готовы/.test(await main().locator('.cd-update').textContent()), 'нет экрана');
  check('разные версии частей: панель НЕ показала чужую версию', (await kpi()) === '4 800', await kpi());

  // Витрины перезаливаются (manifest loading): пользователь открывает отчёт во время выгрузки.
  await page.setContent(harness({ parentState: { cat: 'loading', one: 'loading' } }));
  await page.waitForFunction(() => window.frames.length === 3);
  await main().waitForFunction(() => /ежедневное обновление/.test((document.querySelector('.cd-update') || {}).textContent || ''), null, { timeout: 8000 });
  check('выгрузка витрин: экран «Идёт ежедневное обновление» с CROSS DATA', (await main().locator('.cd-update .cd-brand').count()) === 1, 'нет знака');
  check('выгрузка витрин: цифры частей не показаны', (await main().locator('[data-part=one] .cd-kpi-v').count()) === 0, 'показаны');
  await page.evaluate(() => { window.H.parentState = {}; });
  await main().locator('[data-cd-probe]').click();
  await main().waitForFunction(() => !document.querySelector('.cd-update'), null, { timeout: 5000 });
  await waitReady();
  check('данные готовы: «Проверить сейчас» снял экран, части нарисованы', (await kpi()) === '1\u2009000', await kpi());

  // Одна часть уже свежая, другая ещё грузится: экран не снимается, пока не готовы все.
  // Порядок важен: сначала «грузится», потом — готовая часть, позже повторных ASK (600 / 2500 мс): она не должна снять экран.
  await page.setContent(harness({ parentState: { one: 'loading' }, lat: { main: 30, cat: 3000, one: 20 } }));
  await page.waitForFunction(() => window.frames.length === 3);
  await main().waitForFunction(() => /ежедневное обновление/.test((document.querySelector('.cd-update') || {}).textContent || ''), null, { timeout: 8000 });
  await main().waitForSelector('[data-part=cat][data-state=ready]', { timeout: 8000 });
  await page.waitForTimeout(150);
  check('одна часть готова, другая грузится: экран обновления держится',
    (await main().locator('.cd-update').count()) === 1 && (await main().locator('[data-part=one] .cd-kpi-v').count()) === 0, 'экран снят раньше времени');
  await page.evaluate(() => { window.H.parentState = {}; });
  await main().locator('[data-cd-probe]').click();
  await main().waitForFunction(() => !document.querySelector('.cd-update'), null, { timeout: 5000 });
  check('обе части готовы: экран снят', (await main().locator('.cd-update').count()) === 0, 'экран остался');

  // Тултип: один узел в body, у курсора.
  await main().locator('tr[data-cd-sel="5"]').hover();
  await page.waitForTimeout(100);
  const tipShown = await main().evaluate(() => getComputedStyle(document.querySelector('.cd-tip')).display === 'block');
  check('тултип строки каталога показан', tipShown, 'скрыт');

  if (shot) {
    await page.mouse.move(5, 5);
    await page.screenshot({ path: shot });
  }
  check('без ошибок JS в iframe', errors.length === 0, errors.join(' | '));
  await browser.close();
  console.log(failed ? `\n${failed} проверок упало` : '\nВсе проверки прошли');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
