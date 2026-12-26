const messages = {
  ru: {
    profileOn: 'Подмена включена', profileOff: 'Подмена выключена', attention: 'Требуется проверка',
    limits: 'Ограничения Firefox',
    firefoxFrame: 'Если во вложенном iframe с referrerpolicy="no-referrer" скрыт origin верхней страницы, JS сохраняет исходные значения, а сеть может изменить Accept-Language.',
    temporary: 'Временная установка до перезапуска Firefox.',
    installHint: 'Если расширение установлено временно, после перезапуска загрузите его снова.',
    nativeScript: 'Без доступа к userScripts значения JS остаются исходными. При включённом профиле заголовок Accept-Language может по-прежнему меняться.',
    damagedProfile: 'Профиль повреждён. Подмена отключена для защиты данных. Проверьте настройки и сохраните профиль.',
    unsupportedSchema: 'Неизвестная версия данных (schemaVersion). Обновите FakeTL. Сохранение заблокировано.',
    offWrite: 'Не удалось сохранить отключение. После перезапуска подмена может включиться снова. Повторите сохранение.',
    migrationFailed: 'Не удалось завершить перенос настроек. Проверьте хранилище и снова откройте FakeTL.',
    incomplete: 'Фон вернул неполные данные. Откройте FakeTL снова.',
    checkStatus: 'Проверьте состояние профиля вверху формы.',

    state_registered: 'зарегистрирован',
    firefoxRegistered: 'Скрипт зарегистрирован. Перезагрузите вкладки.',
    firefoxDisabled: 'Подмена выключена. Перезагрузите страницы для возврата исходных значений Firefox.',
    firefoxPermissions: 'Проверьте разрешения FakeTL для сайтов и сетевых запросов в Firefox.',
    firefoxPage: 'Не удалось изменить регистрацию скрипта Firefox.',
    firefoxRestore: 'При запуске Firefox вкладка может открыться раньше профиля. Если язык или время не изменились, перезагрузите вкладку.',
    interfaceLanguage: 'Интерфейс', interfaceLanguageAria: 'Язык интерфейса', enabled: 'Подмена данных',
    timeZone: 'Часовой пояс', zoneSearch: 'Найти город или часовой пояс…',
    zoneInfo: 'Сейчас {offset}. У региональных зон смещение зависит от даты. UTC всегда +0.',
    primaryLanguage: 'Основной язык сайта', otherLanguages: 'Другие языки по приоритету',
    languagesPlaceholder: 'Например: en, de-DE', languageHint: 'Теги BCP 47: en-US, ru-RU. Основной язык — первый в списке. До 10 языков.',
    save: 'Сохранить', active: 'Сохранённый профиль', checking: 'Проверка…', applying: 'Применение…',
    saved: 'Настройки сохранены и проверены. Перезагрузите открытые страницы.',
    disabled: 'Подмена выключена. Перезагрузите страницы, чтобы вернуть исходные значения браузера.',
    unconfirmed: 'Применение не подтверждено.', reloadNote: 'После изменения настроек перезагрузите открытые страницы.',
    reload: 'Перезагрузить', noResponse: 'Нет ответа от фонового обработчика.', noTab: 'Не найдена текущая вкладка.',
    uiSaved: 'Язык интерфейса сохранён. Настройки сайтов не изменились.', uiSaveFailed: 'Не удалось сохранить язык интерфейса. Повторите попытку.',
    settingsTabs: 'Разделы настроек', profileTab: 'Язык и время', sitesTab: 'Сайты',
    on: 'Выбрано: включить', off: 'Выбрано: выключить', unsaved: 'Есть изменения. Нажмите «Сохранить».',
    draftKept: 'Подмена выключена. Некорректные поля остались в черновике. Перезагрузите открытые страницы.',
    appliedState: 'Скрипт страницы: {script}. Сеть: {network}.',
    state_on: 'включён', state_off: 'выключен', state_unknown: 'нет данных', state_mismatch: 'другая конфигурация',
    network_on: 'включена', network_off: 'выключена',
    partialDisable: 'Полное отключение не подтверждено. Повторите сохранение.',
    retryCleanup: 'После возврата доступа сначала откройте FakeTL для проверки очистки и перезагрузите страницы.',
    gate: 'Не удалось проверить или изменить разрешающую регистрацию. Старый скрипт может остаться активным.',
    partialApply: 'Профиль применён не полностью. Повторите сохранение.',
    rolledBack: 'Сохранение не удалось. Восстановлен прежний профиль.',
    rollbackFailed: 'Сохранение и откат не завершены. Повторите сохранение.',
    userScripts: 'Проверьте доступ к userScripts в chrome://extensions → FakeTL → Подробнее → Разрешить пользовательские скрипты.',
    network: 'Не удалось изменить или проверить сетевое правило.',
    storage: 'Ошибка хранилища. После перезапуска может вернуться прежний профиль.', mismatch: 'Активные правила отличаются от сохранённых.',
    unknownOperation: 'Неизвестная операция.', readSource: 'Не удалось прочитать main.js из пакета расширения.',
    sitesLimit: 'Укажите не более 100 доменов или HTTP/HTTPS-адресов.',
    invalidSite: 'Некорректный адрес сайта.', invalidSiteMode: 'Выберите режим применения к сайтам.',
    invalidEnabled: 'Некорректное значение переключателя.', invalidZone: 'Выберите часовой пояс IANA.',
    invalidLanguages: 'Укажите от 1 до 10 языков в формате BCP 47.',
    scopeTitle: 'Где применять подмену', excludeMode: 'Везде, кроме списка', includeMode: 'Только на сайтах из списка',
    excludeDescription: 'Указанные сайты увидят исходные значения.', includeDescription: 'Все остальные сайты увидят исходные значения.',
    exceptionsLabel: 'Сайты без подмены', includedLabel: 'Сайты с подменой', sitesPlaceholder: 'example.com\nnews.example.org',
    sitesHint: 'Домены или адреса, по одному на строку. Поддомены включены; путь и порт не учитываются. До 100 сайтов.',
    addCurrentSite: 'Добавить текущий сайт', currentSite: 'Текущий сайт: {site}', noCurrentSite: 'Откройте обычный HTTP/HTTPS-сайт, чтобы добавить его.',
    siteWillSpoof: 'После перезагрузки: подмена.', siteWillOriginal: 'После перезагрузки: исходные значения.',
    excludeEmpty: 'Список пуст: подмена работает на всех доступных сайтах.', includeEmpty: 'Список пуст: подмена не применяется ни к одному сайту.',
    excludeNote: 'Сайты из списка и их поддомены будут пропущены.', includeNote: 'Подмена действует только на сайтах из списка и их поддоменах.',
    scopeAll: 'Все доступные сайты', scopeExclude: 'Все сайты, кроме исключений: {count}', scopeInclude: 'Только сайты из списка: {count}'
  },
  en: {
    profileOn: 'Spoofing on', profileOff: 'Spoofing off', attention: 'Check profile',
    limits: 'Firefox limitations',
    firefoxFrame: 'In a nested iframe with referrerpolicy="no-referrer", Firefox may hide the top page origin. JS then keeps native values, but the network API may still change Accept-Language.',
    temporary: 'This temporary Firefox installation lasts until you restart the browser.',
    installHint: 'If installed temporarily, load the extension again after restarting Firefox.',
    nativeScript: 'Without userScripts access, JS keeps native values. With an active profile, Accept-Language may still change.',
    damagedProfile: 'The profile was damaged. Spoofing was turned off as a precaution. Review and save your settings.',
    unsupportedSchema: 'Unknown data version (schemaVersion). Update FakeTL. Saving is blocked.',
    offWrite: 'Could not save the off setting. Spoofing may resume after restart. Save again.',
    migrationFailed: 'Settings migration failed. Check storage and reopen FakeTL.',
    incomplete: 'Incomplete background response. Reopen FakeTL.',
    checkStatus: 'Check the profile status at the top of the form.',

    state_registered: 'registered',
    firefoxRegistered: 'Script registered. Reload open pages.',
    firefoxDisabled: 'Spoofing is off. Reload pages to restore the original Firefox values.',
    firefoxPermissions: 'Check site and network permissions for FakeTL in Firefox.',
    firefoxPage: 'Could not change the Firefox script registration.',
    firefoxRestore: 'Firefox may restore a tab before the profile is ready. Reload the tab if it still shows the original language or time.',
    interfaceLanguage: 'Interface', interfaceLanguageAria: 'Interface language', enabled: 'Data spoofing',
    timeZone: 'Time zone', zoneSearch: 'Find a city or time zone…',
    zoneInfo: 'Now {offset}. Regional offsets depend on the date. UTC is always +0.',
    primaryLanguage: 'Primary website language', otherLanguages: 'Other languages, in priority order',
    languagesPlaceholder: 'For example: en, de-DE', languageHint: 'BCP 47 tags: en-US, ru-RU. Your primary language comes first. Up to 10 languages.',
    save: 'Save', active: 'Saved profile', checking: 'Checking…', applying: 'Applying…',
    saved: 'Settings saved and verified. Reload open pages.',
    disabled: 'Spoofing is off. Reload pages to restore the browser’s original values.',
    unconfirmed: 'Application not confirmed.', reloadNote: 'Reload open pages after changing settings.',
    reload: 'Reload page', noResponse: 'No response from the background worker.', noTab: 'No active tab found.',
    uiSaved: 'Interface language saved. Website settings are unchanged.', uiSaveFailed: 'Could not save the interface language. Try again.',
    settingsTabs: 'Settings sections', profileTab: 'Language & time', sitesTab: 'Websites',
    on: 'Requested: on', off: 'Requested: off', unsaved: 'Unsaved changes. Click Save.',
    draftKept: 'Spoofing is off. Invalid fields are still in the draft. Reload open pages.',
    appliedState: 'Page script: {script}. Network: {network}.',
    state_on: 'on', state_off: 'off', state_unknown: 'unknown', state_mismatch: 'different configuration',
    network_on: 'on', network_off: 'off',
    partialDisable: 'Full deactivation could not be verified. Save again.',
    retryCleanup: 'After restoring access, open FakeTL first to verify cleanup and reload open pages.',
    gate: 'Could not verify or change the activation script. The previous script may still run.',
    partialApply: 'Profile only partially applied. Save again.',
    rolledBack: 'Save failed. The previous profile was restored.',
    rollbackFailed: 'Save and rollback did not complete. Save again.',
    userScripts: 'Check access to userScripts at chrome://extensions → FakeTL → Details → Allow User Scripts.',
    network: 'Could not update or check the network rule.',
    storage: 'Storage failed. The previous profile may return after restart.', mismatch: 'Active rules differ from saved settings.',
    unknownOperation: 'Unknown operation.', readSource: 'Could not read main.js from the extension package.',
    sitesLimit: 'Enter up to 100 domains or HTTP/HTTPS URLs.',
    invalidSite: 'Invalid website address.', invalidSiteMode: 'Choose a website mode.',
    invalidEnabled: 'Invalid enabled setting.', invalidZone: 'Choose a valid IANA time zone.',
    invalidLanguages: 'Enter between 1 and 10 valid BCP 47 language tags.',
    scopeTitle: 'Where to apply spoofing', excludeMode: 'Everywhere except the list', includeMode: 'Only websites in the list',
    excludeDescription: 'Listed websites see the original values.', includeDescription: 'All other websites see the original values.',
    exceptionsLabel: 'Websites without spoofing', includedLabel: 'Websites with spoofing', sitesPlaceholder: 'example.com\nnews.example.org',
    sitesHint: 'Domains or URLs, one per line. Subdomains are included; paths and ports are ignored. Up to 100 websites.',
    addCurrentSite: 'Add current website', currentSite: 'Current website: {site}', noCurrentSite: 'Open a regular HTTP/HTTPS website to add it.',
    siteWillSpoof: 'After reloading: spoofed values.', siteWillOriginal: 'After reloading: original values.',
    excludeEmpty: 'The list is empty: spoofing applies to all accessible websites.', includeEmpty: 'The list is empty: spoofing applies to no websites.',
    excludeNote: 'Listed websites and their subdomains will be skipped.', includeNote: 'Spoofing applies only to listed websites and their subdomains.',
    scopeAll: 'All accessible websites', scopeExclude: 'All websites, except listed exceptions: {count}', scopeInclude: 'Only listed websites: {count}'
  }
};
export function translate(language, key, values = {}) {
  const text = messages[language === 'en' ? 'en' : 'ru'][key];
  if (text === undefined) throw new Error(`Unknown translation: ${key}`);
  return text.replace(/\{(\w+)\}/g, (_, name) => values[name] ?? `{${name}}`);
}
export function localizedError(error, language) {
  if (!error?.code) return error?.message || String(error);
  const label = Object.hasOwn(messages.en, error.code)
    ? translate(language, error.code)
    : translate(language, 'unconfirmed');
  const seen = new Set();
  const causes = (error.causes || []).map(cause => {
    if (seen.has(cause.code)) return cause.detail;
    seen.add(cause.code);
    return localizedError(cause, language);
  });
  return [label, error.detail, ...causes]
    .filter(Boolean).join(' ');
}
const cityNames = {
  ru: {UTC: 'UTC — постоянное UTC+0', 'Europe/Moscow': 'Москва', 'Europe/Berlin': 'Берлин', 'America/New_York': 'Нью-Йорк', 'Asia/Tokyo': 'Токио', 'Europe/London': 'Лондон', 'Asia/Kolkata': 'Калькутта', 'Asia/Calcutta': 'Калькутта', 'America/Los_Angeles': 'Лос-Анджелес'},
  en: {UTC: 'UTC — fixed UTC+0', 'Europe/Moscow': 'Moscow', 'Europe/Berlin': 'Berlin', 'America/New_York': 'New York', 'Asia/Tokyo': 'Tokyo', 'Europe/London': 'London', 'Asia/Kolkata': 'Kolkata', 'Asia/Calcutta': 'Kolkata', 'America/Los_Angeles': 'Los Angeles'}
};
export function zoneLabel(zone, language) {
  return cityNames[language === 'en' ? 'en' : 'ru'][zone] || new Intl.DateTimeFormat(language === 'en' ? 'en-US' : 'ru-RU', {timeZone: zone, timeZoneName: 'long'})
    .formatToParts(new Date()).find(p => p.type === 'timeZoneName').value;
}
