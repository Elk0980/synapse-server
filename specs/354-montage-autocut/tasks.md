# Задачи: автонарезка для монтажа (№354)

- [x] T001 Ветка `claude/montage-autocut-354` от origin/main, spec.md на origin (контрольная точка).
- [x] T002 Найти whisper и механизм отрезков: whisper в репозитории нет; отрезки — `reel_versions.segments`, `getSegments/setSegments`, MCP `reel_segments_*`.
- [x] T003 `ops/crm/reel-materials-autocut.js`: валидация JSON whisper, паузы (между фразами и внутри по словам), дубли (последний остаётся), слияние коротких и лишних отрезков, подписи `✂ …`. (FR-001…FR-004)
- [x] T004 `autocut` в `reel-requests.js` через `setSegments` с ревизией; 409 `SEGMENTS_EXIST`, ревизия при замене, 503/502 для расшифровки. (FR-005…FR-007)
- [x] T005 Маршруты `autocut` (кабинет и служебный) в `reel-materials-http.js`. (FR-005)
- [x] T006 Кабинет: метки «Вырезано / Оставлено», сводка, исходные переключатели по предложению, «Предложить нарезку». (FR-008)
- [x] T007 Тесты: `ops/crm/reel-materials-autocut.test.js`, два сценария в `sites/synapse/cabinet/materials-requests.test.cjs`.
- [x] T008 Прогон тестов монтажа и кабинета, `gate.py check`, evidence.md.
- [ ] T009 (вне задачи) Подключить `REEL_WHISPER_COMMAND` на сервере и проверить на живом исходнике — отдельный шаг оператора после ревью.
- [ ] T010 (шаг 2, вне задачи) Комментарии на таймлайне.
