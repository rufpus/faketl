import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir,cpus} from 'node:os';
import {resolve,join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {fixture,output,save,packagePath,workload,profile,other,off} from './stage9-common.mjs';

const repeat=process.argv[2]==='repeat';
const paired=repeat||process.argv[2]==='paired';
const edge=process.argv[2]==='edge';
const executablePath=edge?'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe':resolve('dist/cft/chrome-win64/chrome.exe');
const local=await fixture();
const runs=[];
async function workerHeap(ctx,id){
  const cdp=await ctx.browser().newBrowserCDPSession();
  try {
    const {targetInfos}=await cdp.send('Target.getTargets');
    const worker=targetInfos.find(x=>x.type==='service_worker' && x.url.includes(id));
    assert(worker,'service worker unavailable');
    const {sessionId}=await cdp.send('Target.attachToTarget',{targetId:worker.targetId});
    let n=0;
    function send(method){
      const number=++n;
      return new Promise((res,rej)=>{
        const timeout=setTimeout(()=>rej(Error('timeout '+method)),6000);
        const onMessage=e=>{
          const msg=JSON.parse(e.message);
          if(e.sessionId!==sessionId||msg.id!==number)return;
          clearTimeout(timeout);
          cdp.off('Target.receivedMessageFromTarget',onMessage);
          if(msg.error)rej(Error(msg.error.message));else res(msg.result);
        };
        cdp.on('Target.receivedMessageFromTarget',onMessage);
        cdp.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({id:number,method})}).catch(rej);
      });
    }
    const before=await send('Runtime.getHeapUsage');
    await send('HeapProfiler.collectGarbage');
    const after=await send('Runtime.getHeapUsage');
    return {before:before.usedSize,after:after.usedSize,allocated:after.totalSize};
  } finally {await cdp.detach();}
}
function hot(){
  const fmt=new Intl.DateTimeFormat(undefined,{year:'numeric',month:'2-digit',day:'2-digit'});
  const bench=(n,fn)=>{
    let sum=0;
    const start=performance.now();
    for(let i=0;i<n;i++)sum+=fn(i);
    return [performance.now()-start,sum];
  };
  const t=1767225600123;
  return {
    date:bench(200000,i=>new Date(t+i*1000).getHours()),
    distinct:bench(20000,i=>new Date(t+i*86400000).getHours()),
    intl:bench(30000,i=>fmt.format(t+i*86400000).length),
    construct:bench(500,i=>new Intl.DateTimeFormat().format(t+i*86400000).length),
    navigator:bench(500000,()=>navigator.language.length+navigator.languages.length)
  };
}
async function* run(label){
  const folder=await mkdtemp(join(tmpdir(),'ftl9-'));
  const extension=join(folder,'extension');
  execFileSync('python',['-m','zipfile','-e',await packagePath(label),extension]);
  const row={label,cpu:cpus()[0].model,hot:[],save:[],app:[]};
  runs.push(row);
  let ctx;
  try {
    ctx=await chromium.launchPersistentContext(join(folder,'profile'),{executablePath,headless:true,
      viewport:{width:1200,height:900},ignoreDefaultArgs:['--disable-extensions'],
      args:['--no-first-run','--load-extension='+extension]});
    row.version=ctx.browser().version();
    if(!edge)assert.equal(row.version,'159.0.8154.112');
    const manager=ctx.pages()[0];
    const home=edge?'edge://extensions/':'chrome://extensions/';
    await manager.goto(home);
    const page=await ctx.newPage();
    const read=async()=>{
      await page.goto(local.url);
      return page.evaluate(()=>JSON.parse(document.documentElement.dataset.state));
    };
    await manager.waitForFunction(async()=> (await chrome.developerPrivate.getExtensionsInfo()).some(x=>x.name==='FakeTL'),null,{timeout:12000});
    const id=await manager.evaluate(async()=>(await chrome.developerPrivate.getExtensionsInfo()).find(x=>x.name==='FakeTL').id);
    row.loaded=true;
    await manager.goto(home+'?id='+id);
    if(edge){
      const label=manager.getByText(/Разрешить сценарии пользователей|Allow user scripts/i).first();
      await label.waitFor();
      const line=await label.boundingBox();
      // Edge's switch is drawn at the right edge of the permission row.
      const y=line.y+line.height/2;
      const toggle=await manager.evaluate(y=>{
        const el=document.elementFromPoint(innerWidth-51,y);
        return [el.localName,el.parentElement.localName,el.getAttribute('aria-checked')];
      },y);
      console.log('Edge permission control',toggle);
      await manager.mouse.click(1149,y);
    } else {
      const toggle=manager.locator('#allow-user-scripts cr-toggle');
      await toggle.waitFor({timeout:8000});
      if(!await toggle.evaluate(t=>t.checked)) await toggle.click();
    }
    const popup=await ctx.newPage();
    await popup.goto('chrome-extension://'+id+'/popup.html');
    await popup.locator('#save:enabled').waitFor({timeout:25000});
    const apply=async settings=>popup.evaluate(async settings=>{
      const start=performance.now();
      const response=await chrome.runtime.sendMessage({type:'save',settings});
      const ms=performance.now()-start;
      if(!response?.ok)throw Error(JSON.stringify(response?.error));
      return ms;
    },settings);
    await apply(off);
    row.native=await read();
    await apply(profile);
    row.on=await read();
    assert.deepEqual(row.on,['fr-FR','America/New_York','fr-FR,fr;q=0.9']);
    if(edge){
      await popup.reload();
      await popup.locator('#save:enabled').waitFor();
      await popup.locator('[data-ui-language="en"]').click();
      await popup.waitForFunction(()=>document.documentElement.lang==='en');
      for(const enabled of [false,true,false]){
        await popup.locator('#enabled').setChecked(enabled);
        await popup.locator('#save').click();
        await popup.waitForFunction(()=>document.getElementById('message').textContent.includes('verified'));
        const state=await read();
        assert.deepEqual(state,enabled?row.on:row.native);
        row.save.push({enabled,state,popup:await popup.locator('#active').innerText()});
      }
      return;
    }
    if(repeat){
      await page.goto(local.url+'/app');
      await page.evaluate(()=>window.ready);
      yield 'ready';
      for(let i=-3;i<15;i++){
        const values=await page.evaluate(()=>{
          let control=0;
          const start=performance.now();
          for(let j=0;j<1000000;j++)control+=Math.sqrt(j);
          const groupStart=performance.now();
          actions.group();
          const coldStart=performance.now();
          const coldSum=coldLoop();
          return {control:groupStart-start,group:coldStart-groupStart,cold:performance.now()-coldStart,
            controlSum:control,groups:window.check('group'),coldSum};
        });
        assert.equal(values.coldSum,765135);
        assert(values.groups>=3650&&values.groups<=3652);
        if(i>=0)row.app.push(values);
        yield 'repeat';
      }
      return;
    }
    await delay(1000);
    row.idle=await workerHeap(ctx,id);
    yield 'ready';
    for(let i=-2;i<8;i++){
      const values=await page.evaluate(hot);
      if(i>=0)row.hot.push(values);
      yield 'hot';
    }
    for(let i=-3;i<15;i++){
      const edit=await apply(other),reset=await apply(profile),disable=await apply(off),enable=await apply(profile);
      if(i>=0)row.save.push({edit,reset,disable,enable});
      yield 'settings';
    }
    await delay(1000);
    row.end=await workerHeap(ctx,id);
    for(let i=-1;i<3;i++){
      await page.goto(local.url+'/app');
      const values=await workload(expr=>page.evaluate(expr));
      if(i>=0)row.app.push(values);
      yield 'app';
    }
  }catch(e){
    row.error=e.message;
    if(edge)await ctx?.pages()[0]?.screenshot({path:output+'/edge.png'}).catch(()=>{});
    throw e;
  }finally{
    await save(edge?'edge':repeat?'repeat':paired?'paired':'chromium',runs);
    await ctx?.close();
    await rm(folder,{recursive:true,force:true,maxRetries:5});
  }
  console.log(label,row.version,row.idle,row.end,row.hot[0]);
}
try{
  if(paired){
    for(const order of [['old','current'],['current','old']]){
      const pair=order.map(run);
      try {
        for(let i=0;;i++){
          const a=await pair[i%2].next();
          const b=await pair[1-i%2].next();
          assert.deepEqual(a,b);
          if(a.done)break;
        }
      } finally {for(const gen of pair)await gen.return();}
    }
  }else{
    for(const label of edge?['current']:['old','current','current','old','old','current','current','old']){
      for await(const phase of run(label)) console.log(label,phase);
    }
  }
  if(!edge) for(const r of runs){
    for(const sample of r.hot)for(const [k,v] of Object.entries(sample))assert.equal(v[1],runs[0].hot[0][k][1]);
    for(const sample of r.app)assert.equal(sample.coldSum,runs[0].app[0].coldSum);
  }
  console.log('PASS',runs.length);
}finally{local.close();}
