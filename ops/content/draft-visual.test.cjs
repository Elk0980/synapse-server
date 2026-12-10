// Визуальный редактор черновика (Небо): модуль хоста черновика + скрипт страницы + редактор кабинета.
// Запуск: node --test ops/content/draft-visual.test.cjs  (нужен playwright с chromium)
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { createDraftVisual, VISUAL_DRAFTS, TAG } = require('./draft-visual');

const ROOT = path.resolve(__dirname, '../..');
const FIXTURE = path.join(__dirname, 'draft-visual-fixture');
const DRAFT = { id: 'site-77e4e3404d3af8980796', company_code: 'nebo' };

function memoryDocs() {
  const rows = new Map();
  return {
    read: (key) => rows.get(key) || null,
    write: (key, doc) => { const prev = rows.get(key); const version = prev ? prev.version + 1 : 1; rows.set(key, { version, body: JSON.stringify(doc) }); return version; },
  };
}
function fakeResponse() {
  const res = { status: 0, headers: {}, body: null, writeHead(s, h) { this.status = s; this.headers = h; }, end(b) { this.body = b === undefined ? null : Buffer.from(b); } };
  return res;
}

test('модуль хоста: только сайты из списка и только своя компания', () => {
  const docs = memoryDocs();
  const assets = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-assets-'));
  const v = createDraftVisual({ sites: VISUAL_DRAFTS, readDocument: docs.read, assetsDir: assets });
  assert.equal(v.configFor(DRAFT).site, 'nebo');
  assert.equal(v.configFor({ id: DRAFT.id, company_code: 'alvi' }), null, 'чужая компания не получает редактор');
  assert.equal(v.configFor({ id: 'site-0000', company_code: 'nebo' }), null);
  const get = (p, draft = DRAFT, method = 'GET') => { const r = fakeResponse(); const handled = v.handle(draft, p, { method }, r); return { handled, r }; };
  assert.equal(get('/api/site').handled, false, 'документа нет — обычная раздача файлов');
  docs.write('nebo/site', { version: 1, sections: [] });
  const site = get('/api/site');
  assert.equal(site.handled, true); assert.equal(site.r.status, 200); assert.deepEqual(JSON.parse(site.r.body), { version: 1, sections: [] });
  assert.equal(get('/api/site', { id: 'other', company_code: 'nebo' }).handled, false);
  assert.equal(get('/api/site', DRAFT, 'POST').handled, false, 'запись мимо модуля — её отклонит прежний обработчик');
  fs.mkdirSync(path.join(assets, 'nebo')); fs.writeFileSync(path.join(assets, 'nebo', 'a1-photo.jpg'), 'jpg');
  fs.writeFileSync(path.join(assets, 'secret.jpg'), 'x');
  assert.equal(get('/api/assets/a1-photo.jpg').r.status, 200);
  assert.equal(get('/api/assets/a1-photo.jpg').r.headers['Content-Type'], 'image/jpeg');
  assert.equal(get('/api/assets/../secret.jpg').r.status, 404);
  assert.equal(get('/api/assets/nope.jpg').r.status, 404);
  assert.equal(get('/api/assets/a.svg').r.status, 404);
  const script = get('/_synapse/site-edit.js');
  assert.equal(script.r.status, 200); assert.match(String(script.r.body), /SynapseSiteEdit/);
  assert.equal(get('/index.html').handled, false);
  const html = v.transformHtml(DRAFT, Buffer.from('<html><body><p>x</p></body></html>')).toString();
  assert.equal(html, `<html><body><p>x</p>${TAG}\n</body></html>`);
  assert.equal(v.transformHtml(DRAFT, Buffer.from(html)), null, 'второй раз не вставляется');
  assert.equal(v.transformHtml({ id: 'x', company_code: 'nebo' }, Buffer.from(html)), null);
  const site2 = { id: DRAFT.id, company: { id: 'nebo' }, workspace: {}, editorUrls: { site: '/site-files.html?site=' + DRAFT.id, price: null } };
  assert.deepEqual(v.enrich(site2).editorUrls, { site: '/site-editor.html?site=nebo', files: '/site-files.html?site=' + DRAFT.id, price: null });
  assert.equal(v.enrich({ ...site2, company: { id: 'alvi' } }).editorUrls.site, site2.editorUrls.site);
});

