// node tests/perf/compare.mjs <unpacked release> <unpacked candidate> [--public]
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {cpus, platform, release, tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {mkdir,readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';

const live=process.argv.includes('--public');
const [previous,candidate]=process.argv.slice(2,4).map(s=>resolve(s));
const executablePath=process.env.CHROME_PATH;
assert(executablePath && previous && candidate);
const rounds=8, warmup=2;
const modes=['bare','disabled','released','candidate'];
const urls=live ? {
  calendar:'https://reactdatepicker.com/',
  chart:'https://www.chartjs.org/docs/latest/samples/scales/time-line.html'
} : {};
const settings={languages:['en-US','en'],timeZone:'America/New_York',siteMode:'exclude',sites:[]};
const report={live,urls,rounds,warmup,settings,platform:platform(),os:release(),cpu:cpus()[0].model,
  started:new Date().toISOString(),node:process.version,profiles:{},samples:[]};
const folder=await mkdtemp(join(tmpdir(),'faketl-matrix-'));
const out='dist/perf/'+(live?'public':'local')+'-matrix.json';
await mkdir('dist/perf',{recursive:true});
const save=()=>writeFile(out,JSON.stringify(report,null,2)+'\n');
const contexts=[];
const server=createServer();
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
async function serve(){
  const files=new Map();
  for(const [url,path] of Object.entries({'/':'tests/perf/index.html','/workload.js':'tests/perf/workload.js',
    '/calendar.js':'node_modules/fullcalendar/index.global.min.js','/chart.js':'node_modules/echarts/dist/echarts.min.js'
  }))files.set(url,await readFile(path));
  server.on('request',(req,res)=>{
    if(!files.has(req.url)){res.writeHead(404);res.end();return;}
    res.writeHead(200,{'Content-Type':req.url==='/'?'text/html; charset=utf-8':'text/javascript; charset=utf-8'});
    res.end(files.get(req.url));
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  urls.local='http://127.0.0.1:'+server.address().port+'/';
}
async function setup(mode){
  const dir=mode==='released'?previous:mode==='bare'?null:candidate;
  const enabled=mode==='released'||mode==='candidate';
  const ctx=await chromium.launchPersistentContext(join(folder,mode),{
    executablePath,headless:true,viewport:{width:1200,height:900},ignoreDefaultArgs:['--disable-extensions'],
    args:['--no-first-run',...(dir?['--load-extension='+dir]:[])]
  });
  contexts.push(ctx);
  const info=report.profiles[mode]={version:ctx.browser().version(),enabled};
  assert(parseInt(info.version)>=145);
  const mgr=ctx.pages()[0];
  await mgr.goto('chrome://extensions/');
  const installed=async()=> (await chrome.developerPrivate.getExtensionsInfo()).filter(x=>x.name==='FakeTL');
  if(dir){
    await mgr.waitForFunction(async()=> (await chrome.developerPrivate.getExtensionsInfo()).some(x=>x.name==='FakeTL'));
    const extensions=await mgr.evaluate(installed);
    assert.equal(extensions.length,1);
    const id=extensions[0].id;
    info.program=digest(await readFile(join(dir,'main.js')));
    await mgr.goto('chrome://extensions/?id='+id);
    const toggle=mgr.locator('#allow-user-scripts cr-toggle');
    if(!await toggle.evaluate(t=>t.checked))await toggle.click();
    const popup=await ctx.newPage();
    await popup.goto('chrome-extension://'+id+'/popup.html');
    await popup.locator('#save:enabled').waitFor();
    info.state=await popup.evaluate(async settings=>{
      const result=await chrome.runtime.sendMessage({type:'save',settings});
      return {result,scripts:(await chrome.userScripts.getScripts()).length,
        rules:(await chrome.declarativeNetRequest.getDynamicRules()).length};
    },{...settings,enabled});
    assert(info.state.result.ok,JSON.stringify(info.state));
    assert.equal(info.state.scripts,Number(enabled));
    assert.equal(info.state.rules,Number(enabled));
    await popup.close();
  }else assert.deepEqual(await mgr.evaluate(installed),[]);
  const pages={};
  const errors=[];
  for(const [key,url] of Object.entries(urls)){
    const page=await ctx.newPage();
    page.setDefaultTimeout(25000);
    page.on('pageerror',err=>errors.push(err.message));
    const session=await ctx.newCDPSession(page);
    await session.send('Performance.enable');
    const task=async()=>1000*(await session.send('Performance.getMetrics')).metrics.find(x=>x.name==='TaskDuration').value;
    const load=async()=>{
      const response=await page.goto(url,{waitUntil:live?'commit':'domcontentloaded',timeout:30000});
      assert(response.ok(),url+' '+response.status());
      assert.equal(new URL(page.url()).origin,new URL(url).origin);
      const state=await page.evaluate(()=>({patched:!!window[Symbol.for('locale-timezone/installed/v1')],
        lang:navigator.language,zone:Intl.DateTimeFormat().resolvedOptions().timeZone}));
      assert.equal(state.patched,enabled);
      if(enabled)assert.deepEqual(state,{patched:true,lang:settings.languages[0],zone:settings.timeZone});
      info[key]=state;
      if(!live)await page.evaluate(()=>window.ready);
      else{
        const target=page.locator(key==='calendar'?'.react-datepicker__input-container input':'.chart-editor .chart-action').nth(key==='calendar'?1:0);
        await target.waitFor();
        await target.scrollIntoViewIfNeeded();
        await page.evaluate(()=>document.fonts.ready);
        await page.waitForTimeout(1300);
        info[key].title=await page.title();
        info[key].html=digest(await response.body());
        await page.evaluate(()=>{
          const tasks=[];
          const observer=new PerformanceObserver(list=>tasks.push(...list.getEntries()));
          observer.observe({type:'longtask'});
          window.measureNextClick=()=>{
            window.measured=new Promise(resolve=>document.addEventListener('click',event=>{
              const start=performance.now();
              requestAnimationFrame(()=>requestAnimationFrame(()=>{
                const end=performance.now();
                tasks.push(...observer.takeRecords());
                const overlapping=tasks.filter(t=>t.startTime<end&&t.startTime+t.duration>start);
                resolve({trusted:event.isTrusted,elapsed:end-start,longCount:overlapping.length,
                  longMs:overlapping.reduce((n,t)=>n+t.duration,0)});
              }));
            },{capture:true,once:true}));
          };
        });
      }
    };
    pages[key]={page,task,load};
    if(live)for(let attempt=1;;attempt++){
      console.log('Loading',mode,url,attempt);
      try{await load();break;}
      catch(e){
        if(attempt>=3 || e.name!=='TimeoutError')throw e;
        console.log('Load timeout before measurements',e.message);
      }
    }
  }
  await mgr.close();
  return {mode,pages,errors};
}

async function sample({mode,pages,errors},round){
  const rows=[];
  if(!live){
    const {page,task,load}=pages.local;
    for(const sequence of [['open','next'],['draw','update'],['group'],['cold']]){
      await load();
      for(const name of sequence){
        const before=await task();
        const values=await page.evaluate(n=>window.invoke(n),name);
        const mainMs=(await task())-before;
        const value=await page.evaluate(n=>window.check(n),name);
        const expected={open:'March 2026',next:'April 2026',draw:Date.UTC(2026,1,1),update:Date.UTC(2026,1,2)};
        if(name in expected)assert.equal(value,expected[name]);
        if(name==='group')assert(value>=3650&&value<=3652);
        if(name==='cold')assert(Number.isFinite(value)&&value>=0&&value<=2300000);
        rows.push({name,...values,mainMs,value});
      }
    }
    assert.deepEqual(errors,[]);
  }else{
    async function click(key,name,selector){
      const {page,task}=pages[key];
      const target=typeof selector==='string'?page.locator(selector).first():selector;
      await target.scrollIntoViewIfNeeded();
      await target.click({trial:true});
      const box=await target.boundingBox();
      const x=box.x+box.width/2,y=box.y+box.height/2;
      await page.mouse.move(x,y);
      await page.evaluate(()=>window.measureNextClick());
      const before=await task();
      await page.mouse.click(x,y);
      const values=await page.evaluate(()=>Promise.race([window.measured,new Promise((_,reject)=>
        setTimeout(()=>reject(Error('Missing click')),3500))]));
      assert(values.trusted);
      rows.push({name,...values,mainMs:(await task())-before});
    }
    const cal=pages.calendar.page;
    await cal.bringToFront();
    // The hero calendar can stay open. Scope the controls to the next example.
    const field=cal.locator('.react-datepicker__input-container input').nth(1);
    const panel=field.locator('../../..').locator('.react-datepicker-popper');
    const title=panel.locator('.react-datepicker__current-month');
    await title.waitFor({state:'hidden'});
    await click('calendar','open',field);
    await title.waitFor();
    const current=await title.innerText();
    await click('calendar','next',panel.locator('.react-datepicker__navigation--next'));
    assert.notEqual(await title.innerText(),current);
    await cal.mouse.click(4,4);
    await title.waitFor({state:'hidden'});
    const chart=pages.chart.page;
    await chart.bringToFront();
    const canvas=chart.locator('.chart-editor canvas').first();
    const pixels=()=>canvas.evaluate(c=>c.toDataURL());
    const original=await pixels();
    await click('chart','randomize','.chart-editor .chart-action');
    await chart.waitForTimeout(1250);
    assert.notEqual(await pixels(),original);
    report.profiles[mode].pageErrors=[...new Set(errors)];
  }
  if(round>=0)for(const row of rows)report.samples.push({...row,mode,round});
  console.log(round,mode,rows.map(r=>r.elapsed.toFixed(1)).join(' '));
}
try{
  if(!live)await serve();
  const participants=[];
  for(const mode of modes)participants.push(await setup(mode));
  for(let round=-warmup;round<rounds;round++){
    for(let j=0;j<4;j++)await sample(participants[(j+round+4)%4],round);
    await save();
  }
  report.summary=[];
  for(const name of new Set(report.samples.map(s=>s.name))){
    let base;
    for(const mode of modes){
      const rows=report.samples.filter(s=>s.name===name&&s.mode===mode);
      assert.equal(rows.length,rounds);
      assert.equal(new Set(rows.map(x=>x.value)).size,1);
      const sorted=key=>rows.map(s=>s[key]).sort((a,b)=>a-b);
      const med=key=>(sorted(key)[3]+sorted(key)[4])/2;
      const f=n=>+n.toFixed(2);
      const ms=med('elapsed');
      base??=ms;
      report.summary.push({name,mode,median:f(ms),min:f(sorted('elapsed')[0]),max:f(sorted('elapsed').at(-1)),
        delta:f(ms-base),main:f(med('mainMs')),long:rows.reduce((n,s)=>n+s.longCount,0),longMs:f(med('longMs'))});
    }
  }
  console.table(report.summary);
  report.completed=true;
  await save();
}finally{
  if(server.listening)server.close();
  await Promise.all(contexts.map(c=>c.close()));
  await rm(folder,{recursive:true,force:true,maxRetries:5});
}
