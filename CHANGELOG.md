# FakeTL 2.0.0 · Beta / RC

## Русский · не опубликовано

- Добавлена поддержка настольного Firefox 153 ESR+ (MV2). Для Chromium 145+ сохранён MV3. Edge 159 прошёл короткую проверку на Windows. Поддержка производных браузеров экспериментальная.
- Общий профиль управляет языками, часовым поясом, списком сайтов и заголовком Accept-Language. При обновлении с 1.x сохраняются настройки, язык интерфейса и выключенное состояние. Приоритет имеет незавершённое отключение.
- В popup на русском и английском раздельно показаны состояния скрипта и сети при ошибках. Добавлены предупреждения о восстановлении профиля и ограничениях Firefox. Подсказка OFF для Chromium теперь не называет конкретный браузер.
- ZIP и неподписанный XPI собираются раздельно. Добавлены воспроизводимая проверка обоих архивов и единая проверка CI.
- [Известные ограничения](docs/compatibility.md) включают восстановление вкладок, скрытый верхний origin, временную установку Stable и задержки на больших сериях разреженных дат. Оптимизация дат отложена до 2.0.1 или 2.1.0.

## English · unreleased

- Added desktop Firefox 153 ESR+ support using MV2. Chromium 145+ retains MV3. Edge 159 passed a Windows smoke test. Browser derivatives remain experimental.
- One profile controls languages, time zone, site lists and Accept-Language. Upgrades from 1.x preserve settings, interface language and the off state. A pending disable takes priority.
- The Russian and English popup distinguishes page script and network errors and explains recovery and Firefox limitations. The Chromium OFF hint now uses browser-neutral wording.
- Separate Chromium ZIP and unsigned Firefox XPI builds include reproducibility checks and a single required CI gate.
- [Known limitations](docs/compatibility.md) include restored tabs, hidden top origins, temporary installation on Stable and slow synchronous processing of large sparse date series. Date optimization is deferred to 2.0.1 or 2.1.0.

# FakeTL 1.3.1

## Русский

- **Восстановление профиля.** После возврата доступа к пользовательским скриптам FakeTL сверяет сохранённые настройки с активными скриптами и сетевым правилом. Выключенный профиль остаётся выключенным.
- **Совместимость.** Исправлено повторное создание форматтеров через `Intl`. Добавлены проверки часовых поясов, вложенных фреймов и обновления с 1.3.0.
- **Производительность.** Сократилось число вычислений смещения часового пояса при обработке больших наборов дат.
- **Новое разрешение `scripting`.** Оно позволяет отключить запуск скрипта профиля при отзыве `userScripts`. Список доступных сайтов не расширен.

**Установка и обновление · Chrome 145+**

1. Скачайте `FakeTL-1.3.1.zip` из раздела Assets. При обновлении замените файлы в прежней папке, сохранив установленное расширение.
2. Откройте `chrome://extensions` и оставьте режим разработчика включённым. При первой установке нажмите «Загрузить распакованное расширение», при обновлении перезагрузите FakeTL.
3. В разделе «Подробнее» включите «Разрешить пользовательские скрипты». Откройте FakeTL, дождитесь проверки профиля и перезагрузите вкладки. Сразу после обновления заголовок может измениться раньше, чем значения JavaScript.

## English

- **Profile recovery.** When user script access returns, FakeTL reconciles the active scripts and network rule with the saved profile. A disabled profile stays off.
- **Compatibility.** Fixed formatter reconstruction via `Intl`. Added checks for time zones, nested frames and upgrading from 1.3.0.
- **Performance.** Large date collections now require fewer time zone offset calculations.
- **New `scripting` permission.** FakeTL can disable profile activation when `userScripts` access is revoked. Site permissions are unchanged.

**Install or update · Chrome 145+**

1. Download `FakeTL-1.3.1.zip` from Assets. To update, replace the files in the same folder and keep the extension installed.
2. Open `chrome://extensions` and keep Developer mode on. Choose **Load unpacked** for a fresh install or reload FakeTL to update.
3. In **Details**, enable **Allow User Scripts**. Open FakeTL, wait for profile verification and reload your tabs. Immediately after an update, the HTTP header can change before JavaScript values do.