/* ---------- браузер: страница черновика и редактор кабинета ---------- */
function listen(server, port) { return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server.address().port))); }
function startDraft(docs) {
  const v = createDraftVisual({ sites: VISUAL_DRAFTS, readDocument: docs.read, assetsDir: fs.mkdtempSync(path.join(os.tmpdir(), 'sv-a-')) });
  return http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (v.handle(DRAFT, url.pathname, req, res)) return;
    if (url.pathname === '/api/site') { res.writeHead(404); return res.end('{}'); }
    const file = path.join(FIXTURE, url.pathname === '/' ? 'index.html' : url.pathname);
    if (!file.startsWith(FIXTURE) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
    let body = fs.readFileSync(file);
    if (file.endsWith('.html')) body = v.transformHtml(DRAFT, body) || body;
    res.writeHead(200, { 'Content-Type': file.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' });
    res.end(body);
  });
}
function startCabinet(docs, saves) {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const json = (s, v) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(v)); };
    if (url.pathname === '/content/whoami') return json(200, { author: 'Влад', csrfToken: 'csrf-1' });
    if (url.pathname === '/content/nebo/site' && req.method === 'GET') { const row = docs.read('nebo/site'); return row ? json(200, JSON.parse(row.body)) : json(404, { error: 'Документ nebo/site не найден' }); }
    if (url.pathname === '/content/nebo/site' && req.method === 'PUT') {
      let raw = ''; for await (const c of req) raw += c;
      if (req.headers['x-csrf-token'] !== 'csrf-1') return json(403, { error: 'CSRF' });
      const doc = JSON.parse(raw); saves.push(doc);
      const version = docs.write('nebo/site', doc);
      const stored = JSON.parse(docs.read('nebo/site').body); stored.version = version; stored.updatedAt = new Date().toISOString();
      docs.write('nebo/site', stored); // как сервер: version/updatedAt внутри документа
      return json(200, { ok: true, version, updatedAt: stored.updatedAt });
    }
    const file = path.join(ROOT, 'sites/synapse', url.pathname);
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(fs.readFileSync(file));
  });
}

let playwright = null;
try { playwright = require('playwright'); } catch (e) { /* браузерные проверки пропускаются */ }

test('страница: находит тексты, применяет правки только к своему исходному тексту', { skip: !playwright }, async () => {
  const docs = memoryDocs(); const draft = startDraft(docs); const port = await listen(draft, 0);
  const browser = await playwright.chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${port}/`);
    await page.waitForFunction(() => window.SynapseSiteEdit && window.SynapseSiteEdit.sections.length);
    const secs = await page.evaluate(() => window.SynapseSiteEdit.sections);
    const ids = secs.map((s) => s.id);
    assert.deepEqual(ids, ['header', 'land', 's1', 'promo', 's2', 'uslugi', 'footer']);
    const s1 = secs.find((s) => s.id === 's1').fields;
    // Фото первого экрана задано фоном в CSS — это поле «Фоновая картинка» с коротким отпечатком вместо data:
    const bg = secs.find((s) => s.id === 'land').fields.find((f) => f.key === 'land.bg-1');
    assert.equal(bg.kind, 'image'); assert.equal(bg.bg, true); assert.match(bg.origSrc, /^bg-data:\d+:[0-9a-f]+$/);
    // Фон со своего сайта хранится без хоста; градиент поверх фото при замене остаётся
    const promo = secs.find((s) => s.id === 'promo').fields.find((f) => f.bg);
    assert.equal(promo.origSrc, '/tour-media/g1.jpg');
    const h1 = s1.find((f) => f.key === 's1.h1.h1x');
    assert.equal(h1.orig, 'Консультация врача-стоматолога — <em>бесплатно</em>');
    assert.ok(s1.find((f) => f.kind === 'image' && f.origSrc === '/tour-media/g1.jpg'));
    const btn = s1.find((f) => f.kind === 'button');
    assert.equal(btn.href, '#uslugi');
    assert.ok(secs.find((s) => s.id === 's2').fields.some((f) => f.value === '★ 5,0'));
    const caries = secs.find((s) => s.id === 'uslugi').fields.find((f) => f.value === 'Лечение кариеса');
    assert.ok(caries, 'текст услуги найден');
    // Документ с правкой заголовка, устаревшей правкой абзаца и новой ссылкой кнопки
    const doc = { version: 3, sections: [{ id: 's1', title: 's1', fields: [
      { ...h1, value: 'Первичный осмотр — <em>бесплатно</em>' },
      { key: 's1.p-1', orig: 'Другой старый текст', value: 'Не должен попасть на страницу' },
      { ...btn, value: 'Все цены', href: '#voprosy' },
    ] }, { id: 'uslugi', title: 'uslugi', fields: [
      // Выше вставили блок, нумерация сдвинулась: правка лежит под чужим ключом, но находит свой исходный текст
      { ...caries, key: 'uslugi.span-9', value: 'Лечение кариеса за один визит' },
    ] }, { id: 'land', title: 'land', fields: [{ ...bg, src: '/api/assets/a1-photo.jpg' }] }, { id: 'promo', title: 'promo', fields: [{ ...promo, src: '/api/assets/a1-photo.jpg' }] }] };
    docs.write('nebo/site', doc);
    await page.goto(`http://127.0.0.1:${port}/`);
    await page.waitForFunction(() => document.querySelector('#h1x').textContent.startsWith('Первичный'));
    assert.equal(await page.$eval('#h1x em', (e) => e.className), 'fbig', 'класс исходного выделения сохранён');
    assert.match(await page.$eval('#land .ph', (e) => e.style.backgroundImage), /\/api\/assets\/a1-photo\.jpg/, 'фон первого экрана заменён');
    assert.equal(await page.$eval('#land .ln-h', (e) => e.textContent), 'Первый экран', 'текст поверх фона не тронут');
    const promoBg = await page.$eval('#promo', (e) => e.style.backgroundImage);
    assert.match(promoBg, /^linear-gradient\(.*\), url\("\/api\/assets\/a1-photo\.jpg"\)$/, 'подложка-градиент сохранена: ' + promoBg);
    assert.equal(await page.$eval('#h1p', (e) => e.textContent), 'Уютные клиники.');
    assert.equal(await page.$eval('#uslugi .pr span', (e) => e.textContent), 'Лечение кариеса за один визит', 'правка переехала к своему тексту');
    assert.equal(await page.$eval('a.btn.gh', (e) => e.getAttribute('href')), '#voprosy');
    assert.equal(await page.$eval('a.btn.gh', (e) => e.textContent), 'Все цены');
    // Объявление с ?t= меняет заголовок само — правка из кабинета его не перебивает
    await page.goto(`http://127.0.0.1:${port}/?t=implant`);
    await page.waitForTimeout(300);
    assert.equal(await page.$eval('#h1x', (e) => e.textContent), 'Имплантация зубов');
  } finally { await browser.close(); draft.close(); }
});

