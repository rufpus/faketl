# Календарь и график / Calendar and chart

[Русский](#русский) · [English](#english) · [Runner](../tests/perf/run.mjs) · [Workloads](../tests/perf/workload.js)

## Русский

**Локальные демонстрационные страницы** используют настоящие FullCalendar 6.1.19 и ECharts 5.6.0 из зафиксированных npm-зависимостей. Последние две строки таблицы относятся к синтетической нагрузке. Публичные сайты не измерялись.

Windows 11 Pro x64, сборка 26300, Core i5-14600KF, Node 24.22.1, Chrome for Testing 159.0.8154.112 headless, 1200 × 900. Реальное расширение в отдельном профиле. Сравниваются выключение в FakeTL и включение с `America/New_York`, `en-US, en`. В каждом запуске два прогревочных и шесть измеряемых парных повторов с чередованием порядка. Для каждой последовательности открывается новый документ.

### Медианы / Medians

В каждой паре **выкл. / вкл.** Время в мс от начала обработчика программного нажатия до второго requestAnimationFrame. Столбец CPU показывает изменение CDP TaskDuration на основном потоке вокруг операции. Интервал этого счётчика шире. Последний столбец содержит суммарное число пересекающихся с операцией длинных задач (от 50 мс) за шесть повторов по PerformanceObserver.

| Операция / Operation | 1.3.0 ms | Кандидат / Candidate ms | Candidate CPU ms | Candidate long tasks |
| --- | ---: | ---: | ---: | ---: |
| Март / Open March, 300 events | 34.05 / 40.35 | 35.65 / 40.10 | 36.73 / 41.70 | 1 / 0 |
| Апрель / Next month | 23.50 / 24.90 | 23.80 / 25.15 | 24.49 / 26.83 | 0 / 0 |
| График / Draw, 14 400 points | 12.80 / 12.55 | 13.50 / 12.90 | 13.98 / 13.47 | 0 / 0 |
| Обновление / Update | 12.85 / 12.25 | 10.05 / 9.65 | 9.77 / 10.99 | 0 / 0 |
| Группировка по дням / Group, 43 800 | 9.15 / 144.00 | 8.80 / 26.05 | 4.67 / 25.84 | 0 / 0 |
| Промахи / Cold, 100 000 | 7.30 / 302.00 | 8.10 / 93.30 | 4.29 / 93.29 | 0 / 6 |

Исходники расширения для таблицы — `2c9e49f` и `ecfa4da`. SHA-256 файла main.js кандидата — `d472137f1ea6edb9c468a3e5b93e6f247c3c240c041acb822c66b9d10e9896a2`. Использован контрольный повтор 1.3.0, проведённый сразу после кандидата. В предыдущей серии 1.3.0 даже выключенный календарь открывался за 67.95 мс, а холодная серия с подменой занимала 664.60 мс. Сравнивать её напрямую с кандидатом было бы слишком оптимистично.

**Что изменилось.** Группировка берёт показания через два часа и читает год, месяц и день. У прежней реализации во всех шести повторах с подменой были длинные задачи, у кандидата их не было. На промахах первый запрос к UTC-суткам теперь вычисляет только нужное смещение через привязанный форматтер Intl. Повторное чтение другой секунды уточняет границу перехода. Кэш хранит 256 суток с вытеснением старейшей записи. Предполагается максимум один переход за UTC-сутки.

Отдельный запуск после измерений добавляет счётчики во временную регистрацию MAIN. Шаг 8 суток от 1 января 2000 года даёт 100 000 различных дат для getHours. В обеих версиях подтверждено 100 000 промахов и сумма 765135. Число вызовов readOffset снизилось с 200 000 до 100 000. Даже после ускорения медиана длинной задачи составила 90.5 мс. Малые различия на графике укладываются в разброс. Эти интервалы не измеряют полную задержку ввода и вывод пикселей на экран.

### Повторение / Reproduction

Из корня после `npm ci --ignore-scripts` и `python tools/check.py win159` в PowerShell. Для исходной версии укажите распакованный ZIP v1.3.0 в отдельной папке. Используйте тот же браузер и раннер для обоих запусков.

```powershell
$env:CHROME_PATH = (Resolve-Path 'dist/win159/chrome-win64/chrome.exe').Path
$sha = git rev-parse HEAD
npm run perf -- dist/1.3.0/unpacked baseline
npm run perf -- "dist/unpacked/$sha/win159" candidate
```

Путь к браузеру при необходимости замените на собственный. В `dist/perf/<имя>.json` сохраняются среда, SHA-256 main.js, данные повторов, сводка и диагностическая проба. Повтор одинакового имени заменяет файл. Для микротеста Node доступна команда `npm run benchmark -- 2c9e49f` при наличии коммита. Время на конкретном компьютере не служит порогом CI.

## English

The table reports **off / on** medians for real FullCalendar 6.1.19 and ECharts 5.6.0 on local demo pages, followed by two synthetic workloads. No live third-party sites were timed. The test runs the extension in a temporary profile, toggling between disabled and New York with US English. Windows 11 Pro x64 build 26300, i5-14600KF, Node 24.22.1, headless Chrome for Testing 159.0.8154.112 at 1200 × 900. Two warm-up pairs precede six measured pairs in alternating order. Each sequence gets a fresh document.

Elapsed time runs from a programmatic click handler to the second animation frame. CPU is the main-thread CDP TaskDuration delta over a slightly wider interval. Long tasks count overlapping PerformanceObserver entries of at least 50 ms across the six samples. These measurements exclude physical input and do not establish display latency. Small chart differences are noisy.

Compare 1.3.0 (`2c9e49f`) with `ecfa4da` using the PowerShell commands above after installing dependencies and running `python tools/check.py win159`. Extract the older package separately. Set CHROME_PATH to the same executable for both runs. The table uses the control repeat immediately after the candidate. The earlier baseline was unusually slow even with spoofing off (calendar 67.95 ms, cold workload with spoofing on 664.60 ms). Raw samples, environment, main.js digest and probe are saved under `dist/perf/<label>.json`. No wall-clock CI threshold is inferred.

Grouping two-hour readings by local date went from six long tasks to zero with spoofing on. The 256-entry FIFO cache now reads just the requested offset on the first visit to a UTC day. A second distinct second triggers transition detection assuming at most one transition per UTC day. A separate instrumented MAIN registration verified 100,000 misses for 100,000 dates eight days apart. Offset reads dropped from 200,000 to 100,000 with the same checksum of 765135. This cold workload still produced a long task in every enabled run, with a median of 90.5 ms.