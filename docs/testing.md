# Проверка FakeTL / Testing FakeTL

[Русский](#русский) · [English](#english) · [README](../README.md)

## Русский

### Матрица

| Команда из корня | Среда | Что проверяет |
| --- | --- | --- |
| `python tools/check.py unit` | CI Ubuntu 24.04, Node 24, Python 3.13 | Модульные тесты, имитации API Chrome, целостность и воспроизводимость ZIP |
| `python tools/check.py win145` | CI Windows Server 2022 x64 и локальная Windows 11 | Chrome for Testing 145.0.7632.117, минимальная основная версия из manifest |
| `python tools/check.py linux159` | CI Ubuntu 24.04 x64 | Chrome for Testing 159.0.8154.112 |
| `python tools/check.py win159` | Дополнительно, Windows x64 | Chrome for Testing 159.0.8154.112 |

Сначала выполните `npm ci --ignore-scripts`. Для Linux нужны `unzip` и системные библиотеки Chrome. [Раннер](../tools/check.py) загружает архив Google для нужной ОС и проверяет SHA-256. Чтобы использовать уже установленную **ту же сборку**, добавьте `--installed "путь/к/chrome.exe"`. В этом режиме проверяется версия запущенного браузера, но происхождение файла проверяете вы. Изменения в рабочем дереве видны модульным тестам. Для интеграции сначала зафиксируйте код расширения в Git.

**Два уровня проверки.** Node.js проверяет Date, переходы DST, Intl, правила доменов, интерфейс и отказы хранилища, DNR и userScripts с имитациями. Python проверяет упаковку. В браузерных заданиях Playwright управляет настоящим Chrome for Testing в режиме headless. Загружается проверенный [ZIP из HEAD](packaging.md) после распаковки, используется одноразовый профиль, доступ включается в `chrome://extensions`. Язык и время браузера не эмулируются. Тесты требуют активной регистрации и фактического заголовка на локальном HTTP-сервере.

<details>
<summary>Ожидаемые результаты восстановления и проверки фреймов</summary>

1. [Проверка Chrome](../tests/chrome.mjs) снимает исходные значения, проверяет первый inline-скрипт, навигацию, iframe и fetch. После отзыва доступа и сохранения выключения DNR должен исчезнуть. Уже открытая страница сохраняет подмену до перезагрузки. Возврат разрешения не должен активировать старый профиль. Отдельный сценарий сохраняет правку уже включённого профиля без доступа и проверяет её после возврата доступа и перезапуска.
2. В хранилище тестового профиля записываются старые настройки без полей списка, конфликтующая незавершённая запись и признак ошибки. Оставляются японское сетевое правило и регистрация со старым исключением. После пробуждения worker ожидается нормализованный французский профиль Нью-Йорка либо полное выключение. На каждую из трёх регистраций ожидается ровно один экземпляр либо ноль. Повторная остановка worker и перезапуск браузера не должны менять результат.
3. [Дифференциальная проверка](../tests/intl-frames.mjs) получает эталон в документе с выключенной подменой. Для отсутствующих параметров в эталон явно передаются `tr-TR` и `America/New_York`. Сравниваются 52 группы в верхнем и стороннем фреймах, включая конструкторы, части и диапазоны, явные параметры, ошибки, побочные эффекты, пределы Date и обе границы DST.
4. Верхний сайт `127.0.0.1` определяет режим всего дерева. Включение только `127.0.0.1` или исключение `localhost` даёт подмену. Обратные варианты сохраняют исходные значения. Обязательны обычный, сторонний, вложенный и динамический iframe, навигация, удаление и повторное создание. Проверяются ранний код HTTP и srcdoc, живая конфигурация about:blank, передача Date через postMessage и вызовы между контекстами. Отсутствие фрейма или ответа считается ошибкой.

</details>

### Условие слияния

[Правило main](https://github.com/rufpus/faketl/rules/30364304) требует PR с актуальной базой и результатом **FakeTL required CI** от GitHub Actions. [CI](../.github/workflows/ci.yml) слушает PR в main, push в main и `merge_group.checks_requested`. Последнее событие поддерживает очередь, если её включат. [Три задания](../.github/workflows/check.yml) ограничены 18 минутами каждое. Итоговая проверка за 3 минуты требует успеха и подтверждения полного выполнения каждого набора. Пропуск, отмена, тайм-аут или ошибка не должны разрешать слияние. Для примера сравните [падение](https://github.com/rufpus/faketl/actions/runs/51439750549) и [успешный повтор](https://github.com/rufpus/faketl/actions/runs/51440032236).

Журналы находятся в `dist/diagnostics/`. При сбое браузерного сценария там могут быть стек и снимки страниц. При ошибке CI загружает доступную диагностику на 7 дней. Смотрите также журнал шага, особенно при сбое загрузки Chrome. При повторном запуске скопируйте нужные логи заранее.

<details>
<summary>Ручная проверка обновления с прежнего пакета</summary>

Автоматический сценарий воспроизводит старое состояние в реальных API. Обновление установленного старого пакета на месте проверяется отдельно. Используйте только новый профиль Chrome без синхронизации.

1. Загрузите распакованный v1.3.0 и разрешите пользовательские скрипты. Сохраните профиль с другой зоной и языком. Запишите ID расширения. Закройте Chrome.
2. Замените файлы расширения в той же тестовой папке распакованным кандидатом. Заново откройте профиль, перезагрузите расширение в `chrome://extensions` и проверьте ID и доступ. Откройте FakeTL, сравните настройки и перезагрузите сайт.
3. Повторите в другом чистом профиле, сохранив выключение в прежней версии после отзыва доступа. Верните разрешение уже в новой версии, откройте FakeTL и перезапустите Chrome. Скрипт и сеть должны оставаться выключенными. Отметьте отдельно поведение первой навигации до проверки состояния.

Эти действия не воспроизводят доставку из магазина. Корпоративные политики, защищённые страницы, HTTPS, непрозрачные sandbox/data и blob-фреймы проверками выше не подтверждены.

</details>

## English

### Matrix

Install dependencies with `npm ci --ignore-scripts`. Run `python tools/check.py` followed by a suite name.

| Suite | Environment | Coverage |
| --- | --- | --- |
| `unit` | CI Ubuntu 24.04, Node 24, Python 3.13 | Node unit tests and Chrome API simulations, Python packaging tests |
| `win145` | CI Windows Server 2022 x64 and local Windows 11 | Chrome for Testing 145.0.7632.117, minimum manifest major |
| `linux159` | CI Ubuntu 24.04 x64 | Chrome for Testing 159.0.8154.112 |
| `win159` | Optional Windows x64 | Chrome for Testing 159.0.8154.112 |

Linux needs `unzip` and Chrome system libraries. The [runner](../tools/check.py) downloads Google’s pinned archive and checks SHA-256. With `--installed "path/to/chrome.exe"` it checks the actual browser version and leaves executable provenance to you. Unit tests use workspace files. Commit extension changes before browser runs.

Node covers Date, DST, Intl, site rules, UI and simulated storage, DNR and userScripts failures. Python checks packaging. Playwright drives real headless Chrome for Testing with a temporary profile and the extracted [verified HEAD package](packaging.md). It enables user scripts in `chrome://extensions` and checks registrations and real local HTTP headers without locale or time zone emulation.

<details>
<summary>Recovery and frame expectations</summary>

- [Chrome integration](../tests/chrome.mjs) checks first inline script, navigation, frames and fetch. Saving off after revocation must remove DNR. The open page keeps its overrides until reload. Restoring access must keep the saved off state. A separate case checks deferred edits to an active profile after permission restoration and browser restart.
- A real profile is seeded with missing site fields, a conflicting pending edit, an error, a Japanese rule and stale script exclusions. Worker startup must restore normalized French and New York settings or preserve off. Expect one script, activation registration and rule each when active and zero when off. Restarting the worker again and restarting Chrome must leave the same state.
- [Intl comparisons](../tests/intl-frames.mjs) take a native reference with spoofing off and explicitly supply missing defaults for `tr-TR` and `America/New_York`. Compare 52 groups in the top and cross-origin frame including constructors, parts, ranges, explicit settings, exceptions, side effects, Date limits and DST boundaries.
- The top site is `127.0.0.1`. Including it or excluding `localhost` applies the profile throughout the tree. The inverse preserves native values. Require same-origin, cross-origin, nested, dynamic, navigated and recreated frames. Check the first inline script in HTTP and srcdoc documents, live about:blank values, Date messaging and cross-realm calls. Missing frames or replies fail the run.

</details>

### Merge requirement

The [main ruleset](https://github.com/rufpus/faketl/rules/30364304) requires an up-to-date PR and **FakeTL required CI** from GitHub Actions. The [workflow](../.github/workflows/ci.yml) runs on PRs targeting main, pushes to main and merge queue checks if enabled. Each [suite](../.github/workflows/check.yml) has 18 minutes. The final job has 3 minutes and requires successful results and explicit completion outputs for all three. Failure, skip, cancellation or timeout cannot provide that confirmation. Compare the [failed run](https://github.com/rufpus/faketl/actions/runs/51439750549) with the [passing run](https://github.com/rufpus/faketl/actions/runs/51440032236).

Check step logs and `dist/diagnostics/` for logs, errors and available screenshots. CI retains available failure artifacts for 7 days. Copy local diagnostics before rerunning.

<details>
<summary>Manual upgrade from a previous package</summary>

The automated profile fixture seeds old state using real APIs. To test an actual unpacked upgrade separately, use a fresh unsynced Chrome profile.

1. Load unpacked v1.3.0, grant user scripts, save a distinct zone and language, record the extension ID and close Chrome.
2. Replace the files in the same test directory with the extracted candidate. Reopen the profile and reload the extension at `chrome://extensions`. Verify ID, permissions and saved settings. Reload the site.
3. Repeat in another clean profile after revoking permission and saving off in the old version. Restore permission in the new version, open FakeTL and restart Chrome. Both script and network should stay off. Record the first navigation before reconciliation separately.

These steps do not reproduce store delivery. Enterprise policies, protected pages, HTTPS, opaque sandbox/data and blob frames are outside this automated matrix.

</details>