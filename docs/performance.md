# Задержки FakeTL / FakeTL latency

[Русский](#русский) · [English](#english) · [Сценарии / Scenarios](../tests/perf/compare.mjs) · [Данные / Inputs](../tests/perf/workload.js)

## Русский

В каждой ячейке указана **медиана [минимум–максимум] в мс** за восемь повторов после двух прогревов. Δ показывает разность медиан с Chrome без расширения для трёх остальных режимов. Отрицательная разность при пересекающихся диапазонах не доказывает ускорение.

### Публичные страницы / Public pages

На [React Datepicker](https://reactdatepicker.com/) открывался первый интерактивный пример после демонстрации в шапке и выбирался следующий месяц. На [Chart.js Time Scale](https://www.chartjs.org/docs/latest/samples/scales/time-line.html) нажималась кнопка Randomize. Страницы работали по HTTPS без входа и личных данных. В каждом режиме проверены адрес, SHA-256 полученного HTML, профиль страницы, открытие календаря, смена заголовка месяца и изменение пикселей графика. У каждого сайта хеши HTML совпали между режимами. Значения на графике генерирует сайт.

| Операция / Action | Без / Bare | Выкл. / Off | 1.3.0 on | Кандидат / On | Δ off / 1.3.0 / on |
| --- | ---: | ---: | ---: | ---: | ---: |
| Открыть / Open | 5.00 [3.4–5.4] | 4.60 [3.3–5.5] | 4.45 [3.8–5.8] | 4.85 [3.9–5.5] | -0.40 / -0.55 / -0.15 |
| Месяц / Next | 9.85 [9.1–10.2] | 9.65 [9.4–10] | 10.85 [9.8–11.8] | 10.75 [9.9–11.9] | -0.20 / +1.00 / +0.90 |
| Chart.js Randomize | 12.20 [11–12.6] | 11.90 [11.4–12.2] | 11.85 [10.8–12.2] | 11.90 [10.7–12.3] | -0.30 / -0.35 / -0.30 |

При переходе на следующий месяц измеренная разница с чистым Chrome составила +0.90 мс. Ни одна из трёх операций не пересекалась с длинной задачей в измеренном интервале. Загрузка сайта, полная анимация графика и физическая задержка ввода не входят в эти числа.

### Локальные демонстрационные стенды и синтетика / Local demos and synthetic loads

FullCalendar 6.1.19 открывает март 2026 с 300 событиями и переключается на апрель. ECharts 5.6.0 строит и обновляет временной ряд из 14 400 точек. Последние две строки — синтетика. Группировка использует 43 800 показаний с интервалом два часа. В тесте промахов цикл читает getHours у 100 000 разных дат с шагом восемь суток с 1 января 2000 года.

| Операция / Action | Без / Bare | Выкл. / Off | 1.3.0 on | Кандидат / On | Δ off / 1.3.0 / on |
| --- | ---: | ---: | ---: | ---: | ---: |
| Открыть / Open | 50.10 [38.4–62.1] | 48.10 [41.8–54.9] | 58.05 [48.6–63.1] | 51.05 [39.9–65.3] | -2.00 / +7.95 / +0.95 |
| Месяц / Next | 32.10 [23.7–41.2] | 33.40 [26.6–43.9] | 37.30 [27.5–41.6] | 35.65 [28.7–48.1] | +1.30 / +5.20 / +3.55 |
| График / Draw | 18.95 [14.4–20.9] | 17.90 [12.8–20.3] | 19.70 [16.7–24.7] | 19.05 [15.7–20.2] | -1.05 / +0.75 / +0.10 |
| Обновить / Update | 14.30 [10.8–17.9] | 13.65 [11.4–14.4] | 13.45 [12.6–15.2] | 13.50 [12.5–14.2] | -0.65 / -0.85 / -0.80 |
| Группировка / Group | 9.70 [7.2–11.8] | 10.25 [8.5–13.4] | 186.15 [162.9–220.8] | 35.40 [31.3–44.1] | +0.55 / +176.45 / +25.70 |
| Промахи / Cold | 8.35 [6.8–10.2] | 10.25 [8.3–11.7] | 357.55 [327.5–421.7] | 117.60 [105.9–125.5] | +1.90 / +349.20 / +109.25 |

На стендах разница при переключении месяца составила +3.55 мс. При открытии календаря с кандидатом было четыре длинные задачи против двух без расширения. Разброс велик. Эти наблюдения не дают универсальной гарантии плавности.

**100 000 промахов.** У кандидата во всех восьми повторах была одна длинная задача длительностью 105–124 мс, медиана 116 мс. Это около семи интервалов кадра при 60 Гц. Если клик приходится на начало такого синхронного цикла, его обработка может ждать около одной десятой секунды. Этот сценарий не соответствует обычному переключению месяца. Группировка после оптимизации обходится без длинной задачи, но всё ещё добавляет 25.70 мс к медиане без расширения.

В отдельном [диагностическом прогоне](../tests/perf/run.mjs) после замеров в одноразовой регистрации MAIN счётчики подтвердили 100 000 промахов в обеих версиях, сумму 765135 и снижение числа вычислений смещения с 200 000 до 100 000. Кэш хранит 256 UTC-суток. При первом чтении вычисляется смещение для нужной секунды. Чтение другой секунды этих суток уточняет границу перехода. Предполагается не более одного перехода за UTC-сутки.

### Основной поток / Main thread

Порядок во всех строках — **без расширения / кандидат выключен / 1.3.0 включена / кандидат включён**. CDP TaskDuration измеряется вокруг действия за чуть более широкий интервал, включая доставку события. PerformanceObserver считает пересекающиеся с операцией задачи от 50 мс за все восемь повторов.

| Сценарий / Scenario | TaskDuration, median ms | Long tasks, total |
| --- | ---: | ---: |
| public · Открыть / Open | 11.89 / 11.98 / 13.37 / 13.89 | 0 / 0 / 0 / 0 |
| public · Месяц / Next | 10.45 / 10.81 / 14.87 / 14.88 | 0 / 0 / 0 / 0 |
| public · Chart.js Randomize | 4.80 / 4.83 / 5.27 / 4.78 | 0 / 0 / 0 / 0 |
| local · Открыть / Open | 50.87 / 48.58 / 58.58 / 51.55 | 2 / 2 / 6 / 4 |
| local · Месяц / Next | 32.61 / 33.91 / 37.74 / 36.16 | 0 / 0 / 0 / 0 |
| local · График / Draw | 19.42 / 18.45 / 20.10 / 19.49 | 0 / 0 / 0 / 0 |
| local · Обновить / Update | 14.73 / 14.00 / 13.73 / 13.81 | 0 / 0 / 0 / 0 |
| local · Группировка / Group | 5.39 / 5.40 / 185.89 / 34.84 | 0 / 0 / 8 / 0 |
| local · Промахи / Cold | 5.83 / 5.43 / 357.52 / 117.44 | 0 / 0 / 8 / 8 |

### Методика / Method

Windows 11 Pro x64 10.0.26300, Core i5-14600KF, Node 24.22.1, Chrome for Testing 159.0.8154.112 headless, 1200 × 900. Четыре независимых временных профиля. Порядок режимов сдвигается на один каждый раунд. Для исходного и выключенного режима получены ru-RU и Europe/Moscow. Включённые версии используют en-US, en и America/New_York. Пакеты SHA-256:

- [v1.3.0](https://github.com/rufpus/faketl/releases/tag/v1.3.0) — `194e3b39e9d6214dcd43f5b998af826c086e74732c97a301b0ad85d19ba7d77c`
- Пакет для замеров до смены номера версии / Benchmark package before the version bump — `c4818f3ad4239175022ed70cdb8683baf44ef2aba0b2987a56a0d9fa8eb26f53`

Публичные страницы загружаются один раз в каждом профиле. Отсчёт начинается в обработчике события click на стадии перехвата при клике мышью через Playwright. На локальных стендах для каждой последовательности открывается новый документ, отсчёт начинается в обработчике программного нажатия. Окончание в обоих случаях — второй requestAnimationFrame. Сравнивайте режимы внутри строки. Не складывайте эти значения с TaskDuration. Тайм-аут загрузки публичной страницы допускает до двух повторных попыток только до начала замеров. Измеряемые операции не повторяются при ошибке. Сайты могут изменить разметку или данные.

### Повторение / Reproduction

Из корня после `npm ci --ignore-scripts` и `python tools/check.py win159`. Укажите фактический путь к Chrome и распакуйте ZIP 1.3.0 в отдельную папку. Последняя команда выполняет дополнительный двухрежимный тест со счётчиками. Для проверки исходной версии запустите её с каталогом старого пакета и другим именем отчёта.

```powershell
$env:CHROME_PATH = (Resolve-Path 'dist/win159/chrome-win64/chrome.exe').Path
$sha = git rev-parse HEAD
$dir = "dist/unpacked/$sha/win159"
node tests/perf/compare.mjs dist/1.3.0/unpacked $dir
node tests/perf/compare.mjs dist/1.3.0/unpacked $dir --public
npm run perf -- $dir candidate
```

Файлы `dist/perf/local-matrix.json` и `dist/perf/public-matrix.json` содержат наблюдения и сводку. Проверяйте флаг `completed`. Новый запуск заменяет предыдущий отчёт. Значения времени и доступность сторонних сайтов не участвуют в обязательном CI.

## English

Read each cell as **median [min–max] in milliseconds** across eight rounds after two warm-ups. Modes rotate each round across four temporary profiles. Columns show Chrome without FakeTL, the disabled candidate, enabled 1.3.0 and enabled candidate. Δ gives the last three medians minus bare Chrome. The main-thread table uses the same order for CDP TaskDuration and total overlapping long tasks of at least 50 ms. Negative differences within overlapping ranges are inconclusive.

The public HTTPS pages above were loaded once per profile without sign-in. Their HTML hashes matched across modes. Playwright clicked the interactive date field, next month and Chart.js Randomize. The test verifies calendar visibility, month change and changed chart pixels. Data is randomized by the site. Time starts at click capture and ends at the second animation frame. This excludes page load, full animation and physical input latency. Next month added 0.90 ms. No long tasks overlapped the measured public interactions.

The local FullCalendar and ECharts demonstrations use 300 events and 14,400 hourly points. Each sequence gets a new document. The timer starts in a programmatic click handler. Next month added 3.55 ms. Calendar opening overlapped four long tasks with the candidate and two without FakeTL. The last two rows are synthetic. Grouping 43,800 readings still added 25.70 ms. The 100,000 distinct dates eight days apart produced one 105–124 ms long task per enabled candidate run, median 116 ms. At 60 Hz this spans about seven frame intervals and could delay input by roughly a tenth of a second. A separate untimed probe confirmed 100,000 misses, checksum 765135 and 100,000 offset reads instead of 200,000. The cache assumes at most one transition per UTC day.

See the PowerShell commands above. Use the same Chrome for Testing executable and separate extracted release and candidate directories. Run the optional diagnostic command against each package with different output labels. Inspect `completed` in the two matrix JSON files under `dist/perf/`. Public pages may change. Only initial navigation timeouts are retried before sampling. External availability and timing thresholds are outside mandatory CI.