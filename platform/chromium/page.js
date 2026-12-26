import {sameList} from './records.js';
import {failure} from '../../core/errors.js';
import {profileSource} from '../../core/profile-source.js';

export const SCRIPT_ID = 'locale-timezone-main-v1';
export const GATE_ID = 'faketl-enable-v1';
export function makeGate() {
  return {
    id: GATE_ID, js: ['permit.js'], world: 'MAIN', runAt: 'document_start',
    allFrames: true, persistAcrossSessions: true, matches: ['http://*/*', 'https://*/*']
  };
}

// Only dynamic Chromium registrations wait for permit.js. Either script
// can arrive first. Legacy packaged templates already contain this logic.
const activate = `install => {
    const permit = Symbol.for('faketl/permit/v1');
    if (globalThis[permit] !== true) {
      Object.defineProperty(globalThis, permit, {value: install, configurable: true});
      document.addEventListener('readystatechange', () => {
        if (globalThis[permit] === install) delete globalThis[permit];
      }, {once: true});
      return;
    }
    delete globalThis[permit];
    install();
  }`;

export function makeScript(settings, packagedSource) {
  return {
    id: SCRIPT_ID, matches: ['http://*/*', 'https://*/*'], allFrames: true,
    runAt: 'document_start', world: 'MAIN',
    js: [{code: profileSource(settings, packagedSource.replace('/*FAKETL_ACTIVATE*/ null', activate))}]
  };
}

export function matchesScope(script, expected) {
  return script.world === 'MAIN' && script.runAt === 'document_start' && script.allFrames === true &&
    sameList(script.matches, expected.matches) && !script.excludeMatches?.length &&
    !script.includeGlobs?.length && !script.excludeGlobs?.length;
}
export function matchesScript(script, expected) {
  return matchesScope(script, expected) && JSON.stringify(script.js) === JSON.stringify(expected.js);
}
export function matchesGate(gate, expected) {
  return matchesScript(gate, expected) && gate.persistAcrossSessions !== false &&
    !gate.css?.length && !gate.matchOriginAsFallback;
}

export function createPage(chrome) {
  let sourcePromise;
  function packagedSource() {
    if (!sourcePromise) sourcePromise = fetch(chrome.runtime.getURL('main.js')).then(response => {
      if (!response.ok) throw new Error(String(response.status));
      return response.text();
    }).catch(error => { sourcePromise = undefined; throw failure('readSource', error); });
    return sourcePromise;
  }

  const scriptFilter = {ids: [SCRIPT_ID]};
  const gateFilter = {ids: [GATE_ID]};
  const getScripts = () => chrome.userScripts.getScripts(scriptFilter);
  const getGate = () => chrome.scripting.getRegisteredContentScripts(gateFilter);
  const closeGate = () => chrome.scripting.unregisterContentScripts(gateFilter);
  const openGate = () => chrome.scripting.registerContentScripts([makeGate()]);
  async function writeScripts(scripts, current) {
    if (!scripts.length) return chrome.userScripts.unregister(scriptFilter);
    if (current.length) return chrome.userScripts.update(scripts);
    return chrome.userScripts.register(scripts);
  }
  return {packagedSource, getScripts, writeScripts, getGate, closeGate, openGate};
}
