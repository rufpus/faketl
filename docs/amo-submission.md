# FakeTL 2.0.0 · Черновик AMO Listed

Внутренний документ для подготовки заявки. Материалы не отправлены. Предлагаемый ID `faketl@rufpus.github.io` закреплён в [манифесте](../platform/firefox/manifest.json). Доступность ID в AMO не подтверждена. До подачи сверить декларацию данных, исходники и финальный неподписанный XPI по [чеклисту](rc-checklist.md).

## Описание на русском

**Кратко**

Выберите язык и часовой пояс для веб-страниц Firefox. Применяйте профиль на всех доступных сайтах, с исключениями или только на выбранных доменах.

**Подробно**

FakeTL помогает проверить, как сайт показывает даты, время и локализованный текст. Выберите часовой пояс, основной язык и запасные языки по приоритету. Сохраните профиль и перезагрузите открытые вкладки. Язык интерфейса расширения можно менять независимо от языка сайтов.

Расширение меняет значения JavaScript и заголовок Accept-Language на подходящих HTTP(S)-запросах. Часы компьютера, IP-адрес и геолокация остаются прежними. Сайты могут обнаружить подмену. Расширение не гарантирует анонимность.

Для настольного Firefox 153 ESR и новее. Восстановленные при запуске вкладки иногда нужно перезагрузить. Если вложенный фрейм скрывает верхний домен, при фильтрации сайтов значения JavaScript и заголовка могут различаться. Большие синхронные вычисления по далёким друг от друга датам могут замедлить вкладку.

## English listing

**Summary**

Choose a language and time zone for Firefox websites. Apply your profile across accessible sites, exclude domains or limit it to a list.

**Description**

Use FakeTL to check how a website displays dates, times and localized text. Select a time zone and a preferred language, then add fallback languages in priority order. Save and reload open tabs. The popup language can be switched independently of the website language.

FakeTL changes JavaScript values and the Accept-Language header on matching HTTP(S) requests. Your system clock, IP address and location stay unchanged. Websites may detect the overrides. FakeTL does not guarantee anonymity.

Designed for desktop Firefox 153 ESR and later. Some restored tabs may need a reload after startup. With site filters, a nested frame that hides the top origin may see native JavaScript values while requests carry the selected language. Large synchronous calculations over widely spaced dates can slow down a tab.

## Privacy declaration / Приватность

Заявка должна соответствовать полю `browser_specific_settings.gecko.data_collection_permissions` в манифесте. Предварительная декларация для проверки перед подачей приведена ниже.

```json
{
  "data_collection_permissions": {
    "required": ["none"]
  }
}
```

**RU.** FakeTL хранит настройки, заданные пользователем домены и язык интерфейса в локальном хранилище расширения. Для фильтрации адреса обрабатываются на устройстве. При добавлении текущего сайта сохраняется домен после сохранения профиля. Журнал посещённых URL не ведётся. Нет аналитики, телеметрии или отправки данных разработчику. Сайт видит применённые значения JavaScript, а получатель подходящего запроса видит выбранный язык в Accept-Language.

**EN.** FakeTL keeps settings, user-selected domains and popup language in local extension storage. Addresses are processed on the device to match site rules. Adding the current site stores its domain when the profile is saved. FakeTL keeps no browsing URL log and sends no analytics, telemetry or user data to the developer. Websites can observe the applied JavaScript values. Matching requests carry the selected Accept-Language header to their intended destinations.

## Permission justification

| Permission | Purpose and scope |
| --- | --- |
| `storage` | Persist the profile, site rules, popup language and local recovery state in storage.local. |
| `webRequest` | Inspect outgoing request headers and the available frame context to determine whether the profile applies to the top-level site. |
| `webRequestBlocking` | Return modified headers synchronously from onBeforeSendHeaders, replacing Accept-Language before a matching request leaves Firefox. The listener is removed when spoofing is turned off. |
| `http://*/*` | Run the profile at document start and apply request rules to matching HTTP pages, frames and resources, including local development sites. |
| `https://*/*` | Provide the same page and header behavior for HTTPS destinations. Users can enable any domain or use an exclusion list, so the domain set is not fixed at build time. |

## Notes for Mozilla reviewers

- The Firefox package is MV2. Its persistent background page owns the dynamic registration handle and blocking listener. [Page registration](../platform/firefox/page.js) calls `browser.contentScripts.register` with `world: "MAIN"`, `runAt: "document_start"` and `allFrames: true`. The profile must be available to the website’s first inline script in its own JavaScript world. An isolated content script cannot change the objects that page code reads.
- FakeTL is not a user script manager. It executes one bundled implementation. Users supply settings, never JavaScript. Firefox does not request `userScripts`. The Chromium activation file and adapter are excluded from the XPI.
- The only source fetch in the Firefox registration path reads `runtime.getURL('main.js')` inside the package. [Profile generation](../core/profile-source.js) substitutes serialized, validated settings and a fixed Firefox flag into the bundled source. There is no remote code, downloaded configuration or user-provided executable text. The page script receives profile data, including site rules, without privileged extension APIs.
- [Header handling](../platform/firefox/network.js) uses request metadata in memory and returns a replacement header list. It keeps no request history. The [popup adapter](../platform/ui-api.js) derives the active hostname locally. The user’s domain list is configuration, separate from browsing history.
- [Reproduce the unsigned XPI](packaging.md#reproduce-the-unsigned-firefox-xpi) from the supplied source tree. No transpiler or dependency installation is required. The [candidate report](stage-10.md) records the unsigned SHA-256. Tests, development fixtures, diagnostics and screenshots are excluded.
- To test, use a clean profile and an ordinary HTTP(S) page under your control. Select French (fr-FR, fr) and Asia/Tokyo, save and reload. Check navigator.language, Intl.DateTimeFormat().resolvedOptions().timeZone and the outgoing Accept-Language header. Exclude the top domain, save and reload to confirm native values. Remove the exclusion, turn spoofing off, save and reload again. No account or credentials are needed.

Перед фактической подачей приложить исходники именно проверенной ревизии. Не объявлять проверенной постоянную установку на Stable до отдельного испытания подписанного пакета.

## Короткие заметки для формы AMO

```text
All paths start at the root of the attached source archive.

Firefox MV2 uses a persistent background page to manage registrations and header changes. In platform/firefox/page.js, contentScripts.register runs bundled main.js in MAIN at document_start so the first page script sees the chosen profile. Users supply settings only, so userScripts is unnecessary. core/profile-source.js embeds validated settings. No remote code is loaded.

platform/firefox/network.js changes Accept-Language in memory. FakeTL stores settings locally and keeps no URL logs or telemetry.

To reproduce the unsigned XPI with Python 3.11+ (docs/packaging.md), run from the source root:
python tools/package.py --target firefox
python tools/package.py --target firefox --verify
Compare the SHA-256 of dist/FakeTL-2.0.0-firefox.xpi with docs/stage-10.md.
```
