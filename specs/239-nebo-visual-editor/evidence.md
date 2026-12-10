# Свидетельства 239

10.12.2026, ветка `claude/project-thread-mqfcy7`.

- `node --test ops/content/draft-visual.test.cjs` → pass 3, fail 0 (Chromium: поиск полей, применение только к исходному тексту, `?t=` не перебивается, редактор открывает Небо, правка на месте → «Сохранить» → видна на черновике, колесо и кнопка записи в рамке не срабатывают).
- `node --test ops/content/nebo-visual-editor-20261210/patch-live.test.cjs` → pass 2, fail 0 (якоря снимка 05.11, повтор запрещён, откат побайтно; Небо получает скрипт и документ, taisabai-draft — байты без изменений; POST по-прежнему 403).
- Совместимость с патчем `/tour-media` (nebo-tour-media-cache-20261125): после него `check` — все якоря найдены.
- Регрессия: `editors.test.cjs` + `site-editor-route.test.cjs` + `sites.test.cjs` → pass 33, fail 1; падающий тест «site defaults add new fields…» (Авокадо3) падает и на main без этих изменений.
- Локальный прогон редактора на сборке nebo46 (ветка nebo-media-25): 21 блок, 0 ошибок консоли, 1440 и 390.
- Живой сервер: НЕ выпущено, не проверено.

## 10.12 — независимое ревью и правки по нему
- Независимое ревью Claude: «КОД ПРИНЯТ», блокирующих замечаний нет.
- Исправлено по ревью: откат при сбое посередине `patch-live apply` и отказ, если на сервере уже лежит другой файл с тем же именем; картинка со сдвинутым ключом img-N не получает чужой стиль или «скрыть»; ссылки вида `//host` отклоняются (страница и сервер); для сайтов с автополями `?url=` принимается только для *.synapsebusiness.ru и localhost.
- Тест месяца контент-завода больше не зависит от текущей даты (падал на всех PR с декабря).
- Проверки: с `NODE_PATH=/tmp/qa/node_modules:/opt/node-tools/node_modules` (без playwright браузерные тесты пропускаются) — draft-visual 3/3, patch-live 2/2, month-choices 10/10, sites, site-editor-route, editor-preview зелёные; editors.test.cjs — 1 падение «site defaults add new fields…», то же на main.
