import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DEFAULT_SETTINGS, normalizeSettings} from '../settings.js';
import {localizedError,translate} from '../i18n.js';

test('validation preserves error types and stable codes in both languages', () => {
  for (const [input, code] of [
    [{enabled: 1}, 'invalidEnabled'], [{timeZone: 'Nowhere/Here'}, 'invalidZone'],
    [{languages: ['?']}, 'invalidLanguages'], [{languages: []}, 'invalidLanguages'],
    [{sites: ['file:///example']}, 'invalidSite'], [{sites: Array(101).fill('a')}, 'sitesLimit'],
    [{siteMode: 'all'}, 'invalidSiteMode']
  ]) {
    assert.throws(() => normalizeSettings({...DEFAULT_SETTINGS, ...input}), error => {
      assert.equal(error.code, code);
      assert.ok(error instanceof (code === 'invalidEnabled' ? TypeError : RangeError));
      assert.match(localizedError(error, 'ru'), /[а-я]/i);
      assert.match(localizedError(error, 'en'), /^[A-Z]/);
      return true;
    });
  }
  const detail = 'Неизвестная операция.';
  const error = {code: 'partialDisable', causes: [{code: 'network', detail}]};
  assert.match(localizedError(error, 'en'), /^Full deactivation.*network rule.*Неизвестная операция\.$/);
  assert.equal(localizedError(new Error(detail), 'en'), detail);
});

// Run the actual popup module against a minimal DOM. No browser integration is
// implied: manually deliver input and control when the worker resolves a save.
test('pending save preserves edits, invalid drafts allow disable, partial errors retranslate', async t => {
  const {get, flags} = fixture(t);
  const sends = [];
  const deferred = Promise.withResolvers();
  const initial = {...DEFAULT_SETTINGS, timeZone: 'Europe/Berlin'};
  globalThis.chrome = {
    tabs: {query: async () => []}, storage: {local: {get: async () => ({}), set: async () => {}}},
    runtime: {sendMessage(payload) {
      if (payload.type === 'status') return {ok: true, settings: initial};
      sends.push(payload.settings);
      if (sends.length === 1) return deferred.promise;
      if (sends.length === 2) return {
        ok: false, settings: payload.settings, applied: {network: 'off', script: 'unknown'},
        error: {code: 'partialDisable', causes: [{code: 'userScripts', detail: 'API denied'}]}
      };
      return {ok: true, settings: payload.settings};
    }}
  };
  await import('../popup.js');
  assert.doesNotMatch(get('active').textContent, /Firefox/);
  const form = get('settings-form');
  const submit = () => form.submit({preventDefault() {}});
  const primary = get('primary-language');
  const pending = submit();
  primary.value = 'de-DE';
  form.input({target: primary});
  await submit();
  assert.equal(sends.length, 1);
  deferred.resolve({ok: true, settings: initial});
  await pending;
  assert.equal(primary.value, 'de-DE');
  assert.match(get('message').textContent, /Есть изменения/);
  primary.value = '';
  await submit();
  assert.equal(sends.length, 1);
  assert.match(get('message').textContent, /BCP 47/);
  assert.match(get('active').textContent, /Europe\/Berlin/);
  get('enabled').checked = false;
  await submit();
  assert.deepEqual(sends[1], {...initial, enabled: false});
  assert.match(get('active').textContent, /Сеть: выключена.*отключение не подтверждено/);
  assert.match(get('active').textContent, /сначала откройте FakeTL/);
  await flags[1].click();
  assert.match(get('active').textContent, /Page script: unknown.*Network: off.*userScripts/);
  assert.equal(get('message').className, 'error');
  await submit();
  assert.equal(primary.value, '');
  assert.match(get('message').textContent, /Invalid fields/);
  assert.match(get('active').textContent, /Spoofing is off/);

});

