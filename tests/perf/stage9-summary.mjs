import {readFile} from 'node:fs/promises';
import {output,save} from './stage9-common.mjs';
import assert from 'node:assert/strict';

const read=async name=>JSON.parse(await readFile(output+'/'+name+'.json'));
const median=arr=>{
  const v=arr.toSorted((a,b)=>a-b);
  return (v[(v.length-1)>>1]+v[v.length>>1])/2;
};
const fmt=n=>Number(n.toFixed(2));
function stats(values) {
  assert(values.length && values.every(Number.isFinite));
  return {n:values.length,median:fmt(median(values)),min:fmt(Math.min(...values)),max:fmt(Math.max(...values))};
}
const result={};
for (const name of ['chromium','paired']){
  const runs=await read(name);
  assert.equal(runs.length,name==='paired'?4:8);
  const summary=result[name]={};
  for(const label of ['old','current']){
    const rows=runs.filter(x=>x.label===label);
    const columns=summary[label]={};
    for(const [group,n] of [['hot',8],['save',15],['app',3]]){
      const samples=rows.flatMap(x=>x[group]);
      assert.equal(samples.length,n*rows.length);
      for(const k of Object.keys(samples[0])){
        if(k==='coldSum')continue;
        columns[k]=stats(samples.map(x=>group==='hot'?x[k][0]:x[k]));
      }
    }
    for(const phase of ['idle','end']){
      columns[phase]=stats(rows.map(x=>x[phase].after/1024));
      columns[phase+'Raw']=stats(rows.map(x=>x[phase].before/1024));
    }
  }
  for(const k of Object.keys(summary.old)){
    const {old,current}=summary;
    console.log(name,k,old[k].median,current[k].median,fmt(100*(current[k].median/old[k].median-1)));
  }
}
const repeats=await read('repeat');
assert.equal(repeats.length,4);
const byVersion=label=>repeats.filter(x=>x.label===label).flatMap(x=>x.app);
const old=byVersion('old'),current=byVersion('current');
assert.equal(old.length,30);
assert.equal(current.length,30);
result.repeat={};
for(const key of ['control','group','cold']){
  result.repeat[key]={
    old:stats(old.map(x=>x[key])),
    current:stats(current.map(x=>x[key])),
    delta:stats(current.map((x,i)=>x[key]-old[i][key]))
  };
}
if(process.argv[2]!=='chrome') for(const name of ['esr','stable']){
  const data=await read(name);
  assert(data.passed);
  const summary=result[name]={};
  for(const enabled of [true,false]){
    const app=data.app.filter(r=>r.enabled===enabled);
    const net=data.network.filter(r=>r.enabled===enabled);
    assert.equal(app.length,5);
    assert.equal(net.length,10);
    const row=summary[enabled?'on':'off']={network:stats(net.map(x=>x.duration))};
    for(const key of ['open','next','draw','update','group','cold'])row[key]=stats(app.map(x=>x[key]));
  }
  summary.memory=data.memory.map(({phase,background,other=0})=>[phase,fmt(background/1024),fmt(other/1024)]);
  console.log(name,summary.off.network,summary.on.network,summary.memory);
}
await save('summary',result);
