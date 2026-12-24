# FakeTL · FakeTimeLanguage

[![CI · main](https://github.com/rufpus/faketl/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/rufpus/faketl/actions/workflows/ci.yml) **Chrome 145+** · Manifest V3 · [FakeTL 1.3.1](https://github.com/rufpus/faketl/releases/tag/v1.3.1)

**[Скачать / Download ZIP](https://github.com/rufpus/faketl/releases/download/v1.3.1/FakeTL-1.3.1.zip)** · [SHA-256](https://github.com/rufpus/faketl/releases/download/v1.3.1/FakeTL-1.3.1.zip.sha256) · [История изменений / Changelog](CHANGELOG.md)

[Русский](#русский) · [Установка](#установка) · [Настройка](#настройка) · [Диагностика](#диагностика) · [Разработка](#разработка)<br>
[English](#english) · [Install](#install) · [Configure](#configure) · [Troubleshooting](#troubleshooting) · [Development](#development)

## Русский

FakeTL задаёт язык и часовой пояс, которые видят обычные веб-страницы. Можно выбрать единый профиль для всех сайтов, добавить исключения или включить его только для нескольких доменов. Язык Chrome, системное время, IP и геолокация остаются прежними.

### Установка

1. Скачайте [FakeTL-1.3.1.zip](https://github.com/rufpus/faketl/releases/download/v1.3.1/FakeTL-1.3.1.zip) и распакуйте его в отдельную папку. Требуется **Chrome 145 или новее** для фильтров [сетевых правил](https://developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest) по домену верхней страницы.
2. Откройте `chrome://extensions`, включите **Режим разработчика**, нажмите **Загрузить распакованное расширение** и выберите папку с `manifest.json`. Оставьте папку на диске.
3. В карточке FakeTL откройте **Подробнее → Разрешить пользовательские скрипты**. Убедитесь, что Chrome разрешает расширению работать на нужных сайтах.
4. Откройте FakeTL, проверьте профиль и нажмите **Сохранить**. Перезагрузите уже открытые страницы. Кнопка **Перезагрузить** обновляет только текущую вкладку.

### Настройка

<img src="docs/screenshots/profile-ru.png" width="320" alt="Язык и время в FakeTL"> <img src="docs/screenshots/websites-ru.png" width="320" alt="Два исключения на вкладке Сайты">

- **Язык и время**. По умолчанию подмена включена, зона `UTC`, языки `en-US`, `en`. Для постоянного UTC+0 выбирайте `UTC`. У `Europe/London` смещение меняется летом. Поиск работает по городу и имени зоны IANA.
- **Основной язык сайта** идёт первым. Укажите дополнительные языки в порядке предпочтения, до 10 тегов BCP 47 всего. Начальный профиль отправляет `Accept-Language: en-US,en;q=0.9`. Флаг сразу меняет только язык окна FakeTL.
- **Сайты**. Выберите **Везде, кроме списка** или **Только на сайтах из списка**. Введите до 100 доменов или HTTP(S)-адресов, по одному в строке. Можно нажать **Добавить текущий сайт**. Пустой список в первом режиме разрешает все доступные сайты, во втором исключает все.
- Правило относится к **сайту в адресной строке**, включая доступные ему фреймы и сетевые запросы. Запись `example.com` охватывает `news.example.com` на любом порту и пути. При открытии фрейма в отдельной вкладке Chrome оценивает его собственный домен.
- Для выключения снимите **Подмена данных**, нажмите **Сохранить** и перезагрузите вкладки. Перезагрузка нужна после каждого изменения профиля или списка сайтов, поскольку внедрённый код живёт до смены документа.

### Диагностика

| Что видно | Что сделать |
| --- | --- |
| Значок `!`, «нет данных» или частичное применение | Проверьте отдельно «Скрипт страницы» и «Сеть». Сохранённый профиль показывает выбор пользователя. Проверьте разрешения и повторите сохранение. |
| Доступ к пользовательским скриптам отозван | Для отключения выключите подмену в FakeTL и сохраните. Сам отзыв доступа может оставить сетевое правило. Даже без доступа расширение пытается отдельно удалить его и закрыть запуск скрипта. |
| Доступ возвращён | Откройте FakeTL и дождитесь проверки. При запуске фонового обработчика и открытии окна расширение сверяет регистрации с последним сохранённым профилем. Сохранённое выключение остаётся в силе. Перезагрузите страницы. |
| Профиль не совпадает с сайтом | Проверьте домен верхней страницы, режим списка, доступ к сайту и другие расширения. После ошибки хранилища повторно сохраните профиль и проверьте его после перезапуска. |

Если доступ пропал при редактировании уже включённого профиля, FakeTL может сохранить изменения для повторного применения после возврата доступа. Включение из выключенного состояния без доступа потребуется повторить вручную. Перед важной навигацией дождитесь подтверждения. Первая загрузка после обновления или запуска Chrome иногда опережает восстановление.

**Обновление с 1.3.0.** Оставьте режим разработчика включённым, замените файлы в той же папке и перезагрузите расширение в `chrome://extensions`. Не удаляйте его, чтобы сохранить ID и профиль. Откройте FakeTL, дождитесь проверки скрипта и сети и перезагрузите вкладки. Сразу после обновления заголовок может уже действовать, пока JavaScript ещё видит исходные значения.

**Зачем добавлено [scripting](https://developer.chrome.com/docs/extensions/reference/api/scripting)**

Если доступ к `userScripts` отозван, FakeTL не может удалить старую регистрацию через этот API. Поэтому фоновый обработчик отдельно регистрирует и снимает локальный файл `permit.js`. Без него новый скрипт профиля не запускает подмену на HTTP(S)-странице. Доступ к сайтам не расширился. Файл запускается в начале загрузки доступных HTTP(S)-страниц и фреймов, включая исключённые сайты. Сам профиль применяет список доменов. Файл не содержит список или настройки и не запрашивает данные у сайта. Это не защита от вмешательства кода самой страницы.

<details>
<summary>Какие данные меняются, зачем нужны разрешения и где есть ограничения</summary>

- `storage` хранит профиль и язык интерфейса локально. Доступ к HTTP/HTTPS нужен для работы на страницах и во фреймах. `declarativeNetRequestWithHostAccess` меняет сетевой заголовок. Ответ из CacheStorage может не обращаться к сети.
- [userScripts](https://developer.chrome.com/docs/extensions/reference/api/userScripts) передаёт заранее сохранённый профиль в контекст страницы при `document_start`. Старые регистрации без проверки активации требуют завершения миграции. Изменения хранилища и регистраций не атомарны.
- Меняются `navigator.language(s)`, локаль по умолчанию в поддерживаемых `Intl`, локальные операции `Date` и методы форматирования. Явные локали и зоны имеют приоритет. Сохраняются timestamps и UTC-методы. Для местного времени используйте ISO с `T` без зоны или числовой конструктор. Нестандартные строки разбирает Chrome. Исторические смещения зависят от ICU.
- Вне покрытия остаются JavaScript рабочих потоков, включая Service Worker, `Temporal`, системные элементы ввода дат, служебные страницы и магазин Chrome. Доступ к непрозрачным и изолированным фреймам ограничен. Синхронное чтение только что созданного пустого фрейма может опередить внедрение.
- Код страницы может обнаружить или изменить подмену. FakeTL не обеспечивает анонимность. Расширение не загружает удалённый код и не отправляет телеметрию.

</details>

### Разработка

Нужны Git, Node.js 22.13+ и Python 3.11+. Само расширение работает без сборщика. Команды выполняются из корня проекта. Браузерные проверки загружают распакованный ZIP из **коммита HEAD** в отдельный профиль Chrome for Testing.

```sh
npm ci --ignore-scripts
python tools/check.py unit
python tools/check.py win145
python tools/package.py HEAD
python tools/package.py HEAD --verify
```

В Linux замените `win145` на `linux159`. Для Windows дополнительно доступен `win159`. Обязательный результат **FakeTL required CI** объединяет модульные проверки, упаковку, Windows Chrome 145 и Linux Chrome 159. Значок наверху относится к `main`.

[Матрица и сценарии](docs/testing.md) · [Замеры календаря и графика](docs/performance.md) · [Упаковка](docs/packaging.md)

## English

FakeTL changes the language and time zone exposed to regular websites. Use one profile everywhere, exclude specific domains or enable it only on selected sites. Chrome’s interface, your system clock, IP address and location stay unchanged.

### Install

1. Download [FakeTL-1.3.1.zip](https://github.com/rufpus/faketl/releases/download/v1.3.1/FakeTL-1.3.1.zip) and extract it into a dedicated folder. Use **Chrome 145 or later** for [network rules](https://developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest) scoped to the top-level domain.
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and select the folder containing `manifest.json`. Keep the folder on disk.
3. In FakeTL’s **Details**, turn on **Allow User Scripts**. Check that Chrome allows site access where needed.
4. Open FakeTL, check your profile and click **Save**. Reload existing pages. **Reload page** refreshes just the current tab.

### Configure

<img src="docs/screenshots/profile-en.png" width="320" alt="FakeTL language and time settings"> <img src="docs/screenshots/websites-en.png" width="320" alt="Two excluded domains on the Websites tab">

- **Language & time**. Spoofing starts enabled with `UTC` and `en-US`, `en`. Choose `UTC` for a constant zero offset. `Europe/London` changes in summer. Search by city or IANA identifier.
- **Primary website language** comes first. Add other languages in preference order, up to 10 BCP 47 tags in total. The default header is `Accept-Language: en-US,en;q=0.9`. Clicking a flag immediately changes only the popup language.
- **Websites**. Choose **Everywhere except the list** or **Only websites in the list**. Type up to 100 domains or HTTP(S) URLs, one per line, or click **Add current website**. An empty exclusion list allows all accessible sites. An empty inclusion list allows none.
- Rules follow **the site in the address bar**, including accessible frames and network requests. The entry `example.com` covers `news.example.com` on any port or path. Opening a frame in a separate tab makes its own domain the top-level site.
- To disable, switch **Data spoofing** off, **Save**, then reload your tabs. Reload after any profile or site list change because injected code lasts for the life of the document.

### Troubleshooting

| Symptom | Action |
| --- | --- |
| `!` badge, unknown or partial state | Check page script and network status separately. The saved profile represents your selection. Check permissions and retry Save. |
| User scripts revoked | Switch spoofing off in FakeTL and save. Revocation alone may leave the network rule active. FakeTL independently tries to remove the rule and disable script activation. |
| Permission restored | Open FakeTL and wait for verification. Worker startup and popup checks reconcile registrations with the latest saved profile. A saved off state stays off. Reload pages. |
| Unexpected website values | Check the top-level domain, list mode, site access and other extensions. After a storage error, save again and verify after restarting Chrome. |

Edits to an already enabled profile may be saved for later application when access returns. If the profile was off, retry enabling it manually once access is back. Wait for confirmation before important navigation. The first load after startup or an update can precede recovery.

**Upgrading from 1.3.0.** Keep Developer mode enabled, replace the files in the same directory and reload the extension at `chrome://extensions`. Keep the extension installed to preserve its ID and settings. Open FakeTL, wait for script and network verification and reload your tabs. Immediately after an update the HTTP header may change before page JavaScript does.

**Why [scripting](https://developer.chrome.com/docs/extensions/reference/api/scripting) was added**

When `userScripts` access is revoked, FakeTL cannot use that API to unregister an old script. The background worker independently registers and removes the local `permit.js` file. Without it the new profile script does not activate overrides on HTTP(S) pages. Site permissions are unchanged. The file runs at document start in accessible HTTP(S) pages and frames, including excluded sites. The profile script applies the domain list. The activation file contains no list or settings and requests no site data. It cannot prevent interference from page code.

<details>
<summary>What changes, permissions and limits</summary>

- `storage` keeps settings and interface language locally. HTTP/HTTPS access covers pages and frames. `declarativeNetRequestWithHostAccess` sets the network header. CacheStorage responses may never reach the network.
- [userScripts](https://developer.chrome.com/docs/extensions/reference/api/userScripts) supplies a pre-registered profile in the page world at `document_start`. Older registrations without the activation check need migration. Storage and registration updates are not atomic.
- FakeTL adjusts `navigator.language(s)`, supported `Intl` defaults, local `Date` operations and locale formatting. Explicit locales and zones take priority. Timestamps and UTC methods are preserved. Use ISO with `T` and no offset or the numeric constructor for local times. Chrome parses nonstandard strings. Historical offsets depend on ICU.
- Worker JavaScript including Service Workers, `Temporal`, native date inputs, browser pages and the Chrome Web Store are outside scope. Opaque or isolated frames may be inaccessible. A synchronous read of a newly created empty frame can precede injection.
- Page code can detect or modify the overrides. FakeTL does not guarantee anonymity. The extension loads no remote code and sends no telemetry.

</details>

### Development

Use Git, Node.js 22.13+ and Python 3.11+. The extension needs no bundler. Run from the repository root. Browser tests load the unpacked ZIP built from **commit HEAD** in a separate Chrome for Testing profile.

```sh
npm ci --ignore-scripts
python tools/check.py unit
python tools/check.py win145
python tools/package.py HEAD
python tools/package.py HEAD --verify
```

Use `linux159` instead of `win145` on Linux. Windows also supports `win159`. **FakeTL required CI** aggregates unit tests, packaging, Windows Chrome 145 and Linux Chrome 159. The badge above tracks `main`.

[Test matrix and scenarios](docs/testing.md) · [Calendar and chart measurements](docs/performance.md) · [Packaging](docs/packaging.md)
