// CHROME_PATH points to Chrome for Testing. Pass the unpacked Chromium package.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {chromium} from 'playwright-core';

const context = await chromium.launchPersistentContext('', {
  executablePath: process.env.CHROME_PATH, headless: true, viewport: null,
  ignoreDefaultArgs: ['--disable-extensions'],
  args: ['--window-size=1200,900', '--load-extension=' + resolve(process.argv[2])]
});
try {
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const observer = context.pages()[0];
  // Only the action view is measured. The tab provides access to extension.getViews.
  await observer.goto(new URL('/popup.html', worker.url()).href);
  await observer.waitForSelector('#save:enabled');
  await worker.evaluate(() => chrome.storage.local.set({uiLanguage: 'ru'}));
  await worker.evaluate(() => chrome.action.openPopup());
  await observer.waitForFunction(() => chrome.extension.getViews({type: 'popup'})[0]
    ?.document.querySelector('#active.error')?.textContent.includes('userScripts'));
  const result = await observer.evaluate(async () => {
    const [view] = chrome.extension.getViews({type: 'popup'});
    const doc = view.document;
    await doc.fonts.ready;
    await new Promise(done => view.requestAnimationFrame(() => view.requestAnimationFrame(done)));
    const get = s => doc.querySelector(s);
    const rect = s => get(s).getBoundingClientRect();
    const main = get('main'), error = get('#active');
    const visible = rect('main').bottom - rect('#settings-form').top;
    const searchVisible = rect('#zone-search').bottom <= rect('main').bottom;
    error.focus();
    const focusable = doc.activeElement === error;
    error.scrollTop = error.scrollHeight;
    main.scrollTop = main.scrollHeight;
    return {
      width: view.innerWidth, height: view.innerHeight, visible, searchVisible,
      tabs: [...doc.querySelectorAll('[role=tab]')].map(tab => tab.textContent),
      singleLine: [...doc.querySelectorAll('[role=tab]')].every(tab => {
        const range = doc.createRange();
        range.selectNodeContents(tab);
        return range.getClientRects().length === 1 && tab.scrollWidth <= tab.clientWidth;
      }),
      footerVisible: rect('footer').bottom <= view.innerHeight,
      scrollable: focusable && error.scrollTop > 0 && main.scrollTop > 0 &&
        rect('#other-languages').bottom <= rect('main').bottom
    };
  });
  console.log(context.browser().version(), result);
  assert.equal(result.width, 400);
  assert(result.height >= 500 && result.height <= 600);
  assert.deepEqual(result.tabs, ['Язык и время', 'Сайты']);
  assert(result.singleLine && result.searchVisible && result.footerVisible && result.scrollable);
} finally {
  await context.close();
}
