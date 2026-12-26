import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {fixture} from '../fixtures/server.mjs';
import {launch, profile} from './driver.mjs';

export async function build(folder) {
  const manifest = JSON.parse(await readFile('platform/firefox/manifest.json'));
  let xpi = process.env.FAKETL_XPI;
  if (!xpi) {
    execFileSync('python',['tools/package.py','--target','firefox','--out',folder]);
    xpi = folder+'/FakeTL-'+manifest.version+'-firefox.xpi';
  }
  return {xpi,id:manifest.browser_specific_settings.gecko.id};
}

async function until(fn, attempts=100) {
  for(let i=0;i<attempts;i++) {
    const result = await fn();
    if(result) return result;
    await delay(100);
  }
  throw Error('Timed out: '+fn);
}

// Marionette only allows navigating to the installed popup from browser context.
// No controller, fixture code or testing permissions are added to the XPI.
export async function openPopup(ff,id) {
  await ff.send('Marionette:SetContext',{value:'chrome'});
  try {
    await ff.js(`
      const policy = WebExtensionPolicy.getByID(${JSON.stringify(id)});
      const url = policy.getURL('popup.html');
      window.gBrowser.selectedBrowser.loadURI(Services.io.newURI(url), {
        triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()
      });
    `);
  } finally { await ff.send('Marionette:SetContext',{value:'content'}); }
  await until(async ()=>(await ff.send('WebDriver:GetCurrentURL')).value.startsWith('moz-extension:'));
  await until(()=>ff.js("return document.getElementById('save')?.disabled===false"), 450);
  return ff.js("return document.getElementById('active').textContent");
}

function certificate() {
  const openssl = process.env.OPENSSL || (process.platform==='win32'
    ? 'C:/Program Files/Git/usr/bin/openssl.exe' : 'openssl');
  // Ephemeral key in memory. Only this fresh WebDriver session accepts it.
  const pem = execFileSync(openssl,['req','-x509','-newkey','rsa:2048','-nodes','-days','1',
    '-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1','-keyout','-','-out','-'],
    {encoding:'utf8',stdio:['ignore','pipe','ignore']});
  const [key,cert] = pem.split(/(?=-----BEGIN CERTIFICATE-----)/);
  return {key,cert};
}

