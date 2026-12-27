import {normalizeSites} from '../settings.js';

export function createUiApi() {
  const firefox = document.location?.protocol === 'moz-extension:';
  const api = firefox ? globalThis.browser : globalThis.chrome;
  const current = async () => (await api.tabs.query({active:true, currentWindow:true}))[0];
  return {
    firefox,
    language: async () => (await api.storage.local.get('uiLanguage'))?.uiLanguage,
    saveLanguage: uiLanguage => api.storage.local.set({uiLanguage}),
    send: payload => api.runtime.sendMessage(payload),
    async temporary() {
      if (!firefox) return false;
      try { return (await api.management.getSelf()).installType === 'development'; }
      catch { return false; }
    },
    async site() {
      const address = (await current())?.url;
      if (!address) return '';
      const url = new URL(address);
      return /^https?:$/.test(url.protocol) ? normalizeSites([url.hostname])[0] : '';
    },
    async reload() {
      const id = (await current())?.id;
      if (id == null) return false;
      await api.tabs.reload(id);
      return true;
    }
  };
}
