# Проверки FakeTL / Testing FakeTL

## Русский

Используйте Node.js 24 с полным ICU, Git и Python 3.11+. Выполняйте команды из корня проекта. Встроенному раннеру Node и тестам Python установка npm-пакетов не требуется.

```sh
npm test
python -m unittest discover -s tests -p "test_*.py"
npm run benchmark -- 9fe10d09067c0501dd3074ad18c5cf87b51c01e5
```

- **Node** сравнивает отдельные контексты V8 с нативным и подменённым Date. Переменная TZ меняется только в процессах Node для эталонных расчётов. Проверяются преобразования, ошибки, DST, границы, setters, UTC и правила доменов. Тесты popup и worker имитируют DOM, хранилище, DNR, сбои API, перезапуски и задержку ответа.
- **Python** проверяет сборку из зафиксированного Git-дерева, изменение рабочей копии, состав, подмену содержимого, manifest и сопроводительные файлы.
- **Микробенчмарк** сравнивает нативную реализацию, `main.js` из указанного коммита и рабочую копию. Укажите доступный локально SHA или уберите аргумент для запуска без базы. Один прогрев и пять измерений по 20 000 операций. Для каждого сценария сверяются суммы результатов. Используйте медианы на одной машине. Эти времена не прогнозируют скорость сайта.

Бюджет CI измеряет обращения к форматтеру без порога по миллисекундам. Для 20 000 последовательных секунд числового конструктора с `getHours()` в Нью-Йорке допускается 36 обращений. Это шесть часовых интервалов для каждого из трёх наборов моментов (за сутки до, через сутки, сам результат), по две границы. Для миллисекунд и расчётов UTC бюджет нулевой, для 512 разных обычных часов — 1024. Проверяются также повторные чтения, setters, DST и сохранение соседних записей после вытеснения. Кэш ограничен 256 часами UTC. При разных смещениях на границах часа переход ищется до секунды. Алгоритм опирается на данные IANA с одиночным переходом в рассматриваемом интервале ±24 часа и смещениями менее суток. Это не модель произвольных синтетических правил.

### Настоящий Chrome

Установите [Chrome for Testing](https://googlechromelabs.github.io/chrome-for-testing/) версии 145+ и задайте `CHROME_PATH` как полный путь к исполняемому файлу. Скрипт использует `--load-extension`. Для проверки [кандидата](packaging.md) замените `<SHA>` и версию в имени файла. Распаковывайте в новую пустую папку.

```sh
npm ci --ignore-scripts
python tools/package.py HEAD
python tools/package.py HEAD --verify
python -m zipfile -e dist/FakeTL-1.3.0-<SHA>.zip dist/unpacked
npm run chrome -- dist/unpacked
```

В PowerShell задайте, например, `$env:CHROME_PATH = 'C:\chrome-win64\chrome.exe'`. Для текущей рабочей копии запустите `npm run chrome`. Раннер создаёт и удаляет отдельный профиль браузера, открывает popup как страницу расширения и переключает реальное разрешение в chrome://extensions. Локальный HTTP-сервер слушает только 127.0.0.1 на случайном порту. Нужна доступность localhost по IPv4. Первый inline-скрипт страницы и iframe с другим origin проверяют JS. Сервер возвращает заголовки навигации и fetch. Playwright не эмулирует язык и часовой пояс. Проверяются остановка worker, повторный запуск браузера, отзыв и возврат разрешения, включение и выключение. Первый запрос после перезапуска и переход до открытия popup при возврате доступа регистрируются отдельно. До подтверждения профиля возможна рассинхронизация. Проверка требует автоматического восстановления при старте и очистки после открытия popup.

Workflow [FakeTL CI](../.github/workflows/ci.yml) запускает тесты и проверяет распакованный ZIP для push, pull request и merge queue. Все шаги обязательны для успешного задания. Чтобы запретить слияние при ошибке, в правилах ветки GitHub требуется назначить обязательной проверку **Tests and unpacked Chrome candidate** после первого запуска. Workflow не публикует файлы и не создаёт теги.

## English

Use Node 24 with full ICU, Git and Python 3.11+. Run the commands above from the project root. Node's built-in tests and Python tests require no npm dependencies. Node uses separate native and patched V8 contexts, changing TZ only for the Node reference. Coverage includes argument conversion, exceptions, DST, range limits, local setters, UTC and domain matching. Popup and worker tests simulate DOM, storage, permissions, DNR errors, restarts and delayed replies. Python tests cover pinned Git snapshots, manifest, file selection, altered bytes and sidecars.

The benchmark reads the baseline from a local Git commit. Omit the SHA to skip the baseline. Each case checks result sums and reports five samples of 20,000 operations after warm-up. Compare medians on the same machine. These timings do not predict website performance. CI counts formatter calls instead of setting a wall-clock threshold. The sequential constructor case allows 36 calls for six hours × three sets of instants × two endpoints. UTC and milliseconds require zero calls. The 512 distinct ordinary hours allow 1,024 calls. Tests also cover repeated access, setters, DST and eviction. The 256-entry UTC-hour cache locates transitions to the second. The algorithm assumes IANA offsets under one day and at most one transition within the ±24-hour search window.

For browser integration set `CHROME_PATH` to the executable of [Chrome for Testing](https://googlechromelabs.github.io/chrome-for-testing/) 145+. Use the second command block above, replacing the version and SHA with the [candidate](packaging.md) filename and extracting into an empty directory. Use `npm run chrome` for the checkout. The runner creates and removes a dedicated profile, opens the popup as an extension page and toggles real user script access. Its loopback server requires localhost over IPv4. The first inline scripts of the page and cross-origin iframe check JS. The server reports actual navigation and fetch headers. No locale or time zone emulation is used. The suite covers worker termination, browser restart, permission loss and restoration, enabling and disabling. It records the first restart navigation and the window before reopening the popup separately. It requires startup recovery without the popup and successful cleanup when the popup opens.

[FakeTL CI](../.github/workflows/ci.yml) requires every step on pushes, pull requests and merge queue events, including running the unpacked ZIP in Chrome. To block merging on failure, mark **Tests and unpacked Chrome candidate** as required in the GitHub branch rules after its first run. The workflow never publishes files or creates tags.
