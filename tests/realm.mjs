import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {DEFAULT_SETTINGS, makeScript} from '../settings.js';

const source = readFileSync(new URL('../main.js', import.meta.url), 'utf8');

// Keep the reference realm separate: FakeTL modifies Date.prototype in place.
export function realm(profile, location = {}, script = source, count = false) {
  const context = vm.createContext({
    location: {protocol: 'https:', hostname: 'example.com', ancestorOrigins: [], ...location}, URL
  });
  vm.runInContext(`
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
    vm.runInContext(readFileSync(new URL('../permit.js', import.meta.url), 'utf8'), context);
    vm.runInContext(makeScript({...DEFAULT_SETTINGS, ...profile}, script).js[0].code, context);
  }
  return code => vm.runInContext(code, context);
}
