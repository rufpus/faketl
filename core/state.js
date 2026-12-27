import {DEFAULT_SETTINGS, normalizeSettings} from '../settings.js';
import {migrate, storageRecord, STORAGE_KEYS} from './migration.js';
import {attempt, failure} from './errors.js';

function result(settings, observed, code, errors = []) {
  const causes = [...errors, ...observed.errors].filter((e, i, all) =>
    all.findIndex(x => x.code === e.code && x.detail === e.detail) === i);
  const response = {settings, applied: observed.applied, ok: causes.length === 0};
  if (!response.ok) response.error = {code, causes};
  return response;
}

// Queue and unsaved OFF intent live for exactly one background instance.
export function createState({storage, page, network, inspect, begin, badge}) {
  let queue = Promise.resolve();
  const serial = task => {
    const result = queue.then(task);
    queue = result.catch(() => {});
    return result;
  };

  const persist = (settings, deferred) => storage.write(storageRecord(settings, deferred));
  let unsavedOff, recoveryNotice;

  function suspend(errors, removing = false) {
    // Chromium has an independent gate. A platform without one must remove
    // the registration itself, exactly once even during full deactivation.
    const tasks = [];
    if (page.suspend) tasks.push(attempt(errors, page.suspendError, page.suspend));
    tasks.push(attempt(errors, 'network', network.remove));
    if (removing || !page.suspend) tasks.push(attempt(errors, page.errorCode, page.remove));
    return Promise.all(tasks);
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
      suspend(errors, true)
    ]);
    return result(settings, await inspect(settings), 'partialDisable', errors);
  }

  async function enable(settings, previous, save, deferred, migrating = false) {
    const errors = [];
    let snapshot;
    try { snapshot = await page.read(); }
    catch (e) {
      errors.push(failure(page.errorCode, e));
      // A profile change while access is missing must not reactivate stale
      // code. Never queue an unsuccessful OFF -> ON transition for later.
      if (save && previous.enabled) {
        try {
          await persist(settings, true);
          previous = settings;
          deferred = true;
        } catch (err) { errors.push(failure('storage', err)); }
      }
      if (deferred || !previous.enabled || page.suspendOnReadFailure) await suspend(errors);
      return result(previous, await inspect(previous), previous.enabled ? 'partialApply' : 'partialDisable', errors);
    }

    const change = begin(snapshot);
    try {
      await change.apply(settings);
      const observed = await inspect(settings);
      if (!observed.errors.length) {
        // Commit last. If interrupted earlier, startup repairs against the
        // previous saved settings rather than replaying a failed enable.
        if (save || deferred || migrating) {
          try { await persist(settings); }
          catch (e) {
            if (migrating) errors.push({code:'migrationFailed'});
            throw e;
          }
        }
        unsavedOff = undefined;
        return result(settings, observed);
      }
      errors.push(...observed.errors);
    } catch (e) { errors.push(failure('storage', e)); }

    await change.rollback(previous, deferred, errors);
    const observed = await inspect(previous);
    const code = !save ? 'partialApply' : observed.errors.length ? 'rollbackFailed' : 'rolledBack';
    return result(previous, observed, code, errors);
  }

  async function reconcile(next) {
    if (next && !next.enabled) return disable(next, true);
    const saved = await storage.read(STORAGE_KEYS);
    const {desired, deferred, mustSave, error} = migrate(saved, unsavedOff);
    if (error) {
      // Automatic startup repair can precede the first popup request.
      recoveryNotice = 'damagedProfile';
      return disable(desired, true, [{code:recoveryNotice}]);
    }
    if (next) return enable(next, desired, true, deferred);
    if (!desired.enabled && mustSave) return disable(desired, true);
    const observed = await inspect(desired);
    if (!observed.errors.length) {
      if (mustSave || deferred) {
        try { await persist(desired); }
        catch (e) { return result(desired, observed, 'migrationFailed', [failure('storage', e)]); }
      }
      return result(desired, observed);
    }
    return desired.enabled ? enable(desired, desired, false, deferred, mustSave) : disable(desired, false);
  }

  async function run(message) {
    let response;
    try {
      if (message?.type === 'save') response = await reconcile(normalizeSettings(message.settings));
      else if (message?.type === 'status') response = await reconcile();
      else return {ok: false, error: {code: 'unknownOperation'}};
    } catch (e) { response = {ok: false, error: failure('storage', e)}; }
    if (response.ok && message.type === 'save') recoveryNotice = undefined;
    if (recoveryNotice) response.notice = recoveryNotice;
    try {
      await badge(response.ok);
    } catch { /* A badge failure cannot invalidate verified settings. */ }
    return response;
  }

  return message => serial(() => run(message));
}
