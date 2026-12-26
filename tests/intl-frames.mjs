import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';

const profile = {timeZone: 'America/New_York', languages: ['tr-TR', 'tr']};

// Run once in a document loaded with both extension registrations removed.
// Only the native reference receives explicit substitutes for absent defaults.
export function intlCases(reference) {
  const cases = {};
  const samples = [-8640000000000000, -1, 0, 8640000000000000];
  for (const instant of ['2026-03-08T07:00Z', '2026-11-01T06:00Z']) {
    const t = Date.parse(instant);
    samples.push(t - 1, t, t + 1);
  }
  const date = new Date(samples[4]);
  const pattern = {dateStyle: 'full', timeStyle: 'long'};
  const defaults = reference?.languages;
  const defaultZone = reference?.timeZone;
  for (const [label, locale, zone] of [
    ['default', defaults, defaultZone],
    ['explicit locale', 'de-DE', defaultZone],
    ['explicit zone', defaults, 'Asia/Tokyo'],
    ['both', ['fr-CA', 'fr'], 'Australia/Lord_Howe'],
    ['empty locales', reference ? defaults : [], defaultZone]
  ]) {
    const opts = zone === undefined ? {} : {timeZone: zone};
    const f = new Intl.DateTimeFormat(locale, {...pattern, ...opts});
    cases['DateTimeFormat ' + label] = [
      f.resolvedOptions(), samples.map(t => [f.format(t), f.formatToParts(t)]),
      f.formatRange(samples[4], samples[6]), f.formatRangeToParts(samples[7], samples[9]),
      Intl.DateTimeFormat(locale, opts).format(date)
    ];
    cases['Date locale methods ' + label] = samples.map(t => {
      const d = new Date(t);
      return [d.toLocaleString(locale, opts), d.toLocaleDateString(locale, opts), d.toLocaleTimeString(locale, opts)];
    });
  }
  const constructors = {
    NumberFormat: [{style: 'currency', currency: 'EUR'}, f => [f.format(1234.5), f.formatToParts(1234.5)]],
    Collator: [{sensitivity: 'base'}, f => f.compare('I', 'ı')],
    PluralRules: [{}, f => [0, 1, 2, 1.5].map(x => f.select(x))],
    RelativeTimeFormat: [{numeric: 'auto'}, f => [f.format(-1, 'day'), f.formatToParts(3, 'week')]],
    ListFormat: [{}, f => [f.format(['a', 'b']), f.formatToParts(['a', 'b', 'c'])]],
    DisplayNames: [{type: 'language'}, f => f.of('ja')],
    Segmenter: [{granularity: 'word'}, f => [...f.segment('Istanbul, 東京!')].map(s => [s.segment, s.index, s.isWordLike])],
    DurationFormat: [{style: 'long'}, f => [f.format({hours: 2}), f.formatToParts({minutes: 4})]]
  };
  for (const [label, locale] of [['default', defaults], ['explicit', 'en-US']]) {
    for (const [name, [options, format]] of Object.entries(constructors)) {
      const f = new Intl[name](locale, options);
      cases[name + ' ' + label] = [f.resolvedOptions(), format(f)];
    }
    cases['String and numeric methods ' + label] = [
      'I'.toLocaleLowerCase(locale), 'i'.toLocaleUpperCase(locale),
      'I'.localeCompare('ı', locale, {sensitivity: 'base'}),
      (1234567.89).toLocaleString(locale), (1234567890123456789n).toLocaleString(locale),
      Intl.NumberFormat(locale).format(12345)
    ];
  }
  const trace = [];
  const options = Object.create({get timeZone() { trace.push(this === options); return 'Asia/Tokyo'; }});
  Object.defineProperty(options, 'year', {get() { trace.push('year'); return 'numeric'; }});
  cases['inherited options and getter order'] = [new Intl.DateTimeFormat(defaults, options).format(date), trace];
  const errors = {
    'null locales': () => new Intl.NumberFormat(null),
    'invalid locale': () => new Intl.DateTimeFormat('!'),
    'invalid zone': () => new Intl.DateTimeFormat(undefined, {timeZone: 'No/Zone'}),
    'illegal receiver': () => Date.prototype.toLocaleString.call({}, '!'),
    'invalid date': () => Intl.DateTimeFormat().format(new Date(NaN)),
    'null options': () => new Intl.DateTimeFormat('en', null),
    'date options conflict': () => new Date().toLocaleTimeString(undefined, {dateStyle: 'long'}),
    'invalid number receiver': () => Number.prototype.toLocaleString.call({}, '!'),
    'invalid bigint receiver': () => BigInt.prototype.toLocaleString.call(1, '!'),
    'invalid string receiver': () => String.prototype.localeCompare.call(null, 'b'),
    'bad segmenter': () => new Intl.Segmenter('en', {granularity: 'invalid'}),
    'invalid locale list element': () => new Intl.Collator([null]),
    'throwing getter': () => new Intl.DateTimeFormat(undefined, {get timeZone() { throw new URIError(); }})
  };
  for (const [name, invoke] of Object.entries(errors)) {
    try { invoke(); throw new Error('Expected exception from ' + name); }
    catch (e) {
      if (e.name === 'Error') throw e;
      cases['exception ' + name] = e.name;
    }
  }
  cases['Invalid Date before locale validation'] = new Date(NaN).toLocaleString('!', null);
  for (const name of ['DateTimeFormat', ...Object.keys(constructors)]) {
    const C = Intl[name];
    const formatter = new C(defaults, name === 'DisplayNames' ? {type:'region'} : {});
    cases[name + ' constructor identity'] = [formatter instanceof C, formatter.constructor === C];
  }
  // Compare local round trips in each realm's own zone, away from DST folds.
  cases['en-US local timestamp round trip'] = [3, 9, 17].map(hour => {
    const d = new Date(Date.UTC(2026, 11, 26, hour, 51, 38));
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const text = d.toLocaleString('en-US', {timeZone});
    return [new Date(text) - d, Date.parse(text) - d];
  });
  return cases;
}

