import {sameList} from './records.js';
import {acceptLanguage} from '../../settings.js';

export const RULE_ID = 1;

export function makeRules(settings) {
  if (!settings.enabled || (settings.siteMode === 'include' && !(settings.sites || []).length)) return [];
  const domains = settings.sites || [];
  const scope = domains.length ? {[settings.siteMode === 'include' ? 'topDomains' : 'excludedTopDomains']: domains} : {};
  return [{
    id: RULE_ID, priority: 1,
    action: {type: 'modifyHeaders', requestHeaders: [{header: 'accept-language', operation: 'set', value: acceptLanguage(settings.languages)}]},
    // All supported HTTP(S) resource types, including main/sub_frame and other.
    condition: {regexFilter: '^https?://', resourceTypes: ['main_frame', 'sub_frame', 'stylesheet', 'script', 'image', 'font', 'object', 'xmlhttprequest', 'ping', 'csp_report', 'media', 'websocket', 'webtransport', 'webbundle', 'other'], ...scope}
  }];
}

export function matchesRule(rule, expected) {
  const headers = rule.action.requestHeaders;
  return rule.action.type === 'modifyHeaders' && !rule.action.responseHeaders?.length &&
    (rule.priority ?? 1) === expected.priority && headers?.length === 1 &&
    headers[0].header.toLowerCase() === 'accept-language' && headers[0].operation === 'set' &&
    headers[0].value === expected.action.requestHeaders[0].value &&
    rule.condition.regexFilter === expected.condition.regexFilter &&
    Object.keys(rule.condition).every(key => Object.hasOwn(expected.condition, key)) &&
    ['resourceTypes', 'topDomains', 'excludedTopDomains'].every(key => sameList(rule.condition[key], expected.condition[key]));
}

export function createNetwork(chrome) {
  const getRules = async () => (await chrome.declarativeNetRequest.getDynamicRules()).filter(x => x.id === RULE_ID);
  const writeRules = addRules => chrome.declarativeNetRequest.updateDynamicRules({removeRuleIds: [RULE_ID], addRules});
  return {getRules, writeRules};
}
