# Небо — визуальный редактор сайта в кабинете, как у ALVI (выпуск)

Задача доски №361 (под №239). Спецификация: `specs/239-nebo-visual-editor`.

## Что получает Влад
Кабинет → Сайты → «Небо» → «Редактировать сайт» → `site-editor.html?site=nebo`: сайт nebo-draft-1 в рамке
(десктоп, планшет, телефон), клик по тексту — поле справа, двойной клик — правка прямо на странице,
шрифт и размер, ссылка кнопки, замена картинки, «Скрыть на сайте», «Сохранить», «История» с откатом.
Сохранённая версия сразу видна на https://nebo-draft-1.synapsebusiness.ru/. Файловый редактор
остаётся — кнопка «Файлы сайта».

## Как устроено
- Правки хранятся в документе кабинета `nebo/site` (таблица documents, как `alvi/site`): версии, история, откат.
  Картинки — `ASSETS_DIR/nebo/` через прежний `/content/nebo/assets`.
- Хост черновика для одного сайта `site-77e4e3404d3af8980796` компании `nebo` (список `VISUAL_DRAFTS`
  в `draft-visual.js`): `/api/site` → документ кабинета, `/api/assets/<файл>` → загруженная картинка,
  `/_synapse/site-edit.js` → скрипт страницы, в HTML добавляется одна строка `<script defer src="/_synapse/site-edit.js">`.
- Разметку сайта править не нужно: скрипт сам находит тексты и картинки. Правка применяется, только если
  на странице сейчас её исходный текст, поэтому новая сборка сайта не получит чужие правки; заголовок под
  объявление (`?t=`) не перебивается.
- Рабочая копия черновика, её версии, ролики /tour-media, заявки, ключи, права людей и Caddy не меняются.

## Выпуск (Codex, managed-release)
Код хоста черновиков есть только в рабочем дереве сервера (в main его нет), поэтому патч по якорям.
1. Бэкап `content.sqlite` штатным способом (документы правок появятся только после первого сохранения).
2. `node ops/content/nebo-visual-editor-20261210/patch-live.cjs check <живой каталог ops/content>` —
   все якоря «якорь», копий `.bak-nebo-visual-20261210` нет.
3. `node … patch-live.cjs apply <каталог>` → правит `server.js`, `site-workspace-feature.js`,
   `site-workspace-http.js`, кладёт `draft-visual.js` и `draft-visual-page.js`, проверяет синтаксис.
4. Пересобрать и перезапустить только сервис `content`; health.
5. Статика кабинета: `sites/synapse/site-editor.html` из main (обычная выкладка кабинета).
6. Проверка:
   - `curl -s https://nebo-draft-1.synapsebusiness.ru/ | grep -c '_synapse/site-edit.js'` → 1;
   - `curl -sI https://nebo-draft-1.synapsebusiness.ru/_synapse/site-edit.js` → 200;
   - `curl -s https://taisabai-draft-1.synapsebusiness.ru/ | grep -c '_synapse'` → 0 (другие черновики без изменений);
   - в кабинете владельцем: `https://synapse.synapsebusiness.ru/site-editor.html?site=nebo` — тексты Неба в рамке,
     правка + «Сохранить» → «Сохранено … Уже на сайте», страница черновика показывает правку (1440 и 390).
     Проверочную правку вернуть («Вернуть как было» → «Сохранить»).
Откат: `node … patch-live.cjs rollback <каталог>`, перезапуск `content`, прежний `site-editor.html`.

Тесты: `node --test ops/content/draft-visual.test.cjs` (модуль, страница, редактор в Chromium) и
`node --test ops/content/nebo-visual-editor-20261210/patch-live.test.cjs` (патч на копии снимка 05.11).
