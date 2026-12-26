# FakeTL 2.0.0 · Воспроизводимая сборка / Reproducible build

## Русский

Нужны Python 3.11+ и исходники проекта. Для сборки из закреплённого коммита нужен Git. Скрипт использует стандартную библиотеку Python. Пакеты не требуют npm, сборщика, доступа к сети или ключей подписи.

### Рабочее дерево

Из корня исходников выполните обе команды. Они подходят и для распакованной копии исходников без каталога .git.

```sh
python tools/package.py --target all
python tools/package.py --target all --verify
```

### Закреплённый коммит

В чистой копии нужной ревизии выполните команды ниже. Вместо HEAD можно указать полный SHA. В этом режиме скрипт читает Git-объекты. Локальные изменения в архивы не попадут.

```sh
python tools/package.py HEAD --target all --out dist/pinned
python tools/package.py HEAD --target all --out dist/pinned --verify
```

Для одного пакета замените `all` на `chromium` или `firefox` в обеих командах. Укажите одинаковый каталог вывода. Повторная сборка перезаписывает одноимённые файлы. Режим `--verify` только проверяет уже существующие файлы.

| Цель / Target | Пакет / Package | Файлов / Files |
| --- | --- | ---: |
| chromium | FakeTL-2.0.0-chromium.zip | 24 |
| firefox | FakeTL-2.0.0-firefox.xpi | 23 |

Рядом с каждым архивом создаются `.sha256` и `.commit`. Последний содержит `worktree` либо SHA исходного коммита. Список файлов задан в [tools/package.py](../tools/package.py). Манифест Firefox попадает в корень XPI. Фиксированы порядок, временные метки, права, LF для текста и хранение без сжатия. Проверяются манифесты, список путей, содержимое, байты повторной сборки и оба сопроводительных файла. Хеши [кандидата](stage-10.md) относятся к неподписанным архивам. Подписанный XPI будет иметь другой хеш.

## English

### Reproduce the unsigned Firefox XPI

Use Python 3.11+ in the root of the supplied source tree. No downloads, npm dependencies, bundling or signing keys are needed. To build just Firefox from the submitted sources, including an extracted source archive without Git, run the following commands.

```sh
python tools/package.py --target firefox
python tools/package.py --target firefox --verify
```

The output is `dist/FakeTL-2.0.0-firefox.xpi`. Compare its SHA-256 to the [unsigned candidate](stage-10.md). For Chromium or both packages, use `--target chromium` or `--target all`. Supply the same source, target and output directory to both commands. Rebuilding overwrites matching files. Verification is read-only.

With Git, use the HEAD commands above from a checkout of the reviewed revision. Replace HEAD with a full commit SHA to select Git blobs explicitly. Each archive has a `.sha256` checksum and a `.commit` file containing the commit ID or `worktree`. The [packager](../tools/package.py) uses explicit file lists, fixed ordering, timestamps and modes, LF text and uncompressed ZIP entries. It checks the target manifest, entry names, bytes, a fresh in-memory rebuild and both companion files. Compare unsigned packages before signing. A Mozilla signature changes the XPI digest.
