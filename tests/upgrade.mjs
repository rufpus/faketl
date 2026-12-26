// Usage: CHROME_PATH=... node tests/upgrade.mjs <released ZIP> <verified candidate ZIP>
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir, version, release} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {chromium} from 'playwright-core';
import {makeScript} from '../platform/chromium/page.js';

const [oldZip,newZip] = process.argv.slice(2).map(s=>resolve(s));
const hash = async file=>createHash('sha256').update(await readFile(file)).digest('hex');
const previous = await hash(oldZip);
const releases = {
  '1.3.0':'194e3b39e9d6214dcd43f5b998af826c086e74732c97a301b0ad85d19ba7d77c',
  '1.3.1':'3eafca6dca0894e01bf33bcf17983132ea65ebf97e3a511bb6f5bae13469f226'
};
const from = Object.keys(releases).find(v=>releases[v]===previous);
assert.ok(from,'Unknown release SHA-256');
const oldGate = from === '1.3.1';
const candidate = await hash(newZip);
assert.equal(candidate,(await readFile(newZip+'.sha256','utf8')).split(/\s/)[0]);
const sha = (await readFile(newZip+'.commit','utf8')).trim();
assert.match(sha,/^[a-f0-9]{40}$/);
execFileSync('python',['tools/package.py',sha,'--target','chromium','--out',dirname(newZip),'--verify']);
const targetVersion=JSON.parse(execFileSync('git',['show',sha+':manifest.json'],{encoding:'utf8'})).version;
assert.equal(targetVersion,'2.0.0');
const headless = process.env.HEADED !== '1';
const report = {sha,from,previous,candidate,os:[version(),release()],headless,cases:[]};
const server = createServer((req,res)=>{
  res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'});
  res.end('<script>window.snapshot=[navigator.language,Intl.DateTimeFormat().resolvedOptions().timeZone,'+
    JSON.stringify(req.headers['accept-language'])+']</script>');
});
const extract = (zip,folder) => execFileSync('python',['-m','zipfile','-e',zip,folder]);
const desired = {enabled:true,timeZone:'Asia/Tokyo',languages:['fr-FR','fr'],siteMode:'exclude',sites:['localhost']};
async function scenario(enabled,revoked){
  const base = await mkdtemp(join(tmpdir(),'faketl-upgrade-'));
  const dir = join(base,'extension');
  const profile = join(base,'profile');
  const expected = {...desired,enabled};
  const log={enabled,revoked,events:[]};
  report.cases.push(log);
  let ctx,manager,popup,web,id,toggle;
  const details = async () => manager.evaluate(async ()=>
    (await chrome.developerPrivate.getExtensionsInfo()).filter(x=>x.name==='FakeTL')
      .map(({id,state,disableReasons})=>({id,state,disableReasons})));
  const launch=async()=>{
    ctx=await chromium.launchPersistentContext(profile,{
      executablePath:process.env.CHROME_PATH,headless,ignoreDefaultArgs:['--disable-extensions'],
      args:['--no-first-run',...(!id ? ['--load-extension='+dir] : [])]
    });
    ctx.setDefaultTimeout(12000);
    report.chrome=ctx.browser().version();
    if(process.env.EXPECT_CHROME)assert.equal(report.chrome,process.env.EXPECT_CHROME);
    manager=ctx.pages()[0];
    await manager.goto('chrome://extensions/');
    const dev=manager.locator('extensions-toolbar #devMode');
    if(!await dev.evaluate(t=>t.checked))await dev.click();
    await manager.waitForFunction(async()=> (await chrome.developerPrivate.getProfileConfiguration()).inDeveloperMode);
    await manager.waitForFunction(async()=> (await chrome.developerPrivate.getExtensionsInfo()).some(x=>x.name==='FakeTL'));
    const extensions=await details();
    assert.equal(extensions.length,1);
    id??=extensions[0].id;
    assert.equal(extensions[0].id,id);
    await manager.goto('chrome://extensions/?id='+id);
    toggle=manager.locator('#allow-user-scripts cr-toggle');
    await toggle.waitFor();
    web=await ctx.newPage();
  };
  const allowed=()=>toggle.evaluate(t=>t.checked);
  async function permit(value){
    if(await allowed()!==value) await toggle.click();
    await manager.waitForFunction(([el,v])=>el.checked===v,[await toggle.elementHandle(),value]);
  }
  async function open(){
    if(popup && !popup.isClosed())await popup.close();
    popup=await ctx.newPage();
    await popup.goto('chrome-extension://'+id+'/popup.html');
    await popup.locator('#save:enabled').waitFor();
  }
  const request=settings=>popup.evaluate(settings=>chrome.runtime.sendMessage(
    settings ? {type:'save',settings}:{type:'status'}),settings);
  const read=async host=>{
    await web.goto('http://'+host+':'+server.address().port+'/');
    return web.evaluate(()=>window.snapshot);
  };
  async function verify(stage,updated,access){
    const info=await details();
    assert.equal(info.length,1);
    assert.equal(info[0].id,id);
    assert.equal(info[0].state,'ENABLED');
    assert.equal(await allowed(),access);
    const response=await request();
    assert.equal(response.ok,access,JSON.stringify(response));
    assert.deepEqual(response.settings,expected);
    const state=await popup.evaluate(async access=>{
      const scripts=access ? await chrome.userScripts.getScripts():null;
      return {version:chrome.runtime.getManifest().version,
        storage:await chrome.storage.local.get(null),lang:document.documentElement.lang,
        scripting:await chrome.permissions.contains({permissions:['scripting']}),
        declared:chrome.runtime.getManifest().permissions.includes('scripting'),
        gates:chrome.scripting ? await chrome.scripting.getRegisteredContentScripts():[],
        scripts:scripts?.map(s=>s.id)??null,code:scripts?.[0]?.js[0].code,
        rules:await chrome.declarativeNetRequest.getDynamicRules()};
    },access);
    assert.equal(state.version,updated?targetVersion:from);
    assert.equal(state.declared,updated || oldGate);
    assert.equal(state.scripting,updated || oldGate);
    assert.deepEqual(state.storage.settings,expected);
    assert.equal(state.lang,'en');
    assert.equal(state.storage.uiLanguage,'en');
    if(updated && (access || !enabled)) {
      assert.equal(state.storage.schemaVersion,2);
      assert.equal(state.storage.pending,null);
      assert.equal(state.storage.applyError,null);
      assert.equal(state.storage.deferred,false);
    } else assert.equal(state.storage.schemaVersion,undefined);
    if(access){
      assert.deepEqual(state.scripts,enabled?['locale-timezone-main-v1']:[]);
      if(enabled)assert.equal(state.code,makeScript(expected,await readFile(join(dir,'main.js'),'utf8')).js[0].code);
    }
    delete state.code;
    assert.deepEqual(state.gates.map(g=>g.id),enabled && (updated ? access : oldGate) ?['faketl-enable-v1']:[]);
    assert.deepEqual(state.rules.map(r=>r.id),enabled?[1]:[]);
    if(enabled){
      assert.deepEqual(state.rules[0].condition.excludedTopDomains,['localhost']);
      assert.equal(state.rules[0].action.requestHeaders[0].value,'fr-FR,fr;q=0.9');
    }
    const excluded=await read('localhost'), normal=await read('127.0.0.1');
    assert.deepEqual(excluded,log.original);
    const values=[...log.original];
    if(enabled)values[2]='fr-FR,fr;q=0.9';
    if(enabled&&access)values.splice(0,2,'fr-FR','Asia/Tokyo');
    assert.deepEqual(normal,values);
    log.events.push({stage,info,state,access,normal,excluded,applied:response.applied});
    console.log(stage,id,enabled,access,normal);
  }
  try{
    extract(oldZip,dir);
    await launch();
    await permit(true);
    await open();
    await popup.locator('[data-ui-language="en"]').click();
    await popup.waitForFunction(()=>document.documentElement.lang==='en');
    assert((await request({...desired,enabled:false})).ok);
    log.original=await read('127.0.0.1');
    assert.notEqual(log.original[1],desired.timeZone);
    assert((await request(desired)).ok);
    if(revoked){await permit(false);await open();}
    if(!enabled)assert.equal((await request(expected)).ok,!revoked);
    await verify('released',false,!revoked);
    // This is a reload of the same installed unpacked extension, not an uninstall.
    extract(newZip,dir);
    await popup.close();
    await manager.evaluate(id=>chrome.developerPrivate.reload(id,{failQuietly:false}),id);
    await manager.reload();
    await toggle.waitFor();
    // Chrome can transiently report DISABLED while the same ID is reloading.
    // Wait only for that transition. A completed but disabled extension must fail.
    await manager.waitForFunction(async ([id,version])=>{
      const item=(await chrome.developerPrivate.getExtensionsInfo()).find(x=>x.id===id);
      return item?.version===version && !item.disableReasons.reloading;
    },[id,targetVersion]);
    log.afterReload=await details();
    console.log('Reload',log.afterReload[0].state);
    assert.equal(log.afterReload[0].state,'ENABLED');
    log.firstNavigation=await read('127.0.0.1');
    if(!enabled)assert.deepEqual(log.firstNavigation,log.original);
    await open();
    await verify('updated',true,!revoked);
    await open();
    await verify('reopened',true,!revoked);
    assert.deepEqual(log.events.at(-1).state.storage,log.events.at(-2).state.storage);
    if(revoked){
      await ctx.close();
      await launch();
      await open();
      await verify('revokedRestart',true,false);
      await permit(true);
      await open();
      await verify('restored',true,true);
    }
    await ctx.close();
    await launch();
    log.firstAfterRestart=await read('127.0.0.1');
    if(!enabled)assert.deepEqual(log.firstAfterRestart,log.original);
    await open();
    await verify('restart',true,true);
  }catch(error){
    await mkdir('dist/diagnostics',{recursive:true});
    for(const [i,page] of (ctx?.pages()||[]).entries())
      await page.screenshot({path:'dist/diagnostics/upgrade-'+from+'-'+i+'.png',timeout:2500}).catch(()=>{});
    throw error;
  }finally{
    await ctx?.close();
    await rm(base,{recursive:true,force:true,maxRetries:5});
  }
}
try{
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  for(const revoked of [false,true])for(const enabled of [true,false])await scenario(enabled,revoked);
  report.passed=true;
} finally {
  server.close();
  await mkdir('dist/upgrade',{recursive:true});
  await writeFile('dist/upgrade/'+sha+'-'+from+'-'+report.chrome+'-'+(headless?'headless':'headed')+'.json',JSON.stringify(report,null,2));
}
