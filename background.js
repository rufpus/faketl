import {DEFAULT_SETTINGS, SCRIPT_ID, RULE_ID, GATE_ID, normalizeSettings, makeRules, makeScript, makeGate} from './settings.js';

let queue = Promise.resolve();
const serial = task => {
  const result = queue.then(task);
  queue = result.catch(() => {});
  return result;
};
const failure = (code, e) => e?.code && typeof e.code === 'string'
  ? {code: e.code, detail: e.detail} : {code, detail: e?.message || String(e)};

let sourcePromise;
function packagedSource() {
  if (!sourcePromise) sourcePromise = fetch(chrome.runtime.getURL('main.js')).then(response => {
    if (!response.ok) throw new Error(String(response.status));
    return response.text();
  }).catch(error => { sourcePromise = undefined; throw failure('readSource', error); });
  return sourcePromise;
}

const scriptFilter = {ids: [SCRIPT_ID]};
const gateFilter = {ids: [GATE_ID]};
const getScripts = () => chrome.userScripts.getScripts(scriptFilter);
const getGate = () => chrome.scripting.getRegisteredContentScripts(gateFilter);
const closeGate = () => chrome.scripting.unregisterContentScripts(gateFilter);
const openGate = () => chrome.scripting.registerContentScripts([makeGate()]);
const getRules = async () => (await chrome.declarativeNetRequest.getDynamicRules()).filter(x => x.id === RULE_ID);
const writeRules = addRules => chrome.declarativeNetRequest.updateDynamicRules({removeRuleIds: [RULE_ID], addRules});
async function writeScripts(scripts, current) {
  if (!scripts.length) return chrome.userScripts.unregister(scriptFilter);
  if (current.length) return chrome.userScripts.update(scripts);
  return chrome.userScripts.register(scripts);
}

const sameList = (a = [], b = []) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
function matchesScope(script, expected) {
  return script.world === 'MAIN' && script.runAt === 'document_start' && script.allFrames === true &&
    sameList(script.matches, expected.matches) && !script.excludeMatches?.length &&
    !script.includeGlobs?.length && !script.excludeGlobs?.length;
}
function matchesScript(script, expected) {
  return matchesScope(script, expected) && JSON.stringify(script.js) === JSON.stringify(expected.js);
}
function matchesGate(gate, expected) {
  return matchesScript(gate, expected) && gate.persistAcrossSessions !== false &&
    !gate.css?.length && !gate.matchOriginAsFallback;
}
function matchesRule(rule, expected) {
  const headers = rule.action.requestHeaders;
  return rule.action.type === 'modifyHeaders' && !rule.action.responseHeaders?.length &&
    (rule.priority ?? 1) === expected.priority && headers?.length === 1 &&
    headers[0].header.toLowerCase() === 'accept-language' && headers[0].operation === 'set' &&
    headers[0].value === expected.action.requestHeaders[0].value &&
    rule.condition.regexFilter === expected.condition.regexFilter &&
    Object.keys(rule.condition).every(key => Object.hasOwn(expected.condition, key)) &&
    ['resourceTypes', 'topDomains', 'excludedTopDomains'].every(key => sameList(rule.condition[key], expected.condition[key]));
}

// A successful write alone is insufficient. Read both registrations even if one
// API is unavailable. "off" and "unknown" must never be treated as equivalent.
async function inspect(settings) {
  const applied = {script: 'unknown', network: 'unknown'};
  const errors = [];
  async function check(key, read, expected, matches, code) {
    try {
      const records = await read();
      const target = await expected();
      if (!records.length) applied[key] = 'off';
      else if (!target || (records.length === 1 && matches(records[0], target))) applied[key] = 'on';
      else applied[key] = 'mismatch';
      if (applied[key] !== (target ? 'on' : 'off')) errors.push({code: key === 'gate' ? 'gate' : 'mismatch'});
    } catch (e) { errors.push(failure(code, e)); }
  }
  await Promise.all([
    check('script', getScripts, async () => settings.enabled && makeScript(settings, await packagedSource()), matchesScript, 'userScripts'),
    check('gate', getGate, () => settings.enabled && makeGate(), matchesGate, 'gate'),
    check('network', getRules, () => makeRules(settings)[0], matchesRule, 'network')
  ]);
  const {script, network, gate} = applied;
  return {applied: {script, network}, gate, errors};
}

