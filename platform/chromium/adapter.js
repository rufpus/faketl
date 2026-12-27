import {attempt, failure} from '../../core/errors.js';
import {createPage, makeScript, makeGate, matchesGate, matchesScope, matchesScript} from './page.js';
import {createNetwork, makeRules, matchesRule} from './network.js';
import {removeIfPresent} from './records.js';

export function chromiumAdapter(chrome) {
  const {packagedSource, getScripts, writeScripts, getGate, closeGate, openGate} = createPage(chrome);
  const {getRules, writeRules} = createNetwork(chrome);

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

  // One rollback journal per attempt. Record only writes that succeeded.
  function begin(scripts) {
    let rules, gate, scriptChanged = false, ruleChanged = false, gateClosed = false, gateOpened = false;

    async function apply(settings) {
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
      } catch (e) { throw failure(stage, e); }
    }

    async function rollback(previous, deferred, errors) {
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
    }
    return {apply, rollback};
  }

  return {
    storage: {
      read: keys => chrome.storage.local.get(keys),
      write: values => chrome.storage.local.set(values)
    },
    page: {
      errorCode: 'userScripts',
      read: getScripts,
      remove: () => removeIfPresent(getScripts, () => writeScripts([])),
      suspend: () => removeIfPresent(getGate, closeGate),
      suspendError: 'gate'
    },
    network: {remove: () => removeIfPresent(getRules, () => writeRules([]))},
    inspect, begin,
    async badge(ok) {
      await chrome.action.setBadgeText({text: ok ? '' : '!'});
      if (!ok) await chrome.action.setBadgeBackgroundColor({color: '#b42318'});
    }
  };
}
