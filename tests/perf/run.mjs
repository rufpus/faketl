// Usage: CHROME_PATH=/path/to/chrome npm run perf -- dist/unpacked candidate
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {readFile, writeFile, mkdtemp, mkdir, rm} from 'node:fs/promises';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {cpus, platform, release, arch, tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {createHash} from 'node:crypto';

const executablePath = process.env.CHROME_PATH;
assert(executablePath, 'Set CHROME_PATH to Chrome for Testing');
const extension = resolve(process.argv[2] || '.');
const label = process.argv[3] || 'candidate';
assert.match(label, /^[a-zA-Z0-9._-]+$/);
const profile = await mkdtemp(join(tmpdir(),'faketl-workload-'));
const output = resolve('dist/perf');
await mkdir(output, {recursive:true});
const settings = {languages:['en-US','en'],timeZone:'America/New_York',siteMode:'exclude',sites:[]};
const files = new Map();
for (const [url,path] of Object.entries({
  '/':'tests/perf/index.html', '/workload.js':'tests/perf/workload.js',
  '/calendar.js':'node_modules/fullcalendar/index.global.min.js',
  '/chart.js':'node_modules/echarts/dist/echarts.min.js'
})) files.set(url,await readFile(path));
const server = createServer((req,res) => {
  if (!files.has(req.url)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, {'Content-Type':req.url==='/'?'text/html; charset=utf-8':'text/javascript; charset=utf-8'});
  res.end(files.get(req.url));
});
const rounds = 6, warmup = 2;
const report = {
  label, platform: platform(), release: release(), arch: arch(), cpu: cpus()[0].model, node: process.version,
  program: createHash('sha256').update(await readFile(join(extension,'main.js'))).digest('hex'),
  settings, rounds, warmup, samples:[]
};
const record = () => writeFile(join(output,label+'.json'),JSON.stringify(report,null,2)+'\n');
let ctx;
try {
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const url = 'http://127.0.0.1:'+server.address().port+'/';
  ctx = await chromium.launchPersistentContext(profile,{
    executablePath, headless:true, viewport:{width:1200,height:900},
    ignoreDefaultArgs:['--disable-extensions'], args:['--no-first-run','--load-extension='+extension]
  });
  report.chrome=ctx.browser().version();
  assert(parseInt(report.chrome)>=145);
  const manager = ctx.pages()[0];
  await manager.goto('chrome://extensions/');
  await manager.waitForFunction(async () => (await chrome.developerPrivate.getExtensionsInfo()).some(x=>x.name==='FakeTL'));
  const id = await manager.evaluate(async () => (await chrome.developerPrivate.getExtensionsInfo()).find(x=>x.name==='FakeTL').id);
  await manager.goto('chrome://extensions/?id='+id);
  const toggle = manager.locator('#allow-user-scripts cr-toggle');
  if (!await toggle.evaluate(el=>el.checked)) await toggle.click();
  const popup = await ctx.newPage();
  await popup.goto('chrome-extension://'+id+'/popup.html');
  await popup.locator('#save:enabled').waitFor();
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  const session = await ctx.newCDPSession(page);
  await session.send('Performance.enable');
  const taskTime = async () => {
    const {metrics} = await session.send('Performance.getMetrics');
    return 1000 * metrics.find(m=>m.name==='TaskDuration').value;
  };
  async function activate(enabled) {
    const result = await popup.evaluate(async profile=>{
      const r = await chrome.runtime.sendMessage({type:'save',settings:profile});
      return {ok:r.ok,error:r.error,scripts:(await chrome.userScripts.getScripts()).length,
        rules:(await chrome.declarativeNetRequest.getDynamicRules()).length};
    },{...settings,enabled});
    assert(result.ok,JSON.stringify(result));
    assert.equal(result.scripts,Number(enabled));
    assert.equal(result.rules,Number(enabled));
  }
  async function load(enabled) {
    await page.goto(url);
    await page.evaluate(()=>window.ready);
    const state = await page.evaluate(()=>({
      installed: !!globalThis[Symbol.for('locale-timezone/installed/v1')],
      language:navigator.language, zone:Intl.DateTimeFormat().resolvedOptions().timeZone,
      longTasks:PerformanceObserver.supportedEntryTypes.includes('longtask')
    }));
    assert.equal(state.installed,enabled);
    assert(state.longTasks);
    if (enabled) {
      assert.equal(state.language,settings.languages[0]);
      assert.equal(state.zone,settings.timeZone);
    }
    report[enabled?'on':'off']=state;
    report.data=await page.evaluate(()=>window.inputs());
    assert(report.data.strictlySpaced);
    assert.equal(report.data.count,100000);
    assert.equal(report.data.calendar,'6.1.19');
    assert.equal(report.data.chart,'5.6.0');
  }
  async function sample(enabled,round) {
    await activate(enabled);
    const rows=[];
    for (const sequence of [['open','next'],['draw','update'],['group'],['cold']]) {
      await load(enabled);
      for (const name of sequence) {
        const before = await taskTime();
        const values = await page.evaluate(n=>window.invoke(n),name);
        const mainMs = (await taskTime()) - before;
        const value = await page.evaluate(n=>window.check(n),name);
        assert.deepEqual(errors,[]);
        if (name==='open') assert.equal(value,'March 2026');
        if (name==='next') assert.equal(value,'April 2026');
        if (name==='draw') assert.equal(value,Date.UTC(2026,1,1));
        if (name==='update') assert.equal(value,Date.UTC(2026,1,2));
        if (name==='group') assert(value>=3650 && value<=3652);
        if (name==='cold') assert(Number.isFinite(value) && value>=0 && value<=2300000);
        rows.push({name,enabled,round,...values,mainMs,value});
      }
    }
    if (round>=0) report.samples.push(...rows);
    console.log(round,enabled?'on':'off',rows.map(r=>r.name+' '+r.sync.toFixed(1)).join(' / '));
    await record();
  }
  console.log(report.chrome,report.platform,report.cpu);
  for (let round=-warmup;round<rounds;round++) {
    for (const enabled of round%2 ? [true,false] : [false,true]) await sample(enabled,round);
  }
  const median = values => {
    values.sort((a,b)=>a-b);
    return +((values[2]+values[3])/2).toFixed(2);
  };
  report.summary=[];
  for (const name of ['open','next','draw','update','group','cold']) for (const enabled of [false,true]) {
    const rows=report.samples.filter(r=>r.name===name && r.enabled===enabled);
    assert.equal(rows.length,rounds);
    assert.equal(new Set(rows.map(x=>x.value)).size,1);
    const med = key=>median(rows.map(r=>r[key]));
    report.summary.push({name,enabled,elapsed:med('elapsed'),sync:med('sync'),mainMs:med('mainMs'),
      longCount:rows.reduce((s,r)=>s+r.longCount,0), longMs:med('longMs')});
  }
  console.table(report.summary);
  // Run a separate registration in the disposable profile only after timings.
  // Count misses in the actual MAIN script, not indirectly from wall-clock time.
  await activate(true);
  await popup.evaluate(async () => {
    const [script]=await chrome.userScripts.getScripts();
    const code=script.js[0].code;
    const match='if (!entry) {';
    const read='function readOffset(t) {';
    if (code.split(match).length!==2 || code.split(read).length!==2) throw Error('Update cold probe for this cache');
    const instrumented=code.replace(match,match+' globalThis.misses++;').replace(read,read+' globalThis.reads++;');
    await chrome.userScripts.update([{id:script.id,js:[{code:instrumented}]}]);
  });
  await load(true);
  report.probe=await page.evaluate(()=>{
    globalThis.misses=0;
    globalThis.reads=0;
    const sum=coldLoop();
    return {sum,misses,reads};
  });
  console.log('Cold diagnostic',report.probe);
  assert.equal(report.probe.sum,report.samples.find(r=>r.enabled && r.name==='cold').value);
  assert.equal(report.probe.misses,report.data.count);
  assert(report.probe.reads>=report.data.count);
  await record();
} finally {
  await ctx?.close();
  server.close();
  await rm(profile,{recursive:true,force:true,maxRetries:4});
}
