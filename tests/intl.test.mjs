import assert from 'node:assert/strict';
import test from 'node:test';
import {realm} from './realm.mjs';

test('Intl constructors retain identity and use the active defaults when reused', () => {
  const run = realm({timeZone:'Asia/Tokyo',languages:['tr-TR']});
  for (const name of ['NumberFormat','DateTimeFormat','Collator','PluralRules','RelativeTimeFormat',
    'ListFormat','Segmenter','DisplayNames','DurationFormat']) {
    assert.equal(run(`Intl.${name}.prototype.constructor === Intl.${name}`),true,name);
  }
  assert.equal(run('new (new Intl.DateTimeFormat().constructor)().resolvedOptions().timeZone'),'Asia/Tokyo');
});
