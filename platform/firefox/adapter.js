import {attempt, failure} from '../../core/errors.js';
import {createPage} from './page.js';
import {createNetwork} from './network.js';

const origins = ['http://*/*','https://*/*'];
const required = {permissions:['storage','webRequest','webRequestBlocking'], origins};

export function firefoxAdapter(api) {
  const page = createPage(api, origins);
  const network = createNetwork(api.webRequest?.onBeforeSendHeaders, origins);

  async function checkAccess() {
    try {
      if (api.contentScripts?.register && api.webRequest?.onBeforeSendHeaders &&
          await api.permissions.contains(required)) return;
    } catch (e) { throw failure('firefoxPermissions',e); }
    throw {code:'firefoxPermissions'};
  }

  async function inspect(settings) {
    const errors = [];
    const applied = {script:page.state(), network:'unknown'};
    if (settings.enabled) {
      try { await checkAccess(); }
      catch (e) { errors.push(failure('firefoxPermissions',e)); }
      if (applied.script === 'registered' && !page.matchesProfile(settings)) applied.script = 'mismatch';
    }
    try { applied.network = network.state(settings); }
    catch (e) { errors.push(failure('network',e)); }
    if (applied.script !== (settings.enabled ? 'registered' : 'off') ||
        applied.network !== (settings.enabled ? 'on' : 'off')) errors.push({code:'mismatch'});
    return {applied, errors};
  }

  function begin() {
    // A failed first activation has no live registration to restore.
    const wasRegistered = page.state() === 'registered';
    async function apply(settings) {
      try { await page.apply(settings); }
      catch (e) { throw failure('firefoxPage',e); }
      try { network.apply(settings); }
      catch (e) { throw failure('network',e); }
    }

    async function rollback(previous, deferred, errors) {
      let restore = wasRegistered && previous.enabled && !deferred;
      if (restore) {
        try { await checkAccess(); }
        catch (e) { restore = false; errors.push(failure('firefoxPermissions',e)); }
      }
      // Recover only the committed profile. Never revive a deferred edit.
      await attempt(errors, 'firefoxPage', () => restore ? page.apply(previous) : page.remove());
      await attempt(errors, 'network', () =>
        restore && page.matchesProfile(previous) ? network.apply(previous) : network.remove());
    }
    return {apply, rollback};
  }

  return {
    storage: {
      read: keys => api.storage.local.get(keys),
      write: values => api.storage.local.set(values)
    },
    page: {
      read: checkAccess, remove: page.remove, errorCode:'firefoxPage', suspendOnReadFailure:true
    },
    network: {remove:network.remove},
    inspect, begin,
    async badge(ok) {
      await api.browserAction.setBadgeText({text:ok ? '' : '!'});
      if (!ok) await api.browserAction.setBadgeBackgroundColor({color:'#b42318'});
    }
  };
}
