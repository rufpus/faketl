import {createState} from '../../core/state.js';
import {firefoxAdapter} from './adapter.js';

const dispatch = createState(firefoxAdapter(browser));
const initialize = () => dispatch({type:'status'});
const {runtime, permissions} = browser;

runtime.onInstalled.addListener(initialize);
runtime.onStartup.addListener(initialize);
permissions.onAdded.addListener(initialize);
permissions.onRemoved.addListener(initialize);
runtime.onMessage.addListener((message, sender) => {
  if (sender.id !== runtime.id || sender.url !== runtime.getURL('popup.html')) return false;
  return dispatch(message);
});
initialize();