---

# FakeTL 1.3.0

## Русский

- **Выключение подмены.** FakeTL удаляет сетевое правило `Accept-Language`, даже если Chrome отозвал доступ к пользовательским скриптам. В окне расширения отдельно видно состояние скрипта и сети. При следующем запуске фонового обработчика или открытии FakeTL расширение повторяет незавершённую очистку.
- **Сохранение настроек.** Изменения, внесённые во время сохранения, остаются в форме. Неверно заполненное поле больше не мешает выключить подмену. Ошибки переведены на русский и английский с сохранением диагностики Chrome.
- **Совместимость Date.** Конструктор читает методы преобразования аргумента один раз. Для исторических часовых поясов `getTimezoneOffset()` возвращает целые минуты, а локальное время по-прежнему учитывает секунды смещения.
- **Скорость.** FakeTL повторно использует рассчитанные смещения и реже обращается к Intl. В локальном тесте Node.js 24 на 20 000 конструкторов Date с `getHours()` медиана снизилась с 2061 до 14 мс. Скорость загрузки сайтов отдельно не измерялась.
- **Проверки и сборка.** Добавлены регрессионные тесты, проверка распакованного ZIP в Chrome for Testing и воспроизводимая сборка из коммита Git. Новых разрешений нет.

**Установка и обновление.** Требуется Chrome 145+. Распакуйте `FakeTL-1.3.0.zip`. В `chrome://extensions` включите режим разработчика и выберите «Загрузить распакованное расширение». При обновлении замените файлы в прежней папке и перезагрузите расширение. В разделе «Подробнее» включите «Разрешить пользовательские скрипты», проверьте профиль и перезагрузите страницы.

**Если доступ был отозван при выключении**, после его возврата сразу откройте FakeTL и сохраните выключенный профиль. До этого Chrome может снова запустить прежний скрипт. Уже открытые страницы сохраняют ранее внедрённый код до перезагрузки.

## English

- **Deactivation.** FakeTL removes its `Accept-Language` rule even when Chrome revokes user script access. The popup reports script and network status separately. Opening FakeTL or restarting its background worker retries incomplete cleanup.
- **Saving preferences.** Edits made during a save stay in the form. Invalid fields no longer prevent deactivation. Russian and English error messages retain Chrome diagnostics.
- **Date compatibility.** The constructor reads each argument conversion method once. Historical `getTimezoneOffset()` values use whole minutes while local time calculations retain offset seconds.
- **Performance.** FakeTL caches offsets and makes fewer Intl calls. In a local Node.js 24 benchmark, the median for 20,000 Date constructors with `getHours()` fell from 2,061 to 14 ms. Website load times were not measured.
- **Testing and packaging.** Added regression tests, unpacked ZIP verification in Chrome for Testing and reproducible builds from a Git commit. No new permissions.

**Install or update.** Requires Chrome 145+. Extract `FakeTL-1.3.0.zip`, enable Developer mode at `chrome://extensions` and select **Load unpacked**. To update, replace files in the existing folder and reload the extension. Open **Details**, enable **Allow User Scripts**, check the profile and reload open pages.

**If access was revoked during deactivation**, open FakeTL immediately after restoring it and save the disabled profile. Chrome may run the previous script until then. Already open pages retain injected code until reloaded.

# FakeTL 1.2.1

## Русский

- Выбор языка и часового пояса, видимых сайтам через поддерживаемые HTTP- и JavaScript-интерфейсы.
- Два режима сайтов: везде, кроме списка, или только на сайтах из списка.
- Русский и английский интерфейс, переключаемый флагами.
- Иконка FTL; постоянные локальные настройки. Chrome 145+, Manifest V3.

## English

- Choose the language and time zone websites see through supported HTTP and JavaScript interfaces.
- Two website modes: everywhere except a list, or only websites in the list.
- Russian and English interface with flag controls.
- FTL icon and persistent local preferences. Chrome 145+, Manifest V3.
