# Свидетельства: автонарезка (№354)

Дата: 2026-12-05. Окружение: облачная рабочая копия, Node v22.23.5; jsdom 26.1.0 во временном каталоге через `NODE_PATH` (как в CI), файлы зависимостей проекта не менялись.

## Поиск whisper

`grep -rniI whisper` по репозиторию и `git log --all -S whisper -i` — совпадений нет. Whisper в этом репозитории не используется; расшифровки делаются вне его. Решение: сервер принимает готовый JSON whisper, а запуск на сервере подключается командой `REEL_WHISPER_COMMAND` (по умолчанию не задана → 503 `TRANSCRIBER_UNAVAILABLE`).

## Тесты (проверено локально)

```
$ node --test ops/crm/reel-materials*.test.js ops/crm/reel-requests*.test.js ops/crm/reel-notifications*.test.js
# tests 48
# pass 48
# fail 0
```
До изменений тот же набор без нового файла: 25/25 (reel-requests + reel-materials). Новый файл `reel-materials-autocut.test.js` — 11 тестов, все проходят; попадает в маску CI-шага «Тесты монтажа и авторских уведомлений».

```
$ node --test sites/synapse/cabinet/materials*.test.cjs sites/synapse/cabinet/montage-notifications.test.cjs sites/synapse/cabinet/reel-*.test.cjs sites/synapse/cabinet/task-board-routing.test.cjs
# tests 113
# pass 113
# fail 0
```
Включая два новых сценария «№354» в `materials-requests.test.cjs`. Полный набор `sites/synapse/cabinet/*.test.cjs` за отведённое время не завершился (более 10 минут в этом окружении) и был остановлен — его результат не заявляется.

```
$ python tools/spec-kit/gate.py check
{"status": "ok", "integrations": ["codex","claude","qwen"], "verifiedFiles": 48}
```

## Целостность

`git diff origin/main` просмотрен полностью: удалённые строки — только заменённые строки в местах правки (регулярки маршрутов, сигнатуры, строка версии ресурсов, строки списка фраз). `ops/crm/server.js` не менялся.

## Не проверено

- Работа в рабочей системе и на живом исходнике: не выполнялась (деплой запрещён задачей).
- Реальная команда whisper на сервере: не подключалась; проверен только адаптер с подставным запуском.
- Качество нарезки на настоящей речи (пороги 700 мс / дубли ≥ 80 %) — только синтетические данные.
