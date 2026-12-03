// Проверка механики поставки на ЛЮБОМ собранном отчёте (не только на примере):
// карта targets, области JSON 10, самофильтр, очередь, таймауты и ошибки (STANDARD 04, 10, 12).
// Модель Proteus: iframe sandbox="allow-scripts", JS чарта исполняется заново на каждый ответ датасета,
// applyCrossFilter чарта X перезапускает датасеты чартов из его chartsInScope в файле 10 — то есть
// тест берёт области из того же JSON, который вставят на борд. Датасеты — фейковые, по контракту.
//
//   python3 tools/build_board.py <конфиг>.json --out <папка>
//   node tools/test_targets.cjs <папка>
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const dir = process.argv[2] || 'build/example';
const files = fs.readdirSync(dir);
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
// Конфиг, который генератор подставил вместо __CONFIG__: объект после «var C = », по балансу скобок.
const cfgOf = (code) => {
  const i = code.indexOf('var C = {') + 8; let depth = 0, q = false;
  for (let j = i; j < code.length; j++) {
    const ch = code[j];
    if (q) { if (ch === '\\') j++; else if (ch === '"') q = false; continue; }
    if (ch === '"') q = true; else if (ch === '{') depth++; else if (ch === '}' && --depth === 0) return JSON.parse(code.slice(i, j + 1));
  }
  throw new Error('нет конфига в коде чарта');
};

const mainCode = read(files.find((f) => /^4\. /.test(f)));
const MC = cfgOf(mainCode);
const P = MC.prefix;
const NAMES = ['main'].concat(Object.keys(MC.parts));
const IDS = Object.assign({ main: MC.main }, MC.parts);
const code = { main: mainCode };
const COLS = {};
files.filter((f) => /^6\.\d+ JS — загрузчик /.test(f)).forEach((f) => {
  const c = read(f), lc = cfgOf(c);
  code[lc.part] = c; COLS[lc.part] = lc.columns.filter((x) => x !== `${P}_${lc.part}_req`);
});
const meta = JSON.parse(read(files.find((f) => /^10\. /.test(f))));
const SCOPE = {};   // имя чарта → кого пересчитывает его applyCrossFilter (из JSON 10, как в Proteus)
NAMES.forEach((n) => { SCOPE[n] = (meta.chart_configuration[String(IDS[n])].crossFilters.chartsInScope || []).map((id) => NAMES.find((k) => IDS[k] === id)); });

const js = (x) => JSON.stringify(x).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const boot = (name, noApply) => `<!doctype html><html><body style="margin:0">
<div _echarts_instance_="x" style="position:absolute;inset:0"></div>
<script>
var ID=${IDS[name]};
${noApply ? '' : "window.applyCrossFilter=function(mask){parent.postMessage({type:'HARNESS_FILTER',chart:ID,mask:mask},'*');};"}
window.addEventListener('message',function(e){var d=e.data;if(d&&d.type==='HARNESS_RUN'&&e.source===parent){window.data=d.data;(0,eval)(d.code);}});
parent.postMessage({type:'HARNESS_READY',chart:ID},'*');
</script></body></html>`;

const harness = (o) => {
  o = o || {};
  const c = Object.assign({}, code);
  if (o.timeouts) c.main = c.main.replace('var C = {', `var C = {"timeouts":${JSON.stringify(o.timeouts)},`);
  const docs = {}; NAMES.forEach((n) => { docs[n] = boot(n, (o.noApply || []).indexOf(n) >= 0); });
  return `<!doctype html><html><body style="margin:0">
${NAMES.map((n) => `<iframe name="${n}" sandbox="allow-scripts" style="${n === 'main' ? 'width:1400px;height:820px' : 'width:2px;height:2px'};border:0;display:block"></iframe>`).join('\n')}
<script>
var CODE=${js(c)}, IDS=${js(IDS)}, SCOPE=${js(SCOPE)}, NAMES=${js(NAMES)}, P=${js(P)};
var BY={}; NAMES.forEach(function(k){BY[IDS[k]]=k;});
window.H={filters:{},runs:{},emits:[],mute:{}};NAMES.forEach(function(n){H.filters[n]=[];H.runs[n]=0;});
function tok(s){var v='';(H.filters[s]||[]).forEach(function(f){if(f.column===P+'_'+s+'_req')v=f.value[0];});return v;}
function dataset(t){
  var rows=[{section:P+'_version',g:t,k:'run1',parent:'ready',n:1}];
  NAMES.forEach(function(s){rows.push({section:P+'_request',g:s,k:tok(s),parent:'',n:0});});
  if(t!=='main'){rows.push({section:'kpi',g:'n',k:'Запусков',parent:'',n:H.runs[t]+1});rows.push({section:'row',g:'1',k:'Строка',parent:'',n:1});}
  return rows;
}
function frame(t){return document.querySelector('iframe[name='+t+']').contentWindow;}
function run(t){if(H.mute[t])return;var rows=dataset(t);setTimeout(function(){H.runs[t]++;frame(t).postMessage({type:'HARNESS_RUN',data:rows,code:CODE[t]},'*');},30);}
var ready=0;
window.addEventListener('message',function(e){var d=e.data;if(!d)return;
  if(d.type==='HARNESS_READY'&&++ready===NAMES.length)NAMES.forEach(run);
  if(d.type==='HARNESS_FILTER'){var s=BY[d.chart];H.filters[s]=d.mask;H.emits.push(s);SCOPE[s].forEach(run);}
});
var DOCS=${js(docs)};NAMES.forEach(function(t){document.querySelector('iframe[name='+t+']').srcdoc=DOCS[t];});
</script></body></html>`;
};

