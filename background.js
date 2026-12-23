import {DEFAULT_SETTINGS, SCRIPT_ID, RULE_ID, normalizeSettings, makeRules, makeScript} from './settings.js';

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
const getScripts = () => chrome.userScripts.getScripts(scriptFilter);
const getRules = async () => (await chrome.declarativeNetRequest.getDynamicRules()).filter(x => x.id === RULE_ID);
const writeRules = addRules => chrome.declarativeNetRequest.updateDynamicRules({removeRuleIds: [RULE_ID], addRules});
async function writeScripts(scripts, current) {
  if (!scripts.length) return chrome.userScripts.unregister(scriptFilter);
  if (current.length) return chrome.userScripts.update(scripts);
  return chrome.userScripts.register(scripts);
}

const sameList = (a = [], b = []) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
function matchesScript(script, expected) {
  return script.world === 'MAIN' && script.runAt === 'document_start' && script.allFrames === true &&
    sameList(script.matches, expected.matches) && !script.excludeMatches?.length &&
    !script.includeGlobs?.length && !script.excludeGlobs?.length &&
    JSON.stringify(script.js) === JSON.stringify(expected.js);
}
function matchesRule(rule, expected) {
  const headers = rule.action.requestHeaders;
  return rule.action.type === 'modifyHeaders' && headers?.length === 1 &&
    headers[0].header.toLowerCase() === 'accept-language' && headers[0].operation === 'set' &&
    headers[0].value === expected.action.requestHeaders[0].value &&
    rule.condition.regexFilter === expected.condition.regexFilter &&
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
      if (applied[key] !== (target ? 'on' : 'off')) errors.push({code: 'mismatch'});
    } catch (e) { errors.push(failure(code, e)); }
  }
  await Promise.all([
    check('script', getScripts, async () => settings.enabled && makeScript(settings, await packagedSource()), matchesScript, 'userScripts'),
    check('network', getRules, () => makeRules(settings)[0], matchesRule, 'network')
  ]);
  return {applied, errors};
}

function result(settings, observed, code, errors = []) {
  const causes = [...errors, ...observed.errors].filter((e, i, all) =>
    all.findIndex(x => x.code === e.code && x.detail === e.detail) === i);
  const response = {settings, applied: observed.applied, ok: causes.length === 0};
  if (!response.ok) response.error = {code, causes};
  return response;
}

// One storage write supersedes any pending transaction left by version 1.2.1.
const persist = settings => chrome.storage.local.set({settings, pending: null, applyError: null});
let unsavedOff;
async function disable(settings, save) {
  const errors = [];
  // Never restore a live rule on failure. If persistence fails keep retrying
  // in this worker, without claiming the preference will survive a restart.
  unsavedOff = settings;
  async function attempt(code, task) {
    try { await task(); } catch (e) { errors.push(failure(code, e)); }
  }
  await Promise.all([
    attempt('storage', async () => {
      if (save) await persist(settings);
      unsavedOff = undefined;
    }),
    attempt('network', () => writeRules([])),
    attempt('userScripts', async () => {
      // Missing IDs can cause unregister() to reject on repeated deactivation.
      // Still try removal if only the lookup failed.
      let scripts;
      try { scripts = await getScripts(); } catch { /* verify again below */ }
      if (!scripts || scripts.length) await writeScripts([]);
    })
  ]);
  return result(settings, await inspect(settings), 'partialDisable', errors);
}

async function enable(settings, previous, save) {
  const errors = [];
  let scripts, rules, scriptChanged = false, ruleChanged = false;
  let stage = 'userScripts';
  try {
    scripts = await getScripts();
    const target = makeScript(settings, await packagedSource());
    stage = 'network';
    rules = await getRules();
    stage = 'userScripts';
    await writeScripts([target], scripts);
    scriptChanged = true;
    stage = 'network';
    await writeRules(makeRules(settings));
    ruleChanged = true;
    const observed = await inspect(settings);
    if (!observed.errors.length) {
      // Commit last. If interrupted earlier, startup repairs against the
      // previous saved settings rather than replaying a failed enable.
      stage = 'storage';
      if (save) await persist(settings);
      unsavedOff = undefined;
      return result(settings, observed);
    }
    errors.push(...observed.errors);
  } catch (e) { errors.push(failure(stage, e)); }

  // Restore only resources actually changed. One failed rollback must not
  // prevent the other, even if userScripts access was revoked mid-save.
  if (ruleChanged) {
    try { await writeRules(rules); } catch (e) { errors.push(failure('network', e)); }
  }
  if (scriptChanged) {
    try { await writeScripts(scripts, await getScripts()); } catch (e) { errors.push(failure('userScripts', e)); }
  }
  const observed = await inspect(previous);
  const code = !save ? 'partialApply' : observed.errors.length ? 'rollbackFailed' : 'rolledBack';
  return result(previous, observed, code, errors);
}

async function reconcile(next) {
  if (next && !next.enabled) return disable(next, true);
  const saved = await chrome.storage.local.get(['settings', 'pending']);
  const desired = normalizeSettings(unsavedOff || saved.pending || saved.settings || DEFAULT_SETTINGS);
  const mustSave = !!unsavedOff || !!saved.pending || !saved.settings;
  if (next) return enable(next, desired, true);
  if (!desired.enabled && mustSave) return disable(desired, true);
  if (mustSave) await persist(desired);
  const observed = await inspect(desired);
  if (!observed.errors.length) return result(desired, observed);
  return desired.enabled ? enable(desired, desired, false) : disable(desired, false);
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
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL('popup.html')) return false;
  serial(() => run(message)).then(respond);
  return true;
});
initialize();