function fixture(t) {
  const html = readFileSync(new URL('../popup.html', import.meta.url), 'utf8');
  assert.match(html, /<form id="settings-form" novalidate/);
  function element(id) {
    return {id, value: '', setAttribute(k,v) {this[k]=v;}, focus() {document.activeElement=this;}, replaceChildren() {},
      addEventListener(type, handler) { this[type] = handler; }};
  }
  const nodes = new Map([...html.matchAll(/ id="([^"]+)"/g)].map(([, id]) => [id, element(id)]));
  const get = id => nodes.get(id);
  const flags = ['ru', 'en'].map(uiLanguage => ({...element(), dataset: {uiLanguage}}));
  const radio = {value: 'exclude'};
  const tabs = element();
  t.after(() => { delete globalThis.document; delete globalThis.chrome; delete globalThis.browser; });
  t.mock.method(Intl, 'supportedValuesOf', () => []);
  globalThis.document = {
    documentElement: {}, getElementById: get, createElement: element,
    querySelectorAll: selector => selector === '[data-ui-language]' ? flags : [],
    querySelector: selector => selector.startsWith('[name=') ? radio : selector === '.tabs' ? tabs : element()
  };
  return {get, flags, tabs};
}

let instance = 0;
async function open(ui, response, {firefox=false, temporary=false, failLanguage=false}={}) {
  document.location = {protocol:firefox?'moz-extension:' : 'chrome-extension:'};
  const saved=[];
  globalThis[firefox?'browser':'chrome'] = {
    tabs:{query:async()=>[]},
    management:{getSelf:async()=>({installType:temporary?'development':'normal'})},
    storage:{local:{get:async()=>({}), set:async data=>{
      if (failLanguage) throw Error('full');
      saved.push(data);
    }}},
    runtime:{sendMessage:async()=>{
      if(response instanceof Error) throw response;
      return response;
    }}
  };
  await import('../popup.js?scenario='+ ++instance);
  const text=()=>ui.get('profile-title').textContent+' '+ui.get('active').textContent;
  const ru=text();
  await ui.flags[1].click();
  if(!failLanguage) {
    assert.deepEqual(saved,[{uiLanguage:'en'}]);
    assert.equal(document.documentElement.lang,'en');
    assert.equal(ui.flags[1]['aria-pressed'],'true');
  }
  return [ru,text()];
}

test('Chrome diagnostics distinguish ON, OFF and unavailable scripts in both languages', async t=>{
  const ui=fixture(t);
  for(const enabled of [true,false]){
    const [ru,en]=await open(ui,{ok:true,settings:{...DEFAULT_SETTINGS,enabled}});
    assert.match(ru,enabled?/Подмена включена/:/Подмена выключена/);
    assert.match(en,enabled?/Spoofing on/:/Spoofing off/);
    if (!enabled) {
      assert.match(ru, /Перезагрузите страницы.*исходные значения браузера/);
      assert.match(en, /Reload pages.*browser’s original values/);
      assert.doesNotMatch(ru+en, /Chrome|Chromium|Edge|Firefox/i);
    }
    assert.equal(ui.get('limitations').hidden,true);
  }
  const [ru,en]=await open(ui,{ok:false,settings:DEFAULT_SETTINGS,applied:{network:'on'},
    error:{code:'partialApply',causes:[{code:'userScripts',detail:'https://private.invalid/'}]}});
  assert.match(ru,/JS остаются исходными.*Accept-Language.*Сеть: включена/);
  assert.match(en,/JS keeps native.*Accept-Language.*Network: on/);
  assert.doesNotMatch(ru+en,/private.invalid|Firefox/);
});

test('Firefox reports restrictions, permissions and temporary install in RU and EN',async t=>{
  const ui=fixture(t);
  const response={ok:true,settings:DEFAULT_SETTINGS,applied:{script:'registered',network:'on'}};
  const [ru,en]=await open(ui,response,{firefox:true});
  assert.equal(ui.get('limitations').hidden,false);
  assert.match(ru,/зарегистрирован/);
  assert.match(en,/registered/);
  for(const language of ['ru','en']){
    assert.match(translate(language,'firefoxRestore'),language==='ru'?/перезагрузите вкладку/:/Reload the tab/);
    assert.match(translate(language,'firefoxFrame'),/no-referrer.*JS.*Accept-Language/);
  }
  const [a,b]=await open(ui,{error:{code:'partialApply',causes:[{code:'firefoxPermissions'},{code:'firefoxPage'}]}},
    {firefox:true,temporary:true});
  assert.match(a,/разрешения.*регистрацию.*\sВременная установка/s);
  assert.match(b,/permissions.*registration.*temporary Firefox/s);
  assert.doesNotMatch(a+b,/userScripts|Chrome/);
});

test('repair notice, migration failure, schema protection and failed OFF write translate',async t=>{
  const ui=fixture(t);
  for(const [reply,r,e] of [
    [{ok:true,settings:{...DEFAULT_SETTINGS,enabled:false},notice:'damagedProfile'},/повреждён/,/damaged/],
    [{error:{code:'migrationFailed'}},/перенос/,/migration/],
    [{error:{code:'unsupportedSchema'}},/Неизвестная.*schemaVersion/,/Unknown.*schemaVersion/],
    [{error:{code:'partialDisable',causes:[{code:'storage'}]},applied:{script:'off',network:'off'}},/сохранить отключение.*перезапуска/,/save the off.*restart/]
  ]){
    const [ru,en]=await open(ui,reply);
    assert.match(ru,r);
    assert.match(en,e);
    assert.equal(ui.get('save').disabled,reply.error?.code==='unsupportedSchema');
  }
});

test('incomplete responses, rejected requests and language write failure leave a usable form',async t=>{
  const ui=fixture(t);
  for(const reply of [null,undefined,new Error('offline'),{}, {ok:true}, {ok:true,settings:{}},
    {error:{code:'future',causes:{}},applied:{script:'new'}},{error:{code:'partialApply',causes:[null]},applied:{}}]){
    const [ru,en]=await open(ui,reply);
    assert.match(ru,/[а-я]/);
    assert.match(en,/Check profile/);
    assert.doesNotMatch(ru+en,/undefined|\[object|offline/);
    await ui.get('settings-form').submit({preventDefault(){}});
    assert.equal(ui.get('save').disabled,false);
  }
  await open(ui,{ok:true,settings:DEFAULT_SETTINGS},{failLanguage:true});
  assert.equal(document.documentElement.lang,'ru');
  assert.match(ui.get('message').textContent,/Не удалось сохранить язык/);
});

test('tablist navigation moves focus and preserves a single tab stop',async t=>{
  const ui=fixture(t);
  await open(ui,{ok:true,settings:DEFAULT_SETTINGS});
  for(const [key,tab] of [['ArrowRight','sites'],['ArrowLeft','profile'],['End','sites'],['Home','profile']]){
    let prevented=false;
    ui.tabs.keydown({key,preventDefault(){prevented=true;}});
    assert(prevented);
    assert.equal(document.activeElement.id,'tab-'+tab);
    assert.equal(ui.get('panel-'+tab).hidden,false);
    assert.equal(ui.get('tab-'+tab).tabIndex,0);
    assert.equal(ui.get('tab-'+(tab==='sites'?'profile':'sites')).tabIndex,-1);
  }
});