let failed = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : ' — ' + detail)); if (!ok) failed++; }

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 840 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const main = () => page.frame({ name: 'main' });
  const areas = async () => main().evaluate(() => Array.prototype.map.call(document.querySelectorAll('[data-part]'), (n) => [n.getAttribute('data-part'), n.getAttribute('data-state')]));
  const allReady = async () => main().waitForFunction(() => {
    const a = document.querySelectorAll('[data-part]');
    return a.length && Array.prototype.every.call(a, (n) => n.getAttribute('data-state') === 'ready');
  }, null, { timeout: 8000 });
  const H = () => page.evaluate(() => JSON.parse(JSON.stringify(window.H)));
  const T = MC.targets;
  const maskOf = (src) => (src === 'main' || !COLS[src][0] ? [] : [{ column: COLS[src][0], operator: 'IN', value: ['x'] }]);

  // 1. Карта в JS основного чарта совпадает с областями JSON 10 (одна карта на все файлы, BJ-09).
  NAMES.forEach((n) => check(`карта: ${n} → [${T[n]}] = chartsInScope JSON 10`, JSON.stringify((T[n] || []).slice().sort()) === JSON.stringify(SCOPE[n].slice().sort()), SCOPE[n]));

  // 2. Старт: все области нарисованы.
  await page.setContent(harness());
  await allReady().catch(() => {});
  check('старт: все области готовы', (await areas()).every((a) => a[1] === 'ready'), JSON.stringify(await areas()));

  // 3. Каждый источник пересчитывает ровно свои targets — и ничего больше.
  for (const src of NAMES) {
    if (!(T[src] || []).length) continue;
    const before = (await H()).runs;
    await main().evaluate(([s, m]) => window.__cdMain.request(s, m), [src, maskOf(src)]);
    await page.waitForFunction(([t]) => t.every((p) => window.H.runs[p] > 0), [T[src]]);
    await page.waitForTimeout(150);
    await allReady().catch(() => {});
    const after = await H();
    const delta = NAMES.filter((n) => after.runs[n] !== before[n]);
    check(`${src}: фильтр ушёл applyCrossFilter-ом чарта «${src}»`, after.emits[after.emits.length - 1] === src, after.emits.slice(-1));
    check(`${src}: пересчитаны ровно [${T[src]}]${T[src].indexOf(src) >= 0 ? ' (самофильтр)' : ''}`, JSON.stringify(delta.sort()) === JSON.stringify(T[src].slice().sort()), delta);
    check(`${src}: ответы приняты, области готовы`, (await areas()).every((a) => a[1] === 'ready'), JSON.stringify(await areas()));
  }

  // 4. SE-06: ответ не пришёл — ошибка с «Повторить запрос», а не вечная загрузка; повтор чинит.
  const src4 = NAMES.find((n) => (T[n] || []).length);
  if (src4) {
    await page.setContent(harness({ timeouts: { ack: 400, rows: 900 } }));
    await allReady();
    const tgt = T[src4][0];
    await page.evaluate((t) => { window.H.mute[t] = true; }, tgt);
    await main().evaluate(([s, m]) => window.__cdMain.request(s, m), [src4, maskOf(src4)]);
    await main().waitForSelector('.cd-error [data-cd-retry]', { timeout: 4000 }).catch(() => {});
    check(`${src4} → ${tgt}: нет ответа за rows — ошибка и «Повторить запрос»`, (await main().locator('.cd-error [data-cd-retry]').count()) > 0, JSON.stringify(await areas()));
    await page.evaluate((t) => { window.H.mute[t] = false; }, tgt);
    await main().locator('.cd-error [data-cd-retry]').first().click();
    await allReady().catch(() => {});
    check('«Повторить запрос» повторил запрос — области готовы', (await areas()).every((a) => a[1] === 'ready'), JSON.stringify(await areas()));
  }

  // 5. Загрузчик-источник не может применить фильтр (ERROR) — ошибка у ЖДАВШИХ частей, не вечная загрузка.
  const src5 = NAMES.find((n) => n !== 'main' && (T[n] || []).length);
  if (src5) {
    await page.setContent(harness({ noApply: [src5] }));
    await allReady();
    await main().evaluate(([s, m]) => window.__cdMain.request(s, m), [src5, maskOf(src5)]);
    await main().waitForSelector('.cd-error', { timeout: 4000 }).catch(() => {});
    const st = await areas();
    check(`ERROR загрузчика «${src5}»: ошибка у частей [${T[src5]}], загрузки не осталось`, st.some((a) => a[1] === 'error') && !st.some((a) => a[1] === 'loading'), JSON.stringify(st));
  } else console.log('SKIP ERROR загрузчика: ни одна часть не пересчитывает другие');

  check('без ошибок JS в iframe', errors.length === 0, errors.join(' | '));
  await browser.close();
  console.log(failed ? `\n${failed} проверок упало` : '\nВсе проверки прошли');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
