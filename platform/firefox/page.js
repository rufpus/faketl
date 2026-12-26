import {profileSource} from '../../core/profile-source.js';
import {failure} from '../../core/errors.js';

// Firefox owns the registration for the lifetime of the persistent background.
// There is no enumeration API. Never discard an unconfirmed removal.
export function createPage(api, matches) {
  let source, current;
  const state = () => current?.uncertain ? 'unknown' : current ? 'registered' : 'off';
  const matchesProfile = profile => current && !current.uncertain && current.key === JSON.stringify(profile);

  async function remove() {
    if (!current) return;
    current.uncertain = true;
    await current.handle.unregister();
    current = undefined;
  }

  async function apply(profile) {
    if (matchesProfile(profile)) return;
    let code;
    try {
      if (!source) {
        const response = await fetch(api.runtime.getURL('main.js'));
        if (!response.ok) throw Error(String(response.status));
        source = await response.text();
      }
      code = profileSource(profile, source, {subminute:true});
    } catch (e) {
      source = undefined;
      throw failure('readSource', e);
    }
    // Prepare first, then replace without overlapping registrations.
    await remove();
    const handle = await api.contentScripts.register({
      matches, world:'MAIN', runAt:'document_start', allFrames:true,
      matchAboutBlank:true, js:[{code}]
    });
    current = {handle, key:JSON.stringify(profile)};
  }
  return {state, matchesProfile, remove, apply};
}