function result(settings, observed, code, errors = []) {
  const causes = [...errors, ...observed.errors].filter((e, i, all) =>
    all.findIndex(x => x.code === e.code && x.detail === e.detail) === i);
  const response = {settings, applied: observed.applied, ok: causes.length === 0};
  if (!response.ok) response.error = {code, causes};
  return response;
}

// One storage write supersedes any pending transaction left by version 1.2.1.
const persist = (settings, deferred = false) => chrome.storage.local.set({
  settings, deferred, pending: null, applyError: null
});
let unsavedOff;
async function attempt(errors, code, task) {
  try { await task(); } catch (e) { errors.push(failure(code, e)); }
}
async function removeIfPresent(read, remove) {
  // A failed listing need not block removal. Missing IDs can reject on
  // unregister, so avoid redundant writes when we know there is no entry.
  let records;
  try { records = await read(); } catch { /* verify again after removal */ }
  if (!records || records.length) await remove();
}
function suspend(errors) {
  return Promise.all([
    attempt(errors, 'gate', () => removeIfPresent(getGate, closeGate)),
    attempt(errors, 'network', () => removeIfPresent(getRules, () => writeRules([])))
  ]);
}
async function disable(settings, save, errors = []) {
  // Never restore a live rule on failure. If persistence fails keep retrying
  // in this worker, without claiming the preference will survive a restart.
  unsavedOff = settings;
  await Promise.all([
    attempt(errors, 'storage', async () => {
      if (save) await persist(settings);
      unsavedOff = undefined;
    }),
    suspend(errors),
    attempt(errors, 'userScripts', () => removeIfPresent(getScripts, () => writeScripts([])))
  ]);
  return result(settings, await inspect(settings), 'partialDisable', errors);
}

async function enable(settings, previous, save, deferred) {
  const errors = [];
  let scripts, rules, gate, scriptChanged = false, ruleChanged = false, gateClosed = false, gateOpened = false;
  try { scripts = await getScripts(); }
  catch (e) {
    errors.push(failure('userScripts', e));
    // A profile change while access is missing must not reactivate stale
    // code. Never queue an unsuccessful OFF -> ON transition for later.
    if (save && previous.enabled) {
      try {
        await persist(settings, true);
        previous = settings;
        deferred = true;
      } catch (err) { errors.push(failure('storage', err)); }
    }
    if (deferred || !previous.enabled) await suspend(errors);
    return result(previous, await inspect(previous), previous.enabled ? 'partialApply' : 'partialDisable', errors);
  }
  let stage = 'userScripts';
  try {
    const target = makeScript(settings, await packagedSource());
    const changeScript = !scripts.length || !matchesScript(scripts[0], target);
    stage = 'gate';
    gate = await getGate();
    stage = 'network';
    rules = await getRules();
    const desiredRules = makeRules(settings);
    const changeRules = rules.length !== desiredRules.length ||
      (rules.length && !matchesRule(rules[0], desiredRules[0]));
    if (gate.length && (changeScript || !matchesGate(gate[0], makeGate()))) {
      stage = 'gate';
      await closeGate();
      gateClosed = true;
    }
    if (changeScript) {
      stage = 'userScripts';
      // update() preserves omitted filters. Replace incompatible legacy
      // scopes completely rather than retaining old excludes and globs.
      if (scripts.length && !matchesScope(scripts[0], target)) {
        await writeScripts([]);
        scriptChanged = true;
        await writeScripts([target], []);
      } else {
        await writeScripts([target], scripts);
        scriptChanged = true;
      }
    }
    if (changeRules) {
      stage = 'network';
      await writeRules(desiredRules);
      ruleChanged = true;
    }
    if (!gate.length || gateClosed) {
      stage = 'userScripts';
      const actual = await getScripts();
      if (actual.length !== 1 || !matchesScript(actual[0], target)) throw {code: 'mismatch'};
      stage = 'gate';
      await openGate();
      gateOpened = true;
    }
    const observed = await inspect(settings);
    if (!observed.errors.length) {
      // Commit last. If interrupted earlier, startup repairs against the
      // previous saved settings rather than replaying a failed enable.
      stage = 'storage';
      if (save || deferred) await persist(settings);
      unsavedOff = undefined;
      return result(settings, observed);
    }
    errors.push(...observed.errors);
  } catch (e) { errors.push(failure(stage, e)); }

  // Restore only resources actually changed. One failed rollback must not
  // prevent the other, even if userScripts access was revoked mid-save.
  if (gateOpened) await attempt(errors, 'gate', closeGate);
  if (ruleChanged) {
    try { await writeRules(rules); } catch (e) { errors.push(failure('network', e)); }
  }
  if (scriptChanged) {
    await attempt(errors, 'userScripts', async () => {
      const current = await getScripts();
      if (current.length || scripts.length) await writeScripts(scripts, current);
    });
  }
  if (gateClosed && previous.enabled && !deferred) {
    // Reopening on rollback is safe only if the *saved* script is back.
    await attempt(errors, 'gate', async () => {
      const current = await getScripts();
      if (current.length === 1 && matchesScript(current[0], makeScript(previous, await packagedSource()))) {
        await openGate();
      }
    });
  }
  const observed = await inspect(previous);
  const code = !save ? 'partialApply' : observed.errors.length ? 'rollbackFailed' : 'rolledBack';
  return result(previous, observed, code, errors);
}

