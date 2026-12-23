import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DEFAULT_SETTINGS, normalizeSettings} from '../settings.js';
import {localizedError} from '../i18n.js';

test('validation preserves error types and stable codes in both languages', () => {
  for (const [input, code] of [
    [{enabled: 1}, 'invalidEnabled'], [{timeZone: 'Nowhere/Here'}, 'invalidZone'],
    [{languages: ['?']}, 'invalidLanguages'], [{languages: []}, 'invalidLanguages'],
    [{sites: ['file:///example']}, 'invalidSite'], [{sites: Array(101).fill('a')}, 'sitesLimit'],
    [{siteMode: 'all'}, 'invalidSiteMode']
  ]) {
    assert.throws(() => normalizeSettings({...DEFAULT_SETTINGS, ...input}), error => {
      assert.equal(error.code, code);
      assert.ok(error instanceof (code === 'invalidEnabled' ? TypeError : RangeError));
      assert.match(localizedError(error, 'ru'), /[а-я]/i);
      assert.match(localizedError(error, 'en'), /^[A-Z]/);
      return true;
    });
  }
  const detail = 'Неизвестная операция.';
  const error = {code: 'partialDisable', causes: [{code: 'network', detail}]};
  assert.match(localizedError(error, 'en'), /^Full deactivation.*network rule.*Неизвестная операция\.$/);
  assert.equal(localizedError(new Error(detail), 'en'), detail);
});
