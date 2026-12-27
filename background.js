import {createState} from './core/state.js';
import {chromiumAdapter} from './platform/chromium/adapter.js';

const dispatch = createState(chromiumAdapter(chrome));

// Register event handlers synchronously before doing any asynchronous work.
const initialize = () => dispatch({type: 'status'});
chrome.runtime.onInstalled.addListener(initialize);
chrome.runtime.onStartup.addListener(initialize);
// Toggle events vary by Chrome version. Startup and status remain the
// authoritative recovery paths, with no timers or self-triggered retries.
chrome.permissions?.onAdded?.addListener(change => {
  if (change.permissions?.includes('userScripts')) return initialize();
});
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL('popup.html')) return false;
  dispatch(message).then(respond);
  return true;
});
initialize();
