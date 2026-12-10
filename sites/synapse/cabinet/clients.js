(() => {
"use strict";

const SbCabinet = window.SbCabinet = window.SbCabinet || {};
let ctx, identity, byId, escapeHTML, crmQuery, csrfOptions, scopeParams, hasPermission, navigate;
let initialized = false;
let renderVersion = 0;
const api = {};
const companyLinkFields = Object.freeze([
  ['two_gis', '2ГИС'], ['yandex_maps', 'Яндекс Карты'], ['max', 'MAX'],
  ['telegram', 'Telegram для записи'], ['telegram_channel', 'Telegram-канал'],
  ['whatsapp', 'WhatsApp'], ['vk', 'VK'], ['booking', 'Онлайн-запись']
]);
const companyLinkUrl = value => {
  try {
    const url = new URL(String(value || '').trim());
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch (_) { return ''; }
};
const companyLinkSplit = (rows = []) => {
  const selected = new Map(), additional = [];
  const known = new Set(companyLinkFields.map(([type]) => type));
  rows.forEach((row, index) => {
    if (known.has(row.type) && companyLinkUrl(row.url) && !selected.has(row.type)) selected.set(row.type, {row, index});
    else additional.push({row, index});
  });
  return {selected, additional};
};
const companyLinkMerge = (named, additional, original = []) => {
  const entries = additional.slice();
  for (const input of named) {
    const value = String(input.value || '').trim();
    if (!value) continue;
    const definition = companyLinkFields.find(([type]) => type === input.type);
    if (!definition) continue;
    if (!companyLinkUrl(value)) throw Error(`${definition[1]}: укажите полную ссылку https://…`);
    const existing = Number.isInteger(input.index) && input.index >= 0 ? original[input.index] : null;
    const row = {...existing, type: input.type, url: value};
    entries.push({row, index: existing ? input.index : null});
  }
  return entries.map((entry, order) => ({...entry, order})).sort((a, b) =>
    (a.index ?? Infinity) - (b.index ?? Infinity) || a.order - b.order).map(entry => entry.row);
};
const companyLinkAnchor = (value, escape) => {
  const href = companyLinkUrl(value);
  return href ? `<a href="${escape(href)}" target="_blank" rel="noopener noreferrer">${escape(value)}</a>` : escape(value);
};
const companyLinkSummary = (company, escape) => {
  const rows = Array.isArray(company.socials) ? company.socials : [];
  if (!rows.length) return '';
  const labels = new Map(companyLinkFields);
  return `<dl class="crm-details company-links-summary">${rows.map(row => {
    const label = [labels.get(row.type) || row.type, row.label].filter(Boolean).join(' · ') || 'Ссылка';
    return `<div><dt>${escape(label)}</dt><dd>${companyLinkAnchor(row.url || row.handle || '', escape)}</dd></div>`;
  }).join('')}</dl>`;
};
SbCabinet.companyLinksUI = {fields: companyLinkFields, url: companyLinkUrl, split: companyLinkSplit,
  merge: companyLinkMerge, anchor: companyLinkAnchor, summary: companyLinkSummary};
const scoped = (params = {}) => ({ ...params, ...scopeParams() });
const init = (context) => {
ctx = context;
({ identity, byId, escapeHTML, crmQuery, csrfOptions, scopeParams, hasPermission, navigate } = context);
if (initialized) return;
initialized = true;

const entityStages = () => SbCabinet.pipelineStages.stages || [];
const entityStageOptions = (value = "") => {
  const stages = entityStages();
  const options = stages.map(({ code, label }) => {
    const selected = value === code ? " selected" : "";
    return `<option value="${escapeHTML(code)}"${selected}>${escapeHTML(label)}</option>`;
  });
  if (value && !stages.some((stage) => stage.code === value)) {
    options.push(`<option value="${escapeHTML(value)}" selected>${escapeHTML(value)} (неизвестный этап)</option>`);
  }
  return options.join("");
};
const CRM_ENTITIES = Object.freeze({
  "crm-contacts": {
    path: "contacts",
    key: "contacts",
    title: "Контакты",
    required: ["name"],
    columns: ["name", "position", "phone", "email", "city", "preferredChannel"],
    labels: {
      name: "Имя",
      position: "Должность",
      phone: "Телефон",
      email: "Email",
      city: "Город",
      timezone: "Часовой пояс",
      preferredChannel: "Предпочтительный канал",
      notes: "Заметки",
      birthDate: "Дата рождения"
    },
    arrays: { messengers: "Мессенджеры", links: "Ссылки" },
    relations: [
      { key: "companies", countLabel: "Компаний", view: "crm-companies", path: "companies", flag: "isResponsible",
        flagLabel: "Ответственный" },
      { key: "legalEntities", countLabel: "Юрлиц", view: "crm-legal", path: "legal-entities", flag: "isSignatory",
        flagLabel: "Подписант", signing: true }
    ],
    companyFilter: true
  },
  "crm-companies": {
    path: "companies",
    key: "companies",
    title: "Компании",
    required: ["code", "name"],
    columns: ["code", "name", "industry", "city", "pipelineStage"],
    labels: {
      code: "Код",
      name: "Название",
      industry: "Отрасль",
      city: "Город",
      timezone: "Часовой пояс",
      phone: "Телефон",
      email: "Email",
      websiteUrl: "Сайт",
      pipelineStage: "Этап",
      startDate: "Дата начала",
      endDate: "Дата окончания",
      preferredChannel: "Предпочтительный канал",
      notes: "Заметки"
    },
    arrays: { socials: "Соцсети" },
    relations: [
      { key: "contacts", countLabel: "Контактов", view: "crm-contacts", path: "contacts", flag: "isResponsible",
        flagLabel: "Ответственный", reverse: true },
      { key: "legalEntities", countLabel: "Юрлиц", view: "crm-legal", path: "legal-entities", flag: "isPrimary",
        flagLabel: "Основное" }
    ],
    stageFilter: true
  },
  "crm-legal": {
    path: "legal-entities",
    key: "legalEntities",
    title: "Юрлица",
    required: ["legalForm", "name"],
    columns: ["legalForm", "name", "inn", "registration"],
    labels: {
      legalForm: "Форма",
      name: "Название",
      shortName: "Краткое название",
      inn: "ИНН",
      kpp: "КПП",
      ogrn: "ОГРН",
      ogrnip: "ОГРНИП",
      phone: "Телефон",
      email: "Email",
      legalAddress: "Юридический адрес",
      postalAddress: "Почтовый адрес",
      taxSystem: "Система налогообложения",
      bankName: "Банк",
      bik: "БИК",
      checkingAccount: "Расчётный счёт",
      correspondentAccount: "Корреспондентский счёт",
      recipientName: "Получатель",
      notes: "Заметки"
    },
    private: ["legalAddress", "postalAddress", "taxSystem", "bankName", "bik", "checkingAccount",
      "correspondentAccount", "recipientName"],
    relations: [
      { key: "contacts", countLabel: "Контактов", view: "crm-contacts", path: "contacts", flag: "isSignatory",
        flagLabel: "Подписант", signing: true, reverse: true },
      { key: "companies", countLabel: "Компаний", view: "crm-companies", path: "companies", flag: "isPrimary",
        flagLabel: "Основное", reverse: true }
    ],
    companyFilter: true
  }
});
const entityStates = {};
const canEditCRM = () => hasPermission("crm.edit");
const formFields = (config) => Object.keys(config.labels).filter((field) =>
  field !== "pipelineStage" || identity.role === "owner");
const entityValue = (field, value) => {
  if (field === "legalForm") return value === "ip" ? "ИП" : value === "ooo" ? "ООО" : value;
  if (field === "pipelineStage") return entityStages().find((stage) => stage.code === value)?.label || value;
  return value;
};
const entityName = (record) => record.name || record.shortName || record.code || `#${record.id}`;
const entityState = (view) => entityStates[view] ||= {
  q: "", companyId: "", pipelineStage: "", deleted: "exclude", offset: 0, records: [], companies: [],
  projectId: null
};
const fieldStorageKey = (view) => {
  return `synapse_cabinet_client_fields:${ctx.identity.userId}:${view}`;
};
const availableFields = (config) => {
  const labelFields = Object.keys(config.labels);
  const registrationIndex = labelFields.indexOf("ogrn");
  const fields = registrationIndex < 0 ? labelFields : labelFields.flatMap((field) => {
    if (field === "ogrn") return ["registration"];
    return field === "ogrnip" ? [] : [field];
  });
  const arrays = Object.keys(config.arrays || {});
  const relations = config.relations.map((relation) => relation.key);
  return [...fields, ...arrays, ...relations].filter((field) => {
    return !config.private?.includes(field) || canEditCRM();
  });
};
const selectedFields = (view) => {
  const config = CRM_ENTITIES[view];
  const available = availableFields(config);
  const defaults = config.columns;
  let stored;
  try {
    stored = JSON.parse(localStorage.getItem(fieldStorageKey(view)));
  } catch (error) {
    stored = null;
  }
  const selected = Array.isArray(stored) ? stored : defaults;
  return selected.filter((field) => available.includes(field));
};
const fieldLabel = (config, field) => {
  const relation = config.relations.find((item) => item.key === field);
  return config.labels[field] || config.arrays?.[field] || relation?.countLabel || "ОГРН / ОГРНИП";
};
const listFieldValue = (config, record, field) => {
  if (field === "registration") return record.ogrn || record.ogrnip;
  if (config.arrays?.[field]) {
    return (record[field] || []).map((item) => item.label || item.url || item.handle).filter(Boolean).join(", ");
  }
  const relation = config.relations.find((item) => item.key === field);
  if (relation) return String((record[field] || []).length);
  return entityValue(field, record[field]);
};
const entityHashParts = () => {
  const hash = decodeURIComponent(location.hash.slice(1));
  const [path, query = ""] = hash.split("?");
  return { parts: path.split("/"), params: new URLSearchParams(query) };
};
const loadEntityCompanies = async (state) => {
  if (state.companies.length) return;
  const data = await crmQuery("/companies", scoped({ limit: 200, deleted: "exclude" }));
  state.companies = data.companies || [];
};
const setContactProjectFilter = (state) => {
  if (state.projectId === ctx.selectedProjectId) return;
  const company = state.companies.find((item) => item.code?.toLowerCase() === ctx.selectedProjectId);
  state.companyId = String(company?.id || "");
  state.projectId = ctx.selectedProjectId;
};
const applyContactProjectFilter = async () => {
  const state = entityState("crm-contacts");
  await loadEntityCompanies(state);
  setContactProjectFilter(state);
  const query = state.companyId ? `?companyId=${encodeURIComponent(state.companyId)}` : "";
  history.replaceState(null, "", `#crm-contacts${query}`);
  await renderEntityList("crm-contacts", true);
};
const renderCrmEntityRoute = async () => {
  ++renderVersion;
  const routeHash = location.hash;
  const { parts: [view, route], params } = entityHashParts();
  const config = CRM_ENTITIES[view];
  if (!route && config.companyFilter) {
    const state = entityState(view);
    state.companyId = params.get("companyId") || "";
    if (view === "crm-contacts") {
      state.projectId = params.has("companyId") ? ctx.selectedProjectId : null;
    }
  }
  const content = byId(`${view}-content`);
  content.textContent = "Загрузка…";
  try {
    if (route === "new") await renderEntityForm(view, null);
    else if (route) await renderEntityCard(view, route);
    else await renderEntityList(view, true);
  } catch (error) {
    if (location.hash === routeHash) content.innerHTML = `<p class="crm-error" role="alert">Не удалось загрузить: ${escapeHTML(error.message)}</p>`;
  }
};
const renderEntityList = async (view, reset = false) => {
  const version = ++renderVersion;
  const config = CRM_ENTITIES[view];
  if (config.stageFilter && identity.role === "owner") await SbCabinet.pipelineStages.load(crmQuery);
  const state = entityState(view);
  const content = byId(`${view}-content`);
  if (reset) {
    state.offset = 0;
    state.records = [];
  }
  if (config.companyFilter) await loadEntityCompanies(state);
  if (view === "crm-contacts") setContactProjectFilter(state);
  const params = {
    q: state.q,
    companyId: state.companyId,
    pipelineStage: state.pipelineStage,
    deleted: state.deleted,
    limit: 50,
    offset: state.offset
  };
  const data = await crmQuery(`/${config.path}`, scoped(params));
  if (version !== renderVersion) return;
  state.records.push(...(data[config.key] || []));
  const pageRecords = data[config.key] || [];
  const companyOptions = state.companies.map((company) => {
    const selected = String(company.id) === state.companyId ? " selected" : "";
    return `<option value="${escapeHTML(company.id)}"${selected}>${escapeHTML(entityName(company))}</option>`;
  }).join("");
  const stageOptions = entityStages().map(({ code: id, label }) => {
    const selected = id === state.pipelineStage ? " selected" : "";
    return `<option value="${escapeHTML(id)}"${selected}>${escapeHTML(label)}</option>`;
  }).join("");
  const visibleFields = selectedFields(view);
  const detailFields = visibleFields.filter((field) => field !== "name");
  const fieldOptions = availableFields(config).map((field) => {
    const checked = visibleFields.includes(field) ? " checked" : "";
    return `<label><input type="checkbox" value="${escapeHTML(field)}" data-card-field${checked}>
      <span>${escapeHTML(fieldLabel(config, field))}</span></label>`;
  }).join("");
  const cards = state.records.map((record) => {
    const details = detailFields.map((field) => {
      const shown = listFieldValue(config, record, field);
      return `<div class="client-card-field"><dt>${escapeHTML(fieldLabel(config, field))}</dt>
        <dd class="${shown ? "" : "crm-muted"}">${escapeHTML(shown || "—")}</dd></div>`;
    }).join("");
    const deleted = Boolean(record.deletedAt || record.isDeleted || record.deleted);
    return `<article class="client-card${deleted ? " is-deleted" : ""}" tabindex="0"
      data-entity-id="${escapeHTML(record.id)}"><header><h2>${escapeHTML(entityName(record))}
      ${deleted ? '<span class="crm-deleted-mark">удалено</span>' : ""}</h2>
      <div class="client-card-actions"><button class="plain-button" type="button" data-open>Открыть</button>
      ${listCardAction(view, record)}</div></header><dl>${details}</dl></article>`;
  }).join("");
  const projectCompany = identity.companies?.find((company) => company.id === ctx.selectedProjectId);
  const crmCompany = state.companies.find((company) =>
    company.code?.toLowerCase() === ctx.selectedProjectId?.toLowerCase());
  const companyLabel = `Компания: ${projectCompany?.name || crmCompany?.name || ctx.selectedProjectId}`;
  const toolsOpen = "";
  content.innerHTML = `<div class="client-list-heading"><input type="search" data-entity-search value="${escapeHTML(state.q)}" placeholder="Поиск по имени, телефону или почте" aria-label="Поиск">
    ${canEditCRM() ? `<button class="primary-action" type="button" data-entity-add>${view === "crm-contacts" ? "Добавить клиента" : view === "crm-companies" ? "Добавить компанию" : "Добавить юрлицо"}</button>` : ""}</div>
    <div class="client-list-layout"><details class="client-tools"${toolsOpen}>
    <summary>Поля карточки и фильтры</summary><div class="client-tools-body">
    <fieldset class="client-field-picker"><legend>Поля карточки</legend>${fieldOptions}</fieldset>
    <button class="plain-button" type="button" data-fields-reset>Сбросить</button>
    <div class="crm-entity-toolbar">
    ${config.companyFilter ? `<select data-company-filter aria-label="Фильтр по компании">
      <option value="">Все компании</option>${companyOptions}</select>` : ""}
    ${config.stageFilter && identity.role === "owner" ? `<select data-stage-filter aria-label="Фильтр по этапу">
      <option value="">Все этапы</option>${stageOptions}</select>` : ""}
    <label class="crm-filter-check"><input type="checkbox" data-deleted-filter
      ${state.deleted === "include" ? "checked" : ""}>Показывать удалённые</label>
    </div></div></details><div class="client-list"><p class="crm-list-count">Показано ${state.records.length} из
    ${data.pagination?.total ?? pageRecords.length}</p>${cards}
    <p class="crm-error client-list-error" data-list-status role="alert" hidden></p>
    ${state.records.length ? "" : '<p class="crm-empty">пока пусто</p>'}
    ${state.records.length < (data.pagination?.total || 0)
      ? '<button class="plain-button" type="button" data-entity-more>Показать ещё</button>' : ""}
    </div></div>`;
  bindEntityList(view);
};
const bindEntityList = (view) => {
  const content = byId(`${view}-content`);
  const state = entityState(view);
  let timer;
  content.querySelectorAll("[data-card-field]").forEach((checkbox) => {
    checkbox.addEventListener("change", () => {
      const fields = [...content.querySelectorAll("[data-card-field]:checked")].map((item) => item.value);
      localStorage.setItem(fieldStorageKey(view), JSON.stringify(fields));
      renderEntityList(view, true);
    });
  });
  content.querySelector("[data-fields-reset]").addEventListener("click", () => {
    localStorage.removeItem(fieldStorageKey(view));
    renderEntityList(view, true);
  });
  content.querySelector("[data-entity-search]").addEventListener("input", (event) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      state.q = event.target.value.trim();
      renderEntityList(view, true);
    }, 300);
  });
  content.querySelector("[data-company-filter]")?.addEventListener("change", (event) => {
    state.companyId = event.target.value;
    state.projectId = ctx.selectedProjectId;
    const query = state.companyId ? `?companyId=${encodeURIComponent(state.companyId)}` : "";
    history.replaceState(null, "", `#${view}${query}`);
    renderEntityList(view, true);
  });
  content.querySelector("[data-stage-filter]")?.addEventListener("change", (event) => {
    state.pipelineStage = event.target.value;
    renderEntityList(view, true);
  });
  content.querySelector("[data-deleted-filter]").addEventListener("change", (event) => {
    state.deleted = event.target.checked ? "include" : "exclude";
    renderEntityList(view, true);
  });
  content.querySelector("[data-entity-add]")?.addEventListener("click", () => navigateEntity(view, "new"));
  content.querySelector("[data-entity-more]")?.addEventListener("click", () => {
    state.offset += 50;
    renderEntityList(view);
  });
  content.querySelectorAll("[data-entity-id]").forEach((card) => {
    card.addEventListener("click", () => navigateEntity(view, card.dataset.entityId));
    card.addEventListener("keydown", (event) => {
      if (event.target === card && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); navigateEntity(view, card.dataset.entityId); }
    });
  });
  bindListActions(view);
};
const companyOwnedByProject = (view, record) => {
  return view !== "crm-companies" || identity.role === "owner" ||
    record.ownerScope?.toLowerCase() === ctx.selectedProjectId?.toLowerCase();
};
const listCardAction = (view, record) => {
  if (!canEditCRM() || !companyOwnedByProject(view, record)) return "";
  const deleted = Boolean(record.deletedAt || record.isDeleted || record.deleted);
  return deleted ? '<button class="plain-button" type="button" data-list-restore>Восстановить</button>' :
    '<button class="plain-button" type="button" data-list-edit>Редактировать</button>';
};
const bindListActions = (view) => {
  const config = CRM_ENTITIES[view];
  const content = byId(`${view}-content`);
  content.querySelectorAll("[data-open]").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      navigateEntity(view, button.closest("[data-entity-id]").dataset.entityId);
    });
  });
  content.querySelectorAll("[data-list-edit]").forEach(button => button.addEventListener("click", async event => {
    event.stopPropagation();
    const id = button.closest("[data-entity-id]").dataset.entityId;
    const version = ++renderVersion;
    button.disabled = true;
    try {
      const record = await crmQuery(`/${config.path}/${encodeURIComponent(id)}`, scopeParams());
      if (version !== renderVersion) return;
      renderEntityForm(view, record);
    } catch (error) {
      if (version !== renderVersion) return;
      const status = content.querySelector("[data-list-status]"); status.textContent = error.message; status.hidden = false;
      button.disabled = false;
    }
  }));
  content.querySelectorAll("[data-list-delete], [data-list-restore]").forEach((button) => {
    button.addEventListener("click", async (event) => {
      event.stopPropagation();
      const card = button.closest("[data-entity-id]");
      const record = entityState(view).records.find((item) => String(item.id) === card.dataset.entityId);
      if (button.matches("[data-list-delete]") &&
        prompt(`Введите название «${entityName(record)}» для удаления`) !== entityName(record)) return;
      const suffix = button.matches("[data-list-restore]") ? "/restore" : "";
      const method = suffix ? "POST" : "DELETE";
      try {
        await crmQuery(`/${config.path}/${record.id}${suffix}`, ctx.scopeParams(), csrfOptions(method));
        renderEntityList(view, true);
      } catch (error) {
        const status = content.querySelector("[data-list-status]");
        status.textContent = error.message;
        status.hidden = false;
      }
    });
  });
};
const navigateEntity = (view, route = "") => {
  location.hash = `${view}${route ? `/${encodeURIComponent(route)}` : ""}`;
};
const detailsMarkup = (config, record, fields) => fields.filter((field) => {
  return record[field] !== null && record[field] !== undefined && record[field] !== "";
}).map((field) => `<div><dt>${escapeHTML(config.labels[field])}</dt>
  <dd>${field === "websiteUrl" ? companyLinkAnchor(record[field], escapeHTML) : escapeHTML(entityValue(field, record[field]))}</dd></div>`).join("");