function snapshot() {
  const d = new Date('2026-03-08T07:00Z');
  return {
    zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    locale: Intl.NumberFormat().resolvedOptions().locale,
    language: navigator.language, languages: [...navigator.languages],
    time: [d.getHours(), d.getMinutes(), d.getTimezoneOffset()]
  };
}

function fixture() {
  const server = createServer((req, res) => {
    // A late request on an existing socket can outlive server.close().
    const cross = 'http://localhost:' + req.socket.localPort;
    const same = 'http://127.0.0.1:' + req.socket.localPort;
    const children = {
      '/hidden': `<iframe name="masked" referrerpolicy="no-referrer" src="${cross}/outer"></iframe>`,
      '/': `<iframe name="same" src="/child"></iframe>
            <iframe name="cross" src="${cross}/outer"></iframe>
            <iframe name="blank" src="about:blank"></iframe>
            <iframe name="doc" srcdoc="<script>window.early = (${snapshot})();</script>"></iframe>`,
      '/outer': `<iframe name="nested" src="${same}/nested"></iframe>`
    };
    res.writeHead(200, {'Content-Type':'text/html; charset=utf-8', 'Cache-Control':'no-store'});
    res.end(`<!doctype html><script>
      window.early = (${snapshot})();
      window.header = ${JSON.stringify(req.headers['accept-language'] || null)};
      addEventListener('message', e => {
        if (e.origin !== '${same}' || e.source !== parent || !(e.data instanceof Date)) return;
        parent.postMessage([e.data, e.data.getHours(), e.data.getTimezoneOffset()], e.origin);
      });
    </script>${children[req.url] || ''}`);
  });
  return server;
}

async function checkFrame(page, name, expected, header, url) {
  const frame = name === 'top' ? page.mainFrame() : page.frame({name});
  assert(frame, 'Missing frame: ' + name);
  assert.equal(frame.url(), url, name + ' URL');
  const current = await frame.evaluate(snapshot);
  assert.deepEqual(current, expected, name + ' live profile');
  if (url !== 'about:blank') {
    assert.deepEqual(await frame.evaluate(() => window.early), expected, name + ' first inline script');
    if (url.startsWith('http:')) {
      assert.equal(await frame.evaluate(() => window.header), header, name + ' Accept-Language');
    }
  }
  return frame;
}

