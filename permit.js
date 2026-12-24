// Registered independently of userScripts. Either document_start script may
// arrive first. No extension permissions or settings are exposed to the page.
(() => {
  const key = Symbol.for('faketl/permit/v1');
  const pending = globalThis[key];
  if (typeof pending === 'function') {
    delete globalThis[key];
    pending();
  } else {
    Object.defineProperty(globalThis, key, {value: true, configurable: true});
  }
})();
