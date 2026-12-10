// Патч живого дерева на побайтной копии снимка snapshot/server-live-20261105-v2 (тот же источник, что у патча /tour-media).
// Запуск: node --test ops/content/nebo-visual-editor-20261210/patch-live.test.cjs (нужен git с веткой снимка)
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { Readable } = require('node:stream');
const patch = require('./patch-live.cjs');

const REPO = path.resolve(__dirname, '../../..');
const SNAPSHOT = 'origin/snapshot/server-live-20261105-v2';
const FILES = ['server.js', 'site-workspace-feature.js', 'site-workspace-http.js', 'site-workspaces.js'];
let available = true;
try { execFileSync('git', ['-C', REPO, 'rev-parse', '--verify', SNAPSHOT], { stdio: 'ignore' }); } catch { available = false; }

function snapshotTree() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nebo-visual-live-'));
  for (const file of FILES) fs.writeFileSync(path.join(dir, file), execFileSync('git', ['-C', REPO, 'show', `${SNAPSHOT}:ops/content/${file}`]));
  return dir;
}
function request(host, pathname, method = 'GET') {
  const req = Readable.from([]); Object.assign(req, { headers: { host }, url: pathname, method, socket: { remoteAddress: '127.0.0.1' } });
  return req;
}
function response() {
  return { headers: {}, status: 0, body: Buffer.alloc(0), setHeader(k, v) { this.headers[k] = v; }, writeHead(s, h = {}) { this.status = s; Object.assign(this.headers, h); },
    end(b) { if (b) this.body = Buffer.concat([this.body, Buffer.from(b)]); this.done = true; }, on() { return this; }, once() { return this; }, emit() {}, write(b) { this.body = Buffer.concat([this.body, Buffer.from(b)]); return true; }, destroy() {} };
}
async function serve(handler, host, pathname) {
  const res = response();
  await handler(request(host, pathname), res);
  for (let i = 0; i < 50 && !res.done; i++) await new Promise((r) => setTimeout(r, 10));
  return res;
}

test('якоря находятся, патч применяется, повтор запрещён, откат возвращает файлы побайтно', { skip: !available }, () => {
  const dir = snapshotTree();
  const before = Object.fromEntries(FILES.map((f) => [f, fs.readFileSync(path.join(dir, f))]));
  const facts = patch.check(dir);
  assert.equal(facts.ok, true, JSON.stringify(facts));
  patch.apply(dir);
  assert.match(fs.readFileSync(path.join(dir, 'server.js'), 'utf8'), /'palitra', 'nebo'\]\)/);
  assert.match(fs.readFileSync(path.join(dir, 'site-workspace-http.js'), 'utf8'), /visual\.handle\(draft,requested,request,response\)/);
  assert.throws(() => patch.apply(dir), /BACKUP_EXISTS|PRECHECK/);
  patch.rollback(dir);
  for (const f of FILES) assert.ok(before[f].equals(fs.readFileSync(path.join(dir, f))), f);
  for (const f of patch.NEW_FILES) assert.equal(fs.existsSync(path.join(dir, f)), false);
});

test('хост черновика после патча: Небо получает документ и скрипт, другие черновики — без изменений', { skip: !available }, async () => {
  const dir = snapshotTree();
  patch.apply(dir);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nebo-visual-site-'));
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><html><body><h1>Небо</h1></body></html>');
  fs.mkdirSync(path.join(root, 'data')); fs.writeFileSync(path.join(root, 'data', 'site.json'), '{"static":true}');
  const drafts = {
    'nebo-draft-1.synapsebusiness.ru': { id: 'site-77e4e3404d3af8980796', company_code: 'nebo', runtime: 'static', hostname: 'nebo-draft-1.synapsebusiness.ru', root },
    'taisabai-draft-1.synapsebusiness.ru': { id: 'site-aaaaaaaaaaaaaaaaaaaa', company_code: 'taisabai', runtime: 'static', hostname: 'taisabai-draft-1.synapsebusiness.ru', root },
  };
  const { createDraftHostHandler } = require(path.join(dir, 'site-workspace-http.js'));
  const { createDraftVisual, VISUAL_DRAFTS } = require(path.join(dir, 'draft-visual.js'));
  const docs = new Map();
  const visual = createDraftVisual({ sites: VISUAL_DRAFTS, readDocument: (k) => docs.get(k) || null, assetsDir: root });
  const handler = createDraftHostHandler({ publishedHost: (h) => drafts[h] || null }, { visual, accountFactory: () => null });

  let res = await serve(handler, 'nebo-draft-1.synapsebusiness.ru', '/');
  assert.equal(res.status, 200);
  assert.match(res.body.toString(), /<h1>Небо<\/h1><script defer src="\/_synapse\/site-edit\.js"><\/script>\n<\/body>/);
  assert.equal(Number(res.headers['Content-Length']), res.body.length);
  assert.match(res.headers['Content-Security-Policy'], /frame-ancestors https:\/\/synapse\.synapsebusiness\.ru/);
  res = await serve(handler, 'nebo-draft-1.synapsebusiness.ru', '/api/site');
  assert.deepEqual(JSON.parse(res.body), { static: true }, 'документа в кабинете ещё нет — прежний data/site.json');
  docs.set('nebo/site', { version: 4, body: '{"sections":[]}' });
  res = await serve(handler, 'nebo-draft-1.synapsebusiness.ru', '/api/site');
  assert.equal(res.body.toString(), '{"sections":[]}');
  res = await serve(handler, 'nebo-draft-1.synapsebusiness.ru', '/_synapse/site-edit.js');
  assert.equal(res.status, 200); assert.match(res.body.toString(), /SynapseSiteEdit/);

  res = await serve(handler, 'taisabai-draft-1.synapsebusiness.ru', '/');
  assert.equal(res.body.toString(), '<!doctype html><html><body><h1>Небо</h1></body></html>', 'другой черновик — байты без изменений');
  res = await serve(handler, 'taisabai-draft-1.synapsebusiness.ru', '/api/site');
  assert.deepEqual(JSON.parse(res.body), { static: true });
  res = await serve(handler, 'taisabai-draft-1.synapsebusiness.ru', '/_synapse/site-edit.js');
  assert.equal(res.status, 404);
  const post = response(); await handler(request('nebo-draft-1.synapsebusiness.ru', '/api/site', 'POST'), post);
  assert.equal(post.status, 403, 'запись на черновике по-прежнему запрещена');
});
