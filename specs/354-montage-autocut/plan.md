# План: автонарезка для монтажа (задача №354, шаг 1)

**Владелец**: Claude (исполнитель задачи №354). Ревью — координатор. Один автор на файлы ниже.

## Существующие модули и контракты

- `ops/crm/reel-requests.js` — отрезки версии (`segmentsOf`, `getSegments`, `setSegments` с ревизией sha256) и «живой монтаж» (`liveEdit` → EDL v1). specs/231, 232, 238.
- `ops/crm/reel-materials.js` — создание модуля «Материалы/Монтаж», передаёт зависимости в `createReelRequests`.
- `ops/crm/reel-materials-http.js` — маршруты кабинета (`/autoposting/reels/:id/versions/:v/segments`) и служебные (`/internal/reel-materials/reels/:id/versions/:v/segments`), MCP `reel_segments_get/set`.
- `sites/synapse/cabinet/materials.js` — экран «Монтаж», список фраз с переключателями «В ролике / Убран», `liveOps`.
- Whisper: в коде и истории репозитория не найден (`git log --all -S whisper`, поиск по файлам). Расшифровки делаются вне репозитория (агент монтажа). Поэтому вход — JSON whisper; запуск на сервере — внешней командой.

## Изменения

1. `ops/crm/reel-materials-autocut.js` (новый файл внутри модуля монтажа, не новый модуль): чистая `proposeCuts`, валидация расшифровки и параметров, `cutReason`, `createCommandTranscriber`.
2. `ops/crm/reel-requests.js`: `autocut(code,id,version,body)` → `setSegments` с ревизией; опция `transcriber`.
3. `ops/crm/reel-materials.js`: опция `transcriber` (по умолчанию из `REEL_WHISPER_COMMAND`, иначе `null`).
4. `ops/crm/reel-materials-http.js`: действие `autocut` в существующих регулярках версии (кабинет и служебный).
5. `sites/synapse/cabinet/materials.js/.css`: `liveOps.reason/proposal`, метки «Вырезано: пауза/дубль / Оставлено», сводка, кнопка «Предложить нарезку» при пустой разметке; `cabinet.html` — версия ресурсов.

Миграций нет. Права, компании, секреты, публикации не меняются. `ops/crm/server.js` не трогается.

## Проверки

- `node --test ops/crm/reel-materials*.test.js ops/crm/reel-requests*.test.js ops/crm/reel-notifications*.test.js` (шаг CI «Тесты монтажа», новый тест попадает в маску `reel-materials*`).
- `node --test sites/synapse/cabinet/*.test.cjs` с jsdom через `NODE_PATH` (как в CI).
- `python tools/spec-kit/gate.py check`.