async function reconcile(next) {
  if (next && !next.enabled) return disable(next, true);
  const saved = await chrome.storage.local.get(['settings', 'pending', 'deferred', 'applyError']);
  // A stale legacy pending enable must never override an explicit OFF.
  // Prefer a committed profile to an unfinished edit, except pending OFF.
  const raw = unsavedOff || (saved.pending?.enabled === false ? saved.pending : saved.settings || saved.pending || DEFAULT_SETTINGS);
  let desired;
  try { desired = normalizeSettings({...DEFAULT_SETTINGS, ...raw}); }
  catch (e) {
    // Corrupt preferences are not authority to keep injecting stale data.
    return disable({...DEFAULT_SETTINGS, enabled: false}, true, [failure('storage', e)]);
  }
  const mustSave = !!unsavedOff || !!saved.pending || !!saved.applyError || !saved.settings ||
    Object.keys(desired).some(k => JSON.stringify(saved.settings[k]) !== JSON.stringify(desired[k]));
  const deferred = saved.deferred === true && desired.enabled;
  if (next) return enable(next, desired, true, deferred);
  if (!desired.enabled && mustSave) return disable(desired, true);
  if (mustSave) await persist(desired, deferred);
  const observed = await inspect(desired);
  if (!observed.errors.length) {
    if (saved.deferred) await persist(desired);
    return result(desired, observed);
  }
  return desired.enabled ? enable(desired, desired, false, deferred) : disable(desired, false);
}

async function run(message) {
  let response;
  try {
    if (message?.type === 'save') response = await reconcile(normalizeSettings(message.settings));
    else if (message?.type === 'status') response = await reconcile();
    else return {ok: false, error: {code: 'unknownOperation'}};
  } catch (e) { response = {ok: false, error: failure('storage', e)}; }
  try {
    await chrome.action.setBadgeText({text: response.ok ? '' : '!'});
    if (!response.ok) await chrome.action.setBadgeBackgroundColor({color: '#b42318'});
  } catch { /* A badge failure cannot invalidate verified settings. */ }
  return response;
}

// Register event handlers synchronously before doing any asynchronous work.
const initialize = () => serial(() => run({type: 'status'}));
chrome.runtime.onInstalled.addListener(initialize);
chrome.runtime.onStartup.addListener(initialize);
// Toggle events vary by Chrome version. Startup and status remain the
// authoritative recovery paths, with no timers or self-triggered retries.
chrome.permissions?.onAdded?.addListener(change => {
  if (change.permissions?.includes('userScripts')) return initialize();
});
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL('popup.html')) return false;
  serial(() => run(message)).then(respond);
  return true;
});
initialize();
