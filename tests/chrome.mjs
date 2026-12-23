// Standalone integration test. Only a fresh temporary Chrome for Testing profile is used.
import {createRequire} from 'node:module';
import {mkdtemp, rm} from 'node:fs/promises';
import {resolve, join} from 'node:path';
import {tmpdir} from 'node:os';
import {createServer} from 'node:http';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
const {chromium} = createRequire(import.meta.url)('playwright-core');
const executablePath = process.env.CHROME_PATH;
assert(executablePath, 'Set CHROME_PATH to a Chrome for Testing executable (145+)');
const extension = resolve(process.argv[2] || '.');
const profile = await mkdtemp(join(tmpdir(), 'faketl-chrome-'));
const snapshot = `({
  zone:Intl.DateTimeFormat().resolvedOptions().timeZone,
  locale:Intl.NumberFormat().resolvedOptions().locale,
  languages:[...navigator.languages], language:navigator.language,
  explicit:[Intl.NumberFormat('de-DE').resolvedOptions().locale,
    Intl.DateTimeFormat('en-US',{timeZone:'Asia/Tokyo'}).resolvedOptions().timeZone],
  dates:['2026-01-15','2026-07-15'].map(day=>{
    const d=new Date(day+'T12:00:00Z');
    return [d.getHours(), d.getTimezoneOffset(), d.getUTCHours(), d.toISOString()];
  })
})`;
const server = createServer((req,res) => {
  const header = req.headers['accept-language'] || null;
  res.setHeader('Cache-Control','no-store');
  if (req.url === '/echo') return res.end(JSON.stringify(header));
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  const frame = req.url === '/' ? `<iframe src="http://localhost:${server.address().port}/frame"></iframe>` : '';
  res.end(`<!doctype html><script>window.early=${snapshot};window.header=${JSON.stringify(header)}</script>${frame}`);
});
let ctx, manager, popup, id, web, original;
async function until(fn, label) {
  for (let i=0; i<100; i++) {
    const result = await fn();
    if (result) return result;
    await delay(100);
  }
  throw new Error('Timed out: ' + label);
}
async function launch() {
  ctx = await chromium.launchPersistentContext(profile, {
    executablePath, headless:true, ignoreDefaultArgs:['--disable-extensions'],
    args:['--no-first-run', '--load-extension=' + extension]
  });
  ctx.setDefaultTimeout(10000);
  const version = ctx.browser().version();
  console.log('Chrome', version, extension);
  assert(parseInt(version) >= 145);
  manager = ctx.pages()[0];
  await manager.goto('chrome://extensions/');
  id = await until(() => manager.evaluate(async () =>
    (await chrome.developerPrivate.getExtensionsInfo()).find(item=>item.name==='FakeTL')?.id), 'extension loaded');
  await manager.goto('chrome://extensions/?id=' + id);
  web = await ctx.newPage();
}
async function togglePermission(enabled) {
  const toggle = manager.locator('#allow-user-scripts cr-toggle');
  await toggle.waitFor();
  if (await toggle.evaluate(t=>t.checked) !== enabled) await toggle.click();
  await until(()=>toggle.evaluate((t,expected)=>t.checked===expected,enabled), 'userScripts permission');
}
async function permission(enabled) {
  await togglePermission(enabled);
  // Always open a fresh extension page after changing the permission.
  if (popup && !popup.isClosed()) await popup.close();
  popup = await ctx.newPage();
  await popup.goto('chrome-extension://' + id + '/popup.html');
  await popup.locator('#save:enabled').waitFor();
}
const request = (settings) => popup.evaluate(settings =>
  chrome.runtime.sendMessage(settings ? {type:'save',settings} : {type:'status'}), settings);
