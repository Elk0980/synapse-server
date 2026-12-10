/* Synapse · визуальный редактор черновика сайта (тексты, кнопки, картинки).
   Сервер черновика подключает этот файл ко всем HTML-страницам сайта, у которого включён
   визуальный редактор (сейчас — «Небо», nebo-draft-1). Разметку сайта править не нужно:
   тексты находятся и нумеруются автоматически при загрузке страницы.

   Безопасность правок: в документе у каждого поля хранится исходный текст (orig). Правка
   применяется, только если на странице сейчас ровно этот исходный текст. Если сборщик сайта
   выпустил новую разметку, устаревшая правка не попадёт в чужой элемент — она просто не
   применится, а редактор покажет новый текст страницы.

   Документ: GET /api/site (сервер черновика отдаёт последнюю сохранённую версию из кабинета).
   Режим правки: страница открыта в рамке редактора кабинета с ?edit=1. Протокол сообщений
   совместим с редактором ALVI (alvi-edit-*), плюс site-edit-fields — список найденных полей. */
(function () {
  'use strict';
  if (window.SynapseSiteEdit) return;

  const PARENT_ORIGINS = ['https://synapse.synapsebusiness.ru', 'http://localhost:8125', 'http://127.0.0.1:8125'];
  const EDIT_MODE = new URLSearchParams(location.search).get('edit') === '1' && window.parent !== window;
  const INLINE = new Set(['EM', 'STRONG', 'B', 'I', 'SUP', 'BR']);
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'VIDEO', 'AUDIO', 'CANVAS', 'IFRAME', 'SELECT', 'OPTION', 'TEXTAREA', 'INPUT', 'HEAD', 'TITLE']);
  const LABELS = { H1: 'Главный заголовок', H2: 'Заголовок', H3: 'Подзаголовок', H4: 'Подзаголовок', P: 'Текст', A: 'Кнопка или ссылка', BUTTON: 'Кнопка', SUMMARY: 'Вопрос', LI: 'Пункт списка', LABEL: 'Подпись поля', SPAN: 'Подпись', B: 'Выделенный текст', STRONG: 'Выделенный текст', SMALL: 'Мелкий текст', DT: 'Термин', DD: 'Описание', TD: 'Ячейка', TH: 'Ячейка' };
  const FONTS = {
    'Lora': '"Lora", Georgia, serif', 'Cormorant Garamond': '"Cormorant Garamond", Georgia, serif',
    'Playfair Display': '"Playfair Display", Georgia, serif', 'Noto Serif': '"Noto Serif", Georgia, serif',
    'Manrope': '"Manrope", "Segoe UI", Arial, sans-serif', 'Montserrat': '"Montserrat", "Segoe UI", Arial, sans-serif',
    'Nunito': '"Nunito", "Segoe UI", Arial, sans-serif',
  };

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeHref = (h) => /^(https?:\/\/|mailto:|tel:|#|\/(?!\/)|[\w-]+\.html)/i.test(h || '') ? h : '#';
  const safeSrc = (u) => /^(img\/|\/api\/assets\/|https:\/\/)[\w\-./%]+$/.test(u || '') ? u : '';

  /* Текст → безопасный HTML: только em, strong, b, i, sup и переносы строк. */
  function rich(value) {
    return esc(value).replace(/&lt;(\/?)(em|strong|b|i|sup)&gt;/g, '<$1$2>').replace(/\n/g, '<br>');
  }
  /* HTML элемента → значение поля (тот же формат, что у rich). */
  function valueOf(el) {
    let h = el.innerHTML;
    h = h.replace(/<div><br\s*\/?><\/div>/gi, '\n').replace(/<div>/gi, '\n').replace(/<\/div>/gi, '');
    h = h.replace(/<br\s*\/?>/gi, '\n');
    h = h.replace(/<\/?(em|strong|b|i|sup)(\s[^>]*)?>/gi, (m, tag) => `<${m.startsWith('</') ? '/' : ''}${tag.toLowerCase()}>`);
    h = h.replace(/<(?!\/?(em|strong|b|i|sup)>)[^>]+>/gi, '');
    const t = document.createElement('textarea'); t.innerHTML = h;
    return t.value.replace(/ /g, ' ').replace(/‑/g, '-').replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  const hasOwnText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.nodeValue.trim());
  const isLeaf = (el) => hasOwnText(el) && [...el.querySelectorAll('*')].every((c) => INLINE.has(c.tagName));

  /* ---------- поиск полей ---------- */
  const fields = new Map();      // key → { el, field }
  let sections = [];             // [{ id, title, fields: [...] }]
  function zoneOf(el) {
    const sec = el.closest('section[id]'); if (sec) return sec;
    for (const sel of ['header', 'footer', '[role=dialog][id]', '[id].sheet', 'body > [id]', 'main > [id]']) {
      const z = el.closest(sel); if (z) return z;
    }
    return null;
  }
  function zoneId(z) {
    if (!z) return 'page';
    if (z.id) return z.id;
    return z.tagName === 'HEADER' ? 'header' : z.tagName === 'FOOTER' ? 'footer' : 'page';
  }
  function zoneTitle(z, id, n) {
    if (id === 'header') return 'Шапка';
    if (id === 'footer') return 'Подвал';
    if (id === 'page') return 'Прочее на странице';
    const h = z && z.querySelector('h1, h2, h3, summary, b');
    const text = h ? valueOf(h).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() : '';
    return `${String(n).padStart(2, '0')} · ${text ? text.slice(0, 48) : id}`;
  }
  function labelOf(el) {
    if (el.classList.contains('eye')) return 'Надзаголовок';
    if (el.tagName === 'A' && !/^#|^\//.test(el.getAttribute('href') || '') && /^(tel|mailto):/i.test(el.getAttribute('href') || '')) return 'Телефон или почта';
    return LABELS[el.tagName] || 'Текст';
  }
  /* Фон блока: url(...) из CSS, без градиентов. Длинные data:-картинки храним как короткий отпечаток. */
  function bgUrl(el) {
    const m = /url\((['"]?)(.*?)\1\)/.exec(getComputedStyle(el).backgroundImage || '');
    return m ? m[2] : '';
  }
  function bgId(url) {
    // Адрес своего сайта храним без хоста: на черновике и боевом домене отпечаток одинаковый.
    if (!/^data:/i.test(url)) { try { const u = new URL(url, location.href); return u.origin === location.origin ? u.pathname + u.search : url; } catch (e) { return url; } }
    let h = 2166136261; for (let i = 0; i < url.length; i++) { h ^= url.charCodeAt(i); h = Math.imul(h, 16777619); }
    return 'bg-data:' + url.length + ':' + (h >>> 0).toString(16);
  }
  function scan() {
    fields.clear();
    const byZone = new Map();
    let zoneCount = 0;
    const counters = new Map();
    const add = (el, make, tagName) => {
      const z = zoneOf(el); const id = zoneId(z);
      if (!byZone.has(id)) byZone.set(id, { id, title: zoneTitle(z, id, ++zoneCount), fields: [] });
      const tag = tagName || el.tagName.toLowerCase();
      const n = (counters.get(id + '|' + tag) || 0) + 1; counters.set(id + '|' + tag, n);
      // Стабильный ключ: data-edit-key или id элемента; иначе — по порядку (переживёт вставку блока через перенос по исходному тексту).
      const stable = el.getAttribute('data-edit-key') || el.id;
      let key = stable && /^[\w-]{1,60}$/.test(stable) ? `${id}.${tag}.${stable}` : `${id}.${tag}-${n}`;
      if (fields.has(key)) key = `${id}.${tag}-${n}`; // повторный id/data-edit-key — ключ по порядку
      if (fields.has(key)) return;
      const field = make(key);
      el.setAttribute('data-edit', key);
      byZone.get(id).fields.push(field);
      fields.set(key, { el, field, origHtml: el.innerHTML, origStyle: el.getAttribute('style') });
    };
    const walk = (el) => {
      for (const child of el.children) {
        if (SKIP.has(child.tagName) || child.hasAttribute('data-edit-skip') || child.closest('[data-edit-skip]')) continue;
        if (child.tagName === 'IMG') {
          if (!child.getAttribute('src')) continue;
          add(child, (key) => ({ key, label: 'Картинка' + (child.alt ? ': ' + child.alt.slice(0, 40) : ''), kind: 'image', value: '', src: '', origSrc: child.getAttribute('src') }));
          continue;
        }
        if (child.tagName === 'PICTURE') { walk(child); continue; }
        if (isLeaf(child)) {
          const orig = valueOf(child);
          if (!orig) continue;
          const isLink = child.tagName === 'A' && /^(https?:\/\/|mailto:|tel:|#|\/|[\w-]+\.html)/i.test(child.getAttribute('href') || '');
          add(child, (key) => {
            const f = { key, label: labelOf(child), value: orig, orig, multiline: /\n/.test(orig) || orig.length > 70 };
            if (isLink) { f.kind = 'button'; f.href = child.getAttribute('href'); f.origHref = f.href; }
            return f;
          });
          continue;
        }
        // Крупный блок с фоновой картинкой (например, фото первого экрана в CSS) — отдельное поле «Фон».
        const bg = bgUrl(child);
        if (bg && child.offsetWidth * child.offsetHeight >= 200 * 150) {
          add(child, (key) => ({ key, label: 'Фоновая картинка', kind: 'image', bg: true, value: '', src: '', origSrc: bgId(bg) }), 'bg');
          child.dataset.editBg = '1';
        }
        walk(child);
      }
    };
    walk(document.body);
    sections = [...byZone.values()];
    return sections;
  }

  /* ---------- применение документа ---------- */
  let lastDoc = null;
  function loadFonts(names) {
    const need = [...new Set(names)].filter((n) => FONTS[n]);
    if (!need.length) return;
    const href = 'https://fonts.googleapis.com/css2?' + need.map((n) => 'family=' + encodeURIComponent(n).replace(/%20/g, '+') + ':ital,wght@0,400;0,500;0,600;1,400').join('&') + '&display=swap';
    let link = document.getElementById('synapse-site-fonts');
    if (link && link.getAttribute('href') === href) return;
    if (!link) { link = document.createElement('link'); link.id = 'synapse-site-fonts'; link.rel = 'stylesheet'; document.head.appendChild(link); }
    link.href = href;
  }
  function applyStyle(entry, style, hidden) {
    const el = entry.el; const st = style || {};
    if (entry.origStyle == null) el.removeAttribute('style'); else el.setAttribute('style', entry.origStyle);
    if (st.font && FONTS[st.font]) el.style.fontFamily = FONTS[st.font];
    const pct = Number(st.size);
    if (pct && pct !== 100) { const base = parseFloat(getComputedStyle(el).fontSize); if (base) el.style.fontSize = (base * pct / 100).toFixed(2) + 'px'; }
    if (hidden) { if (EDIT_MODE) el.style.opacity = '0.35'; else el.style.display = 'none'; }
  }
  /* Вставить новый текст, сохранив классы исходных em/strong/b/i (например, крупное «бесплатно»). */
  function setRich(entry, value) {
    entry.el.innerHTML = rich(value);
    const tpl = document.createElement('div'); tpl.innerHTML = entry.origHtml;
    for (const tag of ['em', 'strong', 'b', 'i', 'sup']) {
      const from = tpl.querySelectorAll(tag); const to = entry.el.querySelectorAll(tag);
      to.forEach((node, i) => { const src = from[Math.min(i, from.length - 1)]; if (src) for (const a of src.attributes) node.setAttribute(a.name, a.value); });
    }
  }
  function setImage(el, src) {
    if (el.getAttribute('src') !== src) el.setAttribute('src', src);
    const pic = el.parentElement && el.parentElement.tagName === 'PICTURE' ? el.parentElement : null;
    if (pic) pic.querySelectorAll('source').forEach((s) => {
      if (!s.hasAttribute('data-orig-srcset')) s.setAttribute('data-orig-srcset', s.getAttribute('srcset') || '');
      s.setAttribute('srcset', src === el.dataset.origSrc ? s.getAttribute('data-orig-srcset') : src);
    });
  }
  /* Какой элемент страницы получает правку. Сначала — по ключу, если исходник совпадает; иначе правка
     находит свой исходный текст/картинку на новом месте (блок вставили выше — нумерация сдвинулась). */
  const sourceOf = (f) => (f.kind === 'image' ? 'img:' + (f.origSrc || '') : 'txt:' + (f.orig == null ? '' : f.orig));
  const isEdited = (f) => !!(f.hidden || (f.style && Object.keys(f.style).length) || (f.kind === 'image' ? f.src : (f.value !== f.orig || (f.href != null && f.href !== f.origHref))));
  /* Сопоставление полей документа с полями страницы (такая же функция в site-editor.html).
     Внутри блока поля с одинаковым исходником сопоставляются по порядку, если их число не изменилось
     (вставили другой блок — нумерация ключей сдвинулась, а «Записаться» №2 остаётся №2); иначе — по ключу.
     Не нашедшая места правка ищет свой исходник в других блоках, только при однозначном совпадении. */
  function matchFields(docList, pageList) {
    const zoneOf = (k) => String(k).split('.')[0];
    const group = (list) => { const m = new Map(); for (const f of list) { const g = zoneOf(f.key) + '|' + sourceOf(f); if (!m.has(g)) m.set(g, []); m.get(g).push(f); } return m; };
    const dg = group(docList); const pg = group(pageList);
    const claimed = new Set(); const placed = new Set(); const pairs = [];
    const pair = (df, pf) => { claimed.add(pf); placed.add(df); pairs.push([df, pf]); };
    for (const [g, d] of dg) {
      const p = pg.get(g) || [];
      if (d.length === p.length) d.forEach((df, i) => pair(df, p[i]));
      else for (const df of d) { const pf = p.find((x) => x.key === df.key && !claimed.has(x)); if (pf) pair(df, pf); }
    }
    for (const df of docList) {
      if (placed.has(df) || !isEdited(df)) continue;
      const src = sourceOf(df);
      const free = pageList.filter((x) => !claimed.has(x) && sourceOf(x) === src);
      const rivals = docList.filter((x) => !placed.has(x) && isEdited(x) && sourceOf(x) === src);
      if (free.length === 1 && rivals.length === 1) pair(df, free[0]);
    }
    return pairs;
  }
  function resolve(doc) {
    const all = []; for (const sec of doc.sections) for (const f of sec.fields || []) all.push(f);
    const page = [...fields.values()].map((e) => e.field);
    return matchFields(all, page).map(([df, pf]) => [df, pf.key]);
  }
  function apply(doc, skipKey) {
    if (!doc || !Array.isArray(doc.sections)) return;
    lastDoc = doc;
    const fonts = [];
    for (const [f, key] of resolve(doc)) {
      const entry = fields.get(key);
      const el = entry.el; const base = entry.field;
      if (f.style && f.style.font) fonts.push(f.style.font);
      if (base.kind === 'image') {
        el.dataset.origSrc = base.origSrc;
        // Только картинка из кабинета (/api/assets/…) или внешняя https; пустое значение — исходная картинка.
        const wanted = safeSrc(f.src) || base.origSrc;
        // Ключ img-N сдвинулся (другая картинка на странице) — не трогаем ни src, ни стиль.
        if (f.origSrc && f.origSrc !== base.origSrc) continue;
        if (base.bg) {
          // Фон: сначала вернуть исходный style блока, потом подменить только картинку; «скрыть» убирает фон, не текст.
          applyStyle(entry, f.style, false);
          const own = safeSrc(f.src);
          // Меняем только слой с картинкой: градиенты-подложки поверх фото остаются.
          const layers = getComputedStyle(el).backgroundImage || '';
          const swap = (to) => { const next = layers.replace(/url\((['"]?)(.*?)\1\)/, to); if (next !== layers) el.style.backgroundImage = next; };
          if (f.hidden) swap('none');
          else if (own) swap(`url("${own}")`);
          continue;
        }
        setImage(el, wanted);
        applyStyle(entry, f.style, f.hidden);
        continue;
      }
      // Правку применяем, только если исходный текст на странице совпадает с исходным текстом правки.
      if (f.orig !== base.orig) continue;
      if (key !== skipKey) {
        const current = valueOf(el);
        // Текст, который сайт поменял сам (например, заголовок под объявление ?t=), не трогаем.
        const ours = current === base.orig || current === entry.applied;
        if (ours && typeof f.value === 'string' && f.value !== current) {
          if (f.value === base.orig) el.innerHTML = entry.origHtml; else setRich(entry, f.value);
          entry.applied = valueOf(el);
        }
      }
      if (base.kind === 'button' && f.href != null && f.origHref === base.origHref) el.setAttribute('href', safeHref(f.href));
      applyStyle(entry, f.style, f.hidden);
    }
    loadFonts(fonts);
  }

  async function load() {
    try {
      const r = await fetch('/api/site', { cache: 'no-store', credentials: 'same-origin' });
      if (!r.ok) return null;
      const j = await r.json();
      return j && Array.isArray(j.sections) ? j : null;
    } catch (e) { return null; }
  }

  window.SynapseSiteEdit = { rich, valueOf, scan, apply, load, fields, get sections() { return sections; } };

  /* ================= режим правки в рамке кабинета ================= */
  let parentOrigin = null;
  let editorDocReceived = false;
  let fullView = true;
  const post = (msg) => { if (parentOrigin) window.parent.postMessage(msg, parentOrigin); };

  /* В рамке редактора высота iframe растёт до высоты страницы, и 100vh/100svh становятся
     «высотой всей страницы» — блоки первого экрана раздуваются в пустой фон. Поэтому в режиме
     правки высоты в vh/svh/dvh/lvh пересчитываем от постоянного экрана (--edit-vh). */
  const VH_PROPS = ['height', 'min-height', 'max-height', 'block-size', 'min-block-size', 'max-block-size', 'flex-basis', 'top', 'bottom', 'padding-top', 'padding-bottom', 'margin-top', 'margin-bottom'];
  const VH_UNIT = /(-?\d*\.?\d+)(s|d|l)?vh\b/g;
  function freezeRules(rules) {
    for (const rule of rules) {
      if (rule.styleSheet) { try { freezeRules(rule.styleSheet.cssRules); } catch (e) { /* чужой домен */ } }
      if (rule.style) {
        for (const prop of VH_PROPS) {
          const value = rule.style.getPropertyValue(prop);
          if (!value || !/\d(s|d|l)?vh\b/.test(value)) continue;
          // Правило меняем на месте: каскад, @media/@layer/@container и !important страницы сохраняются.
          rule.style.setProperty(prop, value.replace(VH_UNIT, (m, n) => `calc(${n} * var(--edit-vh))`), rule.style.getPropertyPriority(prop));
        }
      }
      if (rule.cssRules) freezeRules(rule.cssRules);
    }
  }
  function freezeViewportUnits() {
    for (const sheet of document.styleSheets) { try { freezeRules(sheet.cssRules); } catch (e) { /* чужой домен (шрифты) — пропускаем */ } }
    const setVh = () => document.documentElement.style.setProperty('--edit-vh', (window.innerWidth < 600 ? 8.44 : 8) + 'px');
    setVh(); window.addEventListener('resize', setVh);
  }

  function enableEditMode() {
    const style = document.createElement('style');
    style.textContent = `
      [data-edit]{outline:1px dashed rgba(47,127,193,.55);outline-offset:3px;cursor:pointer}
      [data-edit]:hover{outline:2px solid rgba(47,127,193,.9)}
      [data-edit].is-editing{outline:2px solid #2f7fc1;outline-offset:4px;box-shadow:0 0 0 6px rgba(47,127,193,.18)}
      [data-edit][contenteditable=true]{cursor:text}
      html.edit-full{scroll-snap-type:none!important;scroll-behavior:auto!important}
      html.edit-full .stop{min-height:760px!important;height:auto!important}
      html.edit-full #stage{display:none!important}
      .cap,body.stg .stop .cap,body.stg .stop .count{opacity:1!important;transform:none!important}
      body.stg .stop>picture{visibility:visible!important}
      .stop video.fly{display:none!important}
      .notes,.shortbtn{display:none!important}`;
    document.head.appendChild(style);
    freezeViewportUnits();
    try { document.execCommand('defaultParagraphSeparator', false, 'br'); } catch (e) {}

    let current = null;
    const rectOf = (el) => { const r = el.getBoundingClientRect(); return { top: r.top + window.scrollY, left: r.left + window.scrollX, width: r.width, height: r.height }; };
    const zoneFor = (el) => { const z = zoneOf(el); return zoneId(z); };
    const deselect = () => { if (current) { current.classList.remove('is-editing'); current.removeAttribute('contenteditable'); current = null; } };
    const select = (el, edit) => {
      if (current && current !== el) deselect();
      current = el; el.classList.add('is-editing');
      if (edit && el.tagName !== 'IMG' && !el.dataset.editBg) { el.setAttribute('contenteditable', 'true'); try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); } }
      post({ type: 'alvi-edit-select', key: el.getAttribute('data-edit'), sectionId: zoneFor(el), rect: rectOf(el) });
    };

    /* Экскурсия перехватывает колесо, свайпы и клавиши — в редакторе их глушим до обработчиков сайта. */
    window.addEventListener('wheel', (e) => {
      e.stopImmediatePropagation();
      if (fullView) { e.preventDefault(); post({ type: 'alvi-edit-wheel', deltaX: e.deltaX, deltaY: e.deltaY, shiftKey: e.shiftKey }); }
    }, { capture: true, passive: false });
    for (const type of ['touchstart', 'touchmove', 'touchend']) window.addEventListener(type, (e) => e.stopImmediatePropagation(), { capture: true, passive: true });
    window.addEventListener('keydown', (e) => {
      const typing = current && current.getAttribute('contenteditable') === 'true';
      if (e.key === 'Escape' && current) { current.blur(); deselect(); }
      if (!typing || e.key === 'Escape') e.stopImmediatePropagation();
    }, true);
    window.addEventListener('click', (e) => {
      const el = e.target.closest && e.target.closest('[data-edit]');
      if (el && el === current && el.getAttribute('contenteditable') === 'true') { e.stopImmediatePropagation(); return; }
      if (el || e.target.closest('a, button, label, summary, form')) { e.preventDefault(); e.stopImmediatePropagation(); }
      if (el) { select(el, false); return; }
      deselect();
      const z = zoneOf(e.target);
      if (z) post({ type: 'alvi-edit-section', sectionId: zoneId(z) });
    }, true);
    window.addEventListener('dblclick', (e) => {
      const el = e.target.closest && e.target.closest('[data-edit]'); if (!el) return;
      e.preventDefault(); e.stopImmediatePropagation(); select(el, true);
    }, true);
    window.addEventListener('submit', (e) => { e.preventDefault(); e.stopImmediatePropagation(); }, true);
    document.addEventListener('input', (e) => {
      const el = e.target.closest && e.target.closest('[data-edit]'); if (!el) return;
      const entry = fields.get(el.getAttribute('data-edit')); if (entry) entry.applied = valueOf(el);
      post({ type: 'alvi-edit-change', key: el.getAttribute('data-edit'), value: valueOf(el) });
    }, true);
    document.addEventListener('paste', (e) => {
      const el = e.target.closest && e.target.closest('[data-edit]'); if (!el) return;
      e.preventDefault();
      document.execCommand('insertText', false, (e.clipboardData || window.clipboardData).getData('text/plain'));
    }, true);

    window.addEventListener('message', (e) => {
      if (!PARENT_ORIGINS.includes(e.origin)) return;
      parentOrigin = e.origin;
      const m = e.data || {};
      if (m.type === 'alvi-edit-doc' && m.doc) {
        editorDocReceived = true;
        const editing = current && current.getAttribute('contenteditable') === 'true' ? current.getAttribute('data-edit') : null;
        apply(m.doc, editing);
        setTimeout(() => { lastH = 0; reportHeight(); }, 100);
      }
      if (m.type === 'alvi-edit-view') {
        fullView = !!m.full;
        document.documentElement.classList.toggle('edit-full', fullView);
        window.dispatchEvent(new Event('resize'));
        setTimeout(reportHeight, 50); setTimeout(reportHeight, 600);
      }
      if (m.type === 'alvi-edit-scroll' && m.key) {
        const el = document.querySelector(`[data-edit="${CSS.escape(m.key)}"]`);
        if (el) { if (!fullView) el.scrollIntoView({ block: 'center' }); select(el, !!m.edit); }
      }
      if (m.type === 'alvi-edit-scroll-section' && m.sectionId) {
        const el = document.getElementById(m.sectionId) || document.querySelector(m.sectionId === 'header' ? 'header' : m.sectionId === 'footer' ? 'footer' : 'body');
        if (el) { if (!fullView) el.scrollIntoView({ block: 'start' }); post({ type: 'alvi-edit-rect', rect: rectOf(el) }); }
      }
    });

    let lastH = 0;
    function reportHeight() {
      const h = Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0);
      if (Math.abs(h - lastH) < 4) return;
      lastH = h; post({ type: 'alvi-edit-height', height: h });
    }
    if (window.ResizeObserver) { const ro = new ResizeObserver(reportHeight); ro.observe(document.documentElement); }
    setInterval(reportHeight, 1500);
    // Готовность и список полей — родителю (он ответит документом).
    for (const o of PARENT_ORIGINS) {
      try {
        window.parent.postMessage({ type: 'alvi-edit-ready' }, o);
        window.parent.postMessage({ type: 'site-edit-fields', sections: JSON.parse(JSON.stringify(sections)) }, o);
      } catch (e) { /* чужое окно */ }
    }
  }

  function start() {
    scan();
    if (EDIT_MODE) enableEditMode();
    load().then((doc) => { if (doc && !editorDocReceived) apply(doc); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
