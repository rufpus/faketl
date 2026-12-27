import {normalizeSettings} from './settings.js';
import {profileSource} from './profile-source.js';
import {acceptLanguage} from './settings.js';
import {changeHeaders, topHost} from './platform/firefox/network.js';

const started = Date.now();
const matches = browser.runtime.getManifest().permissions.filter(p => p.startsWith('http:'));
const source = await (await fetch(browser.runtime.getURL('main.js'))).text();
const base = {enabled:true, languages:['fr-FR','fr'], timeZone:'Asia/Tokyo'};
const cases = {
  local:{...base,timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone,languages:[...navigator.languages]},
  ny:{...base,timeZone:'America/New_York',languages:['tr-TR','tr']},
  quarter:{...base,timeZone:'Asia/Kathmandu'},
  half:{...base,timeZone:'Australia/Lord_Howe'},
  zero:{...base,timeZone:'UTC'},
  on:base, bare:base, off:{...base,enabled:false},
  second:{...base,languages:['de-DE','de'],timeZone:'Europe/Berlin'},
  include:{...base,siteMode:'include',sites:['localhost']},
  exclude:{...base,siteMode:'exclude',sites:['localhost']}
};
let registration, stop, ready, mode, created = 0, removed = 0;
const trace = [], costs = [];
// Instrumentation belongs only to the loopback PoC, never to the real XPI.
function listen(profile, urls, observe) {
  const value = acceptLanguage(profile.languages);
  const event = browser.webRequest.onBeforeSendHeaders;
  function listener(details) {
    const start = performance.now();
    const result = changeHeaders(profile, value, details);
    observe(details, topHost(details), performance.now() - start);
    return result;
  }
  event.addListener(listener, {urls}, ['blocking','requestHeaders']);
  return () => event.removeListener(listener);
}
function observe({url,type,frameId,documentUrl,frameAncestors},host,ms) {
  if (url.includes('/load?')) costs.push(ms);
  else if (trace.length < 500) trace.push({url,type,frameId,documentUrl,frameAncestors,host});
}

async function apply(name) {
  if (!Object.hasOwn(cases,name)) throw Error('Unknown fixture');
  const profile = normalizeSettings(cases[name]);
  if (registration) {
    await registration.unregister();
    removed++;
    registration = null;
    stop();
  }
  if (profile.enabled) {
    const code = profileSource(profile,source,{subminute:true});

    registration = await browser.contentScripts.register({
      matches, world:'MAIN', runAt:'document_start', allFrames:true, matchAboutBlank:true,
      js:[{code:'globalThis.__pocRuns = (globalThis.__pocRuns || 0) + 1;' + code}]
    });
    created++;
    stop = name === 'bare' ? () => {} :
      listen(profile,[...matches,'http://127.0.0.3/*'],observe);
  }
  mode = name;
  ready = Date.now();
  await browser.storage.local.set({mode});
}

// Test transport only. The runner substitutes a private loopback URL.
const endpoint = '__FIXTURE__';
async function run() {
  await apply((await browser.storage.local.get('mode')).mode || 'off');
  for (;;) {
    const state = {started,ready,mode,created,removed,trace:trace.splice(0),costs:costs.splice(0),
      unknown:topHost({frameId:2,documentUrl:'http://localhost/'})};
    const response = await fetch(endpoint,{method:'POST',body:JSON.stringify(state)});
    const name = await response.text();
    if (name !== 'status') await apply(name);
  }
}
run().catch(error => fetch(endpoint,{method:'POST',body:JSON.stringify({error:String(error)})}));