const entitySubtitle = (view, record) => {
  if (view === "crm-contacts") return record.phone || "";
  if (view === "crm-companies") return record.code || "";
  return [entityValue("legalForm", record.legalForm), record.inn].filter(Boolean).join(" · ");
};
const companySummaryList = (items, renderItem) => items.length
  ? `<ul class="client-summary-list">${items.slice(0, 5).map(renderItem).join("")}</ul>`
  : '<p class="crm-empty">Нет данных</p>';
const companySummaryMarkup = (overview) => {
  const company = overview.company || {};
  const contacts = overview.contacts || [];
  const tasks = overview.tasks || [];
  const leads = overview.leads?.last || [];
  const pipelines = Object.entries(company.pipelines || {});
  const stageLabel = (code) => entityStages().find((stage) => stage.code === code)?.label || code;
  return `<div class="client-summary-grid">
    <section class="client-summary-section"><h3>Контакты · ${contacts.length}</h3>${companySummaryList(contacts, (contact) =>
      `<li><strong>${escapeHTML(entityName(contact))}</strong><span>${escapeHTML(
        [contact.phone, contact.email, contact.relation?.role].filter(Boolean).join(" · ") || "Нет данных")}</span><a href="#crm-contacts/${encodeURIComponent(contact.id)}">Открыть карточку</a></li>`)}<a href="#crm-contacts?companyId=${encodeURIComponent(company.id)}">Все контакты компании →</a></section>
    <section class="client-summary-section"><h3>Стадия воронки</h3>${pipelines.length
      ? companySummaryList(pipelines, ([pipeline, state]) => `<li><strong>${escapeHTML(pipeline)}</strong>
        <span>${escapeHTML(stageLabel(state.stage) || "Нет данных")}</span></li>`)
      : '<p class="crm-empty">Нет данных</p>'}</section>
    <section class="client-summary-section"><h3>Заявки</h3>${companySummaryList(leads, (lead) =>
      `<li><strong>${escapeHTML(lead.name || `Заявка #${lead.id}`)}</strong>
      <span>${escapeHTML([lead.stage, lead.source].filter(Boolean).join(" · ") || "Нет данных")}</span></li>`)}</section>
    <section class="client-summary-section"><h3>Задачи</h3>${companySummaryList(tasks, (task) =>
      `<li><strong>${escapeHTML(task.title)}</strong><span>${escapeHTML(
        [task.status, task.dueDate].filter(Boolean).join(" · ") || "Нет данных")}</span></li>`)}</section>
  </div>`;
};
const renderEntityCard = async (view, id) => {
  const version = ++renderVersion;
  const config = CRM_ENTITIES[view];
  if (config.stageFilter && identity.role === "owner") await SbCabinet.pipelineStages.load(crmQuery);
  const record = await crmQuery(`/${config.path}/${encodeURIComponent(id)}`, scoped({ includeDeleted: true }));
  if (version !== renderVersion) return;
  const content = byId(`${view}-content`);
  const publicFields = Object.keys(config.labels).filter((field) => !config.private?.includes(field));
  const privateFields = config.private || [];
  const arrayDetails = Object.entries(config.arrays || {}).map(([field, label]) => {
    if (view === "crm-companies" && field === "socials") return '';
    if (!record[field]?.length) return "";
    const values = record[field].map((item) => [item.type, item.label, item.url || item.handle]
      .filter(Boolean).join(" · ")).filter(Boolean).join(", ");
    return `<div><dt>${label}</dt><dd>${escapeHTML(values)}</dd></div>`;
  }).join("");
  content.innerHTML = `<a class="crm-card-back" href="#${view}" data-entity-back>← К списку</a>
    <header class="crm-card-header"><div><h2>${escapeHTML(entityName(record))}</h2>
    <p class="crm-card-subtitle">${escapeHTML(entitySubtitle(view, record))}</p></div>
    <div class="crm-actions">${cardActions(view, record)}</div></header>
    <p class="crm-card-status" data-card-status role="status"></p><dl class="crm-details">
    ${detailsMarkup(config, record, publicFields)}${arrayDetails}</dl>
    ${view === "crm-companies" ? companyLinkSummary(record, escapeHTML) : ''}
    ${view === "crm-legal" && canEditCRM() && privateFields.some((field) => record[field])
      ? `<section class="card"><h3>Реквизиты</h3><dl class="crm-details">
        ${detailsMarkup(config, record, privateFields)}</dl></section>` : ""}
    ${view === "crm-companies" ? `<nav class="company-card-tabs" aria-label="Разделы карточки">
      <button type="button" class="plain-button" aria-pressed="true" data-company-tab="summary">Обзор</button>
      <button type="button" class="plain-button" aria-pressed="false" data-company-tab="documents">Документы</button>
    </nav><div data-company-summary><p>Карточка клиента: загрузка…</p></div>
    <div data-company-documents hidden><p>Документы: загрузка…</p></div>` : ""}
    <section class="crm-relations"><h3>Связи</h3><div data-relations></div></section>`;
  content.querySelector("[data-entity-back]").addEventListener("click", (event) => {
    event.preventDefault();
    navigateEntity(view);
  });
  bindCardActions(view, record);
  renderRelations(view, record);
  if (view === "crm-companies") bindCompanyTabs(record);
};

