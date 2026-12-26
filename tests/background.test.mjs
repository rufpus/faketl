import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DEFAULT_SETTINGS} from '../settings.js';
import {makeScript, makeGate, SCRIPT_ID, GATE_ID} from '../platform/chromium/page.js';
import {makeRules, RULE_ID} from '../platform/chromium/network.js';

const source = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
const current = {...DEFAULT_SETTINGS};
const off = {...current, enabled: false};
const next = {...current, languages: ['de-DE'], timeZone: 'Europe/Berlin'};
let worker = 0;

// Real module, simulated Chrome APIs. Registrations and storage outlive a worker.
async function fixture(t, initial = current) {
  const state = {
    data: {schemaVersion:2, settings: structuredClone(initial)},
    scripts: initial.enabled ? [makeScript(initial, source)] : [],
    gates: initial.enabled ? [makeGate()] : [],
    rules: makeRules(initial), writes: 0, badge: '', faults: {}, changes: []
  };
  function check(name) {
    if (state.faults[name]) throw new Error(name);
  }
  const listeners = {};
  const event = key => ({addListener(fn) { listeners[key] = fn; }});
  const runtime = {
    id: 'test', getURL: file => 'chrome-extension://test/' + file,
    onMessage: event('message'), onStartup: event('startup'), onInstalled: event('installed')
  };
  const chrome = {
    runtime,
    permissions: {onAdded: event('granted')},
    action: {
      async setBadgeText({text}) { check('badge'); state.badge = text; },
      async setBadgeBackgroundColor() {}
    },
    storage: {local: {
      async get() { check('readStorage'); return structuredClone(state.data); },
      async set(values) { check('save'); state.changes.push('save'); Object.assign(state.data, structuredClone(values)); }
    }},
    scripting: {
      async getRegisteredContentScripts({ids}) {
        assert.deepEqual(ids, [GATE_ID]);
        check('readGate');
        return structuredClone(state.gates);
      },
      async registerContentScripts(scripts) {
        assert.equal(state.gates.length, 0);
        check('openGate');
        state.changes.push('openGate');
        state.gates = structuredClone(scripts);
      },
      async unregisterContentScripts({ids}) {
        assert.deepEqual(ids, [GATE_ID]);
        assert.equal(state.gates.length, 1);
        check('closeGate');
        state.changes.push('closeGate');
        state.gates = [];
      }
    },
    userScripts: {
      async getScripts({ids}) {
        check('permission'); check('readScript');
        assert.deepEqual(ids, [SCRIPT_ID]);
        return structuredClone(state.scripts);
      },
      async unregister({ids}) {
        check('permission'); check('unregister');
        assert.deepEqual(ids, [SCRIPT_ID]);
        assert.equal(state.scripts.length, 1);
        state.changes.push('unregister');
        state.scripts = [];
      },
      async register(scripts) {
        check('permission'); assert.equal(state.scripts.length, 0);
        state.changes.push('register');
        state.scripts = structuredClone(scripts);
      },
      async update(scripts) {
        check('permission'); check('update');
        assert.equal(state.scripts.length, 1);
        state.changes.push('update');
        state.scripts = structuredClone(scripts);
      }
    },
    declarativeNetRequest: {
      async getDynamicRules() { check('readRules'); return structuredClone(state.rules); },
      async updateDynamicRules({removeRuleIds, addRules}) {
        state.writes++;
        state.changes.push('dnr');
        assert.deepEqual(removeRuleIds, [RULE_ID]);
        check('writeRules');
        if (!state.faults.ignoreWrite) state.rules = [
          ...state.rules.filter(rule => rule.id !== RULE_ID), ...structuredClone(addRules)
        ];
      }
    }
  };
  t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(url, runtime.getURL('main.js'));
    return {ok: true, text: async () => source};
  });
  globalThis.chrome = chrome;
  t.after(() => { delete globalThis.chrome; });
  state.restart = async () => {
    await import('../background.js?worker=' + ++worker);
    // onStartup is queued after the initial reconciliation.
    return listeners.startup();
  };
  const sender = {id: runtime.id, url: runtime.getURL('popup.html')};
  state.send = (message, who = sender) => new Promise(resolve => {
    if (!listeners.message(message, who, resolve)) resolve(false);
  });
  state.save = settings => state.send({type: 'save', settings});
  state.status = () => state.send({type: 'status'});
  state.granted = () => listeners.granted({permissions:['userScripts']});
  await state.restart();
  return state;
}