test('редактор кабинета: Небо открывается, правка на месте сохраняется и видна на черновике', { skip: !playwright }, async () => {
  const docs = memoryDocs(); const saves = [];
  const draft = startDraft(docs); const draftPort = await listen(draft, 0);
  const cabinet = startCabinet(docs, saves); await listen(cabinet, 8125);
  const browser = await playwright.chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    // Старая правка лежит под позиционным ключом, а на сайте выше вставили блок — редактор переносит её к своему тексту
    docs.write('nebo/site', { version: 1, sections: [{ id: 'uslugi', title: 'uslugi', fields: [
      { key: 'uslugi.span-9', label: 'Текст', value: 'Лечение кариеса за один визит', orig: 'Лечение кариеса', multiline: false },
      { key: 'uslugi.p-5', label: 'Текст', value: 'Правка без места', orig: 'Этого текста на сайте больше нет', multiline: false }] }] });
    await page.goto(`http://localhost:8125/site-editor.html?site=nebo&url=http://127.0.0.1:${draftPort}`);
    await page.waitForFunction(() => document.querySelector('#ed-status') && /не нашли свой текст/.test(document.querySelector('#ed-status').textContent));
    assert.match(await page.title(), /Небо/);
    assert.equal(await page.$eval('.ed-bar a', (a) => a.textContent), 'Файлы сайта');
    const frame = page.frameLocator('#ed-frame');
    // Найденные поля — не правка: редактор не пишет о несохранённых изменениях
    assert.doesNotMatch(await page.$eval('#ed-status', (e) => e.textContent), /несохран/);
    // 100svh в рамке считается от экрана, а не от всей высоты страницы — первый экран не раздувается
    const landH = await (await (await page.$('#ed-frame')).contentFrame()).evaluate(() => document.getElementById('land').offsetHeight);
    assert.ok(landH > 400 && landH < 1200, 'высота первого экрана в рамке: ' + landH);
    await frame.locator('#h1p').dblclick();
    await frame.locator('#h1p').press('End');
    await frame.locator('#h1p').type(' Индивидуальный подход.');
    await frame.locator('#h1p').press('Escape');
    assert.equal(await frame.locator('#h1p').getAttribute('contenteditable'), null, 'Esc выходит из правки');
    // Колесо внутри рамки не уходит в экскурсию сайта
    await frame.locator('#h1p').hover(); await page.mouse.wheel(0, 200);
    assert.equal(await (await (await page.$('#ed-frame')).contentFrame()).evaluate(() => window.wheels), 0);
    // Кнопка «Записаться» в редакторе не открывает окно записи
    await frame.locator('header [data-book]').dispatchEvent('click');
    assert.equal(await (await (await page.$('#ed-frame')).contentFrame()).evaluate(() => document.body.dataset.sheet || ''), '');
    await page.click('#ed-save');
    await page.waitForFunction(() => /Сохранено/.test(document.querySelector('#ed-status').textContent));
    assert.equal(saves.length, 1);
    const saved = saves[0].sections.find((s) => s.id === 's1').fields.find((f) => f.key === 's1.p.h1p');
    const moved = saves[0].sections.find((s) => s.id === 'uslugi').fields.filter((f) => f.orig === 'Лечение кариеса');
    assert.equal(moved.length, 1); assert.notEqual(moved[0].key, 'uslugi.span-9'); assert.equal(moved[0].value, 'Лечение кариеса за один визит');
    assert.equal(saves[0].sections.map((x) => x.id).join(','), 'header,land,s1,promo,s2,uslugi,footer', 'документ повторяет блоки страницы');
    assert.ok(saves[0].sections.find((x) => x.id === 'uslugi').fields.some((f) => f.value === 'Правка без места'), 'правка без места не удалена из документа');
    assert.equal(saved.value, 'Уютные клиники. Индивидуальный подход.');
    assert.equal(saved.orig, 'Уютные клиники.');
    // Правка в поле справа после правки на месте тоже доходит до страницы в рамке
    await frame.locator('#h1p').click();
    await page.fill('textarea[data-field="s1.p.h1p"]', 'Уютные клиники. Индивидуальный подход!');
    await frame.locator('#h1p').click();
    const inFrame = await (await page.$('#ed-frame')).contentFrame();
    await inFrame.waitForFunction(() => document.querySelector('#h1p').textContent.endsWith('!'));
    await page.fill('textarea[data-field="s1.p.h1p"]', 'Уютные клиники. Индивидуальный подход.');
    await inFrame.waitForFunction(() => document.querySelector('#h1p').textContent.endsWith('.'));
    const site = await browser.newPage();
    await site.goto(`http://127.0.0.1:${draftPort}/`);
    await site.waitForFunction(() => document.querySelector('#h1p').textContent.includes('Индивидуальный'));
    assert.deepEqual(errors, []);
  } finally { await browser.close(); draft.close(); cabinet.close(); }
});

