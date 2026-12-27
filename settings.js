export const DEFAULT_SETTINGS = Object.freeze({enabled: true, timeZone: 'UTC', languages: ['en-US', 'en'], siteMode: 'exclude', sites: []});
export const CONFIG_KEY = 'locale-timezone/config/v1';

function settingsError(Type, code, detail = '') {
  return Object.assign(new Type(detail || code), {code, detail});
}

export function normalizeSites(input) {
  if (!Array.isArray(input) || input.length > 100 || input.some(x => typeof x !== 'string' || !x.trim() || x.length > 2048)) {
    throw settingsError(RangeError, 'sitesLimit');
  }
  const domains = input.map(value => {
    const text = value.trim();
    let url;
    try { url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`); }
    catch { throw settingsError(RangeError, 'invalidSite', text); }
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    const validLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || !host || host.length > 253 || !host.split('.').every(x => validLabel.test(x))) {
      throw settingsError(RangeError, 'invalidSite', text);
    }
    return host;
  });
  return [...new Set(domains)].sort();
}

export function siteApplies(settings, hostname) {
  if (!settings.enabled) return false;
  const sites = settings.sites || [];
  const host = hostname.toLowerCase().replace(/\.$/, '');
  const listed = sites.some(domain => host === domain || host.endsWith('.' + domain));
  return (settings.siteMode || 'exclude') === 'include' ? listed : !listed;
}

export function normalizeSettings(input) {
  if (!input || typeof input.enabled !== 'boolean') throw settingsError(TypeError, 'invalidEnabled');
  if (typeof input.timeZone !== 'string' || input.timeZone.length > 100 || /^[+-]/.test(input.timeZone)) {
    throw settingsError(RangeError, 'invalidZone');
  }
  let timeZone;
  try { timeZone = new Intl.DateTimeFormat('en-US', {timeZone: input.timeZone}).resolvedOptions().timeZone; }
  catch { throw settingsError(RangeError, 'invalidZone', input.timeZone); }
  if (!Array.isArray(input.languages) || !input.languages.length || input.languages.length > 10 ||
      input.languages.some(x => typeof x !== 'string' || !x.trim() || x.length > 100)) {
    throw settingsError(RangeError, 'invalidLanguages');
  }
  let languages;
  try { languages = Intl.getCanonicalLocales(input.languages.map(x => x.trim())); }
  catch (error) { throw settingsError(RangeError, 'invalidLanguages', error.message); }
  const siteMode = input.siteMode ?? 'exclude';
  if (!['exclude', 'include'].includes(siteMode)) throw settingsError(RangeError, 'invalidSiteMode');
  const sites = normalizeSites(input.sites ?? []);
  return {enabled: input.enabled, timeZone, languages, siteMode, sites};
}

export function acceptLanguage(languages) {
  return languages.map((x, i) => i === 0 ? x : `${x};q=${(1 - i / 10).toFixed(1)}`).join(',');
}