test('revoked userScripts cannot leave an existing DNR rule on or undo the saved off intent', async t => {
  const s = await fixture(t);
  s.rules.push({id: 42});
  s.faults.permission = true;
  const reply = await s.save(off);
  assert.equal(reply.ok, false);
  assert.equal(reply.error.code, 'partialDisable');
  assert.equal(reply.error.causes[0].code, 'userScripts');
  assert.deepEqual(reply.applied, {script: 'unknown', network: 'off'});
  assert.equal(s.writes, 1);
  assert.deepEqual(s.rules, [{id: 42}]);
  assert.deepEqual(s.gates, []);
  assert.deepEqual(s.data.settings, off);
  assert.equal(s.badge, '!');
  assert.equal((await s.save(off)).ok, false);
  assert.equal((await s.restart()).ok, false);
  assert.equal(s.writes, 1);
  assert.deepEqual(s.rules, [{id: 42}]);
  s.faults.permission = false;
  assert.equal((await s.status()).ok, true);
  assert.equal(s.scripts.length, 0);
  assert.equal(s.badge, '');
  assert.equal((await s.save(off)).ok, true);
});

test('DNR failure does not block script removal, worker retries after recovery', async t => {
  const s = await fixture(t);
  s.faults.writeRules = true;
  const reply = await s.save(off);
  assert.equal(reply.ok, false);
  assert.deepEqual(reply.applied, {script: 'off', network: 'on'});
  assert.equal(reply.error.causes[0].code, 'network');
  assert.deepEqual(s.data.settings, off);
  s.faults.writeRules = false;
  assert.equal((await s.restart()).ok, true);
  assert.deepEqual(s.rules, []);
  assert.deepEqual(s.scripts, []);
});

test('failed lookups do not block either removal, unknown is never success', async t => {
  const s = await fixture(t);
  s.faults.readRules = s.faults.readScript = true;
  const reply = await s.save(off);
  assert.equal(reply.ok, false);
  assert.deepEqual(reply.applied, {script: 'unknown', network: 'unknown'});
  assert.deepEqual(s.rules, []);
  assert.deepEqual(s.scripts, []);
});

test('failed unregister and a silently ignored DNR update both remain visible', async t => {
  const s = await fixture(t);
  s.faults.unregister = s.faults.ignoreWrite = true;
  const reply = await s.save(off);
  assert.equal(reply.ok, false);
  assert.deepEqual(reply.applied, {script: 'on', network: 'on'});
  s.faults = {};
  assert.equal((await s.save(off)).ok, true);
});

test('storage errors cannot prevent cleanup, intent is retried by the live worker', async t => {
  const s = await fixture(t);
  s.faults.readStorage = s.faults.save = true;
  const reply = await s.save(off);
  assert.equal(reply.ok, false);
  assert.equal(reply.error.causes[0].code, 'storage');
  assert.deepEqual(reply.applied, {script: 'off', network: 'off'});
  s.faults = {};
  assert.equal((await s.status()).ok, true);
  assert.deepEqual(s.data.settings, off);
});

for (const fault of ['writeRules', 'save', 'ignoreWrite', 'update']) {
  test('failed active profile change rolls back both subsystems: ' + fault, async t => {
    const s = await fixture(t);
    s.faults[fault] = true;
    const reply = await s.save(next);
    assert.equal(reply.ok, false);
    assert.equal(reply.error.code, 'rolledBack');
    assert.deepEqual(s.data.settings, current);
    assert.deepEqual(s.scripts, [makeScript(current, source)]);
    assert.deepEqual(s.rules, makeRules(current));
    s.faults = {};
    assert.equal((await s.restart()).ok, true);
    assert.deepEqual(s.data.settings, current);
  });
}

test('incomplete rollback is reported and a restart reconciles the last committed profile', async t => {
  const s = await fixture(t, off);
  s.faults.writeRules = s.faults.unregister = true;
  const reply = await s.save(next);
  assert.equal(reply.ok, false);
  assert.equal(reply.error.code, 'rollbackFailed');
  assert.deepEqual(reply.applied, {script: 'on', network: 'off'});
  s.faults = {};
  assert.equal((await s.restart()).ok, true);
  assert.deepEqual(s.scripts, []);
  assert.deepEqual(s.data.settings, off);
});

test('restart repairs interrupted changes, respects legacy pending disable', async t => {
  const s = await fixture(t);
  s.scripts = [makeScript(next, source)];
  s.rules = makeRules(next);
  await s.restart();
  assert.deepEqual(s.scripts, [makeScript(current, source)]);
  assert.deepEqual(s.rules, makeRules(current));
  s.data.pending = off;
  await s.restart();
  assert.deepEqual(s.data.settings, off);
  assert.equal(s.data.pending, null);
  assert.deepEqual(s.rules, []);
  assert.deepEqual(s.scripts, []);
});