async function exchangeDates(page, expected) {
  const data = await page.evaluate(async () => {
    const other = document.querySelector('[name=same]').contentWindow;
    const t = Date.parse('2026-03-08T07:00Z');
    const here = new Date(t);
    const there = new other.Date(t);
    const cross = document.querySelector('[name=cross]');
    const origin = new URL(cross.src).origin;
    const reply = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('No cross-origin Date reply')), 5000);
      function receive(e) {
        if (e.source !== cross.contentWindow || e.origin !== origin) return;
        removeEventListener('message', receive);
        clearTimeout(timer);
        resolve(e.data);
      }
      addEventListener('message', receive);
      cross.contentWindow.postMessage(here, origin);
    });
    const [clone, hour, offset] = reply;
    return {
      sameRealm: here instanceof other.Date || there instanceof Date,
      cloned: [new other.Date(here).getTime(), new Date(there).getTime(), clone.getTime()],
      formatted: new other.Intl.DateTimeFormat().format(here) === Intl.DateTimeFormat().format(there),
      borrowed: [other.Date.prototype.getHours.call(here), Date.prototype.getTimezoneOffset.call(there)],
      fromCross: [clone instanceof Date, hour, offset]
    };
  });
  const [hour,,offset] = expected.time;
  assert.deepEqual(data, {
    sameRealm:false, cloned:Array(3).fill(Date.parse('2026-03-08T07:00Z')), formatted:true,
    borrowed:[hour,offset], fromCross:[true,hour,offset]
  }, 'parent and child Date exchange');
}

async function checkTree(page, host, cross, expected, header) {
  const check = (name,url) => checkFrame(page,name,expected,header,url);
  await check('top', host + '/');
  await check('same', host + '/child');
  await check('cross', cross + '/outer');
  const nested = await check('nested', host + '/nested');
  assert.equal(nested.parentFrame().name(), 'cross');
  await check('blank','about:blank');
  await check('doc','about:srcdoc');
  await exchangeDates(page,expected);
  async function load(url, recreate) {
    await page.evaluate(({url,recreate}) => new Promise((resolve,reject) => {
      const old = document.querySelector('[name=dynamic]');
      if (recreate) old?.remove();
      const f = recreate ? document.createElement('iframe') : old;
      f.name = 'dynamic';
      const timer = setTimeout(() => reject(new Error('Frame did not load: ' + url)), 5000);
      f.onload = () => { clearTimeout(timer); resolve(); };
      f.src = url;
      if (recreate) document.body.append(f);
    }), {url,recreate});
    return check('dynamic',url);
  }
  const first = await load(host + '/dynamic',true);
  await load(cross + '/navigated',false);
  await load('about:blank',false);
  const replacement = await load(host + '/recreated',true);
  assert(first.isDetached() && replacement !== first, 'Expected a new browsing context');
}

export async function checkIntlFrames({ctx, verified, utc}) {
  const server = fixture();
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const host = 'http://127.0.0.1:' + server.address().port;
  const cross = 'http://localhost:' + server.address().port;
  const page = await ctx.newPage();
  try {
    await verified({...utc,enabled:false});
    await page.goto(host);
    const native = await page.evaluate(snapshot);
    const originalHeader = await page.evaluate(() => window.header);
    const oracle = await page.evaluate(intlCases,profile);
    const expected = {...profile, zone:profile.timeZone, locale:'tr-TR', language:'tr-TR', time:[3,0,240]};
    delete expected.timeZone;
    assert.notDeepEqual(native,expected,'Chosen profile must differ from the native reference');
    for (const [siteMode,entry,active] of [
      ['include','127.0.0.1',true], ['include','localhost',false],
      ['exclude','127.0.0.1',false], ['exclude','localhost',true]
    ]) {
      await verified({...utc,...profile,siteMode,sites:[entry]});
      await page.goto(host);
      await checkTree(page,host,cross,active ? expected : native,active ? 'tr-TR,tr;q=0.9' : originalHeader);
      console.log('PASS frames',siteMode,entry,active ? 'patched' : 'native');
      await page.goto(host+'/hidden');
      for (const name of ['masked','nested']) {
        const frame = page.frame({name});
        const {origins,header,early} = await frame.evaluate(() => ({
          origins:[...location.ancestorOrigins],header:window.header,early:window.early
        }));
        console.log('no-referrer',siteMode,entry,name,JSON.stringify(origins),early.language,header);
        assert.equal(header,active ? 'tr-TR,tr;q=0.9' : originalHeader);
        const known = origins.at(-1) === host;
        assert.deepEqual(early,known && active ? expected : native);
      }
      if (siteMode === 'include' && active) {
        await page.goto(host);
        for (const frame of [page.mainFrame(),page.frame({name:'cross'})]) {
          const actual = await frame.evaluate(intlCases,null);
          for (const [key,value] of Object.entries(oracle)) {
            assert.deepEqual(actual[key],value,'Intl '+key+' in '+frame.url());
          }
          console.log('PASS native Intl differential',Object.keys(oracle).length,frame.url());
        }
      }
    }
  } finally {
    await page.close();
    server.close();
    await verified(utc);
  }
}
