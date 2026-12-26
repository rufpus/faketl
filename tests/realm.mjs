import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {DEFAULT_SETTINGS} from '../settings.js';
import {profileSource} from '../core/profile-source.js';

const source = readFileSync(new URL('../main.js', import.meta.url), 'utf8');

// Keep the reference realm separate: FakeTL modifies Date.prototype in place.
export function realm(profile, location = {}, script = source, count = false, child = false) {
  const context = vm.createContext({
    location: {protocol: 'https:', hostname: 'example.com', ancestorOrigins: [], ...location}, URL
  });
  vm.runInContext(`
    globalThis.top = ${child ? '{}' : 'globalThis'};
    class Navigator {
      get language() { return 'original'; }
      get languages() { return ['original']; }
    }
    globalThis.navigator = new Navigator();
  `, context);
  if (count) vm.runInContext(`
    globalThis.calls = 0;
    const proto = Intl.DateTimeFormat.prototype;
    const parts = proto.formatToParts;
    const format = Object.getOwnPropertyDescriptor(proto, 'format').get;
    proto.formatToParts = function(...args) { ++calls; return parts.apply(this, args); };
    Object.defineProperty(proto, 'format', {get() {
      const bound = format.call(this);
      return (...args) => { ++calls; return bound(...args); };
    }});
  `, context);
  if (profile) {
    // Historical sources used by benchmark.mjs still require the gate.
    if (script.includes('faketl/permit/v1')) {
      vm.runInContext(readFileSync(new URL('../permit.js', import.meta.url), 'utf8'), context);
    }
    vm.runInContext(profileSource({...DEFAULT_SETTINGS, ...profile}, script), context);
  }
  return code => vm.runInContext(code, context);
}
