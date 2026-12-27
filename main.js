((injectedConfig, activate) => {
  'use strict';
  const key = Symbol.for('locale-timezone/config/v1');
  const installed = Symbol.for('locale-timezone/installed/v1');
  if (globalThis[installed]) return;
  let config = injectedConfig;
  // userScripts has no matchOriginAsFallback option. The static MAIN script
  // handles accessible related frames by synchronously reading the parent's
  // public, immutable configuration. Opaque origins cannot use this path.
  if (!config && /^(about:|blob:|data:)/.test(location.protocol)) {
    for (const source of [globalThis.parent, globalThis.opener]) {
      try { if (source && source !== globalThis && source[installed]) config = source[key]; } catch {}
      if (config) break;
    }
  }
  if (!config?.enabled) return;
  // A referrer policy may mask the last origin. A child URL is never
  // evidence of the top site. Only related documents inherit a known host.
  let siteHost = injectedConfig ? '' : config.siteHost || '';
  try {
    const origins = location.ancestorOrigins;
    if (origins?.length) {
      const topURL = new URL(origins[origins.length - 1]);
      siteHost = /^https?:$/.test(topURL.protocol) ? topURL.hostname : '';
    } else if (globalThis === globalThis.top && /^https?:$/.test(location.protocol)) {
      siteHost = location.hostname;
    }
  } catch { siteHost = ''; }
  siteHost = siteHost.toLowerCase().replace(/\.$/, '');
  const sites = config.sites || [];
  const siteMode = config.siteMode || 'exclude';
  const listed = sites.some(domain => siteHost === domain || siteHost.endsWith('.' + domain));
  if (sites.length && !siteHost) return; // Unknown top-level origin: preserve originals.
  if (siteMode === 'include' ? !listed : listed) return;
  // Public state is limited to the applied profile for related-frame inheritance.
  // The allow/exception list stays inside this synchronous function invocation.
  config = Object.freeze({enabled: true, timeZone: config.timeZone, languages: Object.freeze([...config.languages]), siteHost});

  if (activate) activate(install);
  else install();
  function install() {
  if (globalThis[installed]) return;
  const NativeDate = Date;
  const NativeDTF = Intl.DateTimeFormat;
  const nativeCanonical = Intl.getCanonicalLocales;
  const apply = Reflect.apply;
  const construct = Reflect.construct;
  const dp = NativeDate.prototype;
  const native = {};
  for (const name of Object.getOwnPropertyNames(dp)) if (typeof dp[name] === 'function') native[name] = dp[name];
  const parse = NativeDate.parse;
  const now = NativeDate.now;
  const call = (name, date, args = []) => apply(native[name], date, args);
  const time = date => call('getTime', date);
  const pad = (n, width = 2) => String(n).padStart(width, '0');
  const formatOffset = new NativeDTF('en-US-u-nu-latn', {
    timeZone: config.timeZone, hour: 'numeric', timeZoneName: 'longOffset'
  }).format;
  const zoneNameFormatter = new NativeDTF('en-US', {timeZone: config.timeZone, timeZoneName: 'long'});
  const formatParts = NativeDTF.prototype.formatToParts;
  const limit = 8640000000000000;
  const hour = 3600000;
  const dayMs = 86400000;
  const subminute = /*FAKETL_SUBMINUTE*/ false;
  const nativeZone = subminute && new NativeDTF().resolvedOptions().timeZone === config.timeZone;
  const isUTC = config.timeZone === 'UTC';
  const {floor, trunc, abs, min, max} = Math;
  const finite = Number.isFinite;
  const offsets = new Map();
  function readOffset(t) {
    const zone = formatOffset(t);
    if (zone.endsWith('GMT') || zone.endsWith('UTC')) return 0;
    const parts = /(?:GMT|UTC)([+-])(\d\d):(\d\d)(?::(\d\d))?$/.exec(zone);
    if (!parts) throw new RangeError('Unexpected ICU offset: ' + zone);
    return (parts[1] === '-' ? -1 : 1) * (parts[2] * 3600 + parts[3] * 60 + +(parts[4] || 0)) * 1000;
  }
  function offsetAt(t) {
    if (!finite(t)) return NaN;
    if (isUTC) return 0;
    const start = floor(t / dayMs) * dayMs;
    let entry = offsets.get(start);
    if (!entry) {
      // Sparse series only pay for the requested instant. Extend the entry
      // lazily if this document reads a different second on the same UTC day.
      const probe = floor(t / 1000) * 1000;
      const value = readOffset(probe);
      entry = {probe, before: value, after: value, boundary: null};
      if (offsets.size >= 256) offsets.delete(offsets.keys().next().value);
      offsets.set(start, entry);
      return value;
    }
    if (entry.boundary === null) {
      if (t >= entry.probe && t < entry.probe + 1000) return entry.before;
      // IANA zones have at most one transition in a UTC day. Resolve its
      // exact second, including half-hour and historical non-minute changes.
      let lo = start, hi = min(start + dayMs - 1000, limit);
      const before = lo === entry.probe ? entry.before : readOffset(lo);
      const after = hi === entry.probe ? entry.before : readOffset(hi);
      if (before !== after) {
        if (entry.before === before) lo = entry.probe;
        else hi = entry.probe;
        while (hi - lo > 1000) {
          // Probe whole hours first. Most modern transitions fall exactly
          // on an hour, so test the preceding second before bisecting further.
          const pivot = floor((lo + (hi - lo) / 2) / hour) * hour;
          const wholeHour = pivot > lo && hi - lo >= hour;
          const mid = wholeHour ? pivot : lo + floor((hi - lo) / 2000) * 1000;
          if (readOffset(mid) === before) lo = mid;
          else {
            hi = mid;
            if (wholeHour && readOffset(mid - 1000) === before) break;
          }
        }
      }
      entry.before = before;
      entry.after = after;
      entry.boundary = hi;
    }
    return t < entry.boundary ? entry.before : entry.after;
  }
  function civilDays(year, month, day) {
    year -= month <= 2 ? 1 : 0;
    const era = floor(year / 400);
    const y = year - era * 400;
    const doy = floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
    return era * 146097 + y * 365 + floor(y / 4) - floor(y / 100) + doy - 719468;
  }
  function makeWall(fields) {
    let year = trunc(fields[0]), month = trunc(fields[1]);
    year += floor(month / 12);
    month = ((month % 12) + 12) % 12;
    return (civilDays(year, month + 1, 1) + trunc(fields[2]) - 1) * dayMs +
      trunc(fields[3]) * hour + trunc(fields[4]) * 60000 + trunc(fields[5]) * 1000 + trunc(fields[6]);
  }
  let lastTime, lastFields;
  function localFields(t) {
    if (t === lastTime) return lastFields;
    if (!finite(t)) return Array(8).fill(NaN);
    const wall = t + offsetAt(t);
    // UTC getters perform Gregorian decomposition. Shift by a 400-year
    // cycle at TimeClip boundaries where the local wall clock exceeds Date.
    const shift = wall > limit ? 1 : wall < -limit ? -1 : 0;
    const d = new NativeDate(wall - shift * 146097 * dayMs);
    const value = [call('getUTCFullYear', d) + shift * 400, call('getUTCMonth', d), call('getUTCDate', d),
      call('getUTCHours', d), call('getUTCMinutes', d), call('getUTCSeconds', d),
      call('getUTCMilliseconds', d), call('getUTCDay', d)];
    lastTime = t;
    lastFields = value;
    return value;
  }
  function fromWall(w) {
    if (!finite(w) || abs(w) > limit + dayMs) return NaN;
    if (isUTC) return w;
    // Bracket the possible UTC instants. The pre-transition offset yields
    // the earlier occurrence in an overlap and advances across a gap.
    const before = offsetAt(max(-limit, w - dayMs));
    const after = offsetAt(min(limit, w + dayMs));
    const first = w - before;
    if (before === after || (abs(first) <= limit && offsetAt(first) === before)) return first;
    const second = w - after;
    return abs(second) <= limit && offsetAt(second) === after ? second : first;
  }
  function defaultLocales(locales) {
    if (locales === undefined) return config.languages;
    const canonical = apply(nativeCanonical, Intl, [locales]);
    return canonical.length ? canonical : config.languages;
  }
  function zoneOptions(options) {
    if (options === undefined) return {timeZone: config.timeZone};
    if (options === null) return null; // Let the original API throw its own error.
    // Do not spread options: inherited properties, getters and validation order
    // are significant. Forward native reads, supplying only an absent timeZone.
    const object = Object(options);
    return new Proxy(Object.create(null), {get(_target, property) {
      const value = Reflect.get(object, property, object);
      return property === 'timeZone' && value === undefined ? config.timeZone : value;
    }});
  }
  function replaceMethod(target, name, fn) {
    const desc = Object.getOwnPropertyDescriptor(target, name);
    Object.defineProperty(fn, 'name', {value: name, configurable: true});
    Object.defineProperty(fn, 'length', {value: desc.value.length, configurable: true});
    Object.defineProperty(target, name, {...desc, value: fn});
  }
  function method(fn) { return {run(...args) { return fn(this, args); }}.run; }

  for (const name of ['DateTimeFormat', 'NumberFormat', 'Collator', 'PluralRules', 'RelativeTimeFormat', 'ListFormat', 'DisplayNames', 'Segmenter', 'DurationFormat']) {
    const Original = Intl[name];
    if (typeof Original !== 'function') continue;
    function argumentsFor(args) {
      const next = [...args];
      next[0] = defaultLocales(next[0]);
      if (name === 'DateTimeFormat') next[1] = zoneOptions(next[1]);
      return next;
    }
    const Wrapped = new Proxy(Original, {
      apply(target, receiver, args) { return apply(target, receiver, argumentsFor(args)); },
      construct(target, args, newTarget) { return construct(target, argumentsFor(args), newTarget); }
    });
    Object.defineProperty(Intl, name, {...Object.getOwnPropertyDescriptor(Intl, name), value: Wrapped});
    Object.defineProperty(Original.prototype, 'constructor', {
      ...Object.getOwnPropertyDescriptor(Original.prototype, 'constructor'), value: Wrapped
    });
  }

  for (const [local, index] of Object.entries({
    getFullYear: 0, getMonth: 1, getDate: 2, getDay: 7
  })) replaceMethod(dp, local, method(date => localFields(time(date))[index]));
  for (const [name, unit, range] of [['getHours', hour, 24], ['getMinutes', 60000, 60], ['getSeconds', 1000, 60]]) {
    replaceMethod(dp, name, method(date => {
      const t = time(date);
      return (floor((t + offsetAt(t)) / unit) % range + range) % range;
    }));
  }
  replaceMethod(dp, 'getMilliseconds', method(date => call('getUTCMilliseconds', date)));
  replaceMethod(dp, 'getYear', method(date => localFields(time(date))[0] - 1900));
  replaceMethod(dp, 'getTimezoneOffset', method(date => {
    const t = time(date);
    const minutes = subminute ? -offsetAt(t) / 60000 : trunc(-offsetAt(t) / 60000);
    return minutes === 0 ? 0 : minutes; // V8 returns integer minutes and positive zero.
  }));

  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function dateString(t) {
    if (!Number.isFinite(t)) return 'Invalid Date';
    const w = localFields(t);
    const year = w[0];
    const yearString = (year < 0 ? '-' : '') + pad(Math.abs(year), 4);
    return `${weekdays[w[7]]} ${months[w[1]]} ${pad(w[2])} ${yearString}`;
  }
  function timeString(t) {
    if (!Number.isFinite(t)) return 'Invalid Date';
    if (nativeZone) return call('toTimeString', new NativeDate(t));
    const w = localFields(t);
    const offset = offsetAt(t) / 60000;
    const absolute = Math.abs(offset);
    const zoneName = apply(formatParts, zoneNameFormatter, [new NativeDate(t)]).find(p => p.type === 'timeZoneName').value;
    return `${pad(w[3])}:${pad(w[4])}:${pad(w[5])} GMT${offset < 0 ? '-' : '+'}${pad(Math.floor(absolute / 60))}${pad(Math.floor(absolute % 60))} (${zoneName})`;
  }
  replaceMethod(dp, 'toDateString', method(date => dateString(time(date))));
  replaceMethod(dp, 'toTimeString', method(date => timeString(time(date))));
  replaceMethod(dp, 'toString', method(date => {
    const t = time(date);
    return Number.isFinite(t) ? `${dateString(t)} ${timeString(t)}` : 'Invalid Date';
  }));
  for (const name of ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString']) {
    replaceMethod(dp, name, method((date, args) => {
      // Invalid Date returns before locale/options validation in the native API.
      if (!Number.isFinite(time(date))) return apply(native[name], date, args);
      return apply(native[name], date, [defaultLocales(args[0]), zoneOptions(args[1])]);
    }));
  }

  for (const [local, indices] of Object.entries({
    setFullYear: [0, 1, 2], setMonth: [1, 2], setDate: [2], setHours: [3, 4, 5, 6],
    setMinutes: [4, 5, 6], setSeconds: [5, 6], setMilliseconds: [6]
  })) replaceMethod(dp, local, method((date, args) => {
    const t = time(date);
    const fields = local === 'setFullYear' && Number.isNaN(t) ? [1970, 0, 1, 0, 0, 0, 0] : localFields(t).slice(0, 7);
    for (let i = 0; i < Math.min(indices.length, Math.max(1, args.length)); i++) fields[indices[i]] = +args[i];
    return call('setTime', date, [fromWall(makeWall(fields))]);
  }));
  replaceMethod(dp, 'setYear', method((date, args) => {
    const t = time(date); // Receiver validation precedes argument coercion.
    let year = +args[0];
    if (Number.isFinite(year)) {
      year = Math.trunc(year);
      if (year >= 0 && year <= 99) year += 1900;
    }
    const fields = Number.isNaN(t) ? [1970, 0, 1, 0, 0, 0, 0] : localFields(t).slice(0, 7);
    fields[0] = year;
    return call('setTime', date, [fromWall(makeWall(fields))]);
  }));

  function parseString(string) {
    // ECMAScript ISO date-time without an offset is local; date-only is UTC.
    if (/^(?:\d{4}|[+-]\d{6})(?:-\d{2}(?:-\d{2})?)?T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(string)) {
      return fromWall(apply(parse, NativeDate, [string + 'Z']));
    }
    // Libraries reparse the zone-less output of toLocaleString('en-US').
    // Parse wall fields without the host zone, then apply the profile once.
    if (/^\d{1,2}\/\d{1,2}\/\d{4}, \d{1,2}:\d{2}:\d{2}[ \u202f\u00a0][AP]M$/.test(string)) {
      return fromWall(apply(parse, NativeDate, [string + ' GMT']));
    }
    return apply(parse, NativeDate, [string]);
  }
  function primitive(value) {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return value;
    const exotic = value[Symbol.toPrimitive];
    if (exotic !== undefined && exotic !== null) {
      const result = apply(exotic, value, ['default']);
      if (Object(result) === result) throw new TypeError('Cannot convert object to primitive value');
      return result;
    }
    for (const name of ['valueOf', 'toString']) {
      const fn = value[name];
      if (typeof fn === 'function') {
        const result = apply(fn, value, []);
        if (Object(result) !== result) return result;
      }
    }
    throw new TypeError('Cannot convert object to primitive value');
  }
  const WrappedDate = new Proxy(NativeDate, {
    apply() { const t = apply(now, NativeDate, []); return `${dateString(t)} ${timeString(t)}`; },
    construct(target, args, newTarget) {
      if (newTarget === WrappedDate) newTarget = target;
      if (args.length === 0) return construct(target, args, newTarget);
      if (args.length > 1) {
        const fields = [NaN, NaN, 1, 0, 0, 0, 0];
        for (let i = 0; i < min(args.length, 7); i++) fields[i] = +args[i];
        const year = trunc(fields[0]);
        if (year >= 0 && year <= 99) fields[0] = year + 1900;
        const w = makeWall(fields);
        return construct(target, [fromWall(w)], newTarget);
      }
      let value = args[0];
      if (value !== null && (typeof value === 'object' || typeof value === 'function')) {
        try { value = time(value); } catch { value = primitive(value); }
      }
      const t = typeof value === 'string' ? parseString(value) : +value;
      return construct(target, [t], newTarget);
    }
  });
  replaceMethod(NativeDate, 'parse', method((_receiver, args) => parseString(`${args[0]}`)));
  Object.defineProperty(globalThis, 'Date', {...Object.getOwnPropertyDescriptor(globalThis, 'Date'), value: WrappedDate});
  Object.defineProperty(dp, 'constructor', {...Object.getOwnPropertyDescriptor(dp, 'constructor'), value: WrappedDate});

  for (const target of [Number.prototype, typeof BigInt === 'function' ? BigInt.prototype : null]) {
    if (!target) continue;
    const original = target.toLocaleString;
    const originalValueOf = target.valueOf;
    replaceMethod(target, 'toLocaleString', method((receiver, args) => {
      // Preserve native receiver checks before processing locale arguments.
      apply(originalValueOf, receiver, []);
      return apply(original, receiver, [defaultLocales(args[0]), args[1]]);
    }));
  }
  for (const name of ['localeCompare', 'toLocaleLowerCase', 'toLocaleUpperCase']) {
    const original = String.prototype[name];
    replaceMethod(String.prototype, name, method((receiver, args) => {
      if (receiver === null || receiver === undefined) return apply(original, receiver, args);
      // Native converts the string (and comparator) before processing locales.
      const str = `${receiver}`;
      const next = [...args];
      const index = name === 'localeCompare' ? 1 : 0;
      if (name === 'localeCompare') next[0] = `${next[0]}`;
      next[index] = defaultLocales(next[index]);
      return apply(original, str, next);
    }));
  }
  for (const [name, value] of [['language', config.languages[0]], ['languages', config.languages]]) {
    const proto = Navigator.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(proto, name);
    if (!descriptor?.get) continue;
    const getter = method(receiver => {
      apply(descriptor.get, receiver, []); // Keep the original illegal-receiver check.
      return value;
    });
    Object.defineProperty(getter, 'name', {value: descriptor.get.name, configurable: true});
    Object.defineProperty(proto, name, {...descriptor, get: getter});
  }
  Object.defineProperty(globalThis, key, {value: config, configurable: false, writable: false});
  Object.defineProperty(globalThis, installed, {value: true, configurable: false, writable: false});
  }
})(/*FAKETL_CONFIG*/ undefined, /*FAKETL_ACTIVATE*/ null);
