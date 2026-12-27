# FakeTL · FakeTimeLanguage 2.0.0

**Beta / RC · локальная сборка / local build** · Chromium 145+ (MV3) · Firefox 153 ESR+ (MV2)

[Русский](#русский) · [English](#english) · [Сборка / Build](#build) · [Changelog](CHANGELOG.md) · [Матрица / Compatibility](docs/compatibility.md) · [CI](https://github.com/rufpus/faketl/actions/workflows/ci.yml)

## Русский

FakeTL задаёт язык и часовой пояс для обычных веб-страниц. Профиль влияет на `navigator.language`, `navigator.languages`, локальное время в `Date`, настройки по умолчанию в поддерживаемых `Intl` и заголовок `Accept-Language`. Интерфейс браузера, системные часы, IP и геолокация остаются прежними.

**2.0.0 ещё не опубликована.** Для локальной проверки [соберите пакеты](#build). [Выпущенная версия 1.3.1](https://github.com/rufpus/faketl/releases/tag/v1.3.1) предназначена только для Chromium.

### Установка

**Chromium 145+.** Распакуйте `dist/FakeTL-2.0.0-chromium.zip` в отдельную папку. В Chrome откройте `chrome://extensions`, включите режим разработчика, нажмите «Загрузить распакованное расширение» и выберите папку с `manifest.json`. Оставьте её на диске. В карточке FakeTL откройте «Подробнее», включите «Разрешить пользовательские скрипты» и проверьте доступ к сайтам.

**Обновление с 1.x.** Замените файлы в прежней папке и перезагрузите расширение без удаления. Так сохраняются ID и данные профиля. Проверены переходы с 1.3.0 и 1.3.1. Откройте FakeTL, дождитесь проверки скрипта и сети, затем перезагрузите вкладки. Выключенный профиль остаётся выключенным.

**Firefox 153 ESR+.** Для временной проверки откройте `about:debugging#/runtime/this-firefox`, выберите «Загрузить временное дополнение» и укажите `dist/FakeTL-2.0.0-firefox.xpi`. Это неподписанная сборка. Доступ к пользовательским скриптам в Firefox не требуется.

Проверены Chrome for Testing 145 и 159, Firefox 153.0 ESR и 162.0.2 Stable. Производные браузеры поддерживаются экспериментально. В Edge 159 на Windows прошли загрузка расширения, переключение языка popup, OFF → ON → OFF, проверка JS и заголовка. Brave, Vivaldi, LibreWolf, Waterfox и Zen не проверялись. Safari и мобильные браузеры вне области 2.0.0.

### Настройка

- **Язык и время**. По умолчанию подмена включена, зона `UTC`, языки `en-US`, `en`. Для постоянного UTC+0 выбирайте `UTC`. У `Europe/London` смещение меняется летом. Поиск работает по городу и имени зоны IANA.
- **Основной язык сайта** идёт первым. Укажите дополнительные языки в порядке предпочтения, до 10 тегов BCP 47 всего. Начальный профиль отправляет `Accept-Language: en-US,en;q=0.9`. Флаг сразу меняет только язык окна FakeTL.
- **Сайты**. Выберите **Везде, кроме списка** или **Только на сайтах из списка**. Введите до 100 доменов или HTTP(S)-адресов, по одному в строке. Можно нажать **Добавить текущий сайт**. Пустой список в первом режиме разрешает все доступные сайты, во втором исключает все.
- Правило относится к **сайту в адресной строке**, включая доступные ему фреймы и сетевые запросы. Запись `example.com` охватывает `news.example.com` на любом порту и пути. При открытии фрейма в отдельной вкладке браузер оценивает его собственный домен.
- Для выключения снимите **Подмена данных**, нажмите **Сохранить** и перезагрузите вкладки. Перезагрузка нужна после каждого изменения профиля или списка сайтов, поскольку внедрённый код живёт до смены документа.

### Диагностика

- При значке `!` проверьте состояния скрипта и сети по отдельности. В Chromium отзыв `userScripts` оставляет исходные значения JS, но сетевое правило может продолжать менять заголовок. Для полного отключения выключите профиль и сохраните. После возврата доступа откройте FakeTL и перезагрузите страницы.
- При сбое записи OFF повторите сохранение. После перезапуска возможен возврат прежнего профиля. При восстановлении повреждённых настроек проверьте поля перед сохранением. При неизвестной версии хранилища сохранение заблокировано.
- Если сайт показывает другие значения, проверьте режим списка, верхний домен и доступ расширения. Кнопка «Перезагрузить» обновляет только текущую вкладку.

### Ограничения Firefox

- **F03.** Вкладка может восстановиться до готовности профиля. Если остались исходные язык или время, перезагрузите вкладку. Устаревший профиль не применяется.
- **F06.** Вложенный iframe с `referrerpolicy="no-referrer"` может скрывать верхний origin. При непустом списке сайтов и неизвестном origin JS пропускает подмену. Сетевой API может видеть верхний домен и менять `Accept-Language`.
- **F08.** Постоянная установка проверена только в тестовом профиле ESR. На Stable временная установка исчезает после перезапуска. Постоянная установка подписанного XPI ещё не проверена.
- **Большие серии дат.** При включённом профиле синхронное чтение 100 000 дат с шагом восемь суток заняло по медиане 1 647 мс на ESR и 633 мс на Stable. Вкладка может временно перестать отвечать. Это [стресс-тест](docs/stage-9.md), а не время загрузки обычной страницы. Оптимизация отложена до 2.0.1 или 2.1.0.

### Приватность и границы действия

Профиль, список доменов и язык окна хранятся локально. FakeTL не ведёт журнал посещённых URL, не загружает удалённый код и не отправляет телеметрию. Адрес текущей вкладки используется для определения домена. Сайт видит выбранные значения и может обнаружить подмену. FakeTL не гарантирует анонимность.

Явно заданные локали и зоны имеют приоритет. UTC-методы и временные метки сохраняются. Подмена не распространяется на JavaScript рабочих потоков, включая Service Worker, `Temporal`, системные элементы ввода дат и защищённые страницы браузера. Доступ к изолированным фреймам ограничен. Ответ из кеша может не обращаться к сети.

### Лицензия

FakeTL распространяется по лицензии **MIT + No Capture License (MITNC-1.1)**. Полный текст приведён в [LICENSE](LICENSE).

## English

FakeTL sets the language and time zone that regular websites see. A profile affects `navigator.language`, `navigator.languages`, local `Date` operations, supported `Intl` defaults and the `Accept-Language` header. Your browser interface, system clock, IP address and location stay unchanged.

**2.0.0 has not been published.** [Build the packages](#build) for local testing. The [published 1.3.1 release](https://github.com/rufpus/faketl/releases/tag/v1.3.1) is Chromium-only.

### Install

**Chromium 145+.** Extract `dist/FakeTL-2.0.0-chromium.zip` into a dedicated folder. In Chrome open `chrome://extensions`, enable Developer mode, select **Load unpacked** and choose the folder containing `manifest.json`. Keep the folder on disk. In FakeTL’s **Details**, enable **Allow User Scripts** and check site access.

**Upgrading from 1.x.** Replace the files in the same directory and reload the extension without removing it. This preserves the ID and settings. Upgrades from 1.3.0 and 1.3.1 were tested. Open FakeTL, wait for script and network verification, then reload existing tabs. A disabled profile stays off.

**Firefox 153 ESR+.** Open `about:debugging#/runtime/this-firefox`, select **Load Temporary Add-on** and choose `dist/FakeTL-2.0.0-firefox.xpi`. The local package is unsigned. Firefox does not need the Chromium user scripts toggle.

Tested on Chrome for Testing 145 and 159, Firefox 153.0 ESR and 162.0.2 Stable. Derivatives are experimental. Edge 159 on Windows passed a smoke test covering loading, popup language, OFF → ON → OFF, JavaScript and the HTTP header. Brave, Vivaldi, LibreWolf, Waterfox and Zen were not tested. Safari and mobile browsers are outside the scope of 2.0.0.

### Configure

- **Language & time**. Spoofing starts enabled with `UTC` and `en-US`, `en`. Choose `UTC` for a constant zero offset. `Europe/London` changes in summer. Search by city or IANA identifier.
- **Primary website language** comes first. Add other languages in preference order, up to 10 BCP 47 tags in total. The default header is `Accept-Language: en-US,en;q=0.9`. Clicking a flag immediately changes only the popup language.
- **Websites**. Choose **Everywhere except the list** or **Only websites in the list**. Type up to 100 domains or HTTP(S) URLs, one per line, or click **Add current website**. An empty exclusion list allows all accessible sites. An empty inclusion list allows none.
- Rules follow **the site in the address bar**, including accessible frames and network requests. The entry `example.com` covers `news.example.com` on any port or path. Opening a frame in a separate tab makes its own domain the top-level site.
- To disable, switch **Data spoofing** off, **Save**, then reload your tabs. Reload after any profile or site list change because injected code lasts for the life of the document.

### Troubleshooting

- For a `!` badge, check the page script and network status separately. Revoking Chromium `userScripts` access leaves native JS values but the network rule may still change the header. To disable both, turn spoofing off and save. After restoring access, open FakeTL and reload the pages.
- If saving OFF fails, retry. A previous profile may return after restart. Review recovered settings before saving. An unknown storage version blocks saving.
- For unexpected values, check the top-level domain, list mode and site access. **Reload page** refreshes only the current tab.

### Firefox limitations

- **F03.** Firefox may restore a tab before the profile is ready. Reload it if the original language or time remains. A stale profile is not applied.
- **F06.** A nested iframe with `referrerpolicy="no-referrer"` may hide the top origin. With a non-empty site list and unknown origin, JS skips spoofing. The network API may still know the top domain and change `Accept-Language`.
- **F08.** Persistent installation was tested only in an ESR test profile. Temporary installs disappear on restart in Stable. Persistent installation of a signed XPI remains unverified.
- **Large date series.** With spoofing on, a synchronous loop over 100,000 dates eight days apart took a median of 1,647 ms on ESR and 633 ms on Stable. The tab can become unresponsive during this [stress test](docs/stage-9.md). These times do not represent normal page loads. Optimization is deferred to 2.0.1 or 2.1.0.

### Privacy and scope

The profile, site list and popup language stay in local storage. FakeTL keeps no browsing URL log, loads no remote code and sends no telemetry. The current tab address is used to identify the domain. Websites receive the selected values and may detect the overrides. FakeTL does not guarantee anonymity.

Explicit locales and time zones take priority. Timestamps and UTC methods are preserved. Worker JavaScript including Service Workers, `Temporal`, native date inputs and protected browser pages are outside scope. Isolated frames may be inaccessible. Cached responses may bypass the network.

### License

FakeTL is licensed under the **MIT + No Capture License (MITNC-1.1)**. See [LICENSE](LICENSE) for the full terms.

## Build

Из корня проекта с Python 3.11+. Сборщик и npm для упаковки не нужны. / Run from the project root with Python 3.11+. Packaging requires neither npm nor a bundler.

```sh
python tools/package.py --target all
python tools/package.py --target all --verify
```

Для модульных тестов / For unit tests (Node.js 22.13+)

```sh
npm ci --ignore-scripts
python tools/check.py unit
```

[Воспроизводимая сборка / Reproducible build](docs/packaging.md) · [CI](docs/stage-8.md) · [RC checklist](docs/rc-checklist.md) · [Performance](docs/stage-9.md) · [Previous measurements](docs/performance.md)
