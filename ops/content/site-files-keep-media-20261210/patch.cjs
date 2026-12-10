'use strict';
// Точечная правка site-workspaces.js (хранилище версий managed-сайтов *-draft-N).
//
// Причина: сохранение файлов из кабинета (PUT /content/sites/:id/files → store.save) собирает
// новую версию только из файлов манифеста. Видео и фото, которые выпуски положили в папку версии
// без записи в манифест (кабинет принимает только текст), в новую версию не попадали → 404.
// После правки save переносит такие файлы из базовой версии (жёсткая ссылка, иначе копия).
// Манифест, номер версии, проверки, права и лимиты не меняются.
//
// Файла нет в main (только managed source tree сервера и снимок 05.11), поэтому правка по якорю.
//   node patch.cjs check <site-workspaces.js>          — только чтение: состояние и SHA256
//   node patch.cjs apply <site-workspaces.js> <out.js>  — записать исправленную копию в out.js
const fs = require('node:fs');
const crypto = require('node:crypto');

const MARKER = '// KEEP-UNTRACKED-MEDIA-20261210';
// Окончание строки (LF или CRLF) берётся из самого файла: снимок 05.11 хранится с CRLF.
const HELPER_ANCHOR = /^(const same = \(a,b\) => JSON\.stringify\(a\) === JSON\.stringify\(b\);)(\r?\n)/m;
const SAVE_ANCHOR = /^( {8}const target=revisionDir\(row,revision\);)(\r?\n)( {8}if\(!fs\.existsSync\(target\)\)fs\.renameSync\(staging,target\);)(\r?\n)/m;

const HELPER = [
  `${MARKER}: файлы базовой версии вне манифеста (медиа, выложенные выпусками) переходят в новую версию.`,
  '// Только обычные файлы с допустимым путём; ссылки, скрытые папки и уже записанные файлы пропускаются.',
  'const carryUntracked = (source,target,manifest) => {',
  '  if(!fs.existsSync(source))return 0;',
  '  let carried=0;',
  '  const walk = (dir,prefix) => {',
  '    for(const entry of fs.readdirSync(dir,{withFileTypes:true})) {',
  "      if(entry.name.startsWith('.'))continue;",
  '      const relative=prefix+entry.name;',
  "      if(entry.isDirectory()){walk(path.join(dir,entry.name),relative+'/');continue;}",
  '      if(!entry.isFile()||Object.prototype.hasOwnProperty.call(manifest,relative)||!validPath(relative))continue;',
  '      const from=path.join(dir,entry.name),to=path.join(target,relative);',
  '      if(fs.existsSync(to))continue;',
  '      fs.mkdirSync(path.dirname(to),{recursive:true,mode:0o700});',
  '      try{fs.linkSync(from,to);}catch{fs.copyFileSync(from,to,fs.constants.COPYFILE_EXCL);}',
  '      carried++;',
  '    }',
  '  };',
  "  walk(fs.realpathSync(source),'');",
  '  return carried;',
  '};',
];
const SAVE_LINE = `        carryUntracked(revisionDir(row,baseRevision),staging,ordered); ${MARKER}`;

const count = (text, re) => (text.match(new RegExp(re.source, 'gm')) || []).length;
const sha = text => crypto.createHash('sha256').update(text).digest('hex');

function state(source) {
  if (source.includes(MARKER)) return 'applied';
  if (count(source, HELPER_ANCHOR) === 1 && count(source, SAVE_ANCHOR) === 1 && !source.includes('carryUntracked')) return 'ready';
  return 'anchor-mismatch';
}

function applyPatch(source) {
  const current = state(source);
  if (current === 'applied') return source;
  if (current !== 'ready') throw new Error('ANCHOR_MISMATCH: файл отличается от ожидаемого, правку переносить вручную');
  return source
    .replace(HELPER_ANCHOR, (_, line, eol) => line + eol + HELPER.join(eol) + eol)
    .replace(SAVE_ANCHOR, (_, target, eol1, rename, eol2) => SAVE_LINE + eol1 + target + eol1 + rename + eol2);
}

module.exports = { applyPatch, state, MARKER };

if (require.main === module) {
  const [mode, file, out] = process.argv.slice(2);
  if (!['check', 'apply'].includes(mode) || !file || (mode === 'apply' && !out)) {
    console.error('usage: node patch.cjs check FILE | apply FILE OUT'); process.exit(2);
  }
  const source = fs.readFileSync(file, 'utf8');
  if (mode === 'check') {
    console.log(JSON.stringify({ file, sha256: sha(source), state: state(source) }));
    process.exit(state(source) === 'anchor-mismatch' ? 1 : 0);
  }
  const patched = applyPatch(source);
  fs.writeFileSync(out, patched);
  console.log(JSON.stringify({ file, before: sha(source), out, after: sha(patched), state: state(patched) }));
}
