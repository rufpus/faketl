import {DEFAULT_SETTINGS, normalizeSettings, normalizeSites, siteApplies} from './settings.js';
import {translate, localizedError, zoneLabel} from './i18n.js';
import {createUiApi} from './platform/ui-api.js';

const api = createUiApi();
const {firefox} = api;
let temporary = false;
const $ = id => document.getElementById(id);
const zones = [...new Set(['UTC', 'Europe/Moscow', 'Europe/Berlin', 'America/New_York', 'Asia/Tokyo', ...Intl.supportedValuesOf('timeZone')])];
let selectedZone = 'UTC';
let uiLanguage = 'ru';
let activeSettings = null;
let messageState = null;
let applicationError = null;
let applied = null;
let revision = 0;
let selectedTab = 'profile';
let currentSite = '';
const t = (key, values) => translate(uiLanguage, key, values);
const flags = [...document.querySelectorAll('[data-ui-language]')];
const draftSiteMode = () => document.querySelector('[name="site-mode"]:checked').value;
const draftSites = () => $('site-list').value.split(/[\s,]+/).map(x => x.trim()).filter(Boolean);
function offset(zone) {
  return new Intl.DateTimeFormat(uiLanguage === 'en' ? 'en-US' : 'ru-RU', {timeZone: zone, timeZoneName: 'longOffset'})
    .formatToParts(new Date()).find(p => p.type === 'timeZoneName').value.replace('GMT', 'UTC');
}
function renderZones() {
  const query = $('zone-search').value.trim().toLowerCase();
  const visible = zones.filter(zone => zone === selectedZone || `${zone} ${zoneLabel(zone, uiLanguage)}`.toLowerCase().includes(query));
  $('time-zone').replaceChildren(...visible.map(zone => {
    const option = document.createElement('option'); option.value = zone;
    option.textContent = `${zoneLabel(zone, uiLanguage)} · ${zone} (${offset(zone)})`;
    option.selected = zone === selectedZone; return option;
  }));
  $('zone-info').textContent = t('zoneInfo', {offset: offset(selectedZone)});
}
function renderSites() {
  const include = draftSiteMode() === 'include';
  $('site-list-label').textContent = t(include ? 'includedLabel' : 'exceptionsLabel');
  $('scope-note').textContent = t(draftSites().length ? (include ? 'includeNote' : 'excludeNote') : (include ? 'includeEmpty' : 'excludeEmpty'));
  const state = currentSite && activeSettings && !applicationError ? t(siteApplies(activeSettings, currentSite) ? 'siteWillSpoof' : 'siteWillOriginal') : '';
  $('current-site').textContent = currentSite ? t('currentSite', {site: currentSite}) + (state ? '\n' + state : '') : t('noCurrentSite');
}
function renderEnabled() {
  const blocked = applicationError?.code === 'unsupportedSchema';
  $('enabled').hidden = blocked;
  $('enabled').disabled = blocked;
  $('settings-form').inert = blocked;
  $('enabled-state').textContent = t(blocked ? 'state_unknown' : $('enabled').checked ? 'on' : 'off');
}
function renderMessage() {
  $('message').textContent = !messageState ? '' : messageState.application ? t('checkStatus') : messageState.error
    ? localizedError(messageState.error, uiLanguage) : t(messageState.key, messageState.values);
  $('message').className = messageState?.kind || '';
}
function message(key, kind = '', values) { messageState = {key, kind, values}; renderMessage(); }
function errorMessage(error) { messageState = {error: {code: error?.code || 'unconfirmed'}, kind: 'error'}; renderMessage(); }
function applicationMessage() {
  const causes = Array.isArray(applicationError.causes) ? applicationError.causes : [];
  const codes = new Set([applicationError, ...causes].map(e => e?.code).filter(code => typeof code === 'string'));
  // An automatic repair with verified cleanup is not a failed OFF write.
  if (codes.size === 2 && codes.has('partialDisable') && codes.has('damagedProfile') &&
      applied?.script === 'off' && applied.network === 'off') codes.delete('partialDisable');
  const parts = [];
  const disabling = codes.has('partialDisable');
  if (disabling && codes.delete('storage')) parts.push(t('offWrite'));
  if (!firefox && codes.has('userScripts')) parts.push(t('nativeScript'));
  if (applied) {
    const script = ['on','off','registered','mismatch'].includes(applied.script) ? applied.script : 'unknown';
    const network = ['on','off','mismatch'].includes(applied.network) ? applied.network : 'unknown';
    parts.push(t('appliedState', {
      script: t('state_' + script),
      network: t((network === 'on' || network === 'off' ? 'network_' : 'state_') + network)
    }));
    if (!firefox && disabling && script !== 'off') parts.push(t('retryCleanup'));
  }
  // Never echo raw browser exception details or addresses into diagnostics.
  for (const code of codes) parts.push(localizedError({code}, uiLanguage));
  if (firefox && !temporary && (codes.has('firefoxPermissions') || codes.has('firefoxPage'))) parts.push(t('installHint'));
  return parts.join(' ') || t('incomplete');
}
function renderActive() {
  const heading = applicationError ? 'attention' : !activeSettings ? 'checking' : activeSettings.enabled ? 'profileOn' : 'profileOff';
  $('profile-title').textContent = t(heading);
  $('limitations').hidden = !firefox;
  $('active').className = applicationError ? 'error' : activeSettings?.enabled ? '' : 'inactive';
  if (applicationError) $('active').textContent = applicationMessage();
  else if (!activeSettings) $('active').textContent = t('checking');
  else if (!activeSettings.enabled) $('active').textContent = t(firefox ? 'firefoxDisabled' : 'disabled');
  else {
    const count = activeSettings.sites.length;
    const scope = activeSettings.siteMode === 'include' ? t('scopeInclude', {count}) : count ? t('scopeExclude', {count}) : t('scopeAll');
    $('active').textContent = activeSettings.timeZone + ' · ' + activeSettings.languages.join(' → ') + '\n' + scope;
    if (firefox && applied?.script === 'registered') $('active').textContent += '\n' + t('firefoxRegistered');
  }
  if (temporary) $('active').textContent += '\n' + t('temporary');
}
function selectTab(name, focus = false) {
  selectedTab = name;
  for (const tab of ['profile', 'sites']) {
    const selected = tab === name;
    $('tab-' + tab).setAttribute('aria-selected', String(selected));
    $('tab-' + tab).tabIndex = selected ? 0 : -1;
    $('panel-' + tab).hidden = !selected;
  }
  document.querySelector('main').scrollTop = 0;
  if (focus) $('tab-' + name).focus();
}
function renderInterface() {
  document.documentElement.lang = uiLanguage;
  for (const element of document.querySelectorAll('[data-i18n]')) element.textContent = t(element.dataset.i18n);
  for (const element of document.querySelectorAll('[data-i18n-placeholder]')) element.placeholder = t(element.dataset.i18nPlaceholder);
  for (const element of document.querySelectorAll('[data-i18n-aria]')) element.setAttribute('aria-label', t(element.dataset.i18nAria));
  for (const flag of flags) flag.setAttribute('aria-pressed', String(flag.dataset.uiLanguage === uiLanguage));
  renderZones(); renderSites(); renderEnabled(); renderActive(); renderMessage();
}
function fill(settings) {
  $('enabled').checked = settings.enabled;
  selectedZone = settings.timeZone;
  if (!zones.includes(selectedZone)) zones.unshift(selectedZone);
  $('primary-language').value = settings.languages[0];
  $('other-languages').value = settings.languages.slice(1).join(', ');
  document.querySelector(`[name="site-mode"][value="${settings.siteMode || 'exclude'}"]`).checked = true;
  $('site-list').value = (settings.sites || []).join('\n');
  renderZones(); renderSites(); renderEnabled();
}
function dirty() {
  revision++;
  if (!applicationError) message('unsaved');
}
let switching = false;
for (const flag of flags) flag.addEventListener('click', async () => {
  const next = flag.dataset.uiLanguage;
  if (switching || next === uiLanguage) return;
  switching = true;
  try {
    await api.saveLanguage(next); uiLanguage = next; renderInterface();
    if (!applicationError && messageState?.kind !== 'error' && messageState?.key !== 'unsaved') message('uiSaved', 'success');
  } catch { message('uiSaveFailed', 'error'); }
  finally { switching = false; }
});
for (const tab of ['profile', 'sites']) $('tab-' + tab).addEventListener('click', () => selectTab(tab));
document.querySelector('.tabs').addEventListener('keydown', event => {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  selectTab(event.key === 'Home' ? 'profile' : event.key === 'End' ? 'sites' : selectedTab === 'profile' ? 'sites' : 'profile', true);
});
$('zone-search').addEventListener('input', renderZones);
$('time-zone').addEventListener('change', () => { selectedZone = $('time-zone').value; renderZones(); dirty(); });
$('enabled').addEventListener('change', () => { renderEnabled(); dirty(); });
$('settings-form').addEventListener('input', event => { if (event.target.id !== 'zone-search') { renderSites(); dirty(); } });
$('settings-form').addEventListener('change', renderSites);
$('add-site').addEventListener('click', async () => {
  try {
    currentSite = await api.site();
    if (!currentSite) return message('noCurrentSite', 'error');
    $('site-list').value = normalizeSites([...draftSites(), currentSite]).join('\n');
    renderSites(); dirty();
  } catch (e) { errorMessage(e); }
});
async function request(payload) {
  let result;
  try {
    result = await api.send(payload);
  } catch { result = null; }
  let settings;
  if (result?.settings) {
    try { settings = normalizeSettings(result.settings); }
    catch { /* A malformed response must not overwrite the draft. */ }
  }
  if (settings) activeSettings = settings;
  applied = result?.applied;
  const ok = result?.ok === true && !!settings;
  applicationError = ok ? (result.notice === 'damagedProfile' ? {code:result.notice} : null)
    : result?.error?.code ? result.error : {code:result ? 'incomplete' : 'noResponse'};
  renderEnabled(); renderActive(); renderSites();
  if (applicationError) {
    document.querySelector('main').scrollTop = 0;
    messageState = {application: true, kind: 'error'};
    renderMessage();
  }
  return {ok, settings};
}
function finishRequest() {
  $('save').disabled = applicationError?.code === 'unsupportedSchema';
}
$('settings-form').addEventListener('submit', async event => {
  event.preventDefault();
  if ($('save').disabled) return;
  const submitted = revision;
  const enabled = $('enabled').checked;
  const languages = [$('primary-language').value, ...$('other-languages').value.split(/[,\n]+/).map(x => x.trim()).filter(Boolean)];
  let settings, invalidDraft = false;
  try {
    settings = normalizeSettings({enabled, timeZone: selectedZone, languages, siteMode: draftSiteMode(), sites: draftSites()});
  } catch (e) {
    if (enabled) return errorMessage(e);
    // An invalid draft must never block deactivation or replace a valid profile.
    settings = {...(activeSettings || DEFAULT_SETTINGS), enabled: false};
    invalidDraft = true;
  }
  const restoreFocus = document.activeElement === $('save');
  $('save').disabled = true; message('applying');
  try {
    const result = await request({type: 'save', settings});
    if (!result?.ok) return;
    if (revision !== submitted) return message('unsaved');
    if (invalidDraft) return message('draftKept');
    fill(result.settings);
    document.querySelector('main').scrollTop = 0;
    message('saved', 'success');
  }
  finally {
    finishRequest();
    if (restoreFocus && document.activeElement === document.body) $('save').focus();
  }
});
$('reload').addEventListener('click', async () => {
  try {
    if (!await api.reload()) return message('noTab', 'error');
    window.close();
  } catch (e) { errorMessage(e); }
});
fill(DEFAULT_SETTINGS); selectTab('profile');
flags.forEach(button => { button.disabled = true; });
temporary = await api.temporary();
try { uiLanguage = await api.language() === 'en' ? 'en' : 'ru'; }
catch (e) { errorMessage(e); }
renderInterface(); flags.forEach(button => { button.disabled = false; });
try {
  const status = await request({type: 'status'});
  if (status?.settings && revision === 0) fill(status.settings);
}
finally { finishRequest(); }
try { currentSite = await api.site(); renderSites(); } catch { /* Manual site entry remains available. */ }
