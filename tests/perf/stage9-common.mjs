import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

export const output=resolve('dist/stage-9');
await mkdir(output,{recursive:true});
export const save=(label,data)=>writeFile(output+'/'+label+'.json',JSON.stringify(data,null,2));
export const profile={enabled:true,timeZone:'America/New_York',languages:['fr-FR','fr'],siteMode:'exclude',sites:[]};
export const other={...profile,timeZone:'Asia/Tokyo',languages:['de-DE','de']};
export const off={...profile,enabled:false};
export async function packagePath(name) {
  const [file,digest]={
    old:['published-131.zip','3eafca6dca0894e01bf33bcf17983132ea65ebf97e3a511bb6f5bae13469f226'],
    current:['FakeTL-2.0.0-chromium.zip','236b9191b8e5da50a0f144493cd2b07488e6acb3ec12c88891d722a06016d8d4'],
    firefox:['FakeTL-2.0.0-firefox.xpi','f68bea8c66f994c063d27eef73ee415d34de573c00513edaa4705c3f451384e3']
  }[name];
  const path=resolve('dist',file);
  assert.equal(createHash('sha256').update(await readFile(path)).digest('hex'),digest);
  return path;
}
async function burst(){
  let next=0;
  async function worker(){
    while(next<300){
      const res=await fetch('/item?i='+next++,{cache:'no-store'});
      if(await res.text()!=='x')throw Error('Invalid reply');
    }
  }
  const start=performance.now();
  await Promise.all(Array.from({length:8},worker));
  return performance.now()-start;
}
export async function fixture() {
  const assets={};
  for(const [url,file] of Object.entries({'/app':'tests/perf/index.html','/workload.js':'tests/perf/workload.js',
    '/calendar.js':'node_modules/fullcalendar/index.global.min.js','/chart.js':'node_modules/echarts/dist/echarts.min.js'}))
    assets[url]=await readFile(file);
  const hits=[];
  const server=createServer((req,res)=>{
    const lang=req.headers['accept-language'];
    res.setHeader('Cache-Control','no-store');
    if(req.url.startsWith('/item?')) {hits.push(lang);return res.end('x');}
    if(req.url==='/favicon.ico'){res.writeHead(204);return res.end();}
    res.setHeader('Content-Type',req.url.endsWith('.js')?'text/javascript':'text/html; charset=utf-8');
    res.end(assets[req.url]||'<script>document.documentElement.dataset.state=JSON.stringify([navigator.language,Intl.DateTimeFormat().resolvedOptions().timeZone,'+JSON.stringify(lang)+']);window.burst='+burst.toString()+'</script>');
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  return {hits,url:'http://127.0.0.1:'+server.address().port,close:()=>server.close()};
}
export async function workload(call){
  await call('window.ready');
  const row={};
  for(const name of ['open','next','draw','update','group','cold']){
    const key=JSON.stringify(name);
    const {sync}=await call('window.invoke('+key+')');
    const value=await call('window.check('+key+')');
    if(name==='open'||name==='next')assert.equal(value,name==='open'?'March 2026':'April 2026');
    if(name==='draw'||name==='update')assert.equal(value,Date.UTC(2026,1,name==='draw'?1:2));
    if(name==='group')assert(value>=3650 && value<=3652);
    if(name==='cold')assert(Number.isFinite(value)&&value>0);
    row[name]=sync;
    if(name==='cold')row.coldSum=value;
  }
  return row;
}