const rules = () => popup.evaluate(()=>chrome.declarativeNetRequest.getDynamicRules());
async function verified(settings) {
  const r = await request(settings);
  assert(r.ok, JSON.stringify(r));
  return r.settings;
}
async function read(page) {
  return page.evaluate(async () => [early, header, await (await fetch('/echo')).json()]);
}
async function navigate(expected, reload=false) {
  if (reload) await web.reload();
  else await web.goto('http://127.0.0.1:' + server.address().port + '/');
  assert.equal(web.frames().length,2);
  const records = await Promise.all(web.frames().map(read));
  if (!expected) return records;
  for (const [i,[early,header,fetchHeader]] of records.entries()) {
    if (expected === 'original') {
      assert.deepEqual(records[i], original[i]);
      continue;
    }
    const {timeZone, languages} = expected;
    assert.equal(early.zone,timeZone);
    assert.equal(early.locale,languages[0]);
    assert.equal(early.language,languages[0]);
    assert.deepEqual(early.languages,languages);
    assert.deepEqual(early.explicit,['de-DE','Asia/Tokyo']);
    assert.equal(header, languages[0]+','+languages[1]+';q=0.9');
    assert.equal(fetchHeader,header);
    const offsets = {UTC:[0,0], 'America/New_York':[300,240], 'Europe/Moscow':[-180,-180]}[timeZone];
    assert.deepEqual(early.dates,offsets.map((offset,i)=>[12-offset/60,offset,12,
      '2026-'+(i?'07':'01')+'-15T12:00:00.000Z']));
  }
  console.log('PASS early MAIN, cross-origin iframe, navigation + fetch headers',records[0]);
}
async function stopWorker() {
  const session = await ctx.newCDPSession(manager);
  const targets = async () => (await session.send('Target.getTargets')).targetInfos;
  const worker = (await targets()).find(t=>t.type==='service_worker' && t.url.startsWith('chrome-extension://'+id+'/'));
  assert(worker, 'extension worker is running');
  await session.send('Target.closeTarget',{targetId:worker.targetId});
  await until(async()=>!(await targets()).some(t=>t.targetId===worker.targetId), 'worker stopped');
  await session.detach();
  console.log('PASS worker target stopped');
}
try {
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  await launch();
  await permission(false);
  assert.equal((await rules()).length,0);
  original = await navigate();
  console.log('Baseline',original[0]);
  await permission(true);
  const utc = await verified();
  assert.deepEqual(utc.languages,['en-US','en']);
  assert.equal(utc.timeZone,'UTC');
  await navigate(utc);
  // Start a real save, then edit before Chrome can deliver the async reply.
  await popup.evaluate(() => {
    document.getElementById('settings-form').requestSubmit();
    const field = document.getElementById('primary-language');
    field.value = 'it-IT';
    field.dispatchEvent(new Event('input',{bubbles:true}));
  });
  await popup.locator('#save:enabled').waitFor();
  assert.equal(await popup.locator('#primary-language').inputValue(),'it-IT');
  assert.match(await popup.locator('#message').innerText(),/Есть изменения/);
  assert.deepEqual(await verified(),utc);
  console.log('PASS unsaved draft preserved across popup save');
  const moscow = await verified({...utc,timeZone:'Europe/Moscow',languages:['fr-FR','fr']});
  await navigate(moscow);
  await verified({...moscow,sites:['127.0.0.1']});
  await navigate('original');
  const ny = await verified({...utc,timeZone:'America/New_York',languages:['de-DE','de'],siteMode:'include',sites:['127.0.0.1']});
  await navigate(ny);
  assert.deepEqual(await web.evaluate(() => {
    let reads = 0;
    const value = {get valueOf(){return ++reads === 1 ? () => 0 : 0;}};
    return [new Date(value).getTime(), reads,
      new Date(2026,2,8,2,30).toISOString(), new Date(2026,10,1,1,30).toISOString()];
  }), [0,1,'2026-03-08T07:30:00.000Z','2026-11-01T05:30:00.000Z']);
  console.log('PASS Date coercion, DST gap and overlap');
  await stopWorker();
  await navigate(ny);
  assert.deepEqual(await verified(),ny);
  await ctx.close();
  await launch();
  // Loading an unpacked extension again may invalidate its registrations.
  // Record the very first navigation separately, then require recovery without
  // opening the popup, sending a message or granting the permission again.
  const first = await navigate();
  console.log('First navigation on browser restart', JSON.stringify(first));
  const ready = records => records.every(([early,header]) =>
    early.zone===ny.timeZone && early.language==='de-DE' && header==='de-DE,de;q=0.9');
  if (!ready(first)) {
    console.warn('Startup race: first navigation preceded registration recovery');
    await until(async () => ready(await navigate()), 'worker startup reconciliation without popup');
  }
  await navigate(ny);
  await permission(true);
  assert.deepEqual(await verified(),ny);
  console.log('PASS persistent profile restart');
  await permission(false);
  assert.equal((await rules()).length,1);
  await popup.locator('#enabled').uncheck();
  await popup.locator('#save').click();
  await popup.locator('#save:enabled').waitFor();
  const message = await popup.locator('#message.error').innerText();
  assert.match(message,/Сеть: выключена/);
  assert.match(message,/сначала откройте FakeTL/);
  const state = await request();
  assert.equal(state.ok,false);
  assert.equal(state.error.code,'partialDisable');
  assert.equal(state.settings.enabled,false);
  assert.deepEqual(state.applied,{script:'unknown',network:'off'});
  assert.deepEqual(await rules(),[]);
  assert.equal((await read(web))[0].zone,ny.timeZone);
  assert.equal(await web.evaluate(()=>Intl.DateTimeFormat().resolvedOptions().timeZone),ny.timeZone);
  assert.equal((await read(web))[2],original[0][2]);
  console.log('PASS revoked, existing page still patched, DNR removed',message);
  await navigate('original',true);
  await stopWorker();
  assert.equal((await request()).settings.enabled,false);
  assert.deepEqual(await rules(),[]);
  await popup.close();
  await togglePermission(true);
  const beforeRecheck = await navigate();
  assert.equal(beforeRecheck[0][1],original[0][1]);
  assert.ok([ny.timeZone,original[0][0].zone].includes(beforeRecheck[0][0].zone));
  console.log('Permission restored before opening popup',beforeRecheck[0]);
  await permission(true);
  assert.deepEqual(await popup.evaluate(()=>chrome.userScripts.getScripts()),[]);
  assert.equal((await verified()).enabled,false);
  await verified({...ny,enabled:false});
  assert.deepEqual(await popup.evaluate(()=>chrome.userScripts.getScripts()),[]);
  await navigate('original');
  await verified(ny);
  await navigate(ny);
  await verified({...ny,enabled:false});
  assert.equal(await web.evaluate(()=>Intl.DateTimeFormat().resolvedOptions().timeZone),ny.timeZone);
  await navigate('original',true);
  console.log('PASS restored permission, re-enable and normal disable');
} finally {
  await ctx?.close();
  server.close();
  await rm(profile,{recursive:true,force:true,maxRetries:3});
}
