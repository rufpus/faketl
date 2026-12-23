import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DEFAULT_SETTINGS, normalizeSettings} from '../settings.js';
import {localizedError} from '../i18n.js';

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
  const html = readFileSync(new URL('../popup.html', import.meta.url), 'utf8');
  assert.match(html, /<form id="settings-form" novalidate/);
  function element(id) {
    return {id, value: '', setAttribute() {}, replaceChildren() {},
      addEventListener(type, handler) { this[type] = handler; }};
  }
  const nodes = new Map([...html.matchAll(/ id="([^"]+)"/g)].map(([, id]) => [id, element(id)]));
  const get = id => nodes.get(id);
  const flags = ['ru', 'en'].map(uiLanguage => ({...element(), dataset: {uiLanguage}}));
  const radio = {value: 'exclude'};
  const sends = [];
  const deferred = Promise.withResolvers();
  t.after(() => { delete globalThis.document; delete globalThis.chrome; });
  t.mock.method(Intl, 'supportedValuesOf', () => []);
  globalThis.document = {
    documentElement: {}, getElementById: get, createElement: element,
    querySelectorAll: selector => selector === '[data-ui-language]' ? flags : [],
    querySelector: selector => selector.startsWith('[name=') ? radio : element()
  };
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
  assert.match(get('message').textContent, /Сеть: выключена.*отключение не подтверждено/);
  assert.match(get('message').textContent, /сначала откройте FakeTL/);
  await flags[1].click();
  assert.match(get('active').textContent, /Page script: unknown.*Network: off.*userScripts.*API denied/);
  assert.equal(get('message').className, 'error');
  await submit();
  assert.equal(primary.value, '');
  assert.match(get('message').textContent, /Invalid fields/);
  assert.match(get('active').textContent, /Spoofing is off/);
});
