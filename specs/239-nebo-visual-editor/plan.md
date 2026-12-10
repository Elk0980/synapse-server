# План 239 — Небо: визуальный редактор

Владелец: claude-thread-nebo-editor (задача №361). Проверяющий: Codex. Выпуск: Codex (managed-release).

## Существующее
- `sites/synapse/site-editor.html` — редактор ALVI/Авокадо (документ `<site>/site`, протокол `alvi-edit-*` с рамкой).
- `ops/content/server.js` — документы `/content/<site>/<doc>`, история, откат, картинки `/content/<site>/assets`.
- Живое дерево: `site-workspace-http.js` (хост `*-draft-N`), `site-workspace-feature.js`, `site-workspaces.js` — только на сервере и в снимке `snapshot/server-live-20261105-v2`.

## Изменения (разрешённые файлы)
- `ops/content/draft-visual.js` — модуль хоста черновика (новый).
- `ops/content/draft-visual-page.js` — скрипт страницы: поиск полей, применение, режим правки (новый).
- `sites/synapse/site-editor.html` — сайт `nebo` (автополя, ссылки, картинки, «Файлы сайта»).
- `ops/content/server.js` — `nebo` в SITES и CONTENT_COMPANIES.
- `ops/content/nebo-visual-editor-20261210/patch-live.cjs` — патч живого дерева по якорям, откат.
Миграций БД нет. Контракты API кабинета не меняются; добавляется сайт `nebo`.

## Проверки
- `node --test ops/content/draft-visual.test.cjs` (модуль; страница и редактор в Chromium).
- `node --test ops/content/nebo-visual-editor-20261210/patch-live.test.cjs` (патч на копии снимка, откат побайтно, другие черновики без изменений).
- Регрессия редакторов: `sites/synapse/editors.test.cjs`, `sites/synapse/cabinet/site-editor-route.test.cjs`, `sites/synapse/cabinet/sites.test.cjs`.
- После выпуска — живой nebo-draft-1 и кабинет на 1440 и 390.