const documentLabels = { analytics_questionnaire: "Анкета аналитики", brief: "Бриф" };
const documentStatuses = { not_provided: "Не предоставлен", in_review: "На проверке",
  accepted: "Принят", needs_changes: "Требует исправлений" };
const bindCompanyTabs = (company) => {
  const content = byId("crm-companies-content");
  const summary = content.querySelector("[data-company-summary]");
  const documents = content.querySelector("[data-company-documents]");
  content.querySelectorAll("[data-company-tab]").forEach((button) => button.addEventListener("click", () => {
    const showDocuments = button.dataset.companyTab === "documents";
    summary.hidden = showDocuments;
    documents.hidden = !showDocuments;
    content.querySelectorAll("[data-company-tab]").forEach((item) =>
      item.setAttribute("aria-pressed", String(item === button)));
    if (showDocuments && !documents.dataset.loaded) loadCompanyDocuments(company);
  }));
  loadCompanySummary(company);
};
const documentCard = (company, document) => {
  const canEdit = canEditCRM() && companyOwnedByProject("crm-companies", company);
  const status = document.status === "not_provided" && (document.linkUrl || document.fileName)
    ? "Предоставлен, не отправлен на проверку" : documentStatuses[document.status];
  const source = document.linkUrl
    ? `<a href="${escapeHTML(document.linkUrl)}" target="_blank" rel="noopener">Открыть ссылку</a>`
    : document.fileName ? `<a href="/content/crm/companies/${company.id}/documents/${document.documentType}/file?${
      new URLSearchParams(scopeParams())}">${escapeHTML(document.fileName)}</a>` : "Не указан";
  const review = document.reviewedBy
    ? `${escapeHTML(document.reviewedByName || `#${document.reviewedBy}`)} · ${escapeHTML(
      new Date(document.reviewedAt).toLocaleString("ru-RU"))}` : "Не проверен";
  return `<article class="company-document" data-document="${document.documentType}">
    <header><div><h3>${documentLabels[document.documentType]}</h3>
      <p><strong>${status}</strong> · версия ${document.version || "—"}</p></div></header>
    <dl class="crm-details"><div><dt>Материал</dt><dd>${source}</dd></div>
      <div><dt>Проверил и когда</dt><dd>${review}</dd></div>
      ${document.returnComment ? `<div><dt>Причина возврата</dt><dd>${escapeHTML(document.returnComment)}</dd></div>` : ""}</dl>
    ${canEdit ? `<form class="document-source-form crm-form">
      <label>Сайт (необязательно)<input type="url" name="websiteUrl" value="${escapeHTML(document.websiteUrl || "")}"></label>
      <label>Ссылка<input type="url" name="linkUrl" value="${escapeHTML(document.linkUrl || "")}"></label>
      <label>Или файл<input type="file" name="file"></label>
      <button class="plain-button" type="submit">Сохранить новую версию</button></form>
      <div class="crm-actions document-actions">
        <button type="button" data-document-action="submit">Отправить на проверку</button>
        <button type="button" data-document-action="accept">Принять</button>
        <button type="button" data-document-action="return">Вернуть с причиной</button></div>` : ""}
    <p class="crm-error" role="alert" hidden></p></article>`;
};
const loadCompanyDocuments = async (company) => {
  const target = byId("crm-companies-content").querySelector("[data-company-documents]");
  try {
    const data = await crmQuery(`/companies/${company.id}/documents`, scopeParams());
    target.dataset.loaded = "true";
    target.innerHTML = `<div class="company-documents">${data.documents.map((item) =>
      documentCard(company, item)).join("")}</div>`;
    target.querySelectorAll("[data-document]").forEach((card) => bindDocumentCard(company, card));
  } catch (error) { target.innerHTML = `<p class="crm-error" role="alert">${escapeHTML(error.message)}</p>`; }
};
const bindDocumentCard = (company, card) => {
  const type = card.dataset.document;
  const error = card.querySelector("[role=alert]");
  card.querySelector("form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const form = event.currentTarget;
      const file = form.elements.file.files[0];
      if (file && form.elements.linkUrl.value.trim()) throw new Error("Укажите либо ссылку, либо файл");
      const fileData = file ? await new Promise((resolve, reject) => {
        const reader = new FileReader(); reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error("Не удалось прочитать файл")); reader.readAsDataURL(file);
      }) : null;
      await crmQuery(`/companies/${company.id}/documents/${type}`, scopeParams(), csrfOptions("PUT", {
        websiteUrl: form.elements.websiteUrl.value.trim() || null,
        linkUrl: form.elements.linkUrl.value.trim() || null, fileName: file?.name || null, fileData
      }));
      await loadCompanyDocuments(company);
    } catch (failure) { error.textContent = failure.message; error.hidden = false; }
  });
  card.querySelectorAll("[data-document-action]").forEach((button) => button.addEventListener("click", async () => {
    try {
      const action = button.dataset.documentAction;
      const reason = action === "return" ? prompt("Укажите причину возврата") : null;
      if (action === "return" && !reason?.trim()) throw new Error("Причина возврата обязательна");
      await crmQuery(`/companies/${company.id}/documents/${type}/${action}`, scopeParams(),
        csrfOptions("POST", action === "return" ? { returnComment: reason.trim() } : {}));
      await loadCompanyDocuments(company);
    } catch (failure) { error.textContent = failure.message; error.hidden = false; }
  }));
};
const cardActions = (view, record) => {
  if (!canEditCRM() || !companyOwnedByProject(view, record)) return "";
  const deleted = Boolean(record.deletedAt || record.isDeleted || record.deleted);
  return deleted ? '<button class="plain-button" type="button" data-restore>Восстановить</button>' :
    '<button class="plain-button" type="button" data-edit>Редактировать</button>' +
    '<button class="danger" type="button" data-delete>Удалить</button>';
};
const bindCardActions = (view, record) => {
  const config = CRM_ENTITIES[view];
  const content = byId(`${view}-content`);
  content.querySelector("[data-edit]")?.addEventListener("click", () => renderEntityForm(view, record));
  content.querySelector("[data-delete]")?.addEventListener("click", async () => {
    if (prompt(`Введите название «${entityName(record)}» для удаления`) !== entityName(record)) return;
    try {
      await crmQuery(`/${config.path}/${record.id}`, scopeParams(), csrfOptions("DELETE"));
      renderEntityCard(view, record.id);
    } catch (error) {
      content.querySelector("[data-card-status]").textContent = error.message;
    }
  });
  content.querySelector("[data-restore]")?.addEventListener("click", async () => {
    try {
      await crmQuery(`/${config.path}/${record.id}/restore`, scopeParams(), csrfOptions("POST"));
      renderEntityCard(view, record.id);
    } catch (error) {
      content.querySelector("[data-card-status]").textContent = error.message;
    }
  });
};
const loadCompanySummary = async (company) => {
  const target = byId("crm-companies-content").querySelector("[data-company-summary]");
  try {
    const overview = await crmQuery(`/companies/${encodeURIComponent(company.id)}/overview`, scopeParams());
    target.innerHTML = companySummaryMarkup(overview);
  } catch (error) {
    target.innerHTML = `<p class="crm-error" role="alert">${escapeHTML(error.message)}</p>`;
  }
};
const fieldInput = (config, field, value = "") => {
  const required = config.required.includes(field) ? " required" : "";
  const hint = field === "code" ? '<small>Как поддомен: alvi, palitra-love</small>' : "";
  if (field === "timezone" || field === "preferredChannel") {
    const zones = [
      ["Europe/Kaliningrad", "Калининград"], ["Europe/Moscow", "Москва, Санкт-Петербург"],
      ["Europe/Samara", "Самара"], ["Asia/Yekaterinburg", "Екатеринбург"],
      ["Asia/Omsk", "Омск"], ["Asia/Krasnoyarsk", "Красноярск"], ["Asia/Novosibirsk", "Новосибирск"],
      ["Asia/Irkutsk", "Иркутск, Улан-Удэ"], ["Asia/Yakutsk", "Якутск"], ["Asia/Chita", "Чита"],
      ["Asia/Vladivostok", "Владивосток, Хабаровск"], ["Asia/Magadan", "Магадан"], ["Asia/Sakhalin", "Южно-Сахалинск"],
      ["Asia/Kamchatka", "Петропавловск-Камчатский"], ["Asia/Anadyr", "Анадырь"], ["Asia/Bangkok", "Бангкок"],
      ["UTC", "Всемирное время"]
    ];
    const choices = field === "timezone" ? zones : [
      ["Telegram", "Телеграм"], ["MAX", "Макс"], ["WhatsApp", "Ватсап"],
      ["ВКонтакте", "VK"], ["Телефон", "Звонок"], ["Email", "Электронная почта"], ["SMS", "СМС"]
    ];
    const listId = `crm-${config.path}-${field}-options`;
    const placeholder = field === "timezone" ? "Начните вводить город или часовой пояс" : "Найдите или выберите канал";
    return `<label>${config.labels[field]}<input type="text" name="${field}" list="${listId}"
      value="${escapeHTML(value)}" placeholder="${placeholder}" autocomplete="off"${required}>
      <datalist id="${listId}">${choices.map(([key, label]) => `<option value="${escapeHTML(key)}" label="${escapeHTML(label)}"></option>`).join("")}</datalist>
      <small>${field === "timezone" ? "Поиск по городу: например, Иркутск → Asia/Irkutsk. Можно указать другой пояс." : "Выберите из подсказок или укажите свой вариант."}</small></label>`;
  }
  if (field === "notes") {
    return `<label class="wide">${config.labels[field]}<textarea name="${field}"${required}>${
      escapeHTML(value)}</textarea></label>`;
  }
  if (field === "legalForm") {
    return `<label>${config.labels[field]} *<select name="${field}" required>
      <option value="">Выберите</option><option value="ip"${value === "ip" ? " selected" : ""}>ИП</option>
      <option value="ooo"${value === "ooo" ? " selected" : ""}>ООО</option></select></label>`;
  }
  if (field === "pipelineStage") {
    return `<label>${config.labels[field]}<select name="${field}"><option value=""></option>
      ${entityStageOptions(value)}</select></label>`;
  }
  const type = field.toLowerCase().includes("date") ? "date" : field === "email" ? "email" :
    field.toLowerCase().includes("url") ? "url" : "text";
  const pattern = field === "code" ? ' pattern="[A-Za-z0-9-]+"' : "";
  return `<label>${config.labels[field]}${required ? " *" : ""}<input type="${type}" name="${field}"
    value="${escapeHTML(value)}"${required}${pattern}>${hint}</label>`;
};
const repeatMarkup = (field, label, rows = [], indexes = []) => `<fieldset class="wide" data-repeat="${field}">
  <legend>${label}</legend><div data-repeat-rows>${rows.map((row, index) => repeatRow(row, field, indexes[index] ?? index)).join("")}</div>
  <button type="button" data-repeat-add>Добавить строку</button></fieldset>`;
const repeatTypes = Object.entries({ telegram: "Telegram", max: "MAX", whatsapp: "WhatsApp", vk: "VK",
  phone: "Телефон", email: "Email", other: "Другое" });
const repeatRow = (row = {}, field = "", index = null) => {
  const choices = field === "socials" ? [...new Map([...repeatTypes, ...companyLinkFields])] : repeatTypes;
  const types = row.type && !choices.some(([type]) => type === row.type) ? [...choices, [row.type, row.type]] : choices;
  return `<div class="crm-repeat-row"${index !== null ? ` data-original-index="${index}"` : ''}>${field === "links"
  ? '<input data-part="type" type="hidden" value="">'
  : `<select data-part="type" aria-label="Тип">
  <option value="">Тип</option>${types.map(([value, label]) => `<option value="${escapeHTML(value)}"
    ${row.type === value ? "selected" : ""}>${escapeHTML(label)}</option>`).join("")}</select>`}
  <input data-part="label" placeholder="Подпись"
  value="${escapeHTML(row.label || "")}"><input data-part="value" placeholder="Handle или URL"
  value="${escapeHTML(row.url || row.handle || "")}"><button type="button" data-repeat-remove>Удалить</button></div>`;
};
const companyPrepositional = (count) =>
  count % 10 === 1 && count % 100 !== 11 ? "компании" : "компаниях";
const contactCompanyMarkup = () => `<fieldset class="wide contact-company"><legend>Компания</legend>
  <label>Связь с компанией<select name="companyMode"><option value="none">Без компании — частное лицо</option><option value="existing">Выбрать существующую</option><option value="new" selected>Создать новую компанию</option></select></label>
  <div class="crm-form" data-company-existing hidden>
    <label class="wide">Поиск компании<input type="search" name="companySearch" placeholder="Название или город" autocomplete="off"></label>
    <label class="wide">Компания *<select name="companyChoice" disabled><option value="">Выберите компанию</option></select></label>
    <p class="wide" data-company-search-status role="status"></p><button type="button" data-company-retry hidden>Повторить поиск</button>
  </div>
  <div class="crm-form" data-company-new hidden><label>Название компании *<input name="newCompanyName" disabled></label><label>Город компании<input name="newCompanyCity" disabled></label></div>
  <label data-company-role hidden>Роль человека в компании *<input name="companyRole" list="contact-company-roles" value="Сотрудник" disabled><datalist id="contact-company-roles"><option value="Собственник"></option><option value="Директор"></option><option value="Сотрудник"></option><option value="Контактное лицо"></option></datalist></label>
  <label class="wide"><input type="checkbox" name="continueToDeal" checked>После сохранения открыть новую сделку</label><p class="wide muted">1. Контакт → 2. Компания → 3. Сделка. Компания и контакт будут подставлены автоматически.</p>
  <small>Человек и его связь с компанией сохранятся вместе. Остальные сведения о компании можно заполнить позже.</small>