test('сопоставление правок: повторяющиеся тексты по порядку, сдвиг ключей, без места — не на чужое поле', () => {
  const pageSrc = fs.readFileSync(path.join(ROOT, 'ops/content/draft-visual-page.js'), 'utf8');
  const edSrc = fs.readFileSync(path.join(ROOT, 'sites/synapse/site-editor.html'), 'utf8');
  const cut = (src) => src.slice(src.indexOf('  /* Сопоставление полей документа'), src.indexOf('function matchFields')) + src.slice(src.indexOf('function matchFields'), src.indexOf('\n  }\n', src.indexOf('function matchFields')) + 4);
  const strip = (t) => t.replace(/\(такая же функция в [^)]+\)/, '');
  assert.equal(strip(cut(pageSrc)), strip(cut(edSrc)), 'функция сопоставления одинакова на странице и в редакторе');
  const helpers = pageSrc.slice(pageSrc.indexOf('  const sourceOf ='), pageSrc.indexOf('  /* Сопоставление полей документа'));
  const matchFields = new Function(helpers + cut(pageSrc) + '\nreturn matchFields;')();
  const t = (key, orig, value = orig) => ({ key, orig, value });
  // Было: a-1 «Записаться», a-2 «Записаться» (правка). Вставили ссылку «Цены» первой — ключи сдвинулись.
  const doc = [t('z.a-1', 'Записаться'), t('z.a-2', 'Записаться', 'Записаться онлайн')];
  const page = [t('z.a-1', 'Цены'), t('z.a-2', 'Записаться'), t('z.a-3', 'Записаться')];
  const pairs = matchFields(doc, page);
  assert.equal(pairs.find(([d]) => d.value === 'Записаться онлайн')[1].key, 'z.a-3', 'правка второй кнопки осталась на второй кнопке');
  // Правка ушла в другой блок, исходник уникален — переезжает; при двух кандидатах — остаётся без места
  assert.equal(matchFields([t('old.p-1', 'Текст', 'Новый')], [t('new.p-4', 'Текст')])[0][1].key, 'new.p-4');
  assert.equal(matchFields([t('old.p-1', 'Текст', 'Новый')], [t('a.p-1', 'Текст'), t('b.p-1', 'Текст')]).length, 0);
});
