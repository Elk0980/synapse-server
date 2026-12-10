#!/usr/bin/env node
/* Небо · визуальный редактор черновика (задача доски №361) — точечный патч живого дерева content.

   Код хоста черновиков (site-workspace-*.js) есть только в рабочем дереве сервера и в снимке
   snapshot/server-live-20261105-v2, в main его нет. Поэтому изменения вносятся по якорям,
   как патч кэша /tour-media (nebo-tour-media-cache-20261125).

   node patch-live.cjs check    <каталог ops/content живого дерева>   — только чтение: якоря найдены?
   node patch-live.cjs apply    <каталог>   — копии *.bak-nebo-visual-20261210, правка, проверка синтаксиса
   node patch-live.cjs rollback <каталог>   — вернуть файлы из копий, удалить добавленные файлы

   Что меняется: server.js (сайт nebo в SITES и CONTENT_COMPANIES), site-workspace-feature.js
   (модуль draft-visual для сайта site-77e4e3404d3af8980796 компании nebo, ссылка «Редактировать сайт»),
   site-workspace-http.js (/api/site, /api/assets/*, /_synapse/site-edit.js и одна строка <script>
   в HTML только этого черновика). Добавляются draft-visual.js и draft-visual-page.js.
   Не меняются: ключи, права людей, рабочие копии и их версии, ролики, Caddy, другие сайты. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const SUFFIX = '.bak-nebo-visual-20261210';
const HERE = path.resolve(__dirname, '..');
const NEW_FILES = ['draft-visual.js', 'draft-visual-page.js'];
const EDITS = {
  'server.js': [
    ["const SITES = new Set(['alvi', 'avokado', 'avokado2', 'avokado3', 'palitra']);",
      "const SITES = new Set(['alvi', 'avokado', 'avokado2', 'avokado3', 'palitra', 'nebo']);"],
    ["const CONTENT_COMPANIES = { alvi: 'alvi', avokado: 'avokado', avokado2: 'avokado', avokado3: 'avokado', palitra: 'palitra-love' };",
      "const CONTENT_COMPANIES = { alvi: 'alvi', avokado: 'avokado', avokado2: 'avokado', avokado3: 'avokado', palitra: 'palitra-love', nebo: 'nebo' };"],
  ],
  'site-workspace-feature.js': [
    ["const {AccountService}=require('./draft-account-service.cjs');",
      "const {AccountService}=require('./draft-account-service.cjs');\nconst {createDraftVisual,VISUAL_DRAFTS}=require('./draft-visual');"],
    ["  const store=createWorkspaceStore({db,root,sources,companies,audit:authStore.audit,snapshotExtras});",
      "  const store=createWorkspaceStore({db,root,sources,companies,audit:authStore.audit,snapshotExtras});\n" +
      "  // NEBO-VISUAL: визуальный редактор (документ <site>/site кабинета) только для черновиков из VISUAL_DRAFTS.\n" +
      "  const latestVisualDoc=db.prepare('SELECT body, version FROM documents WHERE key=? ORDER BY version DESC LIMIT 1');\n" +
      "  const visual=createDraftVisual({sites:VISUAL_DRAFTS,readDocument:key=>latestVisualDoc.get(key)||null,assetsDir});\n" +
      "  const baseEnrich=store.enrich;store.enrich=(site,user)=>visual.enrich(baseEnrich(site,user));"],
    ["  const publicHost=createDraftHostHandler(store,{accountFactory:(draft,origin)=>{",
      "  const publicHost=createDraftHostHandler(store,{visual,accountFactory:(draft,origin)=>{"],
  ],
  'site-workspace-http.js': [
    ["function createDraftHostHandler(workspaces,{accountFactory,alias=null,aliases=null}={}) {",
      "function createDraftHostHandler(workspaces,{accountFactory,alias=null,aliases=null,visual=null}={}) {"],
    ["    if(requested==='/api/price')requested='/data/price.json';",
      "    // NEBO-VISUAL: документ, картинки и скрипт визуального редактора — только у черновиков из списка.\n" +
      "    if(visual&&visual.handle(draft,requested,request,response))return true;\n" +
      "    if(requested==='/api/price')requested='/data/price.json';"],
    ["    // PALITRA-MAIN: HTML of the approved production alias without robots noindex meta in <head>; MIME/nosniff/CSP unchanged.",
      "    // NEBO-VISUAL: HTML черновика с визуальным редактором получает одну строку <script defer src=\"/_synapse/site-edit.js\">.\n" +
      "    if(visual&&!indexable&&status===200&&['.html','.htm'].includes(path.extname(relative).toLowerCase())) {\n" +
      "      const page=visual.transformHtml(draft,fs.readFileSync(actual));\n" +
      "      if(page){headers['Content-Length']=page.length;response.writeHead(200,headers);response.end(request.method==='HEAD'?undefined:page);return true;}\n" +
      "    }\n" +
      "    // PALITRA-MAIN: HTML of the approved production alias without robots noindex meta in <head>; MIME/nosniff/CSP unchanged."],
  ],
};

function check(dir) {
  const facts = { dir, files: {}, ok: true };
  for (const [file, edits] of Object.entries(EDITS)) {
    const full = path.join(dir, file);
    if (!fs.existsSync(full)) { facts.files[file] = 'НЕТ ФАЙЛА'; facts.ok = false; continue; }
    const text = fs.readFileSync(full, 'utf8');
    const state = edits.map(([from, to]) => text.includes(to) ? 'уже' : text.split(from).length === 2 ? 'якорь' : 'НЕТ ЯКОРЯ');
    facts.files[file] = state;
    if (state.includes('НЕТ ЯКОРЯ')) facts.ok = false;
    if (fs.existsSync(full + SUFFIX)) facts.files[file + SUFFIX] = 'копия уже есть';
  }
  for (const file of NEW_FILES) facts.files[file] = fs.existsSync(path.join(dir, file)) ? 'есть' : 'будет добавлен';
  return facts;
}

function apply(dir) {
  const facts = check(dir);
  if (!facts.ok) throw new Error('PRECHECK_FAILED ' + JSON.stringify(facts));
  for (const file of Object.keys(EDITS)) {
    const full = path.join(dir, file);
    if (fs.existsSync(full + SUFFIX)) throw new Error('BACKUP_EXISTS ' + file + SUFFIX + ' — сначала rollback');
  }
  for (const file of NEW_FILES) {
    const target = path.join(dir, file);
    if (fs.existsSync(target) && !fs.readFileSync(target).equals(fs.readFileSync(path.join(HERE, file)))) {
      throw new Error('NEW_FILE_DIFFERS ' + file + ' — на сервере другой файл с тем же именем');
    }
  }
  const done = []; const added = [];
  try {
    for (const [file, edits] of Object.entries(EDITS)) {
      const full = path.join(dir, file);
      fs.copyFileSync(full, full + SUFFIX); done.push(file);
      let text = fs.readFileSync(full, 'utf8');
      for (const [from, to] of edits) if (!text.includes(to)) text = text.replace(from, to);
      fs.writeFileSync(full, text);
    }
    for (const file of NEW_FILES) {
      const target = path.join(dir, file);
      if (!fs.existsSync(target)) added.push(file);
      fs.copyFileSync(path.join(HERE, file), target);
    }
    for (const file of [...Object.keys(EDITS), ...NEW_FILES]) execFileSync(process.execPath, ['--check', path.join(dir, file)]);
  } catch (error) {
    // Сбой посередине — возвращаем всё, что успели поменять, чтобы не оставить дерево наполовину.
    for (const file of done) { const full = path.join(dir, file); fs.copyFileSync(full + SUFFIX, full); fs.unlinkSync(full + SUFFIX); }
    for (const file of added) fs.rmSync(path.join(dir, file), { force: true });
    throw error;
  }
  return { applied: true, dir, backups: Object.keys(EDITS).map((f) => f + SUFFIX), added: NEW_FILES };
}

function rollback(dir) {
  for (const file of Object.keys(EDITS)) {
    const full = path.join(dir, file);
    if (!fs.existsSync(full + SUFFIX)) throw new Error('NO_BACKUP ' + file + SUFFIX);
  }
  for (const file of Object.keys(EDITS)) { const full = path.join(dir, file); fs.copyFileSync(full + SUFFIX, full); fs.unlinkSync(full + SUFFIX); }
  for (const file of NEW_FILES) fs.rmSync(path.join(dir, file), { force: true });
  return { rolledBack: true, dir };
}

module.exports = { check, apply, rollback, EDITS, NEW_FILES, SUFFIX };

if (require.main === module) {
  const [mode, dir] = process.argv.slice(2);
  if (!['check', 'apply', 'rollback'].includes(mode) || !dir) { console.error('usage: node patch-live.cjs check|apply|rollback <ops/content>'); process.exit(2); }
  try { console.log(JSON.stringify({ check, apply, rollback }[mode](path.resolve(dir)), null, 2)); }
  catch (error) { console.error(error.message); process.exit(1); }
}