</fieldset>`;
const bindContactCompany = form => {
  const mode = form.elements.companyMode;
  if(!mode) return;
  let searchVersion=0, timer;
  const search = async () => {
    const version=++searchVersion;
    const select=form.elements.companyChoice, status=form.querySelector('[data-company-search-status]');
    const selected=select.value;
    select.disabled=true; status.textContent='Поиск компаний…'; form.querySelector('[data-company-retry]').hidden=true;
    try {
      const data=await crmQuery('/companies',scoped({q:form.elements.companySearch.value.trim(),limit:50,deleted:'exclude'}));
      if(version!==searchVersion || !form.isConnected || mode.value!=='existing')return;
      const companies=data.companies || [];
      select.innerHTML='<option value="">Выберите компанию</option>'+companies.map(company=>`<option value="${escapeHTML(company.id)}">${escapeHTML(company.name)}${company.city?' — '+escapeHTML(company.city):''}</option>`).join('');
      if(companies.some(company=>String(company.id)===selected)) select.value=selected;
      select.disabled=false;
      status.textContent=companies.length ? (data.pagination?.total>50?'Показаны первые 50. Уточните название в поиске.':'') : 'Компания не найдена. Уточните поиск или выберите «Создать новую компанию».';
    } catch(error) {
      if(version!==searchVersion || !form.isConnected || mode.value!=='existing')return;
      status.textContent=error.message;form.querySelector('[data-company-retry]').hidden=false;
    }
  };
  mode.addEventListener('change',()=>{
    ++searchVersion; clearTimeout(timer);
    for(const [kind,selector] of [['existing','[data-company-existing]'],['new','[data-company-new]']]) {
      const panel=form.querySelector(selector);panel.hidden=mode.value!==kind;
      panel.querySelectorAll('input,select').forEach(input=>input.disabled=panel.hidden);
    }
    form.elements.companyChoice.required=mode.value==='existing';
    form.elements.newCompanyName.required=mode.value==='new';
    const role=form.querySelector('[data-company-role]');role.hidden=mode.value==='none';
    form.elements.companyRole.disabled=role.hidden;form.elements.companyRole.required=!role.hidden;
    if(mode.value==='existing') search();
  });
  form.elements.companySearch.addEventListener('input',()=>{++searchVersion;clearTimeout(timer);form.elements.companyChoice.disabled=true;timer=setTimeout(search,250);});
  form.querySelector('[data-company-retry]').addEventListener('click',search);
  mode.dispatchEvent(new Event('change'));
};
const renderEntityForm = async (view, record) => {
  const version = ++renderVersion;
  const config = CRM_ENTITIES[view];
  if (config.stageFilter && identity.role === "owner") await SbCabinet.pipelineStages.load(crmQuery);
  const content = byId(`${view}-content`);
  if (version !== renderVersion) return;
  const fields = formFields(config);
  const isCompany = view === 'crm-companies';
  const isContact = view === 'crm-contacts';
  const basicContactFields = ['name', 'phone', 'email', 'notes'];
  const controls = fields.filter(field => (!isCompany || field !== 'websiteUrl') && (!isContact || basicContactFields.includes(field))).map((field) => fieldInput(config, field, record?.[field] ?? "")).join("");
  const additionalContactFields = isContact ? fields.filter(field => !basicContactFields.includes(field)).map(field => fieldInput(config, field, record?.[field] ?? '')).join('') : '';
  const socialRows = companyLinkSplit(record?.socials || []);
  const fixedLink = ([type, label]) => {
    const selected = socialRows.selected.get(type);
    return `<label>${label}<input type="url" data-company-social="${type}" data-original-index="${selected?.index ?? ''}"
      placeholder="https://…" value="${escapeHTML(selected?.row.url || '')}"></label>`;
  };
  const companyLinks = isCompany ? `<fieldset class="wide crm-company-links"><legend>Публичные ссылки компании</legend>
    <p class="muted">Все поля необязательны. Сначала проверьте организацию в 2ГИС по названию и адресу, затем добавьте подтверждённые ссылки.</p>
    <div class="crm-company-link-fields">${fixedLink(companyLinkFields[0])}${fieldInput(config, 'websiteUrl', record?.websiteUrl || '')}
      ${companyLinkFields.slice(1).map(fixedLink).join('')}</div></fieldset>` : '';
  const repeats = Object.entries(config.arrays || {}).map(([field, label]) => isCompany && field === 'socials'
    ? repeatMarkup(field, 'Дополнительные ссылки и контакты', socialRows.additional.map(item => item.row), socialRows.additional.map(item => item.index))
    : repeatMarkup(field, label, record?.[field] || [])).join("");
  const sharedWarning = record && ["crm-contacts", "crm-legal"].includes(view) &&
    record.sharedCompanyCount > 1
    ? `<p class="crm-shared-warning wide" role="note">Эта карточка используется ещё в ${
      escapeHTML(record.sharedCompanyCount - 1)} ${
      companyPrepositional(record.sharedCompanyCount - 1)}. Изменения увидят все</p>`
    : "";
  content.innerHTML = `<button class="plain-button" type="button" data-form-cancel>← Отмена</button>
    <h2>${record ? "Редактировать карточку" : view === "crm-contacts" ? "Новый клиент" : "Новая карточка"}</h2><p class="muted">Заполните обязательные поля со звёздочкой. Остальные сведения можно добавить позже.</p><form class="crm-form">${sharedWarning}${controls}${companyLinks}${isContact && !record ? contactCompanyMarkup() : ''}${isContact ? `<details class="wide client-extra"><summary>Дополнительные сведения и мессенджеры</summary><div class="crm-form">${additionalContactFields}${repeats}</div></details>` : repeats}
    <div class="crm-actions wide"><button class="plain-button" type="submit">Сохранить</button></div>
    <p class="crm-error wide" role="alert" hidden></p></form>`;
  const form = content.querySelector("form");
  if(isContact && !record) bindContactCompany(form);
  content.querySelector("[data-form-cancel]").addEventListener("click", () => {
    if (record) renderEntityCard(view, record.id);
    else navigateEntity(view);
  });
  content.querySelectorAll("[data-repeat]").forEach((fieldset) => {
    fieldset.addEventListener("click", (event) => {
      if (event.target.matches("[data-repeat-add]")) {
        const field = fieldset.dataset.repeat;
        fieldset.querySelector("[data-repeat-rows]").insertAdjacentHTML("beforeend", repeatRow({}, field));
      }
      if (event.target.matches("[data-repeat-remove]")) event.target.closest(".crm-repeat-row").remove();
    });
  });
  form.addEventListener("submit", (event) => saveEntityForm(event, view, record));
};
const formPayload = (form, config, record) => {
  const payload = {};
  formFields(config).forEach((field) => {
    payload[field] = form.elements[field].value.trim() || null;
  });
  form.querySelectorAll("[data-repeat]").forEach((fieldset) => {
    const field = fieldset.dataset.repeat;
    const rows = [...fieldset.querySelectorAll(".crm-repeat-row")].map((row) => {
      const type = row.querySelector('[data-part="type"]').value.trim();
      const label = row.querySelector('[data-part="label"]').value.trim();
      const value = row.querySelector('[data-part="value"]').value.trim();
      const key = field === "links" || /^https?:/.test(value) ? "url" : "handle";
      const index = /^\d+$/.test(row.dataset.originalIndex || '') ? Number(row.dataset.originalIndex) : null;
      const original = field === 'socials' && config.key === 'companies' && index !== null ? record?.socials?.[index] : null;
      const next = field === "links" ? {label, url: value} : {...original, type, label, [key]: value};
      if (key === 'url') delete next.handle; else delete next.url;
      return {row: next, index};
    }).filter(({row}) => row.url || row.handle);
    payload[field] = field === 'socials' && config.key === 'companies' ? companyLinkMerge(
      [...form.querySelectorAll('[data-company-social]')].map(input => ({type: input.dataset.companySocial,
        value: input.value, index: /^\d+$/.test(input.dataset.originalIndex) ? Number(input.dataset.originalIndex) : null})),
      rows, record?.socials || []) : rows.map(({row}) => row);
  });
  return payload;
};
const normalizeRepeat = (rows) => (Array.isArray(rows) ? rows : []).map((row) => {
  const value = row.url || row.handle || "";
  const normalized = { ...(row.type ? { type: row.type } : {}), ...(row.label ? { label: row.label } : {}) };
  return { ...normalized, [row.url !== undefined || /^https?:/.test(value) ? "url" : "handle"]: value };
}).filter((row) => row.url || row.handle);
const saveEntityForm = async (event, view, record) => {
  event.preventDefault();
  const form = event.currentTarget;
  const config = CRM_ENTITIES[view];
  const error = form.querySelector("[role=alert]");
  const submit = form.querySelector("[type=submit]");
  if (submit.disabled) return;
  submit.disabled = true;
  error.hidden = true;
  try {
    const payload = formPayload(form, config, record);
    if (!record && view==='crm-contacts' && form.elements.companyMode?.value!=='none') {
      const mode=form.elements.companyMode?.value;
      if(mode==='existing') {
        if(form.elements.companyChoice.disabled || !form.elements.companyChoice.value) throw new Error('Выберите компанию из результатов поиска.');
        payload.companyLink={companyId:Number(form.elements.companyChoice.value),role:form.elements.companyRole.value.trim()};
      } else if(mode==='new') {
        if(!form.elements.newCompanyName.value.trim())throw new Error('Укажите название компании или выберите существующую.');
        payload.companyLink={newCompany:{name:form.elements.newCompanyName.value.trim(),city:form.elements.newCompanyCity.value.trim() || null},role:form.elements.companyRole.value.trim()};
      }
    }
    const body = record ? Object.fromEntries(Object.entries(payload).filter(([key, value]) => {
      const current = config.arrays?.[key] ? normalizeRepeat(record[key]) : record[key] ?? null;
      const next = config.arrays?.[key] ? normalizeRepeat(value) : value;
      return JSON.stringify(next) !== JSON.stringify(current);
    })) : payload;
    const path = record ? `/${config.path}/${record.id}` : `/${config.path}`;
    if (record && !Object.keys(body).length) {
      renderEntityCard(view, record.id);
      return;
    }
    const saved = await crmQuery(path, scopeParams(), csrfOptions(record ? "PATCH" : "POST", body));
    const id = saved?.id || record?.id;
    if (record) {
      await renderEntityCard(view, id);
      byId(`${view}-content`).querySelector("[data-card-status]").textContent = "Сохранено";
    } else {
      const companyId=saved.linkedCompanyId||payload.companyLink?.companyId;
      if(view==='crm-contacts'&&companyId&&form.elements.continueToDeal?.checked)location.hash=`deals/new?companyId=${companyId}&contactId=${id}`;
      else if(view==='crm-companies')location.hash=`deals/new?companyId=${id}`;
      else navigateEntity(view, id);
    }
  } catch (failure) {
    error.textContent = failure.message;
    error.hidden = false;
  } finally { submit.disabled = false; }
};
const relationEndpoint = (view, record, relation, targetId) => {
  const config = CRM_ENTITIES[view];
  if (relation.reverse) {
    return `/${relation.path}/${targetId}/${config.path}/${record.id}`;
  }
  return `/${config.path}/${record.id}/${relation.path}/${targetId}`;
};
// One contact → many deals: requests of a client or what we asked a partner agent.
const contactDealsSection = (record) => {
  const deals = Array.isArray(record.deals) ? record.deals : [];
  let base;
  try { base = (record.companies || []).find((item) => String(item.code || "").toLowerCase() === String(scopeParams().companyCode).toLowerCase()); } catch (_) { base = null; }
  const create = canEditCRM() && base
    ? `<a class="plain-button" href="#deals/new?companyId=${encodeURIComponent(base.id)}&contactId=${encodeURIComponent(record.id)}">Новая сделка</a>` : "";
  const rows = deals.map((deal) => {
    const next = [deal.nextDate, deal.nextAction].filter(Boolean).join(" · ");
    return `<tr><td class="crm-grow"><a href="#deals/${encodeURIComponent(deal.id)}">${escapeHTML(deal.title)}</a></td>
      <td class="crm-compact">${escapeHTML(deal.stageLabel || deal.stage || "—")}</td>
      <td class="crm-compact${deal.relation?.role ? "" : " crm-muted"}">${escapeHTML(deal.relation?.role || "—")}</td>
      <td class="crm-grow${next ? "" : " crm-muted"}" title="${escapeHTML(next)}">${escapeHTML(next || "—")}</td></tr>`;
  }).join("");
  return `<section class="crm-relation-group" data-contact-deals><div class="crm-relation-head">
    <h4>Сделки: ${deals.length}</h4>${create}</div>
    ${rows ? `<div class="crm-table-wrap"><table class="crm-table crm-entity-table"><thead><tr>
      <th class="crm-grow">Сделка</th><th class="crm-compact">Этап</th><th class="crm-compact">Роль</th>
      <th class="crm-grow">Следующий шаг</th></tr></thead><tbody>${rows}</tbody></table></div>`
      : '<p class="crm-muted">Сделок нет</p>'}</section>`;
};
const renderRelations = (view, record) => {
  const config = CRM_ENTITIES[view];
  const content = byId(`${view}-content`);
  const target = content.querySelector("[data-relations]");
  target.innerHTML = config.relations.map((relation, index) => {
    const linkedRecords = record[relation.key] || [];
    const rows = linkedRecords.slice(0, 20).map((linked) => {
      const details = linked.relation || {};
      const note = details.notes || "";
      const shownNote = note.length > 60 ? `${note.slice(0, 60)}…` : note;
      return `<tr><td class="crm-grow"><a href="#${relation.view}/${encodeURIComponent(linked.id)}"
        title="${escapeHTML(entityName(linked))}">${escapeHTML(entityName(linked))}</a></td>
        <td class="crm-compact${details.role ? "" : " crm-muted"}">${escapeHTML(details.role || "—")}</td>
        <td class="crm-compact">${details[relation.flag] ? escapeHTML(relation.flagLabel) : ""}</td>
        <td class="crm-grow${note ? "" : " crm-muted"}" title="${escapeHTML(note)}">
        ${escapeHTML(shownNote || "—")}</td>${canEditCRM() ? `<td class="crm-action-cell">
        <button class="danger" type="button" data-unlink="${index}"
        data-target-id="${escapeHTML(linked.id)}">Отвязать</button></td>` : ""}</tr>`;
    }).join("");
    const more = view === "crm-companies" && CRM_ENTITIES[relation.view].companyFilter;
    const moreLink = more && linkedRecords.length > 20
      ? `<a class="crm-relation-more" href="#${relation.view}?companyId=${encodeURIComponent(record.id)}">
        Показать все ${CRM_ENTITIES[relation.view].title.toLowerCase()} компании →</a>` : "";
    return `<section class="crm-relation-group"><div class="crm-relation-head">
      <h4>${relation.countLabel}: ${linkedRecords.length}</h4>${canEditCRM()
        ? `<button class="plain-button" type="button" data-link="${index}">Связать</button>` : ""}</div>
      ${rows ? `<div class="crm-table-wrap"><table class="crm-table crm-entity-table"><thead><tr>
        <th class="crm-grow">Имя</th>
        <th class="crm-compact">Роль</th><th class="crm-compact">Отметка</th>
        <th class="crm-grow">Заметка</th>${canEditCRM() ? '<th class="crm-action-cell"></th>' : ""}
        </tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="crm-muted">Связей нет</p>'}${moreLink}
      </section>`;
  }).join("") + (view === "crm-contacts" ? contactDealsSection(record) : "");
  target.querySelectorAll("[data-link]").forEach((button) => button.addEventListener("click", () => {
    renderRelationForm(view, record, config.relations[Number(button.dataset.link)]);
  }));
  target.querySelectorAll("[data-unlink]").forEach((button) => button.addEventListener("click", async () => {
    const relation = config.relations[Number(button.dataset.unlink)];
    if (!confirm("Отвязать запись?")) return;
    try {
      const endpoint = relationEndpoint(view, record, relation, button.dataset.targetId);
      await crmQuery(endpoint, scopeParams(), csrfOptions("DELETE"));
      renderEntityCard(view, record.id);
    } catch (error) {
      content.querySelector("[data-card-status]").textContent = error.message;
    }
  }));
};
const renderRelationForm = async (view, record, relation) => {
  const initialTarget = byId(`${view}-content`).querySelector('[data-relations]');
  if (!initialTarget || initialTarget.dataset.loadingRelation==='true') return;
  initialTarget.dataset.loadingRelation='true';
  let data;
  try {
    data = await crmQuery(`/${relation.path}`, scoped({ limit: 200, deleted: "exclude" }));
  } catch(error) {
    if(initialTarget.isConnected) byId(`${view}-content`).querySelector('[data-card-status]').textContent=error.message;
    return;
  } finally { delete initialTarget.dataset.loadingRelation; }
  if(!initialTarget.isConnected) return;
  const relatedConfig = CRM_ENTITIES[relation.view];
  const options = (data[relatedConfig.key] || []).map((item) =>
    `<option value="${escapeHTML(item.id)}">${escapeHTML(entityName(item))}</option>`).join("");
  const target = byId(`${view}-content`).querySelector("[data-relations]");
  target.querySelectorAll('[data-relation-form]').forEach(form=>form.remove());
  byId(`${view}-content`).querySelector('[data-card-status]').textContent='';
  target.insertAdjacentHTML("afterbegin", `<form class="crm-form" data-relation-form>
    <label>${relation.key==='companies'?'Компания':'Запись'} *<select name="targetId" required><option value="">Выберите</option>${options}</select></label>
    <label>Роль *<input name="role" required></label>
    <label><span>${relation.flagLabel}</span><input name="flag" type="checkbox"></label>
    ${relation.signing ? '<label>Основание подписи<input name="signingBasis"></label>' : ""}
    <label>Действует с<input name="validFrom" type="date"></label>
    <label>Действует до<input name="validTo" type="date"></label>
    <label class="wide">Заметка<textarea name="notes"></textarea></label>
    <div class="crm-actions wide"><button type="submit">Сохранить связь</button></div>
    <p class="crm-error wide" role="alert" hidden></p></form>`);
  const form = target.querySelector("[data-relation-form]");
  const relationScope = scopeParams();
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = form.querySelector('[type=submit]');
    if(submit.disabled) return;
    submit.disabled=true;
    form.querySelector('[role=alert]').hidden=true;
    const values = new FormData(form);
    const payload = {
      role: values.get("role").trim(),
      [relation.flag]: form.elements.flag.checked,
      validFrom: values.get("validFrom") || null,
      validTo: values.get("validTo") || null,
      notes: values.get("notes").trim() || null
    };
    if (relation.signing) payload.signingBasis = values.get("signingBasis").trim() || null;
    try {
      const endpoint = relationEndpoint(view, record, relation, values.get("targetId"));
      await crmQuery(endpoint, relationScope, csrfOptions("PUT", payload));
      if(form.isConnected) await renderEntityCard(view, record.id);
    } catch (failure) {
      const error = form.querySelector("[role=alert]");
      error.textContent = failure.message;
      error.hidden = false;
    } finally { submit.disabled=false; }
  });
};
const reloadCompanyScope = () => {
  Object.values(entityStates).forEach((state) => {
    state.companies = [];
    state.companyId = "";
    state.projectId = null;
  });
  const { parts: [view, route] } = entityHashParts();
  if (!route) history.replaceState(null, "", `#${view}`);
  api.renderCrmEntityRoute();
};
Object.assign(api, { renderCrmEntityRoute, applyContactProjectFilter, reloadCompanyScope });
};

SbCabinet.registerView("clients", {
title: "База клиентов",
render(container, context) {
  init(context);
  navigate("crm-contacts");
},
});
SbCabinet.registerView("crm-contacts", {
title: "Клиенты и контакты",
render(container, context) {
  init(context);
  api.renderCrmEntityRoute();
},
onProjectChange(context) {
  init(context);
  api.reloadCompanyScope();
},
});
SbCabinet.registerView("crm-companies", {
title: "Компании",
render(container, context) {
  init(context);
  api.renderCrmEntityRoute();
},
onProjectChange(context) {
  init(context);
  api.reloadCompanyScope();
},
});
SbCabinet.registerView("crm-legal", {
title: "Юрлица",
render(container, context) {
  init(context);
  api.renderCrmEntityRoute();
},
onProjectChange(context) {
  init(context);
  api.reloadCompanyScope();
},
});
})();
