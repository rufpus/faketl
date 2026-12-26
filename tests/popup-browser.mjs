// Run against the extension's own popup document, without injecting fixture code into its package.
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from 'playwright-core';
import {launch,profile} from './firefox/driver.mjs';
import {build,openPopup} from './firefox/integration.mjs';

const channel=process.argv[2];
const out='dist/ui-screenshots';
await mkdir(out,{recursive:true});
const firefox=['esr','stable'].includes(channel);
const folder=await mkdtemp(resolve('dist/ui-addon-'));
const report=[];
let js,key,shot,close,reopen,toggleAccess,version;
async function wait(expr) {
  for(let i=0;i<100;i++) {
    if(await js(expr)) return;
    await delay(100);
  }
  throw Error('Timeout '+expr+' focus '+await js('document.activeElement.localName+document.activeElement.id'));
}
async function setup() {
  if (firefox) {
    const esr=channel==='esr';
    const {xpi,id}=await build(folder);
    console.log(xpi);
    const ff=await launch(esr?resolve('dist/esr/core/firefox.exe'):'C:/Program Files/Mozilla Firefox/firefox.exe',await profile(esr),{popup:true});
    close=()=>ff.close();
    version=ff.capabilities.browserVersion;
    assert.equal(version,esr?'153.0':'162.0.2');
    await ff.send('Addon:Install',{path:xpi,temporary:!esr});
    reopen=()=>openPopup(ff,id);
    js=expr=>ff.js('return '+expr);
    key=async name=>{
      const value={Tab:'\uE004',Space:'\uE00D',Enter:'\uE007',ArrowRight:'\uE014',Home:'\uE011'}[name];
      await ff.send('WebDriver:PerformActions',{actions:[{type:'key',id:'keys',actions:[{type:'keyDown',value},{type:'keyUp',value}]}]});
    };
    shot=async path=>{
      const element=await js('document.body');
      const {value}=await ff.send('WebDriver:TakeScreenshot',{id:Object.values(element)[0],full:false});
      await writeFile(path,Buffer.from(value,'base64'));
    };
    await reopen();
    console.log('installType',await js('window.browser.management.getSelf().then(x=>x.installType)'));
  } else {
    assert(['145','159'].includes(channel));
    const extension=resolve(process.argv[3]||'.');
    const ctx=await chromium.launchPersistentContext(await mkdtemp(resolve('dist/ui-chrome-')),{
      executablePath:resolve('dist/'+(channel==='145'?'cft145':'cft')+'/chrome-win64/chrome.exe'),
      headless:true,viewport:{width:900,height:720},ignoreDefaultArgs:['--disable-extensions'],
      args:['--no-first-run','--load-extension='+extension]
    });
    close=()=>ctx.close();
    version=ctx.browser().version();
    assert.equal(version.split('.')[0],channel);
    const manager=ctx.pages()[0];
    await manager.goto('chrome://extensions/');
    const id=await (await manager.waitForFunction(async()=>(await chrome.developerPrivate.getExtensionsInfo()).find(x=>x.name==='FakeTL')?.id)).jsonValue();
    await manager.goto('chrome://extensions/?id='+id);
    const toggle=manager.locator('#allow-user-scripts cr-toggle');
    await toggle.waitFor();
    if(!await toggle.evaluate(t=>t.checked)) await toggle.click();
    const page=await ctx.newPage();
    await page.setViewportSize({width:400,height:600});
    page.on('pageerror',e=>{throw e;});
    reopen=async()=>{
      await page.goto('chrome-extension://'+id+'/popup.html');
      await page.locator('#save:enabled').waitFor();
    };
    toggleAccess=async()=>{await toggle.click();await reopen();};
    js=expr=>page.evaluate(expr);
    key=name=>page.keyboard.press(name);
    shot=path=>page.screenshot({path});
    await reopen();
  }
}
async function capture(name,pattern) {
  await delay(150);
  const data=await js(`(()=>{
    const main=document.querySelector('main'), body=document.body, a=document.activeElement;
    const width=body.offsetWidth, height=body.offsetHeight;
    const overflow=[body,main,...document.querySelectorAll('section,footer,button,#message')].some(x=>x.scrollWidth>x.clientWidth+1);
    return {width,height,overflow,scroll:main.scrollHeight-main.clientHeight,
      footer:document.querySelector('footer').getBoundingClientRect().bottom,
      lang:document.documentElement.lang,focus:a.id||a.dataset.uiLanguage||a.tagName,
      outline:getComputedStyle(a).outlineStyle,text:document.querySelector('.active-card').innerText};
  })()`);
  console.log(name,data);
  assert.equal(data.overflow,false);
  assert.equal(data.width,400);
  assert.equal(data.height,600);
  assert(data.footer<=601 && data.scroll>0);
  assert.match(data.text,pattern);
  const file=channel+'-'+name+'-'+data.lang+'.png';
  await shot(out+'/'+file);
  report.push({file,...data});
}
const focus=selector=>js('document.querySelector('+JSON.stringify(selector)+').focus()');
const lang=async l=>{
  await focus('[data-ui-language='+l+']');
  await key('Enter');
  await wait('document.documentElement.lang==="'+l+'"');
};
try {
  await setup();
  await capture('on',/Подмена включена/);
  await focus('[data-ui-language=ru]');
  await key('Tab');
  await wait('document.activeElement.dataset.uiLanguage==="en" && getComputedStyle(document.activeElement).outlineStyle==="solid"');
  await key('Enter');
  await wait('document.documentElement.lang==="en" && document.activeElement.dataset.uiLanguage==="en"');
  await key('Tab');
  await wait('document.activeElement.id==="enabled"');
  await key('Space');
  await wait('!document.getElementById("enabled").checked');
  await key('Space');
  await key('Tab');
  await wait('document.activeElement.id==="tab-profile"');
  await key('ArrowRight');
  await wait('document.activeElement.id==="tab-sites" && !document.getElementById("panel-sites").hidden');
  await capture('sites',/Spoofing on/);
  await key('Home');
  await key('Tab');
  await wait('document.activeElement.tagName==="MAIN"');
  await key('Tab');
  if(firefox) {
    await wait('document.activeElement.tagName==="SUMMARY"');
    await key('Enter');
    await wait('document.querySelector("details").open');
    await capture('limits',/Reload the tab[\s\S]+no-referrer/);
    await lang('ru');
    await capture('limits',/перезагрузите вкладку[\s\S]+no-referrer/);
    await lang('en');
  } else {
    await wait('document.activeElement.id==="zone-search"');
    await toggleAccess();
    await capture('revoked',/userScripts.*Accept-Language/);
    await lang('ru');
    await capture('revoked',/userScripts.*Accept-Language/);
    await toggleAccess();
    await lang('en');
  }
  await focus('#other-languages');
  await wait('document.querySelector("main").scrollTop>0');
  await key('Tab');
  await wait('document.activeElement.id==="save"');
  await focus('#enabled');
  await key('Space');
  await focus('#save');
  await key('Enter');
  await wait('document.getElementById("message").textContent.includes("verified")');
  await wait('document.activeElement.id==="save"');
  await capture('off',/Spoofing is off/);
  // Corrupt only the isolated test profile, then exercise real background repair.
  const storage=firefox?'window.browser.storage.local':'chrome.storage.local';
  await js(storage+'.set({settings:{enabled:true,timeZone:"Invalid/Zone"},uiLanguage:"ru"})');
  await reopen();
  await capture('repair',/Профиль повреждён/);
  assert.doesNotMatch(report.at(-1).text,/отключение не подтверждено/);
  await js(storage+'.set({schemaVersion:99,uiLanguage:"en"})');
  await js('window.setTimeout(()=>window.location.reload(),50)');
  await wait('document.getElementById("active")?.textContent.includes("schemaVersion")');
  assert(await js('document.getElementById("save").disabled && document.getElementById("enabled").hidden'));
  await capture('schema',/Unknown data version/);
  await writeFile(out+'/'+channel+'.json',JSON.stringify({version,report},null,2));
  console.log('PASS',version);
} finally { await close?.(); }
