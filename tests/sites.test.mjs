import test from 'node:test';
import assert from 'node:assert/strict';
import {realm} from './realm.mjs';
import {DEFAULT_SETTINGS, normalizeSettings, siteApplies, makeRules} from '../settings.js';

for (const siteMode of ['include','exclude']) {
  test(siteMode+' domain contract: popup, MAIN in page + nested iframe, DNR', () => {
    for (const sites of [[], ['https://EXAMPLE.com.:8443/a', 'example.com','пример.рф','127.0.0.1']]) {
      const settings = normalizeSettings({...DEFAULT_SETTINGS,siteMode,sites});
      const [rule] = makeRules(settings);
      if (!sites.length && siteMode === 'include') assert.equal(rule,undefined);
      else {
        const key = siteMode==='include'?'topDomains':'excludedTopDomains';
        assert.deepEqual(rule.condition[key],sites.length?['127.0.0.1','example.com','xn--e1afmkfd.xn--p1ai']:undefined);
        assert.equal(rule.action.requestHeaders[0].value,'en-US,en;q=0.9');
      }
      for (const [hostname,match] of [['example.com',true],['a.b.EXAMPLE.com.',true],['x.xn--e1afmkfd.xn--p1ai',true],
        ['notexample.com',false],['example.com.evil',false],['127.0.0.1',true],['other.org',false]]) {
        const expected = (siteMode==='include') === Boolean(sites.length && match);
        assert.equal(siteApplies(settings,hostname),expected);
        for (const location of [{hostname},{hostname:'frame.org',ancestorOrigins:['https://inner.net','https://'+hostname]}]) {
          assert.equal(realm(settings,location)('navigator.language'),expected?'en-US':'original');
        }
      }
      const off = {...settings,enabled:false};
      assert.equal(realm(off)('navigator.language'),'original');
      assert.equal(siteApplies(off,'example.com'),false);
      assert.deepEqual(makeRules(off),[]);
    }
  });
}
test('unknown top origin with configured scope does not install MAIN', () => {
  const run = realm({sites:['other.com']},{ancestorOrigins:['null']});
  assert.equal(run('navigator.language'),'original');
});