export async function integration({esr,binary,folder}) {
  const {xpi,id} = await build(folder);
  const p = await profile(esr);
  const server = await fixture(null,certificate());
  const origin = server.origin('localhost');
  let ff, native;
  const report = {id,temporary:!esr,checks:[]};
  const initial = {enabled:true,timeZone:'UTC',languages:['en-US','en'],siteMode:'exclude',sites:[]};
  const french = {...initial,timeZone:'Asia/Tokyo',languages:['fr-FR','fr']};
  const german = {...initial,timeZone:'Europe/Berlin',languages:['de-DE','de']};
  const off = {...german,enabled:false};
  const status = () => ff.js("return window.browser.runtime.sendMessage({type:'status'})");
  const storage = () => ff.js("return window.browser.storage.local.get(null)");
  const install = async () => {
    assert.equal((await ff.send('Addon:Install',{path:xpi,temporary:!esr})).value,id);
  };
  async function verify(settings) {
    const result = await status();
    assert.equal(result.ok,true,JSON.stringify(result));
    assert.deepEqual(result.settings,settings);
    assert.deepEqual(result.applied,settings.enabled ? {script:'registered',network:'on'} : {script:'off',network:'off'});
    assert.deepEqual(await storage(),{schemaVersion:2,settings,deferred:false,pending:null,applyError:null});
  }
  async function save(settings) {
    const result = await ff.js("return window.browser.runtime.sendMessage({type:'save',settings:"+
      JSON.stringify(settings)+"})");
    assert.equal(result.ok,true,JSON.stringify(result));
    await verify(settings);
  }
  async function visit(path,settings,host=origin) {
    const start = server.hits.length;
    const r = server.reports.length;
    await ff.nav(host+'/'+path);
    const first = JSON.parse(await ff.js('return document.documentElement.dataset.first'));
    const frames = path==='frames';
    if(frames) await until(()=>server.reports.length>=r+3 && server.hits.slice(start).filter(x=>x.url.startsWith('/asset')).length===3);
    const headers = server.hits.slice(start).filter(x=>x.url!=='/favicon.ico');
    assert.equal(headers.length,frames?6:1);
    if (!settings) return {first,values:headers[0].values};
    const language = settings.enabled ? settings.languages[0] : native.first.language;
    const zone = settings.enabled ? settings.timeZone : native.first.zone;
    const values = settings.enabled ? [settings.languages.join(',')+';q=0.9'] : native.values;
    const documents = frames ? server.reports.slice(r).filter(x=>['/frames','/middle','/inner'].includes(x.path)) : [];
    if (frames) assert.equal(documents.length,3);
    for (const row of [first,...documents]) {
      assert.equal(row.language,language,path);
      assert.equal(row.zone,zone,path);
      assert.deepEqual(row.languages,settings.enabled ? settings.languages : native.first.languages);
    }
    for(const hit of headers) assert.deepEqual(hit.values,values,path);
    if(path==='strict') assert.equal(await ff.js('return !!document.documentElement.dataset.leak'),false);
    if(path==='related') {
      const related=JSON.parse(await ff.js('return document.documentElement.dataset.related'));
      for(const row of related) assert.deepEqual([row.language,row.zone],[language,zone]);
    }
  }
  // Installation returns before the persistent background has necessarily
  // finished. Record the first document and allow only native values until
  // registration, without opening the popup or dispatching a recovery event.
  async function startup(settings) {
    const observations=[];
    await until(async ()=>{
      const {first,values}=await visit('startup?'+observations.length);
      const zone=settings.enabled ? settings.timeZone : native.first.zone;
      const header=settings.enabled ? [settings.languages.join(',')+';q=0.9'] : native.values;
      const ready=first.zone===zone && values[0]===header[0];
      assert.ok([native.first.zone,zone].includes(first.zone));
      assert.ok([native.first.language,settings.languages[0]].includes(first.language));
      assert.equal(values.length,1);
      assert.ok([native.values[0],header[0]].includes(values[0]));
      observations.push({zone:first.zone,language:first.language,header:values[0]});
      return ready;
    });
    console.log('Startup probes',observations);
    report.checks.push({startup:observations});
    await visit('ready',settings);
  }
  async function restart(settings) {
    await delay(1700);
    await ff.close();
    ff=null;
    server.reset();
    ff=await launch(binary,p,{popup:true});
    if (!esr) await install();
    if (!settings.enabled) await delay(1500);
    await startup(settings);
    await openPopup(ff,id);
    await verify(settings);
    report.checks.push('restart '+settings.enabled);
  }
  try {
    ff = await launch(binary,p,{popup:true});
    report.version=ff.capabilities.browserVersion;
    report.build=ff.capabilities['moz:buildID'];
    assert.equal(report.version,esr?'153.0':'162.0.2');
    native=await visit('native');
    await install();
    await startup(initial);
    const label=await openPopup(ff,id);
    console.log(label);
    assert.match(label,/зарегистрирован|registered/);
    await verify(initial);
    // Submit the real popup form before exercising the message contract.
    await ff.js(`
      const field=id=>document.getElementById(id);
      field('time-zone').value='Asia/Tokyo';
      field('time-zone').dispatchEvent(new Event('change',{bubbles:true}));
      field('primary-language').value='fr-FR';
      field('other-languages').value='fr';
      field('save').click();
    `);
    await until(()=>ff.js("return !document.getElementById('save').disabled"));
    await verify(french);
    report.checks.push('startup, popup, storage');
    await visit('strict',french);
    await visit('related',french);
    await visit('secure',french,server.secure);
    for(let i=0;i<100;i++) await visit('early?'+i,french);
    console.log('PASS HTTP x100, HTTPS, strict CSP and related documents');
    report.checks.push('100 first inline, HTTPS, strict CSP, related documents');
    for(const siteMode of ['include','exclude']) {
      await openPopup(ff,id);
      await save({...french,siteMode,sites:['localhost']});
      await visit('frames',siteMode==='include'?french:off);
      await visit('frames',siteMode==='exclude'?french:off,server.origin('127.0.0.1'));
    }
    report.checks.push('include/exclude nested and resources');
    await openPopup(ff,id);
    await save(german);
    await save(german);
    await visit('updated',german);
    await restart(german);
    await save(off);
    await save(off);
    await visit('disabled',off);
    await restart(off);
    await save(french);
    await visit('enabled',french);
    await openPopup(ff,id);
    await verify(french);
    report.checks.push('re-enable, storage keys and values');
    await writeFile('dist/adapter-'+report.version+'.json',JSON.stringify(report,null,2));
    console.log('PASS',report);
  } catch (error) {
    await mkdir('dist/diagnostics',{recursive:true});
    await writeFile('dist/diagnostics/firefox-partial.json',JSON.stringify(report,null,2));
    await ff?.screenshot('dist/diagnostics/firefox.png');
    throw error;
  } finally {
    server.close();
    await ff?.close();
  }
}
