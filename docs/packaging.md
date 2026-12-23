# Локальный ZIP-кандидат / Local ZIP candidate

## Русский

Запустите из корня проекта с Git и Python 3.11 или новее. Вместо `HEAD` можно указать полный SHA проверяемого коммита. Если ветка сдвинулась, берите SHA из файла `.zip.commit`.

```sh
python -m unittest discover -s tests -p "test_*.py"
python tools/package.py HEAD
python tools/package.py HEAD --verify
```

Сборка читает только объекты выбранного коммита. Изменения в индексе и рабочей папке в архив не попадут. В `dist/` появятся `FakeTL-<версия>-<SHA>.zip`, контрольная сумма `.zip.sha256` и идентификатор исходного коммита `.zip.commit`. Путь можно поменять через `--out каталог` в обеих командах. Повторная сборка перезапишет эти три файла для того же коммита. Режим `--verify` только читает их.

Для старых версий используйте скрипт упаковки из того же коммита. В архиве этой ветки ровно 15 файлов для Chrome. Список задан в `tools/package.py`. Скрипт проверяет основные поля манифеста, разрешения и точку внедрения, сверяет пути и байты файлов с Git, а также сравнивает ZIP с повторной сборкой и проверяет оба сопроводительных файла. Даты, порядок, права и метод хранения без сжатия фиксированы. SHA-256 помогает заметить изменения, но не подтверждает авторство.

После проверки распакуйте ZIP в пустую папку. В Chrome 145+ откройте `chrome://extensions`, включите режим разработчика и нажмите «Загрузить распакованное расширение». Выберите папку с `manifest.json`. В карточке FakeTL откройте «Подробнее», включите «Разрешить пользовательские скрипты», сохраните профиль и перезагрузите страницу для проверки. Скрипт сборки ничего не публикует.

## English

From the repository root, run the three commands above with Git and Python 3.11 or later. Replace `HEAD` with a full commit SHA to pin the build. If the branch has moved, use the SHA in `.zip.commit`.

The builder reads only committed Git objects. Staged and working tree changes are excluded. It writes `FakeTL-<version>-<SHA>.zip`, a `.zip.sha256` checksum and a `.zip.commit` source ID to `dist/`. Pass `--out directory` to both commands to change the destination. Rebuilding the same commit overwrites these three files. Use `--verify` for read-only verification.

Use the builder from the same commit when packaging older versions. This branch’s allowlist in `tools/package.py` contains exactly 15 Chrome runtime files. The builder checks core manifest fields, permissions and the injection entry point. It compares paths and bytes with Git, compares the ZIP with a fresh build and checks both companion files. Entry times, ordering and permissions are fixed and entries are stored without compression. SHA-256 detects changes but does not authenticate the author.

Extract the verified ZIP into an empty directory. In Chrome 145+, open `chrome://extensions`, enable Developer mode, choose **Load unpacked** and select the directory containing `manifest.json`. Open FakeTL’s **Details**, enable **Allow user scripts**, save the profile and reload the page you want to check. The builder never publishes anything.
