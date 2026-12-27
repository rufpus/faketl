import {DEFAULT_SETTINGS, normalizeSettings} from '../settings.js';

export const SCHEMA_VERSION = 2;
export const STORAGE_KEYS = ['settings','pending','deferred','applyError','schemaVersion'];

// storage.local.set merges keys. Never replay uiLanguage or other unrelated
// values from an earlier read, as a popup may have changed them meanwhile.
export function storageRecord(settings, deferred = false) {
  return {settings, deferred, pending:null, applyError:null, schemaVersion:SCHEMA_VERSION};
}

function validObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function migrate(saved, unsavedOff) {
  const {settings, pending, schemaVersion} = saved;
  if (schemaVersion !== undefined && ![1,SCHEMA_VERSION].includes(schemaVersion)) {
    throw Object.assign(new Error('Unsupported storage schema'), {code:'unsupportedSchema'});
  }
  // A pending disable may contain only the switch. Keep the committed fields.
  const raw = unsavedOff || (pending?.enabled === false ? {...settings,...pending} :
    settings !== undefined ? settings : pending ?? DEFAULT_SETTINGS);
  let desired, error;
  try {
    if (!validObject(raw) || !Object.keys(DEFAULT_SETTINGS).some(k=>Object.hasOwn(raw,k))) {
      throw new TypeError('Invalid stored profile');
    }
    desired = normalizeSettings({...DEFAULT_SETTINGS,...raw});
  } catch (e) {
    // Corrupt preferences cannot authorize injection. Salvage independent
    // valid fields so a broken zone does not erase the user's domain list.
    error = e;
    desired = {...DEFAULT_SETTINGS,enabled:false};
    for (const key of ['languages','timeZone','siteMode','sites']) {
      if (!validObject(raw) || !Object.hasOwn(raw,key)) continue;
      try { desired[key] = normalizeSettings({...DEFAULT_SETTINGS,[key]:raw[key]})[key]; }
      catch { /* retain the safe default */ }
    }
  }
  const deferred = saved.deferred === true && desired.enabled;
  const mustSave = !!unsavedOff || schemaVersion !== SCHEMA_VERSION || pending != null ||
    saved.applyError != null || (saved.deferred !== undefined && saved.deferred !== deferred) ||
    !settings || Object.keys(desired).some(k=>JSON.stringify(settings[k]) !== JSON.stringify(desired[k]));
  return {desired,deferred,mustSave,error};
}
