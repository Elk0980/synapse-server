'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { applyPatch, state, MARKER } = require('./patch.cjs');

const FIXTURE = path.join(__dirname, 'fixture', 'site-workspaces.snapshot-20261105.js');
const FIXTURE_SHA = 'a28a415413a831ab9d1d4f2fa4655f00971f4ce7d88f2681077119401d4a1b96';
const original = fs.readFileSync(FIXTURE, 'utf8');
const sha = v => crypto.createHash('sha256').update(v).digest('hex');

function load(source) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'keep-media-'));
  const file = path.join(dir, 'site-workspaces.js');
  fs.writeFileSync(file, source);
  return { dir, store: require(file) };
}

// Сайт-черновик с текстом в манифесте и медиа, выложенными выпуском мимо манифеста (как у Неба).
function setup(source) {
  const { dir, store: mod } = load(source);
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE managed_sites(id TEXT PRIMARY KEY, company_code TEXT, name TEXT, source TEXT,
    is_active INTEGER, publication_status TEXT, public_url TEXT, site_editor_url TEXT, updated_at TEXT, deleted_at TEXT)`);
  db.prepare("INSERT INTO managed_sites VALUES('site-1','nebo','Небо','managed',1,'draft',NULL,NULL,'x',NULL)").run();
  const src = path.join(dir, 'src');
  fs.mkdirSync(path.join(src, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(src, 'index.html'), '<h1>старый текст</h1><video src="/tour-media/pk26.mp4">');
  fs.writeFileSync(path.join(src, 'assets', 'app.js'), 'console.log(1)');
  const store = mod.createWorkspaceStore({ db, root: path.join(dir, 'projects'), companies: { nebo: {} },
    audit() {}, sources: { 'site-1': { root: src, companyCode: 'nebo' } } });
  const owner = { id: 1, role: 'owner', companyCodes: [], permissions: [] };
  const first = store.adopt(owner, 'site-1', { hostname: 'nebo-draft-1.synapsebusiness.ru' });
  const versionDir = rev => path.join(dir, 'projects', 'nebo', 'sites', 'site-1', 'versions', rev);
  // Выпуск медиа «cp в папку версии»: файлов нет в манифесте.
  const media = { 'tour-media/pk26.mp4': crypto.randomBytes(4096), 'tour-media/n24-img-a.jpg': crypto.randomBytes(512) };
  for (const [rel, bytes] of Object.entries(media)) {
    fs.mkdirSync(path.dirname(path.join(versionDir(first.revision), rel)), { recursive: true });
    fs.writeFileSync(path.join(versionDir(first.revision), rel), bytes);
  }
  return { store, owner, first, versionDir, media, db };
}

const saveText = (ctx, base, text) => ctx.store.save(ctx.owner, 'site-1',
  { baseRevision: base, files: [{ path: 'index.html', content: text }], message: 'правка текста' });

test('фикстура — побайтная копия снимка 05.11, патч применим', () => {
  assert.equal(sha(original), FIXTURE_SHA);
  assert.equal(state(original), 'ready');
  const patched = applyPatch(original);
  assert.equal(state(patched), 'applied');
  assert.equal(applyPatch(patched), patched, 'повторное применение ничего не меняет');
  assert.equal(patched.split(MARKER).length - 1, 2);
  assert.ok(!/[^\r]\n/.test(patched), 'окончания строк остались CRLF');
  // Удалений нет: каждая исходная строка осталась на месте.
  const added = patched.split('\r\n').length - original.split('\r\n').length;
  assert.equal(added, 22);
  assert.throws(() => applyPatch(original.replace('const same =', 'const same2 =')), /ANCHOR_MISMATCH/);
});

test('ДО правки: сохранение текста теряет медиа (воспроизведение дефекта)', () => {
  const ctx = setup(original);
  const next = saveText(ctx, ctx.first.revision, '<h1>новый текст</h1>');
  assert.ok(!fs.existsSync(path.join(ctx.versionDir(next.revision), 'tour-media/pk26.mp4')));
});

test('ПОСЛЕ правки: медиа переходят в новую версию, манифест и проверки прежние', () => {
  const ctx = setup(applyPatch(original));
  const next = saveText(ctx, ctx.first.revision, '<h1>новый текст</h1>');
  const dir = ctx.versionDir(next.revision), old = ctx.versionDir(ctx.first.revision);
  for (const [rel, bytes] of Object.entries(ctx.media)) {
    assert.deepEqual(fs.readFileSync(path.join(dir, rel)), bytes, rel);
    assert.equal(fs.statSync(path.join(dir, rel)).ino, fs.statSync(path.join(old, rel)).ino, 'жёсткая ссылка, без копии');
  }
  assert.equal(fs.readFileSync(path.join(dir, 'index.html'), 'utf8'), '<h1>новый текст</h1>');
  assert.deepEqual(next.files.map(f => f.path), ['assets/app.js', 'index.html'], 'манифест не меняется');
  // Вторая правка подряд тоже сохраняет медиа.
  const third = saveText(ctx, next.revision, '<h1>ещё текст</h1>');
  assert.ok(fs.existsSync(path.join(ctx.versionDir(third.revision), 'tour-media/n24-img-a.jpg')));
  // Прежние проверки на месте.
  assert.throws(() => saveText(ctx, ctx.first.revision, 'x'), /уже изменён/);
});

test('ПОСЛЕ правки: файл с тем же путём из запроса побеждает, ссылки и скрытые файлы не переносятся', () => {
  const ctx = setup(applyPatch(original));
  const old = ctx.versionDir(ctx.first.revision);
  fs.writeFileSync(path.join(old, 'extra.txt'), 'старый вне манифеста');
  fs.writeFileSync(path.join(old, '.secret.txt'), 'скрытый');
  fs.symlinkSync('/etc/hostname', path.join(old, 'link.txt'));
  const next = ctx.store.save(ctx.owner, 'site-1', { baseRevision: ctx.first.revision,
    files: [{ path: 'extra.txt', content: 'новый' }], message: '' });
  const dir = ctx.versionDir(next.revision);
  assert.equal(fs.readFileSync(path.join(dir, 'extra.txt'), 'utf8'), 'новый');
  assert.ok(!fs.existsSync(path.join(dir, '.secret.txt')));
  assert.ok(!fs.existsSync(path.join(dir, 'link.txt')));
  assert.ok(fs.existsSync(path.join(dir, 'tour-media/pk26.mp4')));
});
