import test from 'node:test';
import assert from 'node:assert/strict';
import {createState} from '../core/state.js';
import {profileSource} from '../core/profile-source.js';
import {DEFAULT_SETTINGS, normalizeSettings} from '../settings.js';
import {chromiumAdapter} from '../platform/chromium/adapter.js';
import {makeScript, makeGate} from '../platform/chromium/page.js';
import {makeRules} from '../platform/chromium/network.js';

const next = {...DEFAULT_SETTINGS, languages: ['de-DE', 'de'], sites: ['example.org']};
const off = {...next, enabled: false};
const save = settings => ({type: 'save', settings});
const status = {type: 'status'};

test('canonical profile and Chromium identifiers retain the 1.3.1 wire format', () => {
  const profile = normalizeSettings({...next, languages: ['de-de','de'], sites: ['EXAMPLE.org.'], extra: 123});
  const template = 'install(/*FAKETL_CONFIG*/ undefined)';
  const expected = 'install({"enabled":true,"timeZone":"UTC","languages":["de-DE","de"],"siteMode":"exclude","sites":["example.org"]})';
  assert.equal(profileSource(profile, template), expected);
  assert.throws(() => profileSource(profile, ''), {code: 'readSource'});
  assert.deepEqual(makeScript(profile, template), {
    id:'locale-timezone-main-v1', matches:['http://*/*','https://*/*'],
    allFrames:true, runAt:'document_start', world:'MAIN', js:[{code:expected}]
  });
  assert.deepEqual(makeGate(), {
    id:'faketl-enable-v1', js:['permit.js'], world:'MAIN', runAt:'document_start',
    allFrames:true, persistAcrossSessions:true, matches:['http://*/*','https://*/*']
  });
  const [rule] = makeRules(profile);
  assert.equal(rule.id, 1);
  assert.deepEqual(rule.condition.excludedTopDomains, profile.sites);
  assert.deepEqual(rule.action.requestHeaders, [{header:'accept-language', operation:'set', value:'de-DE,de;q=0.9'}]);
});

// Deliberately no Chrome API, DNR records or userScripts in this adapter.
function fixture() {
  const events = [];
  const saved = {settings:DEFAULT_SETTINGS};
  let live = DEFAULT_SETTINGS;
  const adapter = {
    storage: {
      read: async keys => {
        assert.deepEqual(keys, ['settings','pending','deferred','applyError','schemaVersion']);
        events.push('read');
        return structuredClone(saved);
      },
      write: async values => {
        events.push('write');
        Object.assign(saved, values);
      }
    },
    page: {
      errorCode:'page', suspendError:'suspend',
      read: async () => live,
      suspend: async () => { events.push('suspend'); },
      remove: async () => { events.push('remove'); live = off; }
    },
    network: {remove: async () => { events.push('network'); }},
    begin: snapshot => ({
      async apply(profile) { events.push('apply'); live = profile; },
      async rollback() { events.push('rollback'); live = snapshot; }
    }),
    async inspect(profile) {
      events.push('inspect');
      const state = live.enabled ? 'on' : 'off';
      return {applied:{script:state,network:state},
        errors:live.enabled === profile.enabled ? [] : [{code:'mismatch'}]};
    },
    async badge(ok) { events.push(ok ? 'ok' : 'error'); }
  };
  return {adapter, events, saved, dispatch:createState(adapter)};
}

test('apply is verified before commit and a queued status cannot overtake it', async () => {
  const {adapter, events, saved} = fixture();
  const inspect = adapter.inspect;
  const entered = Promise.withResolvers(), release = Promise.withResolvers();
  const run = createState({...adapter, async inspect(profile) {
    entered.resolve();
    await release.promise;
    return inspect(profile);
  }});
  const first = run(save(next));
  await entered.promise;
  const second = run(status);
  await Promise.resolve();
  assert.deepEqual(events, ['read','apply']);
  assert.deepEqual(saved, {settings:DEFAULT_SETTINGS});
  release.resolve();
  assert.equal((await first).ok, true);
  assert.deepEqual((await second).settings, next);
  assert.deepEqual(events, ['read','apply','inspect','write','ok','read','inspect','ok']);
  assert.deepEqual(saved, {schemaVersion:2,settings:next, deferred:false, pending:null, applyError:null});
});

test('failed verification rolls back before reporting and never commits', async () => {
  const {adapter, events, saved} = fixture();
  const run = createState({...adapter, async inspect(profile) {
    const result = await adapter.inspect(profile);
    if (profile.languages[0] === 'de-DE') result.errors.push({code:'mismatch'});
    return result;
  }});
  const reply = await run(save(next));
  assert.equal(reply.error.code, 'rolledBack');
  assert.deepEqual(events, ['read','apply','inspect','rollback','inspect','error']);
  assert.deepEqual(saved, {settings:DEFAULT_SETTINGS});
});

test('OFF starts independent cleanup without storage reads and retries unsaved intent', async () => {
  const {adapter, events, dispatch, saved} = fixture();
  const write = adapter.storage.write;
  const pending = Promise.withResolvers();
  adapter.storage.write = () => pending.promise;
  adapter.page.suspend = async () => { events.push('suspend'); throw Error('busy'); };
  const request = dispatch(save(off));
  await Promise.resolve();
  assert.deepEqual(events, ['suspend','network','remove']);
  pending.reject(Error('full'));
  const reply = await request;
  assert.equal(reply.error.code, 'partialDisable');
  assert.deepEqual(reply.error.causes.map(e=>e.code).sort(), ['storage','suspend']);
  adapter.storage.write = write;
  adapter.page.suspend = async () => {};
  assert.equal((await dispatch(status)).ok, true);
  assert.deepEqual(saved.settings, off);
  assert.ok(!events.includes('rollback'));
});

test('Chromium inspect and removal isolate unavailable page API from other resources', async () => {
  let rules = [...makeRules(next), {id:99}];
  const platform = chromiumAdapter({
    scripting: {getRegisteredContentScripts: async () => []},
    declarativeNetRequest: {
      getDynamicRules: async () => rules,
      async updateDynamicRules({removeRuleIds, addRules}) {
        rules = rules.filter(rule => !removeRuleIds.includes(rule.id)).concat(addRules);
      }
    }
  });
  assert.deepEqual((await platform.inspect(off)).applied, {script:'unknown', network:'on'});
  await platform.network.remove();
  await platform.network.remove();
  assert.deepEqual(rules, [{id:99}]);
  const observed = await platform.inspect(off);
  assert.deepEqual(observed.applied, {script:'unknown', network:'off'});
  assert.deepEqual(observed.errors.map(e=>e.code), ['userScripts']);
});
