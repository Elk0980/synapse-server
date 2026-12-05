(() => {
"use strict";
/* Контент-завод → Монтаж (вид content-materials; №98 Г, макет Влада 07.11 — задача доски №207).
   Лента «время сверху вниз»: выше стартовой точки — опубликованные; экран открывается на том, что сейчас у монтажёра
   (смонтированные, отснятые, в монтаже); ниже «↓ впереди» — рилсы плана ещё без материалов.
   Данные только из API кабинета: ролики CRM /autoposting/reels, план /media-mentor, публикации /autoposting/posts,
   загрузки съёмки /shooting/reels, ссылки компании /company-information. Этап выводится из этих данных и сам на клиенте
   не меняется. Публикацию модуль не отправляет: «Создать публикацию» делает черновик автопостинга. */
const sb = window.SbCabinet = window.SbCabinet || {};
const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
const safeUrl = value => {try {const url = new URL(value, location.href);return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";} catch (_) {return "";}};
const httpsUrl = value => {try {const url = new URL(String(value || ""));return url.protocol === "https:" && !url.username && !url.password ? url.href : "";} catch (_) {return "";}};
/* Ориентировочные безопасные зоны 9:16 в процентах кадра: шапка, низ с подписью, правая колонка кнопок.
   Это наша разметка по интерфейсам площадок, а не официальные значения: точный вид зависит от версии приложения. */
const PLATFORMS = [
  {id: "instagram", short: "IG", label: "Instagram Reels", top: 12, bottom: 22, rail: 14, railFrom: 48, head: "Reels", buttons: ["♡", "💬", "➤", "⋯"]},
  {id: "tiktok", short: "TT", label: "TikTok", top: 10, bottom: 20, rail: 16, railFrom: 40, head: "Подписки · Рекомендации", buttons: ["◉", "♡", "💬", "⤴"]},
  {id: "youtube_shorts", short: "YT", label: "YouTube Shorts", top: 10, bottom: 24, rail: 15, railFrom: 46, head: "Shorts", buttons: ["👍", "👎", "💬", "⤴"]},
  {id: "vk", short: "VK", label: "VK Клипы", top: 11, bottom: 21, rail: 15, railFrom: 46, head: "Клипы", buttons: ["♡", "💬", "⤴", "⋯"]},
  {id: "telegram", short: "TG", label: "Telegram", top: 12, bottom: 14, rail: 0, railFrom: 0, head: "Канал · история", buttons: []},
  {id: "max", short: "MAX", label: "MAX", top: 11, bottom: 14, rail: 0, railFrom: 0, head: "MAX · история", buttons: []}
];
const platformOf = id => PLATFORMS.find(item => item.id === id) || PLATFORMS[0];
/* Площадки плана и публикаций приводятся к id «Материалов»: youtube → youtube_shorts, telegram_channel → telegram. */
const normPlatform = value => {
  const id = String(value || "").toLowerCase();
  if (id.startsWith("instagram")) return "instagram";
  if (id.startsWith("tiktok")) return "tiktok";
  if (id.startsWith("youtube")) return "youtube_shorts";
  if (id.startsWith("vk")) return "vk";
  if (id.startsWith("telegram")) return "telegram";
  if (id.startsWith("max")) return "max";
  return "";
};
const platformList = list => [...new Set((list || []).map(normPlatform).filter(Boolean))].sort((a, b) => PLATFORMS.findIndex(p => p.id === a) - PLATFORMS.findIndex(p => p.id === b));
function maskHtml(id) {
  const p = platformOf(id);
  const rail = p.rail ? `<div class="mt-mask__rail" style="right:0;top:${p.railFrom}%;width:${p.rail}%;bottom:${p.bottom}%">${p.buttons.map(b => `<span>${esc(b)}</span>`).join("")}</div>` : "";
  return `<div class="mt-mask" data-mask="${esc(p.id)}" aria-hidden="true">
    <div class="mt-mask__zone mt-mask__top" style="height:${p.top}%"><span>${esc(p.head)}</span></div>
    ${rail}
    <div class="mt-mask__zone mt-mask__bottom" style="height:${p.bottom}%"><i></i><b></b><b class="short"></b><em>подпись и ник</em></div>
    <div class="mt-mask__safe" style="top:${p.top}%;bottom:${p.bottom}%;right:${p.rail}%"><em>безопасная зона</em></div></div>`;
}
sb.reelMask = {PLATFORMS, html: maskHtml, label: id => platformOf(id).label};

/* Этапы — общая цепочка CfKit. Если CfKit не загрузился, подписи те же (без цвета). */
const STAGE_LABEL = {draft: "Черновик", script_review: "Сценарий на согласовании", script_rework: "Сценарий на доработке", planned: "Запланировано",
  shot: "Отснято", editing: "В монтаже", edit_review: "Монтаж на согласовании", edit_rework: "Монтаж на доработке", ready: "Готово к выходу",
  scheduled: "Запланировано к выходу", published: "Опубликовано", publish_error: "Ошибка публикации", unpublished: "Снято с публикации"};
const kit = () => window.CfKit && window.CfKit.version ? window.CfKit : null;
const chip = id => kit() ? kit().stageChip(id) : `<span class="cfk-chip" data-stage="${esc(id)}">${esc(STAGE_LABEL[id] || id)}</span>`;
/* Группы ленты: выше — вышедшие; сейчас — у монтажёра; впереди — ещё без материалов. */
const ABOVE = new Set(["published", "unpublished"]);
const CUT = new Set(["edit_review", "edit_rework", "ready", "scheduled", "publish_error", "published", "unpublished"]);
const AT_EDITOR = new Set(["shot", "editing"]);
const groupOf = stage => ABOVE.has(stage) ? "above" : CUT.has(stage) || AT_EDITOR.has(stage) ? "now" : "ahead";
const STAGE_RANK = {edit_review: 0, edit_rework: 0, ready: 0, scheduled: 0, publish_error: 0, shot: 1, editing: 2, planned: 3, script_review: 3, script_rework: 3, draft: 3, published: 4, unpublished: 4};
const SORTS = [{id: "date", label: "Дата выхода"}, {id: "stage", label: "Этап: смонтировано → отснято → в монтаже → без материалов"}, {id: "uploads", label: "Новые загрузки сверху"}, {id: "number", label: "Номер"}];
const WISHES = [
  {type:"font",label:"Шрифт и титры",options:[["larger","Крупнее"],["smaller","Мельче"],["style","Другой стиль"],["none","Убрать титры"]]},
  {type:"transition",label:"Переход",options:[["cut","Резкая склейка"],["smooth","Плавно"],["zoom","Приближение"]]},
  {type:"volume",label:"Громкость",options:[["louder","Громче"],["quieter","Тише"]]},
  {type:"music",label:"Музыка на фон",options:[["add","Добавить"],["remove","Убрать"],["quieter","Тише"],["louder","Громче"]]},
  {type:"insert",label:"Врезка",options:[["overlay","Показать поверх видео"]]},
  {type:"other",label:"Другое",options:[["text","Своё пожелание"]]}
];
const phraseSource = v => Array.isArray(v?.segments) && v.segments.length > 0 && !v.editId;
const montageChip = (reel, stage, v = reel?.currentVersion) => {
  const pending = reel?.openEdits || reel?.requests?.some(r => r.kind === "redo" && ["accepted","in_progress"].includes(r.status));
  return pending || phraseSource(v) ? `<span class="cfk-chip" data-stage="${pending ? "editing" : "shot"}">${pending ? "У монтажёра" : "Выберите фразы"}</span>` : chip(stage);
};
const wishLine = note => {
  const def = WISHES.find(w => w.type === note.type), option = def?.options.find(o => o[0] === note.option)?.[1] || note.option;
  const where = note.from ? `${note.to && note.to !== note.from ? "Фразы " + note.from + "–" + note.to : "Фраза " + note.from}: ` : "Весь ролик: ";
  return `${where}${def?.label || note.type} — ${option}${note.text ? ": " + note.text : ""}${note.type === "insert" ? ". Голос остаётся на фоне" : ""}`;
};

const WD = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];
const dayOf = value => {const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ""));return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;};
const dateShort = value => {const d = dayOf(value);return d ? `${WD[d.getDay()]} ${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}` : "";};
const dateRu = value => value ? value.split("-").reverse().join(".") : "без даты";
const timeIn = (iso, timeZone) => {
  if (!iso) return "";
  try {return new Intl.DateTimeFormat("ru-RU", {timeZone: timeZone || undefined, weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit"}).format(new Date(iso)).replace(/^./, ch => ch.toUpperCase());}
  catch (_) {return String(iso).slice(0, 16).replace("T", " ");}
};
const STATE = {pending: "ждёт монтажа", in_progress: "в монтаже", done: "готово", cancelled: "отменено"};

/* Публикация площадки по данным автопостинга: подтверждение вне ЛК (receipt) или доставка. */
function platformPublication(posts, platform) {
  for (const post of posts) {
    const receipt = (post.externalReceipts || []).find(item => normPlatform(item.platform) === platform && !item.stale);
    if (receipt) return {state: "published", url: httpsUrl(receipt.url), at: receipt.publishedAt, post};
    const delivery = (post.deliveries || []).find(item => normPlatform(item.channelId) === platform);
    if (delivery?.status === "published") return {state: "published", url: httpsUrl(delivery.url), at: delivery.finishedAt, post};
  }
  for (const post of posts) {
    const targets = platformList(post.platformIds);
    if (!targets.includes(platform)) continue;
    const delivery = (post.deliveries || []).find(item => normPlatform(item.channelId) === platform);
    if (delivery?.status === "publishing" || post.status === "publishing") return {state: "publishing", post};
    if (["failed", "needs_review"].includes(delivery?.status) || ["failed", "needs_review"].includes(post.status)) return {state: "error", post};
    if (post.status === "published" && !(post.deliveries || []).length) return {state: "published", url: "", at: post.updatedAt, post};
    if (post.status === "scheduled") return {state: "scheduled", at: post.scheduledAt, post};
    return {state: "draft", post};
  }
  return {state: "none"};
}
/* Этап по публикациям: вышло хоть на одной площадке → «Опубликовано»; ошибка → «Ошибка публикации»; дата стоит → «Запланировано к выходу». */
function publicationStage(posts) {
  // Архив — уборка списка в кабинете, а не снятие с площадки: факт выхода архивной публикации учитывается.
  const kept = posts.filter(post => !post.deleted && post.status !== "cancelled");
  const live = kept.filter(post => !post.archive?.archivedAt);
  if (kept.some(post => (post.externalReceipts || []).some(item => !item.stale) || (post.deliveries || []).some(item => item.status === "published") || (post.status === "published" && !(post.deliveries || []).length))) return "published";
  if (live.some(post => ["failed", "needs_review"].includes(post.status))) return "publish_error";
  if (live.some(post => post.status === "scheduled")) return "scheduled";
  return "";
}

/* specs/231-lena-materials-requests: решение по ролику, своя подпись, просьбы агенту и «живой монтаж».
   Слова на экране — простые: без названий форматов и служебных адресов. Сервер старой версии этих полей не отдаёт —
   тогда блоки не показываются (признак нового сервера: список requests в карточке ролика). */
const DECISIONS = [["take", "Берём"], ["skip", "Не берём"], ["redo", "Переделать"]];
const REQUEST_STATUS = {accepted: "принято", in_progress: "в работе", ready: "готово, посмотрите", published: "опубликовано", rejected: "отклонено", waiting_owner: "ждёт решения владельца"};
const ASKS = [
  {kind: "redo", label: "Переделать", hint: "Напишите, что не так. Если дело в одном месте ролика — укажите отрезок.", text: "required", placeholder: "Например: затянуто начало, уберите паузу", segment: true},
  {kind: "publish", label: "Опубликовать", hint: "Агент подготовит публикацию этой версии. Сам ролик на площадки сразу не уйдёт: если нужно согласие владельца, просьба подождёт его решения.", text: "none"},
  {kind: "reschedule", label: "Перенести дату", hint: "Выберите новую дату выхода. Можно добавить пояснение.", text: "optional", placeholder: "Пояснение (необязательно)", date: true},
  {kind: "replace_text", label: "Заменить текст", hint: "Напишите новый текст или что в нём поменять.", text: "required", placeholder: "Например: короче и без цены"},
  {kind: "remove_from_plan", label: "Убрать из плана", hint: "Агент уберёт ролик из плана выхода. Можно написать причину.", text: "optional", placeholder: "Причина (необязательно)"},
  {kind: "message", label: "Написать агенту", hint: "Любой вопрос или пожелание по этому ролику.", text: "required", placeholder: "Ваше сообщение"}];
const mmss = ms => {const total = Math.max(0, Math.round(Number(ms) / 1000) || 0);return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;};
const parseMmss = value => {
  const m = /^\s*(?:(\d{1,2}):)?(\d{1,3})(?:[.,](\d))?\s*$/.exec(String(value ?? ""));
  return m ? (Number(m[1] || 0) * 60 + Number(m[2])) * 1000 + Number(m[3] || 0) * 100 : null;
};
const requestId = () => `mt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
/* «Живой монтаж»: чистые функции. Отрезки — как их отдал сервер; порядок не меняется, границы не двигаются. */
const liveOps = {
  /* specs/232: разметка версии может пометить отрезок «не в ролике» / «без звука» — это исходное состояние. */
  initial: segments => segments.map(item => ({enabled: item?.enabled !== false, sound: item?.sound !== false})),
  /* specs/354: автонарезка помечает вырезанное подписью «✂ Пауза …» / «✂ Дубль: …». Файл версии содержит всё,
     поэтому предложение — исходное положение переключателей; отправка идёт обычным «живым монтажом». */
  reason: label => typeof label !== "string" ? "" : label.startsWith("✂ Пауза ") ? "pause" : label.startsWith("✂ Дубль: ") ? "duplicate" : "",
  proposal: segments => segments.map(item => ({enabled: item?.enabled !== false && !liveOps.reason(item?.label), sound: item?.sound !== false})),
  changed: (toggles, segments) => segments
    ? toggles.some((item, i) => item.enabled !== (segments[i]?.enabled !== false) || item.sound !== (segments[i]?.sound !== false))
    : toggles.some(item => !item.enabled || !item.sound),
  active: toggles => toggles.some(item => !item.enabled || !item.sound),
  timeline(segments, toggles, ms) {
    let total = 0, elapsed = 0, count = 0;
    segments.forEach((s, i) => {if (toggles[i].enabled) {const length = s.endMs - s.startMs;total += length;elapsed += Math.max(0, Math.min(length, ms - s.startMs));count++;}});
    return {total, elapsed, count};
  },
  sourceAt(segments, toggles, elapsed) {
    const included = segments.filter((_, i) => toggles[i].enabled);
    for (const s of included) {const length = s.endMs - s.startMs;if (elapsed < length) return s.startMs + Math.max(0, elapsed);elapsed -= length;}
    return included.at(-1)?.endMs ?? 0;
  },
  /* Что делать плееру в момент ms: перейти к началу следующего отрезка «в ролике», остановиться (дальше всё убрано) или заглушить звук. */
  at(segments, toggles, ms) {
    const index = segments.findIndex(item => ms >= item.startMs && ms < item.endMs);
    if (index < 0) return {index, seekMs: null, stop: false, mute: false};
    if (toggles[index].enabled) return {index, seekMs: null, stop: false, mute: !toggles[index].sound};
    const next = segments.findIndex((_, i) => i > index && toggles[i].enabled);
    return next < 0 ? {index, seekMs: null, stop: true, mute: false} : {index, seekMs: segments[next].startMs, stop: false, mute: false};
  },
  body: (segments, toggles) => segments.map((item, i) => ({startMs: item.startMs, endMs: item.endMs, enabled: toggles[i].enabled, sound: toggles[i].sound}))
};
sb.materialsLive = {...liveOps, mmss, parseMmss};

function create(el, ctx) {
  const canEdit = ctx.can("autoposting.edit");
  const canReport = canEdit || ctx.can("autoposting.view");
  const problemDrafts = new Map();
  const problemStorage = ctx.user?.id != null ? `mt-problems:${ctx.companyCode}:${ctx.user.id}` : null;
  try {if (problemStorage) for (const [key, draft] of JSON.parse(sessionStorage.getItem(problemStorage) || "[]")) {
    if (typeof key === "string" && draft && typeof draft.id === "string" && typeof draft.text === "string") problemDrafts.set(key, {...draft, sending: false});
  }} catch (_) { /* Закрытое хранилище не мешает сообщить о проблеме. */ }
  const storeProblems = () => {try {if (problemStorage) sessionStorage.setItem(problemStorage, JSON.stringify([...problemDrafts]));} catch (_) {}};
  let problem = null, problemOpener = null;
  const sameCompany = data => data && (!data.companyCode || String(data.companyCode).toLowerCase() === String(ctx.companyCode).toLowerCase());
  const state = {reels: [], mentor: null, posts: [], shooting: {}, settings: null, info: null, items: [], sort: "date", open: null, item: null,
    platform: "", version: null, busy: false, epoch: 0, uploadIdea: null, archiveMode: false, archived: null, archiveError: "", confirm: null,
    live: null, ask: null, cancelRequest: null, reviewDrafts: new Map()};
  const notices=ctx.montageNotifications||window.SynapseModules?.montageNotifications;
  let notificationState=null;
  const noticeFor=id=>notificationState?.reels?.find(row=>row.reelId===Number(id));
  function noticeBadges(){
    el.querySelectorAll('.mt-card').forEach(card=>{
      card.querySelector('[data-montage-notice]')?.remove();
      const key=card.querySelector('[data-open]')?.dataset.open;
      const item=state.items.find(row=>row.key===key),notice=noticeFor(item?.reel?.id);
      if(!notice)return;
      const badge=document.createElement('span');badge.className='mt-card__notice';badge.dataset.montageNotice='';
      badge.textContent=notice.newVersion?'Новая версия':'Новый ответ';
      card.querySelector('.mt-card__body')?.append(badge);
    });
  }
  const unsubscribeNotices=notices?.subscribe(data=>{
    notificationState=data?.enabled&&data.companyCode===ctx.companyCode?data:null;noticeBadges();
  });
  ctx.signal.addEventListener('abort',()=>unsubscribeNotices?.(),{once:true});
  const api = {
    list: () => ctx.api.get("crm/autoposting/reels"),
    get: id => ctx.api.get("crm/autoposting/reels/" + id),
    adopt: postId => ctx.api.post("crm/autoposting/reels", {postId}),
    publication: (id, body) => ctx.api.post("crm/autoposting/reels/" + id + "/publication", body),
    /* specs/224-content-archive: «Убрать» — мягкое удаление ролика или версии, «Вернуть» — восстановление. */
    archived: () => ctx.api.get("crm/autoposting/reels", {archived: "1"}),
    archive: (id, body) => ctx.api.post("crm/autoposting/reels/" + id + "/archive", body),
    restore: id => ctx.api.post("crm/autoposting/reels/" + id + "/restore", {}),
    archiveVersion: (id, version, body) => ctx.api.post(`crm/autoposting/reels/${id}/versions/${version}/archive`, body),
    restoreVersion: (id, version) => ctx.api.post(`crm/autoposting/reels/${id}/versions/${version}/restore`, {}),
    /* specs/231: подпись и решение, просьбы агенту, «живой монтаж». */
    review: (id, body) => ctx.api.patch("crm/autoposting/reels/" + id, body),
    ask: (id, body) => ctx.api.post(`crm/autoposting/reels/${id}/requests`, body),
    cancelAsk: (id, request) => ctx.api.post(`crm/autoposting/reels/${id}/requests/${request}/cancel`, {}),
    liveEdit: (id, body) => ctx.api.post(`crm/autoposting/reels/${id}/live-edit`, body),
    /* specs/354: автонарезка исходника по расшифровке; сохраняет разметку версии. */
    autocut: (id, version) => ctx.api.post(`crm/autoposting/reels/${id}/versions/${version}/autocut`, {}),
    problem: (id, body) => ctx.api.post(`crm/autoposting/reels/${id}/problems`, body)
  };
  /* Дополнительные данные необязательны: без плана или публикаций экран показывает ролики как есть. */
  const optional = promise => Promise.resolve().then(() => promise()).catch(() => null);
  el.classList.add("mt-view");
  el.innerHTML = `<div class="mt-top" data-top></div><div data-dates></div>
    <p class="mt-status" role="status" data-status></p>
    <ul class="mt-list" data-grid aria-label="Рилсы монтажа"></ul>
    <section class="mt-archive" data-archive hidden aria-labelledby="mt-archive-title"><h3 id="mt-archive-title" class="mt-archive__title">Архив монтажа</h3>
      <p class="muted mt-hint">Убранные ролики. Файлы, версии и правки сохранены; «Вернуть» возвращает ролик в ленту. Публикации и соцсети архив не трогает.</p>
      <p class="mt-status" role="status" data-archive-status></p><ul class="mt-list mt-list--archive" data-archive-list aria-label="Убранные ролики"></ul></section>
    <details class="mt-retired" data-retired hidden><summary>Отменённые и заменённые</summary><p class="muted mt-hint">Ролики, чья публикация отменена или чей рилс заменён в контент-плане. Открываются как обычно; в общую ленту не входят.</p><ul class="mt-list mt-list--retired" data-retired-list aria-label="Отменённые и заменённые ролики"></ul></details>
    ${canEdit ? `<div class="mt-modal" data-upload-modal hidden><form class="mt-modal__box mt-upload" data-upload hidden role="dialog" aria-modal="true" aria-labelledby="mt-upload-title">
      <header class="mt-modal__head"><h2 id="mt-upload-title">Загрузить ролик</h2><button type="button" class="mt-x" data-upload-cancel aria-label="Закрыть">✕</button></header>
      <label>Файл<input type="file" name="file" accept="video/mp4,video/webm,.mp4,.webm" required></label>
      <p class="muted mt-hint">MP4 или WebM до 60 МБ. Если исходник больше — положите его в папку и укажите ссылку в «Контент-плане → Исходники». На площадки ничего не уходит.</p>
      <label>К какому рилсу из плана?<select name="idea" data-upload-idea></select></label>
      <p class="muted mt-hint" data-upload-link-note></p>
      <label>Название<input type="text" name="title" maxlength="200" required placeholder="Например: №2 «Первый визит»"></label>
      <label>Дата выхода<input type="date" name="releaseDate"></label>
      <fieldset class="mt-targets"><legend>Площадки</legend>${PLATFORMS.map(p => `<label><input type="checkbox" name="platforms" value="${p.id}"> ${esc(p.label)}</label>`).join("")}</fieldset>
      <p class="mt-status" role="status" data-upload-status></p>
      <div class="mt-actions"><button type="submit" class="plain-button primary" data-upload-submit>Загрузить</button><button type="button" class="plain-button" data-upload-cancel>Отмена</button></div>
    </form></div>` : ""}
    <div class="mt-modal" data-detail-modal hidden><section class="mt-modal__box mt-detail" data-detail hidden role="dialog" aria-modal="true" aria-labelledby="mt-detail-title"></section></div>
    ${canEdit ? `<div class="mt-modal mt-modal--confirm" data-confirm-modal hidden><form class="mt-modal__box mt-confirm" data-confirm role="alertdialog" aria-modal="true" aria-labelledby="mt-confirm-title" aria-describedby="mt-confirm-text">
      <h2 id="mt-confirm-title" data-confirm-title>Убрать в архив?</h2><p id="mt-confirm-text" data-confirm-text></p>
      <label>Причина (необязательно)<input type="text" name="reason" maxlength="500" placeholder="Например: лишняя версия"></label>
      <p class="mt-status" role="status" data-confirm-status></p>
      <div class="mt-actions"><button type="submit" class="plain-button primary" data-confirm-yes>Убрать</button><button type="button" class="plain-button" data-confirm-no>Отмена</button></div>
    </form></div>` : ""}`;
  const $ = selector => el.querySelector(selector);
  const status = text => {$("[data-status]").textContent = text || "";};
  const fail = error => status(error?.status === 403 ? "Нет доступа к монтажу этой компании." : "Не удалось загрузить: " + (error?.message || "ошибка сети"));

  /* ---------- Шапка: «Монтаж», «Загрузить ролик», календарь ▦ ⇅ в одну строку ---------- */
  let head = null, strip = null;
  const uploadButton = (canReport ? `<button type="button" class="plain-button mt-problem-open" data-problem-open>Сообщить о проблеме</button>` : "")
    + (canEdit ? `<button type="button" class="plain-button primary mt-upload-open" data-upload-open>Загрузить ролик</button>` : "")
    + `<button type="button" class="plain-button mt-archive-toggle" data-archive-toggle aria-pressed="false" aria-controls="mt-archive-title">Архив</button>`;
  function renderHead() {
    const K = kit(), top = $("[data-top]");
    const sheetUrl = state.settings?.settings?.contentPlanSheetUrl || "";
    if (!K) {
      top.innerHTML = `<div class="cfk-head"><div class="cfk-head-row"><h2 class="cfk-title">Монтаж</h2>${uploadButton}</div></div>`;
      return;
    }
    if (!head) {
      state.sort = K.getSort("materials", SORTS);
      head = K.header({title: "Монтаж", extraHtml: uploadButton, actions: ["calendar", "sheet", "sort"], sheetUrl, sortOptions: SORTS, sortKey: "materials",
        onSort: id => {state.sort = id;renderGrid();}, onCalendar: open => strip?.setOpen(open)});
      top.replaceChildren(head);
      strip = K.dateStrip({tz: zoneLabel(state.timeZone), timeZone: state.timeZone || undefined, marked: markedDates(), onSelect: date => scrollToDate(K.dayKey(date))});
      $("[data-dates]").replaceChildren(strip);
    } else strip?.setMarked(markedDates());
  }
  const zoneLabel = zone => zone === "Asia/Irkutsk" ? "Иркутское время" : zone ? "Часовой пояс компании: " + zone : "Время устройства";
  const markedDates = () => [...new Set(state.items.map(item => item.date).filter(Boolean))];
  function scrollToDate(key) {
    const list = $("[data-grid]"), rows = [...list.querySelectorAll(".mt-card[data-date]")];
    const target = rows.find(row => row.dataset.date === key) || rows.find(row => row.dataset.date && row.dataset.date > key) || rows.at(-1);
    if (!target) return;
    const top = target.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop - 4;
    if (typeof list.scrollTo === "function") list.scrollTo({top, behavior: "smooth"}); else list.scrollTop = top;
  }

  /* ---------- Данные ---------- */
  async function load() {
    const epoch = ++state.epoch;status("Загружаем монтаж…");
    try {
      const [result, mentor, posts, shooting, settings, info] = await Promise.all([api.list(),
        optional(() => ctx.api.get("crm/media-mentor")), optional(() => ctx.api.get("crm/autoposting/posts")), optional(() => ctx.api.get("shooting/reels")),
        optional(() => ctx.settings?.content?.get()), optional(() => ctx.api.get("crm/company-information"))]);
      if (epoch !== state.epoch || ctx.signal.aborted) return;
      if (String(result.companyCode).toLowerCase() !== String(ctx.companyCode).toLowerCase()) return;
      state.reels = Array.isArray(result.reels) ? result.reels : [];
      state.mentor = sameCompany(mentor) ? mentor : null;
      state.posts = sameCompany(posts) && Array.isArray(posts?.posts) ? posts.posts : [];
      state.shooting = sameCompany(shooting) && shooting?.reels && typeof shooting.reels === "object" ? shooting.reels : {};
      state.settings = settings || null;
      state.info = sameCompany(info) ? info : null;
      await loadReelPosts(epoch);
      if (epoch !== state.epoch || ctx.signal.aborted) return;
      /* Пояс: кабинет (ctx.company) → /media-mentor нового сервера (company.timeZone) → сведения компании → настройки. */
      state.timeZone = ctx.company?.timeZone || state.mentor?.company?.timeZone || state.info?.profile?.timezone || state.settings?.settings?.timezone || "";
      build();status("");renderHead();renderGrid();
    } catch (error) {if (!ctx.signal.aborted) {renderHead();fail(error);}}
  }
  /* Список /autoposting/posts отдаёт только активные публикации (без архива, до 200). Старые ролики, загруженные до связи
     с планом, ссылаются на свою публикацию только через postId — её читаем по одной (GET /autoposting/posts/:id), чтобы этап
     ролика шёл по факту публикации, а не «Монтаж на согласовании». Не больше 40 запросов; ошибка одной не мешает остальным. */
  async function loadReelPosts(epoch) {
    const known = new Set(state.posts.map(post => String(post.id)));
    const missing = [...new Set(state.reels.filter(reel => !reel.ideaId && !reel.planLink?.ideaId && reel.postId != null && !known.has(String(reel.postId)))
      .map(reel => String(reel.postId)))].filter(id => /^\d+$/.test(id)).slice(0, 40);
    if (!missing.length) return;
    const found = await Promise.all(missing.map(id => optional(() => ctx.api.get("crm/autoposting/posts/" + id))));
    if (epoch !== state.epoch || ctx.signal.aborted) return;
    const extra = found.filter(post => post && post.id != null && sameCompany(post) && !known.has(String(post.id)));
    if (extra.length) state.posts = [...state.posts, ...extra];
  }
  /* Ролик без связи с планом и без публикации, чьё название сервер пометил «ОТМЕНЁН …» / «ЗАМЕНЁН на …». */
  const retiredByTitle = reel => {const text = String(reel.title || "").trim().toLocaleLowerCase("ru");return text.startsWith("отменён") || text.startsWith("отменен") ? "cancelled" : text.startsWith("заменён") || text.startsWith("заменен") ? "replaced" : "";};
  /* Позиции ленты: видео-рилсы плана (номер = номер строки плана) и ролики без связи с планом. Связь ролика с рилсом плана —
     только серверная: ролик → публикация автопостинга (postId) → planLink.ideaId. По названию и дате не угадываем. */
  function build() {
    const days = state.mentor?.plan?.days || [], variants = state.mentor?.variants || [];
    const wholePlan = state.mentor?.approval?.status === "approved";
    const postById = new Map(state.posts.map(post => [String(post.id), post]));
    const postsByIdea = new Map();
    state.posts.forEach(post => {const id = post.planLink?.ideaId;if (id) (postsByIdea.get(id) || postsByIdea.set(id, []).get(id)).push(post);});
    const reelsByIdea = new Map(), loose = [];
    const ideaIds = new Set(days.map(day => day.ideaId));
    for (const reel of state.reels) {
      // Новый сервер хранит связь ролика с идеей сам (reel.ideaId / planLink, specs/209); старый — только через публикацию.
      const ideaId = reel.ideaId || reel.planLink?.ideaId || postById.get(String(reel.postId))?.planLink?.ideaId;
      if (ideaId && ideaIds.has(ideaId)) (reelsByIdea.get(ideaId) || reelsByIdea.set(ideaId, []).get(ideaId)).push(reel);
      else loose.push(reel);
    }
    const video = idea => {
      const kinds = [idea.format, ...Object.values(idea.variants || {}).map(v => v?.format)];
      const places = [idea.platform, ...Object.keys(idea.variants || {})];
      return kinds.some(f => f === "reel" || f === "story") || places.some(p => ["tiktok", "youtube", "youtube_shorts"].includes(p)) || String(idea.script || "").trim() !== "";
    };
    const items = [];
    days.forEach((idea, index) => {
      const linked = reelsByIdea.get(idea.ideaId) || [];
      // Черновик плана с роликом (загружен «вне плана») остаётся в Монтаже: иначе ролик пропал бы из ленты.
      if (!linked.length && (!video(idea) || idea.productionStatus === "draft")) return;
      // Основной ролик рилса: свой ролик «Материалов» с наибольшим числом версий, иначе видео из карточки плана.
      const reel = linked.slice().sort((a, b) => (b.source === "materials") - (a.source === "materials") || (b.versionCount || 1) - (a.versionCount || 1))[0] || null;
      const posts = postsByIdea.get(idea.ideaId) || [];
      const shot = state.shooting[idea.ideaId] || {};
      const own = variants.filter(v => v.ideaId === idea.ideaId).map(v => v.status);
      // Этап, вычисленный сервером по фактам (idea.stage), главнее клиентской догадки; без него — прежний расчёт.
      let stage = STAGE_LABEL[idea.stage] ? idea.stage : publicationStage(posts);
      if (!stage && reel) stage = reel.openEdits ? "edit_rework" : "edit_review";
      if (!stage) {
        const production = shot.manualStatus || idea.productionStatus || shot.status;
        if (production === "editing") stage = "editing";
        else if (production === "shot") stage = "shot";
      }
      if (!stage) stage = own.includes("rejected") ? "script_rework" : own.includes("pending") ? "script_review" : own.includes("approved") || wholePlan ? "planned" : "script_review";
      items.push({key: reel ? reel.key : "idea:" + idea.ideaId, ideaId: idea.ideaId, number: index + 1, title: idea.topic || "Без темы", date: idea.date || "",
        stage, reel, posts, publications: Array.isArray(idea.publications) ? idea.publications : null,
        platforms: platformList([...Object.keys(idea.variants || {}), idea.platform, ...(reel?.platforms || [])])});
    });
    /* Макет 07.11 (#mat): в общей ленте — рилсы плана и ролики «вне плана». Ролик, чья публикация снята/удалена,
       или ролик рилса, которого больше нет в плане (рилс заменён), не выдаётся за «Монтаж на согласовании»:
       он уходит в свёрнутый блок внизу «Отменённые и заменённые». Решение — только по полям сервера. */
    const retired = [];
    for (const reel of loose) {
      const post = reel.postId != null ? postById.get(String(reel.postId)) : null;const posts = post ? [post] : [];
      const linkedIdea = reel.ideaId || reel.planLink?.ideaId || post?.planLink?.ideaId || "";
      const why = post && (post.status === "cancelled" || post.deleted || post.archive?.archivedAt) ? "cancelled" : linkedIdea && days.length && !ideaIds.has(linkedIdea) ? "replaced"
        : !linkedIdea && reel.postId == null ? retiredByTitle(reel) : "";
      const stage = why === "cancelled" ? (publicationStage(posts) === "published" ? "published" : "unpublished") : publicationStage(posts) || (reel.openEdits ? "edit_rework" : "edit_review");
      const item = {key: reel.key, ideaId: null, number: null, title: reel.title, date: reel.releaseDate || "", stage, reel, posts, platforms: platformList(reel.platforms), retired: why && stage !== "published" ? why : ""};
      if (why && stage !== "published") retired.push(item); else items.push(item);
    }
    items.forEach(item => {item.group = groupOf(item.stage);item.uploadedAt = item.reel?.currentVersion?.createdAt || "";});
    retired.forEach(item => {item.group = "retired";item.uploadedAt = item.reel?.currentVersion?.createdAt || "";});
    state.items = items;state.retired = retired;
  }
  const byDate = (a, b) => (a.date || "9999").localeCompare(b.date || "9999") || (a.number ?? 1e9) - (b.number ?? 1e9) || String(a.key).localeCompare(String(b.key));
  const GROUP_ORDER = {above: 0, now: 1, ahead: 2};
  function sorted() {
    const list = state.items.slice();
    if (state.sort === "stage") return list.sort((a, b) => STAGE_RANK[a.stage] - STAGE_RANK[b.stage] || byDate(a, b));
    if (state.sort === "uploads") return list.sort((a, b) => (b.uploadedAt || "").localeCompare(a.uploadedAt || "") || (b.reel ? 1 : 0) - (a.reel ? 1 : 0) || byDate(a, b));
    if (state.sort === "number") return list.sort((a, b) => (a.number ?? 1e9) - (b.number ?? 1e9) || byDate(a, b));
    return list.sort((a, b) => GROUP_ORDER[a.group] - GROUP_ORDER[b.group] || byDate(a, b));
  }
  const hasCut = item => item.reel && CUT.has(item.stage) && safeUrl(item.reel.currentVersion?.mediaUrl);
  /* «№N тема»: если тема из плана уже начинается со своего номера («№3 …»), второй номер не добавляем. */
  function numTitle(number, title) {
    const text = String(title || "").trim();
    if (!number || /^№\s?\d+/.test(text)) return text;
    return `№${number} ${text}`;
  }
  /* specs/231: решение по ролику и число открытых просьб видны прямо в ленте. */
  function reviewNote(reel) {
    const decision = DECISIONS.find(([id]) => id === reel?.decision), asks = Number(reel?.openRequests) || 0;
    return (decision ? `<span class="mt-card__note mt-decision-note" data-decision="${decision[0]}">${esc(decision[1])}</span>` : "")
      + (asks ? `<span class="mt-card__note" data-open-requests>Просьб: ${asks}</span>` : "");
  }
  function cardHtml(item) {
    const media = hasCut(item) ? safeUrl(item.reel.currentVersion.mediaUrl) : "";
    const preview=media&&sb.reelPlayback?.previewUrl(media);
    const thumb = media ? `<span class="mt-thumb"><video muted playsinline preload="metadata"${preview?` data-thumbnail-source="${esc(media)}"`:` src="${esc(media)}#t=0.5"`}></video></span>` : `<span class="mt-thumb mt-thumb--empty" aria-hidden="true">✂</span>`;
    const version = item.reel?.currentVersion ? ` · v${esc(item.reel.currentVersion.version ?? 1)}` : "";
    const when = item.date ? `${esc(dateShort(item.date))}${version}` : `${item.number ? "дата — по плану" : "без даты"}${version}`;
    const note = item.retired ? "" : AT_EDITOR.has(item.stage) ? "Идёт монтаж" : item.group === "ahead" ? "Материалы не загружены" : "";
    const title = numTitle(item.number, item.title);
    const stageChip = item.retired ? `<span class="cfk-chip mt-chip-retired" data-stage="unpublished">${item.retired === "cancelled" ? "Публикация отменена" : "Заменён в плане"}</span>` : montageChip(item.reel, item.stage);
    const body = `${thumb}<span class="mt-card__body"><strong class="mt-card__title">${esc(title)}</strong><span class="mt-card__date">${when}</span>
      <span class="mt-card__foot"><span class="mt-card__st">${stageChip}${note ? `<span class="mt-card__note">${note}</span>` : ""}${reviewNote(item.reel)}</span>
      <span class="mt-card__pf">${item.platforms.map(id => esc(platformOf(id).short)).join(" · ")}</span></span></span>`;
    const clickable = item.reel || (canEdit && AT_EDITOR.has(item.stage));
    const removable = canEdit && item.reel && (item.reel.id || item.reel.postId != null);
    const remove = removable ? `<button type="button" class="plain-button mt-card__remove" data-remove="${esc(item.key)}" aria-label="${esc("Убрать " + title + " в архив")}">Убрать</button>` : "";
    const attrs = `data-group="${item.group}" data-stage="${esc(item.stage)}" data-date="${esc(item.date)}"`;
    return clickable
      ? `<li class="mt-card${remove ? " mt-card--act" : ""}" ${attrs}><button type="button" class="mt-card__open" ${item.reel ? `data-open="${esc(item.key)}"` : `data-upload-for="${esc(item.ideaId)}"`} aria-label="${esc(item.reel ? "Открыть " + title : "Загрузить ролик к " + title)}">${body}</button>${remove}</li>`
      : `<li class="mt-card" ${attrs}><div class="mt-card__open mt-card__open--static">${body}</div></li>`;
  }
  function renderGrid() {
    const list = $("[data-grid]");
    const items = sorted();
    list.innerHTML = items.map(cardHtml).join("");
    const retired = state.retired || [], box = $("[data-retired]");
    if (box) {
      box.hidden = !retired.length || state.archiveMode;
      box.querySelector("summary").textContent = `Отменённые и заменённые · ${retired.length}`;
      box.querySelector("[data-retired-list]").innerHTML = retired.slice().sort(byDate).map(cardHtml).join("");
    }
    el.querySelectorAll('video[data-thumbnail-source]').forEach(video=>{sb.reelPlayback.thumbnail(video,video.dataset.thumbnailSource);video.removeAttribute('data-thumbnail-source');});
    if (!items.length) status("Пока нет рилсов: они появятся из контент-плана и после загрузки ролика.");
    const K = kit();
    if (K && items.length) {
      const feed = state.sort === "date";
      K.feedStart(list, {isAbove: node => feed && node.dataset.group === "above", aboveLabel: "↑ выше — опубликованные",
        ...(feed ? {aheadSelector: '[data-group="ahead"]', aheadLabel: "↓ впереди — ещё без материалов"} : {})});
    }
    noticeBadges();
  }

  /* ---------- Окно публикации ---------- */
  const modal = (name, show) => {const wrap = $(`[data-${name}-modal]`);if (wrap) {wrap.hidden = !show;document.body.classList.toggle("mt-modal-open", Boolean(el.querySelector(".mt-modal:not([hidden])")));}};
  let returnFocus = null;
  async function open(key) {
    const item = state.items.find(entry => entry.key === key) || null;
    const summary = item?.reel || state.reels.find(reel => reel.key === key);if (!summary) return;
    const visibleNotice=noticeFor(summary.id);
    returnFocus = document.activeElement;
    state.item = item;state.open = {...summary, versions: [summary.currentVersion].filter(Boolean), log: []};
    const targets = item?.platforms?.length ? item.platforms : platformList(summary.platforms);
    state.platform = targets[0] || PLATFORMS[0].id;state.version = summary.currentVersion?.version ?? 1;
    renderDetail();
    if (summary.id) {
      try {const full = await api.get(summary.id);if (state.open?.key !== key || ctx.signal.aborted) return;state.open = full;state.version = full.currentVersion?.version ?? 1;renderDetail();
        if(visibleNotice)void notices.read(summary.id,visibleNotice.throughId).catch(()=>{});}
      catch (error) {if (!ctx.signal.aborted) detailStatus("Не удалось обновить ролик: " + (error?.message || "ошибка сети"));}
    }
  }
  function close() {
    const player=el.querySelector('[data-player]');sb.reelPlayback?.get(player)?.destroy();player?.pause();
    const key=state.open?.key,scroll=$("[data-grid]").scrollTop;
    const review=reviewDraft();if(review&&key)state.reviewDrafts.set(key,review);
    if (state.open?.id) syncReelSummary(state.open);
    storeLive();closeWish();state.open = null;state.item = null;state.live = null;state.ask = null;state.cancelRequest = null;$("[data-detail]").hidden = true;modal("detail", false);
    build();renderGrid();$("[data-grid]").scrollTop=scroll;
    const opener = $("[data-upload-open]");if (opener) opener.hidden = false;
    const focus=returnFocus?.isConnected?returnFocus:[...el.querySelectorAll('[data-open]')].find(n=>n.dataset.open===key);
    focus?.focus?.({preventScroll: true});
  }
  const currentVersion = () => (state.open.versions || []).find(v => v.version === state.version) || state.open.currentVersion;
  /* Ссылка на страницу сообщества/канала из ссылок компании (CRM socials) — когда ссылку на сам пост получить нельзя. */
  function communityUrl(platform) {
    const socials = Array.isArray(state.info?.profile?.socials) ? state.info.profile.socials : [];
    const types = {vk: ["vk"], telegram: ["telegram_channel", "telegram"], max: ["max"], instagram: ["instagram"], tiktok: ["tiktok"], youtube_shorts: ["youtube"]}[platform] || [];
    for (const type of types) {const found = socials.find(item => item.type === type && httpsUrl(item.url));if (found) return httpsUrl(found.url);}
    return "";
  }
  /* Публикация площадки из ответа нового сервера (idea.publications: platform, status, url, publishedAt). */
  const SERVER_PUB = {published: "published", scheduled: "scheduled", publishing: "publishing", error: "error", draft: "draft"};
  function serverPublication(list, platform) {
    const own = (Array.isArray(list) ? list : []).filter(entry => normPlatform(entry?.platform) === platform);
    const entry = own.find(item => item.status === "published" && httpsUrl(item.url)) || own.find(item => item.status === "published") || own[0];
    const kind = entry && SERVER_PUB[entry.status];
    return kind ? {state: kind, url: httpsUrl(entry.url), at: kind === "published" ? entry.publishedAt : null} : null;
  }
  function publicationRow(platform, posts, publications) {
    let pub = platformPublication(posts, platform);
    const server = serverPublication(publications, platform);
    // Сервер видит и публикации ролика, связанные с идеей без переноса плана: берём его факт, если у кабинета своего нет
    // или у кабинета нет ссылки на вышедший пост.
    if (server && (pub.state === "none" || (server.state === "published" && (pub.state !== "published" || !pub.url))))
      pub = {...pub, ...server, url: server.url || pub.url || "", at: server.at || pub.at};
    const tz = pub.post?.timezone || state.timeZone;
    const label = `<b>${esc(platformOf(platform).short)}</b>`;
    if (pub.state === "published") {
      const at = pub.at ? ` · ${esc(timeIn(pub.at, tz))}` : "";
      if (pub.url) return `<li data-pub="${platform}" data-pub-state="post">${label}<a href="${esc(pub.url)}" target="_blank" rel="noopener noreferrer">вышло ↗</a><span class="muted">${at}</span></li>`;
      const community = communityUrl(platform);
      if (community) return `<li data-pub="${platform}" data-pub-state="community">${label}<a href="${esc(community)}" target="_blank" rel="noopener noreferrer">вышло · сообщество ↗</a><span class="muted">${at}</span></li>`;
      return `<li data-pub="${platform}" data-pub-state="later">${label}<span>вышло · ссылка позже</span><span class="muted">${at}</span></li>`;
    }
    const text = {publishing: "отправляется", error: "ошибка — проверьте в «Постинге»", scheduled: `запланировано${pub.at ? " · " + esc(timeIn(pub.at, tz)) : ""}`, draft: "черновик публикации", none: "не опубликовано"}[pub.state];
    return `<li data-pub="${platform}" data-pub-state="${pub.state}">${label}<span class="muted">${text}</span></li>`;
  }
  function captionFor(posts, platform) {
    for (const post of posts) {const text = post.captions?.[platform] || "";if (text.trim()) return text;}
    for (const post of posts) {if (String(post.text || "").trim()) return post.text;}
    return "";
  }
  /* specs/227-plan-caption-to-post: текст из плана для площадки маски — тем же выбором, что сервер при «Создать публикацию»:
     своя версия площадки, иначе основной текст (основная площадка или первая непустая версия, укладывающаяся в свой лимит).
     Текст длиннее лимита площадки сервер не подставит — здесь он и не обещается. Тема в архиве плана текста не даёт.
     Лимиты — mentor.vocabulary.captionLimits; у старого сервера — те же значения CAPTION_PLATFORMS. */
  const CAPTION_LIMITS = {instagram: 2200, tiktok: 2200, youtube_shorts: 5000, vk: 15000, telegram: 1024, max: 4000, two_gis: 2000};
  function planCaption(ideaId, platform) {
    if (!ideaId) return {status: "none"};
    if ((state.mentor?.archivedIdeas || []).some((item) => item?.ideaId === ideaId)) return {status: "archived"};
    const idea = (state.mentor?.plan?.days || []).find((day) => day.ideaId === ideaId);
    if (!idea) return {status: "none"};
    const limits = {...CAPTION_LIMITS, ...(state.mentor?.vocabulary?.captionLimits || {})}, limit = (id) => Number(limits[id]) || 0;
    const variants = idea.variants || {}, own = (id) => variants[id] && !variants[id].excluded ? String(variants[id].text || "").trim() : "";
    const fits = (id) => own(id) && (!limit(id) || own(id).length <= limit(id)), label = platformOf(platform).label;
    if (own(platform)) return fits(platform) ? {status: "ok", text: own(platform)}
      : {status: "too_long", message: `Текст для ${label} в контент-плане длиннее лимита площадки ${limit(platform)} — сократите его в плане, иначе он не подставится.`};
    const main = [idea.platform, ...Object.keys(variants)].filter(Boolean).find(fits);
    if (!main) return {status: "empty"};
    if (limit(platform) && own(main).length > limit(platform))
      return {status: "too_long", message: `Основной текст плана длиннее лимита площадки ${label} (${limit(platform)}) — добавьте текст для ${label} в контент-плане, иначе для неё текста не будет.`};
    return {status: "ok", text: own(main)};
  }
  function captionHtml(posts, ideaId) {
    const caption = captionFor(posts, state.platform);
    if (caption) return `<p class="mt-caption" data-caption>${esc(caption)}</p>`;
    const plan = planCaption(ideaId, state.platform);
    if (plan.status === "ok") return `<p class="mt-caption" data-caption data-from-plan>${esc(plan.text)}</p><p class="muted mt-caption-src" data-caption-source>Из контент-плана — подставится в черновик при «Создать публикацию».</p>`;
    const text = plan.status === "too_long" ? plan.message : plan.status === "empty" ? "Текста публикации пока нет. Добавьте текст публикации в контент-плане."
      : plan.status === "archived" ? "Текста публикации пока нет. Тема убрана в архив контент-плана — текст из плана не подставится." : "Текста публикации пока нет.";
    return `<p class="mt-caption muted" data-caption${plan.status === "too_long" ? ' data-plan-too-long' : ""}>${esc(text)}</p>`;
  }
  /* specs/225-cf-theme-sources: «📁 Исходники» и «🎬 Монтаж» связанной темы плана (/media-mentor → ideaLinks). Только https. */
  function folderLinks(ideaId) {
    const own = ideaId && state.mentor?.ideaLinks?.[ideaId];
    if (!own) return "";
    const href = value => {try {const u = new URL(String(value || ""));return u.protocol === "https:" && u.hostname && !u.username && !u.password ? u.href : "";} catch {return "";}};
    const links = [[own.sourcesUrl, "📁 Исходники"], [own.montageUrl, "🎬 Монтаж"]].map(([v, label]) => [href(v), label]).filter(([v]) => v);
    return links.length ? `<p class="mt-folders" data-folders>${links.map(([v, label]) => `<a class="plain-button" href="${esc(v)}" target="_blank" rel="noopener noreferrer">${label}</a>`).join("")}</p>` : "";
  }
  function renderDetail() {
    const reel = state.open, item = state.item, version = currentVersion(), media = safeUrl(version?.mediaUrl), node = $("[data-detail]");
    const previous=node.querySelector('[data-player]');sb.reelPlayback?.get(previous)?.destroy();previous?.pause();
    const playerSource=sb.reelPlayback?.previewUrl(media)?'':media;
    node.hidden = false;modal("detail", true);
    if (!state.busy) toggleUpload(false);const opener = $("[data-upload-open]");if (opener) opener.hidden = true;
    const versions = reel.versions || [];
    const posts = item?.posts || [];
    const stage = item?.stage || "edit_review";
    const targets = item?.platforms?.length ? item.platforms : platformList(reel.platforms);
    const switcher = platformList(["instagram", "tiktok", "youtube_shorts", "vk", "telegram", ...targets]);
    const title = numTitle(item?.number, item?.title || reel.title);
    const published = stage === "published";
    const review=reviewDraft(),form=el.querySelector('[data-review]');
    if(review)state.reviewDrafts.set(reel.key,review);
    else if(form?.dataset.reel===String(reel.id))state.reviewDrafts.delete(reel.key);
    const unsaved=state.reviewDrafts.get(reel.key)||null;
    node.innerHTML = `<header class="mt-modal__head"><h2 id="mt-detail-title" tabindex="-1" data-title>${esc(title)}</h2><button type="button" class="mt-x" data-back aria-label="Закрыть">✕</button></header>
      <p class="mt-detail__meta"><span class="muted">${esc(item?.date ? dateShort(item.date) : dateRu(reel.releaseDate))} · версия v${esc(version?.version ?? 1)}${version?.note ? " · " + esc(version.note) : ""}</span> ${montageChip(reel, stage, version)}</p>
      <div class="mt-layout">
        <div class="mt-phone">
          <fieldset class="mt-platforms" aria-label="Маска площадки">${switcher.map(id => `<label title="${esc(platformOf(id).label)}"><input type="radio" name="mt-platform" value="${id}"${id === state.platform ? " checked" : ""}><span>${esc(platformOf(id).short)}</span></label>`).join("")}</fieldset>
          <div class="mt-stick"><div class="mt-screen">${media ? `<video controls playsinline preload="metadata"${playerSource?` src="${esc(playerSource)}"`:""} data-player></video>` : "<p>Файл не найден</p>"}${maskHtml(state.platform)}</div>${media ? `<div class="mt-transport" data-live-transport><button type="button" class="plain-button" data-live-play>▶ Смотреть</button><button type="button" class="plain-button" data-live-start>⏮ С начала</button><input type="range" min="0" max="1000" value="0" aria-label="Прогресс итогового ролика" data-live-progress><p data-live-time></p><p data-live-count></p><p role="status" data-playback-status></p><button type="button" class="plain-button" data-playback-retry hidden>Повторить загрузку</button><div data-live-mobile-actions></div></div>` : ""}</div>
          <label class="mt-toggle"><input type="checkbox" data-mask-toggle checked> Маска площадки</label>
          <p class="muted mt-note">Тёмные зоны — где лягут шапка, подпись и кнопки ${esc(platformOf(state.platform).label)}. Зоны ориентировочные.</p>
        </div>
        <div class="mt-side">
          ${versions.length > 1 ? `<label class="mt-version">Версия<select data-version>${versions.map(v => `<option value="${v.version}"${v.version === state.version ? " selected" : ""}>v${v.version}${v.editId ? " · правка №" + esc(v.editId) : ""}</option>`).join("")}</select></label>` : ""}
          ${liveHtml(reel, version)}
          ${phraseSource(version) ? "" : `<details class="mt-publication" data-publication><summary>Публикация и решение</summary>
          <h3>Публикация по площадкам</h3>
          <ul class="mt-pubs" data-pubs>${targets.map(id => publicationRow(id, posts, item?.publications)).join("") || `<li class="muted">Площадки не выбраны</li>`}</ul>
          <h3 data-caption-head>Текст публикации · ${esc(platformOf(state.platform).short)}</h3>
          <div data-caption-box>${captionHtml(posts, item?.ideaId || reel.ideaId)}</div>
          ${folderLinks(item?.ideaId)}
          <div class="mt-actions">
            ${media ? `<a class="plain-button" href="${esc(media)}" download="${esc(reel.title)} v${esc(version?.version ?? 1)}.mp4" data-download>Скачать</a>` : ""}
            ${canEdit ? (sb.reelEditor ? `<button type="button" class="plain-button" data-edit>Редактировать</button>` : `<button type="button" class="plain-button" disabled aria-disabled="true" title="Редактор монтажа скоро">Редактировать · скоро</button>`) : ""}
            ${canEdit && !published && reel.id ? `<button type="button" class="plain-button${postOf(reel) ? "" : " primary"}" data-publish>Создать публикацию</button>` : ""}
            ${postOf(reel) ? `<button type="button" class="plain-button${reel.id && canEdit && !published ? " primary" : ""}" data-open-post>Открыть публикацию в «Постинге»</button>` : ""}
            ${canEdit && versions.length > 1 && reel.id ? `<button type="button" class="plain-button" data-remove-version>Убрать версию v${esc(version?.version ?? state.version)}</button>` : ""}
            ${canEdit && (reel.id || reel.postId != null) ? `<button type="button" class="plain-button mt-remove" data-remove-open>Убрать</button>` : ""}
          </div>
          ${reviewHtml(reel)}${askHtml(reel)}${historyHtml(reel)}
          ${(reel.archivedVersionList || []).length ? `<h3>Убранные версии</h3><ul class="mt-archived-versions">${reel.archivedVersionList.map(v => `<li><span>v${esc(v.version)}${v.archive?.reason ? " · " + esc(v.archive.reason) : ""}</span>${canEdit ? `<button type="button" class="plain-button" data-restore-version="${esc(v.version)}">Вернуть</button>` : ""}</li>`).join("")}</ul>` : ""}
          ${canEdit && reel.id && !published ? `<fieldset class="mt-targets" data-targets><legend>Площадки публикации</legend>${PLATFORMS.map(p => `<label><input type="checkbox" value="${p.id}"${(targets.length ? targets : [state.platform]).includes(p.id) ? " checked" : ""}> ${esc(p.label)}</label>`).join("")}</fieldset>` : ""}
          ${(reel.edits || []).length ? `<h3>Правки</h3><ul class="mt-edits">${reel.edits.map(e => `<li><strong>№${esc(e.id)}</strong> к v${esc(e.baseVersion)} · ${esc(STATE[e.status] || e.status)}${e.resultVersion ? " → v" + esc(e.resultVersion) : ""}<br><span class="muted">${esc(e.kind === "request" ? e.comment : "список правок монтажа" + (e.comment ? ": " + e.comment : ""))}</span></li>`).join("")}</ul>` : ""}
          </details>`}
          <p class="mt-status" role="status" data-detail-status></p>
          ${requestsHtml(reel)}
          ${canReport && reel.id ? `<div class="mt-problem-card"><button type="button" class="plain-button" data-problem-card>Сообщить о проблеме</button><p role="status" data-problem-result>${(reel.problemReports || []).map(r => `Отправлено, задача №${esc(r.taskId)}`).join(" · ")}</p></div>` : ""}
        </div></div>`;
    node.querySelector("[data-title]").focus({preventScroll: true});
    restoreReview(unsaved);
    const player = node.querySelector("[data-player]");
    if (player) {
      player.addEventListener("timeupdate", () => previewTick(player));
      for (const event of ["play", "pause", "ended", "loadedmetadata"]) player.addEventListener(event, () => paintPlayback(player));
      player.addEventListener("error", () => playbackError());
      player.addEventListener("playing", () => playbackError(""));
      sb.reelPlayback?.attach(player,media,{signal:ctx.signal,onStatus:playbackError});
    }
    placeLiveActions();paintPlayback(player);
  }

  /* ---------- specs/231: решение, подпись, просьбы агенту, «живой монтаж», история ---------- */
  const fresh = reel => Boolean(reel?.id) && Array.isArray(reel.requests);
  // Отдельная форма: её открытие и отправка сохраняют плеер, черновики подписи и живого монтажа.
  function problemForm() {
    let wrap = $("[data-problem-modal]");
    if (!wrap) {
      wrap = document.createElement("div");wrap.className = "mt-modal mt-modal--problem";wrap.dataset.problemModal = "";wrap.hidden = true;
      wrap.innerHTML = `<form class="mt-modal__box mt-problem" data-problem-form role="dialog" aria-modal="true" aria-labelledby="mt-problem-title" novalidate>
        <h2 id="mt-problem-title">Сообщить о проблеме</h2><label>Ролик<select name="reel" data-problem-reel></select></label>
        <p class="muted" data-problem-version></p><label>Что не работает?<textarea name="text" maxlength="1500" rows="5" required data-problem-text></textarea></label>
        <p role="status" class="mt-status" data-problem-status></p><div class="mt-actions"><button type="submit" class="plain-button primary" data-problem-send>Отправить</button><button type="button" class="plain-button" data-problem-new hidden>Другая проблема</button>
        <button type="button" class="plain-button" data-problem-close>Закрыть</button></div></form>`;
      el.append(wrap);
    }
    return wrap.querySelector("form");
  }
  function selectProblem(id, version) {
    const reel = [state.open, ...state.reels].find(r => r?.id === Number(id));
    if (!reel) {problem = null;return;}
    const v = version ?? reel.currentVersion?.version ?? null, key = `${reel.id}:${v}`;
    if (!problemDrafts.has(key)) problemDrafts.set(key, {reelId: reel.id, version: v, id: requestId(), text: "", sending: false, taskId: null});
    problem = problemDrafts.get(key);
    $("[data-problem-text]").value = problem.text;
    $("[data-problem-text]").disabled = Boolean(problem.taskId);
    $("[data-problem-version]").textContent = v ? `Версия v${v}` : "Без версии";
    $("[data-problem-send]").disabled = Boolean(problem.taskId || problem.sending);
    $("[data-problem-new]").hidden = !problem.taskId;
    $("[data-problem-status]").textContent = problem.taskId ? `Отправлено, задача №${problem.taskId}` : "";
  }
  function openProblem(card) {
    if (!canReport) return;
    const form = problemForm(), reels = state.reels.filter(r => r.id);
    if (state.open?.id && !reels.some(r => r.id === state.open.id)) reels.unshift(state.open);
    if (!reels.length) {status("Откройте или загрузите ролик, по которому хотите сообщить о проблеме.");return;}
    problemOpener = document.activeElement;
    const select = form.elements.reel;
    select.innerHTML = reels.map(r => `<option value="${r.id}">${esc(r.title)}</option>`).join("");
    select.value = String(card && state.open?.id || reels[0].id);select.disabled = card;
    selectProblem(select.value, card ? state.version : undefined);
    modal("problem", true);form.elements.text.focus();
  }
  function closeProblem() {
    if (problem?.sending) return;
    if (problem) problem.text = $("[data-problem-text]").value;
    storeProblems();
    modal("problem", false);problemOpener?.focus?.();
  }
  async function sendProblem(form) {
    const draft = problem;if (!draft || draft.sending || draft.taskId) return;
    draft.text = form.elements.text.value;
    storeProblems();
    const say = text => {if (!ctx.signal.aborted && problem === draft) $("[data-problem-status]").textContent = text;};
    if (!draft.text.trim() || draft.text.length > 1500) {say("Опишите проблему: от 1 до 1500 знаков.");return;}
    draft.sending = true;form.elements.reel.disabled = true;form.elements.text.disabled = true;$("[data-problem-send]").disabled = true;say("Отправляем…");
    try {
      const result = await api.problem(draft.reelId, {clientRequestId: draft.id, text: draft.text, ...(draft.version === null ? {} : {version: draft.version})});
      if (ctx.signal.aborted) return;
      if (!Number.isSafeInteger(result.taskId) || result.taskId < 1) throw Error("Не получен номер задачи. Повторите отправку.");
      draft.taskId = result.taskId;$("[data-problem-new]").hidden = false;say(`Отправлено, задача №${result.taskId}`);
      if (state.open?.id === draft.reelId) {
        const reports = state.open.problemReports = state.open.problemReports || [];
        if (!reports.some(r => r.taskId === result.taskId)) reports.push({taskId: result.taskId, version: draft.version});
        const output = $("[data-problem-result]");if (output) output.textContent = reports.map(r => `Отправлено, задача №${r.taskId}`).join(" · ");
      }
    } catch (error) {say("Не удалось подтвердить отправку: " + (error?.message || "ошибка сети") + " Текст сохранён; повторите отправку.");}
    finally {draft.sending = false;storeProblems();if (!ctx.signal.aborted) {form.elements.text.disabled = Boolean(draft.taskId);$("[data-problem-send]").disabled = Boolean(draft.taskId);}}
  }
  const setText = (selector, text) => {const target = el.querySelector(selector);if (target) target.textContent = text || "";};
  const keepPost = reel => ({...reel, lastPostId: state.open?.lastPostId || null});
  function syncReelSummary(reel) {
    const summary=state.reels.find(r=>r.id===reel.id);if (summary) Object.assign(summary,reel);
  }
  function reviewHtml(reel) {
    if (!fresh(reel)) return "";
    const current = DECISIONS.find(([id]) => id === reel.decision);
    if (!canEdit) return `<section class="mt-review" data-review-box><h3>Решение по ролику</h3>
      <p data-decision-view>${current ? esc(current[1]) : "Решения пока нет"}${reel.decisionComment ? " — " + esc(reel.decisionComment) : ""}</p>
      ${reel.caption ? `<h3>Своя подпись</h3><p class="mt-caption" data-own-caption-view>${esc(reel.caption)}</p>` : ""}</section>`;
    const option = (id, label) => `<label class="mt-decision__item"><input type="radio" name="mt-decision" value="${id}"${(reel.decision || "") === id ? " checked" : ""}><span>${esc(label)}</span></label>`;
    return `<section class="mt-review" data-review-box><h3>Решение по ролику</h3>
      <form data-review data-reel="${esc(reel.id)}" novalidate>
        <div class="mt-decision" role="radiogroup" aria-label="Решение по ролику">${DECISIONS.map(([id, label]) => option(id, label)).join("")}${option("", "Пока не решили")}</div>
        <label class="mt-field">Комментарий к решению<input type="text" name="decisionComment" maxlength="1000" value="${esc(reel.decisionComment || "")}" placeholder="Например: хороший дубль, берём как есть"></label>
        <label class="mt-field">Своя подпись к публикации<textarea name="caption" rows="4" maxlength="4000" placeholder="Текст, который выйдет вместе с роликом">${esc(reel.caption || "")}</textarea></label>
        <p class="muted mt-hint">Если подпись заполнена, в публикацию пойдёт она, а не текст из контент-плана.</p>
        <div class="mt-actions"><button type="submit" class="plain-button primary" data-review-save>Сохранить</button></div>
        <p class="mt-status" role="status" data-review-status></p>
      </form></section>`;
  }
  /* Несохранённые решение, комментарий и подпись не должны пропадать: окно перерисовывается после просьбы, отмены,
     «Обновить» и правки монтажа. Черновик берётся из формы этого же ролика, только если он отличается от сохранённого. */
  function reviewDraft() {
    const form = el.querySelector("[data-review]"), reel = state.open;
    if (!form || !reel?.id || form.dataset.reel !== String(reel.id)) return null;
    const decision = form.querySelector('input[name="mt-decision"]:checked')?.value || "";
    const draft = {caption: form.elements.caption.value, decision, comment: form.elements.decisionComment.value};
    const same = draft.caption.trim() === (reel.caption || "") && decision === (reel.decision || "") && (decision ? draft.comment.trim() : "") === (reel.decisionComment || "");
    return same ? null : draft;
  }
  const reviewBody = draft => ({caption: draft.caption, decision: draft.decision, decisionComment: draft.decision ? draft.comment.trim() : ""});
  function restoreReview(draft) {
    const form = el.querySelector("[data-review]");if (!draft || !form) return;
    form.elements.caption.value = draft.caption;form.elements.decisionComment.value = draft.comment;
    for (const input of form.querySelectorAll('input[name="mt-decision"]')) input.checked = input.value === draft.decision;
  }
  /* Перед просьбой агенту изменённая форма сохраняется тем же запросом, что и кнопкой «Сохранить»: иначе «Опубликовать»
     создала бы публикацию без только что набранной подписи. Не сохранилось — просьба не отправляется. */
  async function saveReviewFirst() {
    const draft = reviewDraft();if (!draft) return true;
    try {
      const reel = await api.review(state.open.id, reviewBody(draft));if (ctx.signal.aborted || !state.open) return false;
      state.open = keepPost(reel);
      const summary = state.reels.find(entry => entry.id === reel.id);if (summary) {summary.decision = reel.decision;summary.caption = reel.caption;}
      return true;
    } catch (error) {setText("[data-review-status]", "Не удалось сохранить: " + (error?.message || "ошибка сети"));return false;}
  }
  async function saveReview(form) {
    if (state.busy) return;
    const decision = form.querySelector('input[name="mt-decision"]:checked')?.value || "";
    const body = {caption: form.elements.caption.value, decision, decisionComment: decision ? form.elements.decisionComment.value.trim() : ""};
    state.busy = true;setText("[data-review-status]", "Сохраняем…");
    try {
      const reel = await api.review(state.open.id, body);if (ctx.signal.aborted || !state.open) return;
      state.open = keepPost(reel);renderDetail();setText("[data-review-status]", "Сохранено.");
      const summary = state.reels.find(entry => entry.id === reel.id);if (summary) {summary.decision = reel.decision;summary.caption = reel.caption;}
    } catch (error) {setText("[data-review-status]", "Не удалось сохранить: " + (error?.message || "ошибка сети"));}
    finally {state.busy = false;}
  }
  function requestSummary(request) {
    if (request.kind !== 'redo') return request.text || '';
    const edit = (state.open?.edits || []).find(e=>e.id===request.editId);
    const segments = edit?.kind === 'edl' ? edit.edl?.live?.segments : null;
    const base = (state.open?.versions || []).find(v=>v.version===edit?.baseVersion)?.segments;
    // EDL хранит полное состояние: сравниваем с разметкой именно базовой версии, а не текущей.
    if (Array.isArray(segments) && segments.length && Array.isArray(base) && base.length===segments.length
      && segments.every((s,i)=>s.inMs===base[i].startMs && s.outMs===base[i].endMs)) {
      const returned = segments.filter((s,i)=>s.enabled!==false && base[i].enabled===false).length;
      const removed = segments.filter((s,i)=>s.enabled===false && base[i].enabled!==false).length;
      const silent = segments.filter((s,i)=>s.enabled!==false && s.sound===false && base[i].sound!==false).length;
      return [returned ? `Возвращено фраз: ${returned}` : '', removed ? `Убрано фраз: ${removed}` : '', silent ? `Без звука: ${silent}` : ''].filter(Boolean).join(' · ');
    }
    // Старый текст содержит полные списки выключенных/тихих фраз. Без базы это не числа изменений.
    if (request.editId && /^Живой монтаж(?:[;.\s]|$)/.test(request.text || '')) {
      const added = /добавлены отрезки:\s*(\d+(?:\s*,\s*\d+)*)/.exec(request.text)?.[1];
      return [added ? `Возвращено фраз: ${added.split(',').length}` : '',
        Array.isArray(segments) || /(?:выключены отрезки|без звука):\s*\d/.test(request.text) ? 'Изменён набор фраз' : ''].filter(Boolean).join(' · ');
    }
    if (Array.isArray(segments) && segments.length) return 'Изменён набор фраз';
    return request.text || '';
  }
  function requestHtml(request) {
    const where = request.kind === "redo" && request.startMs != null ? ` · отрезок ${mmss(request.startMs)}–${mmss(request.endMs)}` : "";
    const date = request.date ? ` · на ${esc(dateRu(request.date))}` : "";
    const label = request.kind === "redo" && Number.isSafeInteger(request.editId) && request.editId > 0 ? "Правка монтажа" : ASKS.find(item => item.kind === request.kind)?.label || request.kindLabel || "Просьба";
    const statusLabel = request.status === 'rejected' && request.reply === 'Отменено автором.' ? 'отменено' : REQUEST_STATUS[request.status] || request.statusLabel || request.status;
    const summary = requestSummary(request);
    return `<li class="mt-request" data-request="${esc(request.id)}" data-request-status="${esc(request.status)}">
      <p class="mt-request__head"><strong>${esc(label)}</strong><span class="mt-request__status">${esc(statusLabel)}</span></p>
      <p class="muted mt-request__meta">${esc(timeIn(request.createdAt, state.timeZone))}${request.authorName ? " · " + esc(request.authorName) : ""}${request.version ? " · версия v" + esc(request.version) : ""}${where}${date}</p>
      ${summary ? `<p class="mt-request__text">${esc(summary)}</p>` : ""}
      ${(request.notes || []).length ? `<ul class="mt-request-notes">${request.notes.map(n => `<li>${esc(wishLine(n))}</li>`).join("")}</ul>` : ""}
      ${request.reply ? `<p class="mt-request__reply" data-request-reply><b>Ответ:</b> ${esc(request.reply)}</p>` : `<p class="muted mt-request__reply">Ответа пока нет.</p>`}
      ${canEdit && request.status === "accepted" ? state.cancelRequest === request.id ? `<div class="mt-request-cancel" role="group" aria-labelledby="mt-cancel-${esc(request.id)}"><p id="mt-cancel-${esc(request.id)}">Отменить эту просьбу?</p><div class="mt-actions"><button type="button" class="plain-button" data-request-cancel-confirm="${esc(request.id)}"${state.busy?' disabled':''}>Да, отменить</button><button type="button" class="plain-button" data-request-cancel-no="${esc(request.id)}"${state.busy?' disabled':''}>Оставить просьбу</button></div></div>` : `<button type="button" class="plain-button" data-request-cancel="${esc(request.id)}">Отменить просьбу</button>` : ""}</li>`;
  }
  function askHtml(reel) {
    if (!fresh(reel)) return "";
    return `<section class="mt-ask" data-ask-box><h3>Попросить агента</h3>
      ${canEdit ? `<div class="mt-actions mt-ask__buttons">${ASKS.map(item => `<button type="button" class="plain-button" data-ask="${item.kind}">${esc(item.label)}</button>`).join("")}</div>
        <form class="mt-ask__form" data-ask-form hidden novalidate></form>` : ""}
      <p class="mt-status" role="status" data-ask-status></p></section>`;
  }
  function requestsHtml(reel) {
    if (!fresh(reel)) return "";
    const list = [...reel.requests].reverse();
    return `<section class="mt-requests-box"><div class="mt-requests__head"><h3>Просьбы по этому ролику</h3><button type="button" class="plain-button" data-requests-refresh>Обновить</button></div>
      ${list.length ? `<ul class="mt-requests" data-requests>${list.map(requestHtml).join("")}</ul>` : `<p class="muted" data-requests-empty>Просьб пока нет.</p>`}<p class="mt-status" role="status" data-requests-status></p></section>`;
  }
  function openAsk(kind) {
    const form = el.querySelector("[data-ask-form]"), def = ASKS.find(item => item.kind === kind);if (!form || !def) return;
    if (!state.ask || state.ask.kind !== kind) state.ask = {kind, id: requestId()};
    const version = currentVersion()?.version ?? state.version;
    form.dataset.kind = kind;form.hidden = false;
    form.innerHTML = `<h4 class="mt-ask__title">${esc(def.label)}${def.segment || kind === "publish" ? ` · версия v${esc(version)}` : ""}</h4><p class="muted mt-hint">${esc(def.hint)}</p>
      ${def.date ? `<label class="mt-field">Новая дата<input type="date" name="date" required></label>` : ""}
      ${def.text === "none" ? "" : `<label class="mt-field">${def.text === "required" ? "Текст просьбы" : "Пояснение"}<textarea name="text" rows="3" maxlength="1900" placeholder="${esc(def.placeholder || "")}"></textarea></label>`}
      ${def.segment ? `<div class="mt-ask__segment"><label class="mt-field">С (мин:сек)<input type="text" name="from" inputmode="numeric" placeholder="0:05"></label>
        <button type="button" class="plain-button" data-ask-now="from">Сейчас в плеере</button>
        <label class="mt-field">По (мин:сек)<input type="text" name="to" inputmode="numeric" placeholder="0:12"></label>
        <button type="button" class="plain-button" data-ask-now="to">Сейчас в плеере</button></div>
        <p class="muted mt-hint">Отрезок можно не указывать — тогда просьба относится ко всему ролику.</p>` : ""}
      <div class="mt-actions"><button type="submit" class="plain-button primary" data-ask-send>Отправить</button><button type="button" class="plain-button" data-ask-cancel>Отмена</button></div>`;
    setText("[data-ask-status]", "");
    (form.querySelector("textarea,input") || form.querySelector("button")).focus({preventScroll: true});
  }
  function closeAsk() {const form = el.querySelector("[data-ask-form]");if (form) {form.hidden = true;form.innerHTML = "";}state.ask = null;}
  function askNow(field) {
    const form = el.querySelector("[data-ask-form]"), player = el.querySelector("[data-player]");
    if (form?.elements[field] && player) form.elements[field].value = mmss((Number(player.currentTime) || 0) * 1000);
  }
  async function sendAsk(form) {
    if (state.busy || !state.ask) return;
    const kind = state.ask.kind, def = ASKS.find(item => item.kind === kind), say = text => setText("[data-ask-status]", text);
    const text = form.elements.text?.value.trim() || "";
    if (def.text === "required" && !text) {say("Напишите, что нужно сделать.");return;}
    const body = {clientRequestId: state.ask.id, kind, ...(text ? {text} : {})};
    if (def.date) {if (!form.elements.date.value) {say("Выберите новую дату.");return;}body.date = form.elements.date.value;}
    if (kind === "redo" || kind === "publish") body.version = currentVersion()?.version ?? state.version;
    if (def.segment && (form.elements.from.value.trim() || form.elements.to.value.trim())) {
      const from = parseMmss(form.elements.from.value), to = parseMmss(form.elements.to.value);
      if (from === null || to === null || to <= from) {say("Отрезок: укажите начало и конец, например 0:05 и 0:12. Конец — позже начала.");return;}
      body.startMs = from;body.endMs = to;
    }
    if (kind === "publish") {const targets = [...el.querySelectorAll("[data-targets] input:checked")].map(input => input.value);if (targets.length) body.platformIds = targets;}
    state.busy = true;say("Отправляем…");
    try {
      if (!(await saveReviewFirst())) {if (state.open) say("Подпись и решение не сохранились, поэтому просьба не отправлена. Попробуйте ещё раз.");return;}
      const result = await api.ask(state.open.id, body);if (ctx.signal.aborted || !state.open) return;
      state.ask = null;state.open = keepPost(result.reel);renderDetail();
      setText("[data-ask-status]", "Просьба отправлена. Статус и ответ агента появятся ниже.");
      const summary = state.reels.find(entry => entry.id === result.reel.id);if (summary) summary.openRequests = result.reel.openRequests;
    } catch (error) {say("Не удалось отправить: " + (error?.message || "ошибка сети"));}
    finally {state.busy = false;}
  }
  async function reloadOpen(message) {
    if (state.busy || !state.open?.id) return;state.busy = true;
    const key=state.open.key,latest=state.version===state.open.currentVersion?.version;
    try {const reel = await api.get(state.open.id);if (ctx.signal.aborted || state.open?.key!==key) return;state.open = keepPost(reel);if(latest)state.version=reel.currentVersion?.version??state.version;syncReelSummary(reel);state.busy=false;renderDetail();setText("[data-ask-status]", message || "");setText("[data-requests-status]", message || "");}
    catch (error) {setText("[data-requests-status]", "Не удалось обновить: " + (error?.message || "ошибка сети"));}
    finally {state.busy = false;}
  }
  async function cancelAsk(id) {
    if (!canEdit || state.busy || state.cancelRequest!==id || !state.open?.requests?.some(r=>r.id===id&&r.status==='accepted')) return;
    const key=state.open.key;state.busy = true;paintCancelRequest();
    try {const reel = await api.cancelAsk(state.open.id, id);if (ctx.signal.aborted || state.open?.key!==key) return;state.open = keepPost(reel);state.cancelRequest=null;state.busy=false;renderDetail();setText("[data-ask-status]", "Просьба отменена.");setText("[data-requests-status]", "Просьба отменена.");}
    catch (error) {if(state.open?.key===key)setText("[data-requests-status]", "Не удалось отменить: " + (error?.message || "ошибка сети"));}
    finally {state.busy = false;if(state.open?.key===key)paintCancelRequest();}
  }
  function paintCancelRequest() {
    const list=el.querySelector('[data-requests]');if(list&&state.open)list.innerHTML=[...state.open.requests].reverse().map(requestHtml).join('');
  }
  function confirmCancelRequest(id, show) {
    if(!canEdit||state.busy||!state.open?.requests?.some(r=>r.id===id&&r.status==='accepted'))return;
    state.cancelRequest=show?id:null;paintCancelRequest();
    el.querySelector(show?`[data-request-cancel-confirm="${id}"]`:`[data-request-cancel="${id}"]`)?.focus({preventScroll:true});
  }
  /* Переключатели «живого монтажа» живут, пока открыта эта версия ролика. Границы отрезков — только с сервера. */
  const montageDraftKey = key => `mt-wishes:${ctx.companyCode}:${ctx.user?.id || ctx.user?.login || "session"}:${key}`;
  function storeLive() {
    const live = state.live;if (!live) return;
    try {sessionStorage.setItem(montageDraftKey(live.key), JSON.stringify({toggles:live.toggles,notes:live.notes,pending:live.pending,id:live.id,wishDraft:live.wishDraft}));} catch (_) {}
  }
  const liveChanged = live => Boolean(live && (live.notes.length || liveOps.changed(live.toggles, live.segments)));
  function liveFor(reel, version) {
    const segments = Array.isArray(version?.segments) ? version.segments.filter(item => Number.isFinite(item?.startMs) && Number.isFinite(item?.endMs)) : [];
    const key = `${reel.key}:${version?.version}:${segments.map(s => `${s.startMs}-${s.endMs}`).join(",")}`;
    if (!state.live || state.live.key !== key) {
      let draft;try {draft = JSON.parse(sessionStorage.getItem(montageDraftKey(key)) || "null");} catch (_) {}
      const toggles = Array.isArray(draft?.toggles) && draft.toggles.length === segments.length && draft.toggles.every(t => typeof t.enabled === "boolean" && typeof t.sound === "boolean") ? draft.toggles : liveOps.proposal(segments);
      state.live = {key,segments,toggles,notes:Array.isArray(draft?.notes) ? draft.notes.slice(0,20) : [],pending:draft?.pending || null,muted:false,id:draft?.id || null,wishDraft:draft?.wishDraft || null};
    }
    if (state.live.pending && reel.requests?.some(r=>r.clientRequestId===state.live.pending.clientRequestId)) {
      state.live.toggles=liveOps.initial(segments);state.live.notes=[];state.live.pending=null;state.live.id=null;state.live.wishDraft=null;
      try {sessionStorage.removeItem(montageDraftKey(key));} catch (_) {}
    }
    return state.live;
  }
  function montageRequest(reel, version) {
    return [...(reel.requests || [])].reverse().find(r => r.kind === "redo" && r.status !== "rejected" && (r.version === version?.version || (reel.edits || []).some(e => e.id === r.editId && e.resultVersion === version?.version)));
  }
  function montageState(reel, version) {
    const r = montageRequest(reel, version);if (!r) return "";
    if (r.status === "accepted") return `Отправлено монтажёру ${timeIn(r.createdAt, state.timeZone)}. Новая версия появится здесь`;
    if (r.status === "in_progress") return "В работе. Новая версия появится здесь";
    if (r.status === "ready") {
      const result = (reel.edits || []).find(e => e.id === r.editId)?.resultVersion || version?.version;
      return `Версия v${result} готова — посмотрите`;
    }
    return r.reply || r.statusLabel || "";
  }
  /* specs/354: сводка автонарезки — «вырезано / оставлено» по текущим переключателям. */
  function autocutSummary(live) {
    const marked = live.segments.map(s => liveOps.reason(s.label));if (!marked.some(Boolean)) return "";
    const cut = live.toggles.filter(t => !t.enabled).length, kept = live.toggles.length - cut;
    const pauses = marked.filter((why, i) => why === "pause" && !live.toggles[i].enabled).length, dups = marked.filter((why, i) => why === "duplicate" && !live.toggles[i].enabled).length;
    return `<p class="muted mt-hint" data-autocut-summary>Автонарезка: вырезано ${cut} (пауз ${pauses}, дублей ${dups}), оставлено ${kept}. Любой отрезок можно вернуть или убрать.</p>`;
  }
  async function runAutocut() {
    const reel = state.open, version = currentVersion()?.version ?? state.version;if (state.busy || !reel?.id || !version) return;
    const key = reel.key;state.busy = true;setText("[data-autocut-status]", "Готовим нарезку…");
    try {
      await api.autocut(reel.id, version);if (ctx.signal.aborted || state.open?.key !== key) return;
      state.busy = false;await reloadOpen("Нарезка предложена: проверьте вырезанное и отправьте монтажёру.");
    } catch (error) {
      if (ctx.signal.aborted || state.open?.key !== key) return;
      setText("[data-autocut-status]", error?.status === 503 ? "Расшифровка на сервере пока не подключена. Нарезку подготовит агент монтажа." : "Не удалось предложить нарезку: " + (error?.message || "ошибка сети"));
    } finally {state.busy = false;}
  }
  function liveHtml(reel, version) {
    if (!fresh(reel)) return "";
    const live = liveFor(reel, version), head = `<h3>1. Фразы</h3>`;
    if (!live.segments.length) return `<section class="mt-live" data-live-box>${head}<p class="muted" data-live-empty>Отрезки появятся после разметки ролика.</p>${canEdit ? `<p><button type="button" class="plain-button" data-autocut${state.busy ? " disabled" : ""}>Предложить нарезку</button></p><p class="mt-status" role="status" data-autocut-status></p>` : ""}${montageState(reel,version) ? `<div class="mt-submit-bar" data-live-actions><p class="mt-status" role="status" data-live-status>${esc(montageState(reel,version))}</p></div>` : ''}</section>`;
    const changed = liveChanged(live), request = montageRequest(reel, version), waiting = ["accepted","in_progress"].includes(request?.status);
    const locked = Boolean(live.pending || waiting || state.busy);
    const row = (item, i) => {
      const t = live.toggles[i], why = liveOps.reason(item.label);
      const mark = why ? `<span class="mt-live__cut" data-live-cut="${why}">${t.enabled ? "Оставлено" : why === "pause" ? "Вырезано: пауза" : "Вырезано: дубль"}</span> ` : "";
      return `<li class="mt-live__row${t.enabled ? "" : " is-off"}" data-live-row="${i}"><button type="button" class="mt-live__name" data-live-seek="${i}" title="Действия с фразой"><b>${i + 1}</b> ${mark}${item.label ? esc(item.label) + " " : ""}<span class="muted">${mmss(item.startMs)}–${mmss(item.endMs)}</span></button>
        ${canEdit ? `<span class="mt-live__switch"><button type="button" class="plain-button mt-live__btn" data-live-toggle="enabled:${i}" aria-pressed="${t.enabled}" title="${t.enabled ? "Убрать фразу из ролика" : "Добавить фразу в ролик"}"${locked ? " disabled" : ""}>${t.enabled ? "В ролике" : "Убран"}</button>
        <button type="button" class="plain-button mt-live__btn" data-live-toggle="sound:${i}" aria-pressed="${t.enabled && t.sound}" title="${t.sound ? "Выключить звук у фразы" : "Включить звук у фразы"}"${t.enabled && !locked ? "" : " disabled"}>${t.sound ? "Со звуком" : "Без звука"}</button></span>` : ""}</li>`;
    };
    const initial = liveOps.initial(live.segments);
    const removed = live.toggles.filter((t,i) => !t.enabled && initial[i].enabled).length;
    const added = live.toggles.filter((t,i) => t.enabled && !initial[i].enabled).length;
    const silent = live.toggles.filter((t,i) => t.enabled && !t.sound && initial[i].sound).length;
    const voiced = live.toggles.filter((t,i) => t.enabled && t.sound && !initial[i].sound).length;
    const phraseChanges = liveOps.changed(live.toggles, live.segments);
    return `<section class="mt-live" data-live-box>${head}
      <details class="mt-live__help"><summary aria-label="Помощь по фразам">?</summary><p class="muted mt-hint">Фраза — действия и пожелание; динамик — звук; − убрать, + вернуть.</p></details>
      ${autocutSummary(live)}<ol class="mt-live__list" data-live-list>${live.segments.map(row).join("")}</ol>
      ${canEdit ? `<h3>2. Пожелания к монтажу</h3><div class="mt-wish-tiles">${WISHES.map(w => `<button type="button" class="plain-button" data-wish-type="${w.type}"${locked ? " disabled" : ""}>${w.label}</button>`).join("")}</div>
      <h3>Что поменять (${live.notes.length + (phraseChanges ? 1 : 0)})</h3><ul class="mt-wish-list" data-wish-list>${phraseChanges ? `<li data-phrase-changes>Убрано фраз: ${removed}, добавлено: ${added}, без звука: ${silent}${voiced ? ', возвращён звук: '+voiced : ''}</li>` : ""}${live.notes.map((n,i) => `<li><span>${esc(wishLine(n))}</span><button type="button" class="plain-button" data-wish-remove="${i}" aria-label="Удалить пожелание ${i+1}"${locked ? " disabled" : ""}>×</button></li>`).join("")}</ul>${changed ? "" : `<p class="muted mt-hint">Пока без изменений. Выберите фразы или добавьте пожелание.</p>`}` : ""}
      <div class="mt-submit-bar" data-live-actions><p class="mt-status" role="status" data-live-status>${esc(montageState(reel,version))}${live.pending ? " Результат отправки пока неизвестен. Черновик сохранён; повторите отправку." : ""}</p>
        ${canEdit && !waiting ? `<div class="mt-actions"><button type="button" class="plain-button primary" data-live-save${changed && !state.busy ? "" : " disabled"}>Отправить монтажёру</button><button type="button" class="plain-button" data-live-reset${changed && !locked ? "" : " disabled"}>Вернуть как было</button></div>` : ""}</div></section>`;
  }
  const mobilePlayback = window.matchMedia?.("(max-width:899px)");
  function placeLiveActions() {
    const actions = el.querySelector("[data-live-actions]"), host = el.querySelector(mobilePlayback?.matches ? "[data-detail]" : ".mt-side");
    if (actions && host) host.append(actions);
  }
  mobilePlayback?.addEventListener("change",placeLiveActions,{signal:ctx.signal});
  // Просмотр не зависит от разметки: у загруженной/новой версии фразы могут появиться позднее.
  function playbackTimeline(player) {
    const live=state.live;
    if(live?.segments.length)return liveOps.timeline(live.segments,live.toggles,(Number(player.currentTime)||0)*1000);
    const total=Number.isFinite(player.duration)&&player.duration>0?player.duration*1000:currentVersion()?.durationMs||0;
    return {total,elapsed:Math.min(total,(Number(player.currentTime)||0)*1000),count:0};
  }
  function playbackError(message="Видео не загрузилось. Проверьте соединение и повторите загрузку.",canRetry=true) {
    const preview=sb.reelPlayback?.get(el.querySelector('[data-player]'));if(!message&&preview?.fallback){preview.hint();return;}
    setText("[data-playback-status]",message);
    const retry=el.querySelector('[data-playback-retry]');if(retry)retry.hidden=!message||!canRetry;
  }
  function playVideo(player) {
    const preview=sb.reelPlayback?.get(player);if(preview&&!preview.ready){preview.hint();return;}
    const source=player.getAttribute('src');
    playbackError("");
    try {player.play()?.catch?.(()=>{if(player.isConnected&&!ctx.signal.aborted&&source===player.getAttribute('src'))playbackError("Не удалось запустить видео. Нажмите «Повторить загрузку».");});}
    catch(_){playbackError();}
  }
  function paintPlayback(player) {
    const live = state.live;if (!player) return;
    const ms = (Number(player.currentTime) || 0) * 1000, timeline = playbackTimeline(player);
    setText("[data-live-time]", `${mmss(timeline.elapsed)} / ${mmss(timeline.total)}`);
    setText("[data-live-count]", live?.segments.length ? `В ролике ${timeline.count} из ${live.segments.length} фраз` : "");
    setText("[data-live-play]", player.paused ? "▶ Смотреть" : "Ⅱ Пауза");
    for (const button of el.querySelectorAll("[data-live-play],[data-live-start]")) button.disabled = Boolean(live?.segments.length&&!timeline.total);
    const progress = el.querySelector("[data-live-progress]");if (progress) {progress.value = timeline.total ? Math.round(timeline.elapsed / timeline.total * 1000) : 0;progress.disabled = !timeline.total;}
    const index = live?.segments.findIndex(s => ms >= s.startMs && ms < s.endMs) ?? -1;
    for (const row of el.querySelectorAll("[data-live-row]")) {
      const active = Number(row.dataset.liveRow) === index, was = row.classList.contains("is-current");
      row.classList.toggle("is-current", active);
      if (active) row.setAttribute("aria-current", "true");else row.removeAttribute("aria-current");
      if (active && !was && !player.paused) {
        const modal = el.querySelector("[data-detail-modal]"), sticky = el.querySelector(".mt-stick"), rect = row.getBoundingClientRect();
        const top = mobilePlayback?.matches ? sticky.getBoundingClientRect().bottom + 8 : 70;
        if (modal && (rect.top < top || rect.bottom > window.innerHeight)) modal.scrollBy?.({top: rect.top - top, behavior: "smooth"});
      }
    }
  }
  /* Блок перерисовывается отдельно от плеера: позиция воспроизведения сохраняется. */
  function renderLive(message) {
    const box = el.querySelector("[data-live-box]");if (!box || !state.open) return;
    el.querySelector("[data-live-actions]")?.remove();
    box.outerHTML = liveHtml(state.open, currentVersion());placeLiveActions();if (message) setText("[data-live-status]", message);paintPlayback(el.querySelector("[data-player]"));
  }
  let wishOpener = null, wishDraft = null;
  function wishLayer() {
    let layer = el.querySelector('[data-wish-layer]');
    if (!layer) {layer = document.createElement('div');layer.className = 'mt-wish-layer';layer.dataset.wishLayer = '';layer.hidden = true;el.append(layer);}
    return layer;
  }
  function closeWish() {
    const layer = el.querySelector('[data-wish-layer]');if (layer) layer.hidden = true;
    wishOpener?.focus?.({preventScroll:true});
  }
  function showWish(title, body) {
    const layer = wishLayer();layer.hidden = false;
    layer.innerHTML = `<section class="mt-wish-sheet" role="dialog" aria-modal="true" aria-labelledby="mt-wish-title" tabindex="-1"><header><h3 id="mt-wish-title">${esc(title)}</h3><button type="button" class="plain-button" data-wish-close aria-label="Закрыть">×</button></header>${body}</section>`;
    layer.querySelector('.mt-wish-sheet').focus({preventScroll:true});
  }
  function openPhrase(index) {
    if (!state.live?.segments[index]) return;
    wishOpener = el.querySelector(`[data-live-seek="${index}"]`);
    showWish(`Фраза ${index+1}`, `<p>${esc(state.live.segments[index].label || 'Выбранная фраза')}</p><div class="mt-wish-choices"><button type="button" class="plain-button" data-phrase-preview="${index}">Показать в плеере</button>${canEdit && !state.live.pending ? `<button type="button" class="plain-button" data-phrase-wish="${index}">Пожелание к этой фразе</button>` : ''}</div>`);
  }
  function openPhraseWishes(index) {
    showWish(`Пожелание к фразе ${index+1}`, `<div class="mt-wish-tiles">${WISHES.map(w=>`<button type="button" class="plain-button" data-bound-wish="${w.type}" data-phrase="${index}">${w.label}</button>`).join('')}</div>`);
  }
  function openWish(type, phrase = null) {
    if (!canEdit || state.busy || state.live?.pending || ['accepted','in_progress'].includes(montageRequest(state.open,currentVersion())?.status)) return;
    const def = WISHES.find(w=>w.type===type);if (!def || !state.live) return;
    const count = state.live.segments.length;
    wishOpener = wishOpener || el.querySelector(`[data-wish-type="${type}"]`);
    const key = `${state.live.key}:${type}:${phrase}`;
    const saved = wishDraft?.key === key ? wishDraft : state.live.wishDraft?.key === key ? state.live.wishDraft : null;
    wishDraft = saved || {key,type,option:def.options[0][0],from:phrase === null ? (type==='insert'?'1':'') : String(phrase+1),to:phrase === null ? (type==='insert'?String(count):'') : String(phrase+1),text:''};
    const options = value => `<option value="">${type==='transition'?'Везде':'Весь ролик'}</option>`+state.live.segments.map((s,i)=>`<option value="${i+1}"${String(i+1)===value?' selected':''}>${i+1}${s.label?' · '+esc(s.label.slice(0,48)):''}</option>`).join('');
    const range = ['transition','volume','insert'].includes(type);
    showWish(def.label+(phrase===null?'':` · фраза ${phrase+1}`), `<form data-wish-form novalidate>
      ${type==='insert'?'<p class="muted">Покажем врезку поверх видео, голос выбранных фраз остаётся на фоне. В описании можно указать ссылку на файл или папку с материалами.</p>':''}
      <fieldset class="mt-wish-choices"><legend>Как изменить</legend>${def.options.map(([value,label])=>`<label><input type="radio" name="option" value="${value}"${wishDraft.option===value?' checked':''}>${esc(label)}</label>`).join('')}</fieldset>
      ${range?`<div class="mt-wish-range"><label class="mt-field">${type==='transition'?'Между фразами — от':'От фразы'}<select name="from">${options(wishDraft.from)}</select></label>${type==='volume'?'':`<label class="mt-field">До фразы<select name="to">${options(wishDraft.to)}</select></label>`}</div>`:''}
      <label class="mt-field">${type==='insert'?'Что показать':type==='music'?'Какая музыка или ссылка (необязательно)':'Пояснение'+(type==='other'?'':' (необязательно)')}<textarea name="text" rows="3" maxlength="500">${esc(wishDraft.text)}</textarea></label>
      <p class="mt-status" role="status" data-wish-error></p><button type="submit" class="plain-button primary">Добавить пожелание</button></form>`);
  }
  function readWishDraft(form) {
    if (!wishDraft) return;
    wishDraft.option = form.elements.option.value;wishDraft.text = form.elements.text.value;
    if (form.elements.from) wishDraft.from = form.elements.from.value;
    if (form.elements.to) wishDraft.to = form.elements.to.value;
    state.live.wishDraft={...wishDraft};storeLive();
  }
  function addWish(form) {
    if (!canEdit || state.busy || state.live?.pending || !wishDraft) return;
    readWishDraft(form);
    const {type,option} = wishDraft, text = wishDraft.text.trim(), note = {type,option};
    const error = text => {form.querySelector('[data-wish-error]').textContent=text;};
    if (['insert','other'].includes(type) && !text) {error(type==='insert'?'Напишите, что показать во врезке.':'Напишите пожелание.');return;}
    const from = Number(wishDraft.from), to = Number(type==='volume'?wishDraft.from:wishDraft.to || wishDraft.from);
    if (!from && to || from && (to<from || to>state.live.segments.length)) {error('Выберите диапазон фраз от первой до последней.');return;}
    if (from) {note.from=from;note.to=to;}
    if (text) note.text=text;
    if (state.live.notes.length>=20 || state.live.notes.reduce((n,x)=>n+(x.text||'').length,0)+text.length>5000) {error('Слишком много пожеланий. Отправьте текущие изменения монтажёру.');return;}
    state.live.notes.push(note);state.live.id=null;state.live.wishDraft=null;wishDraft=null;storeLive();closeWish();renderLive();
  }
  function previewPhrase(index) {
    const item=state.live?.segments[index],player=el.querySelector('[data-player]');
    if (item&&player) {state.live.inspect=index;player.currentTime=item.startMs/1000;playVideo(player);}
  }
  function toggleLive(value) {
    const [field, index] = String(value).split(":"), toggle = state.live?.toggles[Number(index)];
    if (!toggle || state.busy || state.live.pending || !["enabled", "sound"].includes(field)) return;
    toggle[field] = !toggle[field];state.live.inspect = null;state.live.id = null;storeLive();renderLive();
    el.querySelector(`[data-live-toggle="${field}:${Number(index)}"]`)?.focus({preventScroll: true});
  }
  function previewTick(player) {
    const live = state.live;if (!live?.segments.length) {paintPlayback(player);return;}
    const ms = (Number(player.currentTime) || 0) * 1000, inspected = live.segments[live.inspect];
    // По нажатию можно посмотреть и убранную фразу. За её границами снова действует монтаж.
    const inspecting = Number.isInteger(live.inspect) && inspected && ms >= inspected.startMs && ms < inspected.endMs;
    if (!inspecting) live.inspect = null;
    const step = inspecting ? {seekMs: null, stop: false, mute: !live.toggles[live.inspect].sound}
      : live.segments.length && liveOps.active(live.toggles) ? liveOps.at(live.segments, live.toggles, ms) : {seekMs: null, stop: false, mute: false};
    if (step.stop) {if (!player.paused) player.pause();paintPlayback(player);return;}
    if (step.seekMs !== null) {player.currentTime = step.seekMs / 1000;paintPlayback(player);return;}
    if (step.mute && !player.muted) {player.muted = true;live.muted = true;}
    else if (!step.mute && live.muted) {player.muted = false;live.muted = false;}
    paintPlayback(player);
  }
  async function saveLive() {
    const live = state.live;if (state.busy || !live || !liveChanged(live)) return;
    if (!live.toggles.some(item => item.enabled)) {setText("[data-live-status]", "Оставьте в ролике хотя бы один отрезок.");return;}
    live.id = live.id || requestId();
    live.pending = live.pending || {clientRequestId:live.id,baseVersion:currentVersion()?.version ?? state.version,segments:liveOps.body(live.segments,live.toggles),notes:JSON.parse(JSON.stringify(live.notes))};
    storeLive();state.busy = true;renderLive("Отправляем монтажёру…");
    let applied=false;
    try {
      const result = await api.liveEdit(state.open.id, live.pending);
      if (ctx.signal.aborted || state.live !== live || !state.open) return;
      applied=true;
      try {sessionStorage.removeItem(montageDraftKey(live.key));} catch (_) {}
      state.live = null;state.open = keepPost(result.reel);state.busy = false;renderDetail();
      const summary = state.reels.find(r => r.id === result.reel.id);if (summary) Object.assign(summary,result.reel);
      if (!result.request) setText("[data-live-status]", "Отправлено монтажёру. Новая версия появится здесь");
    } catch (error) {
      if (state.live !== live || ctx.signal.aborted) return;
      if (error?.status >= 400 && error.status < 500) {live.pending = null;storeLive();}
      state.busy = false;renderLive("Не удалось подтвердить отправку: " + (error?.message || "ошибка сети") + ". Черновик сохранён; повторите отправку.");
    } finally {state.busy = false;if(!applied&&state.live&&state.live!==live&&state.open&&!ctx.signal.aborted)renderLive();}
  }
  function historyHtml(reel) {
    if (!fresh(reel) || !Array.isArray(reel.history) || !reel.history.length) return "";
    const cut = value => {const text = String(value || "");return text ? `«${text.length > 80 ? text.slice(0, 80) + "…" : text}»` : "пусто";};
    const line = entry => {
      const what = entry.field === "decision" ? `${entry.afterLabel || "без решения"}${entry.comment ? " — " + entry.comment : ""}` : `${cut(entry.before)} → ${cut(entry.after)}`;
      return `<li><span class="muted">${esc(timeIn(entry.at, state.timeZone))}${entry.authorName ? " · " + esc(entry.authorName) : ""}</span><br>${esc(entry.fieldLabel || entry.field)}: ${esc(what)}</li>`;
    };
    return `<details class="mt-history" data-history><summary>История изменений (${reel.history.length})</summary><ul>${reel.history.map(line).join("")}</ul></details>`;
  }
  const detailStatus = text => {const target = el.querySelector("[data-detail-status]");if (target) target.textContent = text;};
  async function ensureReel() {
    if (state.open.id) return state.open;
    const adopted = await api.adopt(state.open.postId);state.open = adopted;return adopted;
  }
  async function publish() {
    if (state.busy) return;const targets = [...el.querySelectorAll("[data-targets] input:checked")].map(input => input.value);
    if (!targets.length) {detailStatus("Отметьте хотя бы одну площадку публикации.");return;}
    state.busy = true;detailStatus("Создаём черновик публикации…");
    try {
      const result = await api.publication(state.open.id, {version: state.version, platformIds: targets});if (ctx.signal.aborted) return;
      /* №228: «Открыть публикацию в «Постинге»» ведёт именно на созданный сейчас черновик, а не на первый привязанный к ролику. */
      state.open = {...result.reel, lastPostId: Number(result.post?.id) || null};renderDetail();
      /* specs/227: сервер сообщает, подставлен ли текст публикации из контент-плана (planText). Старый сервер — прежняя фраза. */
      const plan = result.planText, fromPlan = plan?.source === "plan";
      const source = !plan ? "" : fromPlan ? ` Текст публикации подставлен из контент-плана (версия плана ${plan.planRevision}).`
        : plan.reason === "NO_IDEA_LINK" ? " Ролик не привязан к теме плана — текст публикации добавьте в «Постинге»."
        : " В контент-плане нет текста публикации — добавьте текст публикации в контент-плане.";
      detailStatus(`Черновик публикации №${result.post.id} создан. Ничего не отправлено: ${fromPlan ? "" : "подпись, "}согласование и время — в «Постинге».${source}`);
      const status = el.querySelector("[data-detail-status]");
      status.dataset.planText = plan ? plan.source : "";
      const link = document.createElement("button");link.type = "button";link.className = "plain-button";link.textContent = "Открыть в «Постинге»";
      link.addEventListener("click", () => openPost(result.post.id));status.append(" ", link);
      const warnings = Array.isArray(plan?.warnings) ? plan.warnings.filter((w) => w && w.message) : [];
      if (warnings.length) {const list = document.createElement("ul");list.className = "mt-plan-warn";list.dataset.planWarnings = "";
        for (const w of warnings) {const li = document.createElement("li");li.textContent = String(w.message);list.append(li);}
        status.after(list);}
    } catch (error) {detailStatus(error?.code === "PROFILE_CHANGED" ? "Данные компании изменились — обновите страницу и повторите." : "Не удалось создать публикацию: " + (error?.message || "ошибка"));}
    finally {state.busy = false;}
  }
  /* №228: публикация ролика — только что созданная из этого окна, иначе привязанная к ролику на сервере (postId). */
  function postOf(reel) {
    const id = Number(reel?.lastPostId || reel?.postId);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  }
  function openPost(postId) {
    sb.pendingMaterialOpen = {companyCode: ctx.companyCode, postId, source: "materials"};
    close();ctx.navigate("content-factory/plan");
    setTimeout(() => window.dispatchEvent(new CustomEvent("sb:content-factory-open-draft", {detail: {companyCode: ctx.companyCode, postId, source: "materials"}})), 0);
  }
  async function edit() {
    if (state.busy) return;state.busy = true;
    try {
      const reel = await ensureReel();if (ctx.signal.aborted) return;
      /* Редактор открывается внутри окна ролика: его слой над окном, ✕ редактора возвращает к «Редактировать». */
      // №204: номер и рилс плана — для заголовка «№N · vK» и дорожек сцен/исходников съёмки.
      const idea = (state.mentor?.plan?.days || []).find(day => state.item?.ideaId && day.ideaId === state.item.ideaId) || null;
      sb.reelEditor.open($("[data-detail-modal]"), {ctx, reel, version: state.version, number: state.item?.number ?? null, idea, onChange: next => {state.open = next;state.version = next.currentVersion?.version ?? state.version;renderDetail();}});
    } catch (error) {detailStatus("Не удалось открыть редактор: " + (error?.message || "ошибка"));}
    finally {state.busy = false;}
  }

  /* ---------- Архив (specs/224-content-archive) ----------
     «Убрать» — мягкое удаление: ролик или версия уходят из ленты, файлы, версии и правки остаются, «Вернуть» возвращает.
     Публикации автопостинга и посты в соцсетях архив ролика не трогает. Права проверяет сервер (правка контента компании). */
  const findItem = key => state.items.find(entry => entry.key === key) || (state.retired || []).find(entry => entry.key === key) || null;
  const confirmStatus = text => {const target = el.querySelector("[data-confirm-status]");if (target) target.textContent = text || "";};
  function askRemove(request) {
    const form = el.querySelector("[data-confirm]");if (!form || state.busy) return;
    const item = findItem(request.key), reel = request.kind === "version" ? state.open : item?.reel || (state.open?.key === request.key ? state.open : null);
    if (!reel) return;
    const title = numTitle(item?.number, item?.title || reel.title);
    const published = item?.stage === "published" || (item?.posts || []).some(post => post.status === "published");
    state.confirm = {...request, reel, title, opener: document.activeElement};
    form.querySelector("[data-confirm-title]").textContent = request.kind === "version" ? `Убрать версию v${request.version} в архив?` : `Убрать «${title}» в архив?`;
    form.querySelector("[data-confirm-text]").textContent = request.kind === "version"
      ? `Версия v${request.version} пропадёт из выбора версий. Файл сохранится — её можно вернуть в блоке «Убранные версии».`
      : (published ? "Ролик уже вышел: на площадках он останется, архив уберёт его только из кабинета. " : "")
        + "Ролик уйдёт из ленты монтажа. Файлы, версии и правки сохранятся — вернуть можно через «Архив». Публикации в «Постинге» не меняются.";
    form.reset();confirmStatus("");form.hidden = false;modal("confirm", true);
    form.querySelector("[data-confirm-no]").focus({preventScroll: true});
  }
  function closeConfirm() {
    const form = el.querySelector("[data-confirm]");if (!form) return;
    const opener = state.confirm?.opener;state.confirm = null;form.hidden = true;modal("confirm", false);
    if (opener?.isConnected) opener.focus?.({preventScroll: true});
  }
  const archiveError = error => error?.code === "EDIT_IN_PROGRESS" || error?.details?.code === "EDIT_IN_PROGRESS" ? "Правку этого ролика уже монтируют — уберите его после новой версии."
    : error?.code === "LAST_VERSION" || error?.details?.code === "LAST_VERSION" ? "Это единственная версия — уберите ролик целиком."
    : error?.status === 403 ? "Нет права убирать материалы этой компании." : "Не удалось убрать: " + (error?.message || "ошибка сети");
  async function doRemove(event) {
    event.preventDefault();const request = state.confirm;if (!request || state.busy) return;
    const form = event.target, reason = form.elements.reason.value.trim(), body = reason ? {reason} : {};
    const yes = form.querySelector("[data-confirm-yes]");state.busy = true;yes.disabled = true;confirmStatus("Убираем…");
    try {
      let reel = request.reel;
      if (!reel.id) reel = await api.adopt(reel.postId);
      if (ctx.signal.aborted) return;
      if (request.kind === "version") {
        const next = await api.archiveVersion(reel.id, request.version, body);if (ctx.signal.aborted) return;
        state.busy = false;closeConfirm();state.open = next;state.version = next.currentVersion?.version ?? 1;
        state.reels = state.reels.map(entry => entry.key === next.key ? {...entry, ...next} : entry);build();renderGrid();renderDetail();
        detailStatus(`Версия v${request.version} убрана в архив. Вернуть — в блоке «Убранные версии».`);
      } else {
        const next = await api.archive(reel.id, body);if (ctx.signal.aborted) return;
        state.busy = false;closeConfirm();if (state.open && [request.key, next.key].includes(state.open.key)) close();
        state.reels = state.reels.filter(entry => entry.key !== request.key && entry.key !== next.key);
        if (state.archived) state.archived = [next, ...state.archived.filter(entry => entry.key !== next.key)];
        build();renderHead();renderGrid();status(`«${request.title}» убран в архив. Вернуть — кнопка «Архив» вверху.`);
      }
    } catch (error) {if (!ctx.signal.aborted) confirmStatus(archiveError(error));}
    finally {state.busy = false;if (yes.isConnected) yes.disabled = false;}
  }
  const archiveStatus = text => {const target = el.querySelector("[data-archive-status]");if (target) target.textContent = text || "";};
  async function toggleArchive() {
    state.archiveMode = !state.archiveMode;
    const button = el.querySelector("[data-archive-toggle]");
    if (button) {button.setAttribute("aria-pressed", String(state.archiveMode));button.textContent = state.archiveMode ? "← К ленте" : "Архив";}
    $("[data-grid]").hidden = state.archiveMode;$("[data-archive]").hidden = !state.archiveMode;renderGrid();
    if (state.archiveMode) await loadArchive();
  }
  async function loadArchive() {
    archiveStatus("Загружаем архив…");
    try {
      const result = await api.archived();if (ctx.signal.aborted) return;
      if (String(result?.companyCode).toLowerCase() !== String(ctx.companyCode).toLowerCase()) return;
      state.archived = Array.isArray(result.reels) ? result.reels : [];archiveStatus("");
    } catch (error) {if (!ctx.signal.aborted) {state.archived = [];archiveStatus(error?.status === 403 ? "Нет доступа к архиву этой компании." : "Не удалось загрузить архив: " + (error?.message || "ошибка сети"));}}
    renderArchive();
  }
  function renderArchive() {
    const list = el.querySelector("[data-archive-list]");if (!list) return;
    const rows = (state.archived || []).slice().sort((a, b) => String(b.archive?.archivedAt || "").localeCompare(String(a.archive?.archivedAt || "")));
    if (state.archived && !rows.length && !el.querySelector("[data-archive-status]").textContent) archiveStatus("В архиве пусто.");
    list.innerHTML = rows.map(reel => {
      const when = reel.archive?.archivedAt ? "Убран " + timeIn(reel.archive.archivedAt, state.timeZone) : "Убран";
      const reason = reel.archive?.reason ? " · " + esc(reel.archive.reason) : "";
      const restore = canEdit && reel.id ? `<button type="button" class="plain-button mt-card__remove" data-restore="${esc(reel.id)}" aria-label="${esc("Вернуть " + reel.title)}">Вернуть</button>` : "";
      return `<li class="mt-card${restore ? " mt-card--act" : ""}" data-archived-reel="${esc(reel.id)}"><div class="mt-card__open mt-card__open--static"><span class="mt-thumb mt-thumb--empty" aria-hidden="true">✂</span>
        <span class="mt-card__body"><strong class="mt-card__title">${esc(reel.title)}</strong><span class="mt-card__date">${esc(when)}${reason}</span>
        <span class="mt-card__foot"><span class="mt-card__note">v${esc(reel.currentVersion?.version ?? 1)}${reel.releaseDate ? " · " + esc(dateShort(reel.releaseDate)) : ""}</span>
        <span class="mt-card__pf">${platformList(reel.platforms).map(id => esc(platformOf(id).short)).join(" · ")}</span></span></span></div>${restore}</li>`;
    }).join("");
  }
  async function restoreReel(id, button) {
    if (state.busy) return;state.busy = true;if (button) button.disabled = true;archiveStatus("Возвращаем…");
    try {
      const reel = await api.restore(Number(id));if (ctx.signal.aborted) return;
      state.archived = (state.archived || []).filter(entry => entry.key !== reel.key);
      state.reels = [reel, ...state.reels.filter(entry => entry.key !== reel.key)];build();renderHead();renderGrid();renderArchive();
      archiveStatus(`«${reel.title}» возвращён в ленту монтажа.`);
    } catch (error) {if (!ctx.signal.aborted) {archiveStatus(error?.status === 403 ? "Нет права возвращать материалы этой компании." : "Не удалось вернуть: " + (error?.message || "ошибка сети"));if (button) button.disabled = false;}}
    finally {state.busy = false;}
  }
  async function restoreVersion(version) {
    if (state.busy || !state.open?.id) return;state.busy = true;detailStatus("Возвращаем версию…");
    try {
      const next = await api.restoreVersion(state.open.id, Number(version));if (ctx.signal.aborted) return;
      state.busy = false;state.open = next;state.version = next.currentVersion?.version ?? state.version;
      state.reels = state.reels.map(entry => entry.key === next.key ? {...entry, ...next} : entry);build();renderGrid();renderDetail();
      detailStatus(`Версия v${version} возвращена.`);
    } catch (error) {if (!ctx.signal.aborted) detailStatus("Не удалось вернуть версию: " + (error?.message || "ошибка сети"));}
    finally {state.busy = false;}
  }
  el.querySelector("[data-confirm]")?.addEventListener("submit", doRemove);

  /* ---------- «Загрузить ролик» (№145): тот же путь, что у агента монтажа, но под сессией кабинета ----------
     1) POST publishing-assets — сырой файл, сервер проверяет формат и лимит 60 МБ, отдаёт {url, sha256};
     2) POST crm/autoposting/reels {title, releaseDate, platforms, mediaUrl, sha256, durationMs} — ролик v1.
     Выбор «К какому рилсу из плана?» подставляет тему, дату и площадки рилса.
     Пакет H (specs/209-cf-stages): новый сервер принимает ideaId (следующая версия ролика этого рилса через addVersion)
     и offPlan:true («Новый — вне плана» → черновик в Контент-плане, пока план на согласовании). Признак нового сервера —
     plan.stageFacts (или company.timeZoneSource без плана) в ответе /media-mentor; старому эти поля не отправляются,
     иначе он ответит 400 «лишние поля». */
  const linksIdeas = () => Boolean(state.mentor?.plan?.stageFacts) || Boolean(state.mentor?.company && Object.hasOwn(state.mentor.company, "timeZoneSource"));
  const OFF_PLAN = {PLAN_DECIDED: "план уже согласован целиком — черновик не добавлен, чтобы не сбросить решение", PLAN_ABSENT: "контент-плана ещё нет",
    PLAN_REJECTED: "план отклонён", NO_PLATFORM: "в плане не выбрана площадка", NOT_CONFIGURED: "план на сервере не подключён"};
  const UPLOAD_TYPES = {"video/mp4": "MP4", "video/webm": "WebM"}, UPLOAD_LIMIT = 60 * 1024 * 1024;
  const uploadStatus = text => {const target = el.querySelector("[data-upload-status]");if (target) target.textContent = text || "";};
  const fileType = file => UPLOAD_TYPES[file.type] ? file.type : /\.mp4$/i.test(file.name) ? "video/mp4" : /\.webm$/i.test(file.name) ? "video/webm" : "";
  function checkFile(file) {
    if (!file) return "Выберите файл ролика.";
    if (!fileType(file)) return "Это не видео: нужен файл MP4 или WebM.";
    if (!file.size) return "Файл пустой.";
    if (file.size > UPLOAD_LIMIT) return `Файл ${(file.size / 1048576).toFixed(1)} МБ — больше лимита 60 МБ. Сожмите ролик и повторите.`;
    return "";
  }
  /* Длительность читаем из метаданных в браузере; если не прочиталась за 5 с — отправляем без неё, сервер это допускает. */
  const durationOf = file => new Promise(resolve => {
    if (typeof URL.createObjectURL !== "function") return resolve(null);
    let url = "";const done = value => {if (url) URL.revokeObjectURL(url);resolve(Number.isFinite(value) && value > 0 ? Math.round(value * 1000) : null);};
    try {
      const video = document.createElement("video");video.preload = "metadata";video.muted = true;
      const timer = setTimeout(() => done(null), 5000);
      video.onloadedmetadata = () => {clearTimeout(timer);done(video.duration);};
      video.onerror = () => {clearTimeout(timer);done(null);};
      url = URL.createObjectURL(file);video.src = url;
    } catch (_) {done(null);}
  });
  const planChoices = () => {
    const plan = state.items.filter(item => item.ideaId && item.group !== "above");
    const atEditor = plan.filter(item => AT_EDITOR.has(item.stage)).sort(byDate), rest = plan.filter(item => !AT_EDITOR.has(item.stage)).sort(byDate);
    return {atEditor, rest};
  };
  const ideaLabel = item => `${numTitle(item.number, item.title)}${item.date ? " · " + dateShort(item.date) : ""} · ${STAGE_LABEL[item.stage] || item.stage}`;
  function fillIdeas(preselect) {
    const select = el.querySelector("[data-upload-idea]");if (!select) return;
    const {atEditor, rest} = planChoices();
    select.innerHTML = (atEditor.length ? `<optgroup label="Отснято и в монтаже">${atEditor.map(item => `<option value="${esc(item.ideaId)}">${esc(ideaLabel(item))}</option>`).join("")}</optgroup>` : "")
      + (rest.length ? `<optgroup label="Остальные рилсы плана">${rest.map(item => `<option value="${esc(item.ideaId)}">${esc(ideaLabel(item))}</option>`).join("")}</optgroup>` : "")
      + `<option value="">Новый — вне плана</option>`;
    select.value = preselect && [...atEditor, ...rest].some(item => item.ideaId === preselect) ? preselect : atEditor[0]?.ideaId || "";
    applyIdea(select.value);
  }
  function applyIdea(ideaId) {
    const form = el.querySelector("[data-upload]");if (!form) return;
    const item = state.items.find(entry => entry.ideaId === ideaId && ideaId);
    const note = el.querySelector("[data-upload-link-note]");
    if (item) {
      form.elements.title.value = numTitle(item.number, item.title).slice(0, 200);
      form.elements.releaseDate.value = item.date || "";
      form.querySelectorAll("[name=platforms]").forEach(input => {input.checked = item.platforms.includes(input.value);});
      note.textContent = linksIdeas()
        ? (item.reel ? `Ролик станет следующей версией (v${(item.reel.versionCount || item.reel.currentVersion?.version || 1) + 1}) ролика №${item.number}.` : `Ролик станет первой версией ролика №${item.number}.`)
        : "Ролик сохранится отдельной карточкой с темой, датой и площадками этого рилса. Следующей версией той же карточки он станет после обновления сервера.";
    } else {
      if (state.uploadIdea) {form.elements.title.value = "";form.elements.releaseDate.value = "";form.querySelectorAll("[name=platforms]").forEach(input => {input.checked = false;});}
      note.textContent = linksIdeas() ? "Ролик вне плана: в Контент-плане появится черновик рилса (если план ещё на согласовании)." : "Ролик вне плана появится в Монтаже отдельной карточкой.";
    }
    state.uploadIdea = item ? ideaId : null;
  }
  function toggleUpload(show, ideaId) {
    const form = el.querySelector("[data-upload]");if (!form) return;
    form.hidden = !show;modal("upload", show);el.querySelector("[data-upload-open]").hidden = show;
    if (show) {fillIdeas(ideaId);form.querySelector("[name=file]").focus({preventScroll: true});} else {form.reset();state.uploadIdea = null;uploadStatus("");}
  }
  const uploadError = async response => {
    let message = "";try {const data = await response.json();message = data?.error || data?.message || "";} catch (_) {}
    if (response.status === 413) return "Файл больше лимита 60 МБ: сервер его не принял.";
    if (response.status === 415) return message || "Сервер не распознал файл как видео MP4/WebM.";
    if (response.status === 403) return "Нет права загружать ролики в эту компанию.";
    return message ? `Не удалось загрузить файл: ${message}` : `Не удалось загрузить файл (ответ ${response.status}).`;
  };
  async function upload(event) {
    event.preventDefault();if (state.busy) return;
    const form = event.target, fields = form.elements, file = fields.file.files?.[0];
    const problem = checkFile(file);if (problem) {uploadStatus(problem);return;}
    const title = fields.title.value.trim();if (!title) {uploadStatus("Введите название ролика.");return;}
    const platforms = [...form.querySelectorAll("[name=platforms]:checked")].map(input => input.value);
    if (!platforms.length) {uploadStatus("Отметьте хотя бы одну площадку.");return;}
    if (typeof ctx.api.raw !== "function") {uploadStatus("Загрузка недоступна: обновите кабинет.");return;}
    state.busy = true;form.querySelector("[data-upload-submit]").disabled = true;
    try {
      uploadStatus(`Загружаем файл (${(file.size / 1048576).toFixed(1)} МБ)…`);
      const [durationMs, response] = await Promise.all([durationOf(file), ctx.api.raw("POST", "publishing-assets", file, {headers: {"Content-Type": fileType(file)}})]);
      if (ctx.signal.aborted) return;
      if (!response.ok) {uploadStatus(await uploadError(response));return;}
      const asset = await response.json();
      if (!safeUrl(asset?.url)) {uploadStatus("Сервер не вернул адрес файла. Повторите позже.");return;}
      uploadStatus("Файл принят, создаём карточку ролика…");
      const body = {title, releaseDate: fields.releaseDate.value || "", platforms, mediaUrl: asset.url, sha256: typeof asset.sha256 === "string" ? asset.sha256 : ""};
      if (durationMs) body.durationMs = durationMs;
      const chosen = state.uploadIdea ? state.items.find(item => item.ideaId === state.uploadIdea) : null, linked = linksIdeas();
      if (linked) {if (chosen) body.ideaId = chosen.ideaId;else body.offPlan = true;}
      const reel = await ctx.api.post("crm/autoposting/reels", body);if (ctx.signal.aborted) return;
      state.reels = [reel, ...state.reels.filter(item => item.key !== reel.key)];build();renderHead();renderGrid();
      toggleUpload(false);
      const message = uploadResult(reel, chosen, linked);
      // Связь с планом меняет этапы и может добавить черновик в план — перечитываем данные, затем показываем итог.
      if (linked) await load();
      if (!ctx.signal.aborted) status(message);
    } catch (error) {
      if (ctx.signal.aborted) return;
      uploadStatus(error?.status === 413 ? "Файл больше лимита 60 МБ: сервер его не принял." : error?.status === 403 ? "Нет права загружать ролики в эту компанию."
        : error?.status ? `Не удалось сохранить ролик: ${error.message || "ответ " + error.status}` : "Ошибка сети: файл не отправлен. Проверьте соединение и повторите.");
    } finally {state.busy = false;const submit = el.querySelector("[data-upload-submit]");if (submit) submit.disabled = false;}
  }
  function uploadResult(reel, chosen, linked) {
    const version = reel.appended ? reel.appendedVersion ?? reel.currentVersion?.version : reel.currentVersion?.version ?? 1;
    if (!linked) return `Ролик «${reel.title}» загружен как v${version}.`;
    const number = chosen?.number ? `№${chosen.number}` : "рилсу плана";
    if (reel.appended) return `Добавлено как v${version} к ${number}.`;
    if (chosen && reel.ideaId) return `Загружено как v${version} — первая версия ролика ${number}.`;
    if (reel.offPlan?.created) return `Ролик «${reel.title}» загружен как v${version}; черновик в Контент-плане.`;
    if (reel.offPlan) return `Ролик «${reel.title}» загружен как v${version} без связи с планом: ${OFF_PLAN[reel.offPlan.reason] || reel.offPlan.message || "черновик не добавлен"}.`;
    return `Ролик «${reel.title}» загружен как v${version}.`;
  }
  const uploadForm = el.querySelector("[data-upload]");
  if (uploadForm) {
    uploadForm.addEventListener("submit", upload);
    uploadForm.addEventListener("change", event => {
      if (event.target.name === "idea") {applyIdea(event.target.value);return;}
      if (event.target.name !== "file") return;const file = event.target.files?.[0];
      uploadStatus(file ? checkFile(file) : "");
      if (file && !uploadForm.elements.title.value) uploadForm.elements.title.value = file.name.replace(/\.(mp4|webm)$/i, "").slice(0, 200);
    });
  }
  el.addEventListener("click", event => {
    if (event.target.matches?.("[data-problem-modal]")) {closeProblem();return;}
    if (event.target.matches?.(".mt-modal")) {if (event.target.hasAttribute("data-confirm-modal")) {if (!state.busy) closeConfirm();}
      else if (event.target.hasAttribute("data-detail-modal")) close();else if (!state.busy) toggleUpload(false);return;}
    const target = event.target.closest("button,a");if (!target || !el.contains(target)) return;
    if (target.hasAttribute("data-problem-open")) openProblem(false);
    else if (target.hasAttribute("data-problem-card")) openProblem(true);
    else if (target.hasAttribute("data-problem-close")) closeProblem();
    else if (target.hasAttribute("data-problem-new") && problem?.taskId) {const {reelId,version} = problem;problemDrafts.delete(`${reelId}:${version}`);selectProblem(reelId,version);storeProblems();$("[data-problem-text]").focus();}
    else if (target.dataset.open) void open(target.dataset.open);
    else if (target.dataset.uploadFor) toggleUpload(true, target.dataset.uploadFor);
    else if (target.hasAttribute("data-upload-open")) toggleUpload(true);
    else if (target.hasAttribute("data-upload-cancel")) {if (!state.busy) toggleUpload(false);}
    else if (target.hasAttribute("data-back")) close();
    else if (target.hasAttribute("data-publish")) void publish();
    else if (target.hasAttribute("data-open-post")) {const id = postOf(state.open);if (id) openPost(id);}
    else if (target.hasAttribute("data-edit")) void edit();
    else if (target.dataset.remove) askRemove({kind: "reel", key: target.dataset.remove});
    else if (target.hasAttribute("data-remove-open")) askRemove({kind: "reel", key: state.open.key});
    else if (target.hasAttribute("data-remove-version")) askRemove({kind: "version", key: state.open.key, version: state.version});
    else if (target.dataset.restoreVersion) void restoreVersion(target.dataset.restoreVersion);
    else if (target.dataset.restore) void restoreReel(target.dataset.restore, target);
    else if (target.hasAttribute("data-confirm-no")) {if (!state.busy) closeConfirm();}
    else if (target.hasAttribute("data-archive-toggle")) void toggleArchive();
    else if (target.dataset.ask) openAsk(target.dataset.ask);
    else if (target.hasAttribute("data-ask-cancel")) closeAsk();
    else if (target.dataset.askNow) askNow(target.dataset.askNow);
    else if (target.dataset.requestCancel) confirmCancelRequest(Number(target.dataset.requestCancel),true);
    else if (target.dataset.requestCancelConfirm) void cancelAsk(Number(target.dataset.requestCancelConfirm));
    else if (target.dataset.requestCancelNo) confirmCancelRequest(Number(target.dataset.requestCancelNo),false);
    else if (target.hasAttribute("data-requests-refresh")) void reloadOpen("Обновлено.");
    else if (target.dataset.liveToggle) toggleLive(target.dataset.liveToggle);
    else if (target.hasAttribute("data-live-save")) void saveLive();
    else if (target.hasAttribute("data-autocut")) void runAutocut();
    else if (target.hasAttribute("data-playback-retry")) {
      const player=el.querySelector('[data-player]'),preview=sb.reelPlayback?.get(player);
      if(preview&&(!preview.ready||preview.fallback))preview.retry();else if(player){player.load();playVideo(player);}
    }
    else if (target.hasAttribute("data-live-play") || target.hasAttribute("data-live-start")) {
      const player = el.querySelector("[data-player]"), live = state.live;if (!player) return;
      const sourceAt=elapsed=>live?.segments.length?liveOps.sourceAt(live.segments,live.toggles,elapsed):elapsed;
      if (target.hasAttribute("data-live-start")) {if(live)live.inspect = null;player.currentTime = sourceAt(0) / 1000;}
      else if (!player.paused) {player.pause();paintPlayback(player);return;}
      const timeline = playbackTimeline(player);
      if (live?.segments.length&&!timeline.total) return;
      if (player.ended || timeline.total&&timeline.elapsed >= timeline.total) {if(live)live.inspect = null;player.currentTime = sourceAt(0) / 1000;}
      previewTick(player);playVideo(player);
    }
    else if (target.hasAttribute("data-live-seek")) openPhrase(Number(target.dataset.liveSeek));
    else if (target.hasAttribute("data-phrase-preview")) {const index=Number(target.dataset.phrasePreview);closeWish();previewPhrase(index);}
    else if (target.hasAttribute("data-phrase-wish")) openPhraseWishes(Number(target.dataset.phraseWish));
    else if (target.dataset.boundWish) openWish(target.dataset.boundWish,Number(target.dataset.phrase));
    else if (target.dataset.wishType) {wishOpener=target;openWish(target.dataset.wishType);}
    else if (target.hasAttribute("data-wish-close")) closeWish();
    else if (target.hasAttribute("data-wish-remove")) {if (state.live&&!state.live.pending&&!state.busy) {state.live.notes.splice(Number(target.dataset.wishRemove),1);state.live.id=null;storeLive();renderLive();}}
    else if (target.hasAttribute("data-live-reset")) {if (state.live&&!state.live.pending&&!state.busy) {state.live.toggles=liveOps.proposal(state.live.segments);state.live.notes=[];state.live.inspect=null;state.live.id=null;state.live.wishDraft=null;wishDraft=null;storeLive();renderLive();}}
  });
  el.addEventListener("submit", event => {
    if (event.target.matches?.("[data-wish-form]")) {event.preventDefault();addWish(event.target);}
    else if (event.target.matches?.("[data-problem-form]")) {event.preventDefault();void sendProblem(event.target);}
    else if (event.target.matches?.("[data-review]")) {event.preventDefault();void saveReview(event.target);}
    else if (event.target.matches?.("[data-ask-form]")) {event.preventDefault();void sendAsk(event.target);}
  });
  el.addEventListener("keydown", event => {
    const layer=el.querySelector('[data-wish-layer]');
    if (layer&&!layer.hidden&&event.key==='Tab') {
      const focus=[...layer.querySelectorAll('button,input,select,textarea')].filter(n=>!n.disabled),first=focus[0],last=focus.at(-1);
      if (event.shiftKey&&(document.activeElement===first||!focus.includes(document.activeElement))) {event.preventDefault();last?.focus();}
      else if (!event.shiftKey&&(document.activeElement===last||!focus.includes(document.activeElement))) {event.preventDefault();first?.focus();}
    }
    if (event.key !== "Escape" || event.target.closest?.(".re-editor")) return;
    if (layer&&!layer.hidden) {event.stopPropagation();closeWish();return;}
    if ($("[data-problem-modal]") && !$("[data-problem-modal]").hidden) {closeProblem();return;}
    const confirmBox = el.querySelector("[data-confirm-modal]");
    if (confirmBox && !confirmBox.hidden) {if (!state.busy) closeConfirm();return;}
    if (!$("[data-detail-modal]").hidden) close();else if (uploadForm && !uploadForm.hidden && !state.busy) toggleUpload(false);
  });
  el.addEventListener("input", event => {if (event.target.closest?.("[data-wish-form]")) readWishDraft(event.target.closest("form"));if (event.target.matches?.("[data-problem-text]") && problem) {problem.text = event.target.value;storeProblems();}});
  el.addEventListener("change", event => {
    if (event.target.matches?.("[data-problem-reel]")) {if (problem) problem.text = $("[data-problem-text]").value;selectProblem(event.target.value);return;}
    if (event.target.hasAttribute("data-live-progress")) {
      const player = el.querySelector("[data-player]"), live = state.live;
      if(live)live.inspect = null;
      if (player) {const at=playbackTimeline(player).total*Number(event.target.value)/1000;
        player.currentTime = (live?.segments.length?liveOps.sourceAt(live.segments,live.toggles,at):at)/1000;previewTick(player);}
      return;
    }
    if (event.target.name === "mt-platform") {
      /* Смена маски не перерисовывает плеер: позиция воспроизведения сохраняется. */
      state.platform = event.target.value;const label = platformOf(state.platform);
      el.querySelector(".mt-mask").outerHTML = maskHtml(state.platform);
      el.querySelector(".mt-mask").hidden = !el.querySelector("[data-mask-toggle]").checked;
      el.querySelector(".mt-note").textContent = `Тёмные зоны — где лягут шапка, подпись и кнопки ${label.label}. Зоны ориентировочные.`;
      if (el.querySelector("[data-caption-head]")) el.querySelector("[data-caption-head]").textContent = `Текст публикации · ${label.short}`;
      if (el.querySelector("[data-caption-box]")) el.querySelector("[data-caption-box]").innerHTML = captionHtml(state.item?.posts || [], state.item?.ideaId || state.open?.ideaId);
    }
    else if (event.target.matches("[data-mask-toggle]")) el.querySelector(".mt-mask").hidden = !event.target.checked;
    else if (event.target.matches("[data-version]")) {state.version = Number(event.target.value);renderDetail();}
  });
  const initial = /^(reel|post)\/(\d+)$/.exec(ctx.route?.path || "");
  /* CfKit подключает content-factory.js; если он ещё грузится — ждём событие «cfkit:ready» (не дольше 1,5 с). */
  const kitReady = () => kit() ? Promise.resolve() : new Promise(resolve => {
    const done = () => {window.removeEventListener("cfkit:ready", done);clearTimeout(timer);resolve();};
    const timer = setTimeout(done, 1500);window.addEventListener("cfkit:ready", done);
  });
  return kitReady().then(load).then(() => {
    const targetCompany = ctx.route?.params?.get("company") || new URLSearchParams(location.search).get("companyCode");
    if (initial && targetCompany && targetCompany.toLowerCase() !== ctx.companyCode.toLowerCase()) {status(`Ролик относится к компании «${targetCompany}». Выберите её в списке проектов и откройте ссылку ещё раз.`);return;}
    if (initial) void open(initial[1] + ":" + initial[2]);
  });
}

const definition = {title: "Монтаж", mount: (el, ctx) => create(el, ctx), unmount: el => {el.classList.remove("mt-view");document.body.classList.remove("mt-modal-open");}};
(window.SynapseModulesQueue = window.SynapseModulesQueue || []).push(["content-materials", definition]);
})();
