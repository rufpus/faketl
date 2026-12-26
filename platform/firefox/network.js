import {siteApplies, acceptLanguage} from '../../settings.js';

export function topHost({type, url, frameId, documentUrl, frameAncestors}) {
  const ancestor = frameAncestors?.at(-1);
  const top = type === 'main_frame' ? url :
    frameId === 0 ? documentUrl : ancestor?.frameId === 0 ? ancestor.url : undefined;
  try {
    const parsed = new URL(top);
    return /^https?:$/.test(parsed.protocol) ? parsed.hostname : '';
  } catch { return ''; }
}

// Request details and the derived hostname never leave this synchronous call.
export function changeHeaders(profile, value, details) {
  if (details.tabId < 0) return;
  if (profile.sites.length) {
    const host = topHost(details);
    if (!host || !siteApplies(profile, host)) return;
  } else if (!profile.enabled || profile.siteMode === 'include') return;
  const requestHeaders = details.requestHeaders.filter(h => h.name.toLowerCase() !== 'accept-language');
  requestHeaders.push({name:'Accept-Language', value});
  return {requestHeaders};
}

export function createNetwork(event, urls) {
  let active;
  function listener(details) {
    if (active) return changeHeaders(active.profile, active.value, details);
  }
  function remove() {
    // Even a failed detach must leave the callback inert.
    active = undefined;
    if (event.hasListener(listener)) event.removeListener(listener);
    if (event.hasListener(listener)) throw Error('Listener still attached');
  }
  function apply(profile) {
    const next = {profile, key:JSON.stringify(profile), value:acceptLanguage(profile.languages)};
    if (!event.hasListener(listener)) {
      event.addListener(listener, {urls}, ['blocking','requestHeaders']);
    }
    if (!event.hasListener(listener)) throw Error('Listener missing');
    active = next;
  }
  function state(profile) {
    if (!event.hasListener(listener)) return 'off';
    if (!active) return 'unknown';
    return active.key === JSON.stringify(profile) ? 'on' : 'mismatch';
  }
  return {remove, apply, state};
}
