import {intlCases} from '../intl-frames.mjs';
import {writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';

const zones = {ny:'America/New_York',quarter:'Asia/Kathmandu',half:'Australia/Lord_Howe',zero:'UTC'};
function measure(mode,zones,intlCases) {
  const out = {};
  const native = mode==='off';
  const points = ['1900-01-01','1970-01-01','2026-03-08T06:59:59.999Z','2026-03-08T07:00Z',
    '2026-11-01T05:59:59.999Z','2026-11-01T06:00Z','2026-04-04T15:00Z','2026-10-03T15:30Z'].map(Date.parse);
  const nav = {};
  for(const key of ['language','languages']) {
    const d=Object.getOwnPropertyDescriptor(Navigator.prototype,key);
    let illegal;
    try {d.get.call({});} catch(e) {illegal=e.name;}
    nav[key]=[d.configurable,d.enumerable,typeof d.set,d.get.name,d.get.length,illegal,
      navigator[key]===navigator[key],Object.hasOwn(navigator,key)];
  }
  out.nav=nav;
  out.languages=[navigator.language,...navigator.languages];
  out.active=!!globalThis[Symbol.for('locale-timezone/installed/v1')];
  if(native || mode==='ny') out.intl=intlCases(native ? {languages:['tr-TR','tr'],timeZone:zones.ny} : null);
  if(native || mode==='local') {
    out.date=points.map(t=>{
      const d=new Date(t);
      return [d.toString(),d.toTimeString(),d.toDateString(),d.toISOString(),d.getTimezoneOffset(),
        d.getHours(),d.getMinutes(),d.getSeconds(),d.getDay(),d.getFullYear(),+new Date(d),
        Date.parse(d.toString()),new Date(2026,2,8,2,30).getTime(),d.setHours(12,15),d.setMonth(10)];
    });
  }
  for(const [key,timeZone] of Object.entries(zones)) {
    if(!native && mode!==key) continue;
    const f=new Intl.DateTimeFormat('en-US-u-nu-latn',{hour:'numeric',timeZoneName:'longOffset',...(native?{timeZone}:{})});
    const fields=new Intl.DateTimeFormat('en-US',{timeZone,hourCycle:'h23',year:'numeric',month:'numeric',
      day:'numeric',hour:'numeric',minute:'numeric',second:'numeric'});
    out[key]=points.map(t=>{
      const d=new Date(t);
      const p=Object.fromEntries(fields.formatToParts(t).map(x=>[x.type,+x.value]));
      const wall=Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second,d.getUTCMilliseconds());
      return [f.format(t),...(native?[p.year,p.month,p.day,p.hour,p.minute,p.second,(t-wall)/60000]:
        [d.getFullYear(),d.getMonth()+1,d.getDate(),d.getHours(),d.getMinutes(),d.getSeconds(),d.getTimezoneOffset()])];
    });
  }
  if(mode==='ny') {
    out.ms=[];
    out.intlMs=[];
    const formatter=new Intl.DateTimeFormat(undefined,{dateStyle:'short',timeStyle:'short'});
    for(let k=0;k<7;k++) {
      let sum=0;
      const start=performance.now();
      for(let i=0;i<50000;i++) sum+=new Date(1767225600123+i*60000).getHours();
      if(k>=2) out.ms.push(performance.now()-start);
      out.sum=sum;
      const begin=performance.now();
      let chars=0;
      for(let i=0;i<10000;i++) chars+=formatter.format(1767225600123+i*60000).length;
      if(k>=2) out.intlMs.push(performance.now()-begin);
      out.chars=chars;
    }
  }
  return out;
}

export function diffPage(mode) {
  assert.ok(['off','local',...Object.keys(zones)].includes(mode));
  return '<!doctype html><script>try{document.documentElement.dataset.result=JSON.stringify(('+
    measure+')('+JSON.stringify(mode)+','+JSON.stringify(zones)+','+intlCases+
    '))}catch(e){document.documentElement.dataset.result=JSON.stringify({error:String(e),stack:e.stack})}</script>';
}

export async function compare(ff,server) {
  const rows={}, differences=[];
  const check=(key,a,b)=>{if(!isDeepStrictEqual(a,b)) differences.push(key)};
  for(const mode of ['off','local',...Object.keys(zones)]) {
    await server.control(mode);
    await ff.nav(server.origin('localhost')+'/diff?'+mode);
    const row=rows[mode]=JSON.parse(await ff.js('return document.documentElement.dataset.result'));
    if(row.error) throw Error(row.error+' '+row.stack);
    assert.equal(row.active,mode!=='off');
    check('nav '+mode,row.nav,rows.off.nav);
    if(mode==='local') {
      check('local languages',row.languages,rows.off.languages);
      row.date.forEach((x,i)=>check('date '+i,x,rows.off.date[i]));
    }
    if(mode==='ny') {
      check('languages',row.languages,['tr-TR','tr-TR','tr']);
      for(const key of Object.keys(rows.off.intl)) check(key,row.intl[key],rows.off.intl[key]);
    }
    if(zones[mode]) row[mode].forEach((x,i)=>check(mode+' '+i,x,rows.off[mode][i]));
  }
  const version=ff.capabilities.browserVersion;
  console.log(version,Object.keys(rows.off.intl).length,rows.ny.ms,differences);
  await writeFile('dist/diff-'+version+'.json',JSON.stringify({version,rows,differences},null,2));
  assert.deepEqual(differences,[]);
}
