'use strict';
/* Визуальный редактор для черновиков сайтов (*-draft-N.synapsebusiness.ru), как у ALVI.

   Черновик сайта хранится в рабочей копии (site_workspaces), а правки текстов и картинок —
   в документе кабинета <site>/site (таблица documents, история версий и откат как у ALVI).
   Этот модуль подключается к обработчику хоста черновика и только для сайтов из списка:
   - GET /api/site            → последняя версия документа <site>/site из кабинета;
   - GET /api/assets/<файл>   → картинка, загруженная в редакторе (ASSETS_DIR/<site>/<файл>);
   - GET /_synapse/site-edit.js → скрипт, который применяет документ и включает правку в рамке;
   - HTML-страницы черновика получают одну строку <script defer src="/_synapse/site-edit.js">.
   Файлы рабочей копии, её версии и ролики не меняются. Заявки, POST и права не затрагиваются. */
const fs = require('node:fs');
const path = require('node:path');

const SCRIPT_PATH = '/_synapse/site-edit.js';
const TAG = `<script defer src="${SCRIPT_PATH}"></script>`;
const IMAGE_TYPES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

/* sites: { '<id рабочей копии>': { site: '<id документа>', company: '<код компании>' } } */
function createDraftVisual({ sites, readDocument, assetsDir, scriptFile = path.join(__dirname, 'draft-visual-page.js') }) {
  const entries = Object.freeze({ ...sites });
  const configFor = (draft) => {
    if (!draft || !Object.hasOwn(entries, draft.id)) return null;
    const config = entries[draft.id];
    return config && config.company === draft.company_code ? config : null;
  };
  const send = (response, request, status, headers, body) => {
    response.writeHead(status, { ...headers, 'Content-Length': Buffer.byteLength(body) });
    response.end(request.method === 'HEAD' ? undefined : body);
  };
  const json = (response, request, status, value) => send(response, request, status,
    { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, JSON.stringify(value));

  /* true — ответ отправлен; false — путь не относится к редактору, работает обычная раздача файлов. */
  function handle(draft, requested, request, response) {
    const config = configFor(draft);
    if (!config || !['GET', 'HEAD'].includes(request.method)) return false;
    if (requested === SCRIPT_PATH) {
      send(response, request, 200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' }, fs.readFileSync(scriptFile));
      return true;
    }
    if (requested === '/api/site') {
      const row = readDocument(`${config.site}/site`);
      if (!row) return false; // документа ещё нет — как раньше: data/site.json рабочей копии или 404
      send(response, request, 200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ETag: `"${row.version}"` }, String(row.body));
      return true;
    }
    if (requested.startsWith('/api/assets/')) {
      const name = requested.slice('/api/assets/'.length);
      const type = IMAGE_TYPES[path.extname(name).toLowerCase()];
      if (!/^[\w.-]{1,120}$/.test(name) || name.startsWith('.') || !type) { json(response, request, 404, { message: 'Файл не найден' }); return true; }
      const dir = path.join(assetsDir, config.site);
      const file = path.join(dir, name);
      if (!fs.existsSync(file) || !fs.statSync(file).isFile() || !fs.realpathSync(file).startsWith(fs.realpathSync(dir) + path.sep)) {
        json(response, request, 404, { message: 'Файл не найден' }); return true;
      }
      send(response, request, 200, { 'Content-Type': type, 'Cache-Control': 'public, max-age=31536000, immutable' }, fs.readFileSync(file));
      return true;
    }
    return false;
  }

  /* HTML-страница черновика с подключённым скриптом редактора; null — не менять. */
  function transformHtml(draft, buffer) {
    if (!configFor(draft)) return null;
    const text = buffer.toString('utf8');
    if (text.includes(TAG)) return null;
    const at = text.search(/<\/body\s*>(?![\s\S]*<\/body\s*>)/i);
    return Buffer.from(at < 0 ? text + '\n' + TAG + '\n' : text.slice(0, at) + TAG + '\n' + text.slice(at), 'utf8');
  }

  /* Карточка сайта в кабинете: «Редактировать сайт» ведёт в визуальный редактор, файлы — отдельной ссылкой. */
  function enrich(site) {
    if (!site || !site.workspace || !Object.hasOwn(entries, site.id)) return site;
    const config = entries[site.id];
    if (!site.company || site.company.id !== config.company) return site;
    return { ...site, editorUrls: { ...site.editorUrls, site: `/site-editor.html?site=${encodeURIComponent(config.site)}`, files: site.editorUrls && site.editorUrls.site } };
  }

  return { handle, transformHtml, enrich, configFor, SCRIPT_PATH, TAG };
}

/* Черновики с визуальным редактором. Небо: nebo-draft-1.synapsebusiness.ru (решение Влада 10.12.2026). */
const VISUAL_DRAFTS = Object.freeze({
  'site-77e4e3404d3af8980796': Object.freeze({ site: 'nebo', company: 'nebo' }),
});

module.exports = { createDraftVisual, VISUAL_DRAFTS, SCRIPT_PATH, TAG };