test('committed off dominates a legacy pending enable and all stale registrations', async t => {
  const s = await fixture(t);
  s.data = {settings: {enabled:false}, pending:next, applyError:'obsolete', uiLanguage:'en'};
  assert.equal((await s.restart()).ok, true);
  assert.deepEqual(s.data, {schemaVersion:2,settings:off, pending:null, applyError:null, deferred:false, uiLanguage:'en'});
  assert.deepEqual([s.gates,s.scripts,s.rules],[[],[],[]]);
  s.changes.length = 0;
  await s.granted();
  await s.restart();
  await s.status();
  assert.deepEqual(s.changes, []);
});

test('legacy on profile repairs stale scope, DNR and gate once and only once', async t => {
  const s = await fixture(t);
  s.data = {settings:{enabled:true,timeZone:'Europe/Berlin',languages:['de-de']}, pending:current};
  s.gates[0].persistAcrossSessions = false;
  s.scripts[0].excludeMatches = ['https://example.org/*'];
  s.rules = makeRules(next);
  s.rules[0].condition.requestDomains = ['localhost'];
  assert.equal((await s.restart()).ok, true);
  assert.deepEqual(s.data.settings, next);
  assert.deepEqual(s.gates,[makeGate()]);
  assert.deepEqual(s.scripts,[makeScript(next,source)]);
  assert.deepEqual(s.rules,makeRules(next));
  assert.deepEqual(s.changes,['closeGate','unregister','register','dnr','openGate','save']);
  s.changes.length = 0;
  await s.granted();
  await s.restart();
  assert.deepEqual(s.changes,[]);
});

test('deferred edit while revoked closes the gate and restores only the latest profile', async t => {
  const s = await fixture(t);
  s.faults.permission = true;
  const reply = await s.save(next);
  assert.equal(reply.ok,false);
  assert.equal(reply.error.code,'partialApply');
  assert.deepEqual(reply.settings,next);
  assert.equal(s.data.deferred,true);
  assert.deepEqual([s.gates,s.rules],[[],[]]);
  s.changes.length = 0;
  await s.restart();
  await s.status();
  assert.deepEqual(s.changes,[]);
  s.faults.permission = false;
  assert.equal((await s.granted()).ok,true);
  assert.deepEqual(s.changes,['update','dnr','openGate','save']);
  assert.equal(s.data.deferred,false);
  assert.deepEqual(s.scripts,[makeScript(next,source)]);
  assert.deepEqual(s.rules,makeRules(next));
  assert.deepEqual(s.gates,[makeGate()]);
  s.changes.length = 0;
  await s.restart();
  assert.deepEqual(s.changes,[]);
});

test('failed re-enable and restored permission never override a requested disable', async t => {
  const s = await fixture(t);
  s.faults.permission = true;
  await s.save(next);
  await s.save(off);
  assert.equal((await s.save(next)).ok,false);
  assert.deepEqual(s.data.settings,off);
  assert.equal(s.data.deferred,false);
  s.faults.permission = false;
  await s.granted();
  await s.restart();
  assert.deepEqual([s.gates,s.scripts,s.rules],[[],[],[]]);
});

test('gate cleanup failures are visible and do not prevent DNR or script removal', async t => {
  const s = await fixture(t);
  s.faults.closeGate = true;
  const report = await s.save(off);
  assert.equal(report.error.code,'partialDisable');
  assert.ok(report.error.causes.some(e=>e.code==='gate'));
  assert.deepEqual([s.scripts,s.rules],[[],[]]);
  assert.equal(s.badge,'!');
  s.faults.closeGate = false;
  assert.equal((await s.restart()).ok,true);
  assert.deepEqual(s.gates,[]);
});

test('gate open failure rolls back activation without leaving scripts or DNR', async t => {
  const s = await fixture(t,off);
  s.faults.openGate = true;
  const report = await s.save(next);
  assert.equal(report.error.code,'rolledBack');
  assert.ok(report.error.causes.some(e=>e.code==='gate'));
  assert.deepEqual([s.gates,s.scripts,s.rules],[[],[],[]]);
  assert.deepEqual(s.data.settings,off);
});

test('serialized saves, validation, sender checks and badge failure', async t => {
  const s = await fixture(t);
  assert.equal(await s.send({type: 'save', settings: off}, {id: 'test', url: 'https://example.org/'}), false);
  assert.equal((await s.save({...next, timeZone: '+05'})).error.code, 'invalidZone');
  assert.equal(s.writes, 0);
  s.faults.badge = true;
  const replies = await Promise.all([s.save(off), s.save(next)]);
  assert.ok(replies.every(reply => reply.ok));
  assert.deepEqual(s.data.settings, next);
  assert.deepEqual(s.rules, makeRules(next));
  assert.deepEqual(s.scripts, [makeScript(next, source)]);
});
