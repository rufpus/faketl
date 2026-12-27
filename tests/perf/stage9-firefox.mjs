import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {resolve} from 'node:path';
import {launch,profile as newProfile} from '../firefox/driver.mjs';
import {openPopup} from '../firefox/integration.mjs';
import {fixture,save,profile,other,off,packagePath,workload} from './stage9-common.mjs';

const channel=process.argv[2],probe=process.argv.includes('--probe');
assert(['esr','stable'].includes(channel));
const esr=channel==='esr';
const xpi=await packagePath('firefox');
const id='faketl@rufpus.github.io';
const binary=esr?resolve('dist/esr/core/firefox.exe'):'C:/Program Files/Mozilla Firefox/firefox.exe';
const ff=await launch(binary,await newProfile(esr),{popup:true});
const local=await fixture();
const data={version:ff.capabilities.browserVersion,build:ff.capabilities['moz:buildID'],network:[],app:[],memory:[]};
const call=expr=>ff.js('return '+expr);
const apply=async settings=>{
  const result=await call('window.browser.runtime.sendMessage('+JSON.stringify({type:'save',settings})+')');
  assert(result.ok,JSON.stringify(result));
  assert.deepEqual(result.applied,{script:settings.enabled?'registered':'off',network:settings.enabled?'on':'off'});
};
async function memory(phase) {
  await delay(1200);
  await ff.send('Marionette:SetContext',{value:'chrome'});
  try {
    const report=await call(`new Promise((resolve,reject)=>{
      const mgr=Cc['@mozilla.org/memory-reporter-manager;1'].getService(Ci.nsIMemoryReporterManager);
      const token=WebExtensionPolicy.getByID('faketl@rufpus.github.io').getURL('').split('/')[2];
      const totals={},paths=[];
      const handle=(process,path,kind,units,amount)=>{
        if(units!==0 || !path.startsWith('explicit/') || !path.includes(token))return;
        const bucket=path.includes('background.html')?'background':path.includes('popup.html')?'popup':'other';
        totals[bucket]=(totals[bucket]||0)+amount;
        if(${probe}) paths.push([path.replaceAll(token,'EXT'),amount]);
      };
      mgr.minimizeMemoryUsage(()=>mgr.getReports(handle,null,()=>resolve({totals,paths}),null,false));
    })`);
    if(probe)console.log(report.paths.slice(0,7),report.paths.length);
    console.log(phase,report.totals);
    assert(report.totals.background>0,'Missing background attribution');
    data.memory.push({phase,...report.totals});
  }finally{await ff.send('Marionette:SetContext',{value:'content'});}
}
async function burst(enabled,round){
  await openPopup(ff,id);
  await apply(enabled?profile:off);
  await ff.nav(local.url);
  const state=await call('JSON.parse(document.documentElement.dataset.state)');
  if(enabled)assert.deepEqual(state,['fr-FR','America/New_York','fr-FR,fr;q=0.9']);
  else assert.deepEqual(state,data.native);
  local.hits.length=0;
  const duration=await call('window.burst()');
  assert.equal(local.hits.length,300);
  assert(local.hits.every(lang=>lang===state[2]));
  if(round>=0)data.network.push({round,enabled,duration});
  console.log(round,enabled,duration);
}
try{
  assert.equal(data.version,esr?'153.0':'162.0.2');
  await ff.nav(local.url);
  data.native=await call('JSON.parse(document.documentElement.dataset.state)');
  assert.equal((await ff.send('Addon:Install',{path:xpi,temporary:!esr})).value,id);
  await openPopup(ff,id);
  await apply(profile);
  await ff.nav(local.url);
  await memory('idle');
  if(!probe){
    for(let round=-2;round<10;round++)for(const enabled of round%2?[false,true]:[true,false])await burst(enabled,round);
    await memory('afterRequests');
    for(let round=-1;round<5;round++)for(const enabled of round%2?[true,false]:[false,true]){
      await openPopup(ff,id);
      await apply(enabled?profile:off);
      await ff.nav(local.url+'/app');
      const values=await workload(call);
      if(round>=0)data.app.push({round,enabled,...values});
    }
    await openPopup(ff,id);
    await apply(profile);
    await ff.nav(local.url);
    await memory('afterApps');
    for(let block=1;block<=5;block++){
      await openPopup(ff,id);
      for(let i=0;i<20;i++){
        await apply(other);
        await apply(off);
        await apply(profile);
      }
      await ff.nav(local.url);
      assert.deepEqual(await call('JSON.parse(document.documentElement.dataset.state)'),['fr-FR','America/New_York','fr-FR,fr;q=0.9']);
      await memory(block*20);
    }
    await delay(4000);
    await memory('rest');
    data.passed=true;
  }
} finally{
  await save(channel+(probe?'-probe':''),data);
  local.close();
  await ff.close();
}
