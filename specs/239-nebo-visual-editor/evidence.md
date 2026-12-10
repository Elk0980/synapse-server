# Свидетельства 239

10.12.2026, ветка `claude/project-thread-mqfcy7`.

- `node --test ops/content/draft-visual.test.cjs` → pass 3, fail 0 (Chromium: поиск полей, применение только к исходному тексту, `?t=` не перебивается, редактор открывает Небо, правка на месте → «Сохранить» → видна на черновике, колесо и кнопка записи в рамке не срабатывают).
- `node --test ops/content/nebo-visual-editor-20261210/patch-live.test.cjs` → pass 2, fail 0 (якоря снимка 05.11, повтор запрещён, откат побайтно; Небо получает скрипт и документ, taisabai-draft — байты без изменений; POST по-прежнему 403).
- Совместимость с патчем `/tour-media` (nebo-tour-media-cache-20261125): после него `check` — все якоря найдены.
- Регрессия: `editors.test.cjs` + `site-editor-route.test.cjs` + `sites.test.cjs` → pass 33, fail 1; падающий тест «site defaults add new fields…» (Авокадо3) падает и на main без этих изменений.
- Локальный прогон редактора на сборке nebo46 (ветка nebo-media-25): 21 блок, 0 ошибок консоли, 1440 и 390.
- Живой сервер: НЕ выпущено, не проверено.
