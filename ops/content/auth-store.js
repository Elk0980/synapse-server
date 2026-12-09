'use strict';

const { isPasswordHash, hashPassword, verifyPassword } = require('./passwords');
const crypto = require('node:crypto');

// specs/226: компании — каталог в базе content (company-catalog.js); COMPANIES — общий реестр каталога.
const { COMPANIES, CONTENT_FACTORY_GRANT, createCompanyCatalog } = require('./company-catalog');
const PERMISSIONS = Object.freeze([
  'analytics.view', 'crm.view', 'crm.edit', 'sites.view', 'sites.create', 'sites.delete',
  'site_editor.view', 'site_editor.edit', 'price.view', 'price.edit', 'chat.view', 'chat.reply',
  'settings.view', 'settings.edit', 'account.view', 'team.manage',
  'company-information.view', 'company-information.edit', 'autoposting.view', 'autoposting.edit', 'autoposting.approve',
  'actor-onboarding.self', 'actor-onboarding.manage',
  'tasks.self.view', 'tasks.self.edit',
  'content-plan.approve',
  'companies.create',
]);
const DEPENDENCIES = Object.freeze({
  'crm.edit': ['crm.view'],
  'sites.create': ['sites.view', 'site_editor.view', 'site_editor.edit'],
  'sites.delete': ['sites.view'],
  'site_editor.edit': ['site_editor.view'],
  'price.edit': ['price.view'],
  'chat.reply': ['chat.view'],
  'settings.edit': ['settings.view'],
  'company-information.edit': ['company-information.view'],
  'autoposting.view': ['company-information.view'],
  'autoposting.approve': ['autoposting.edit', 'autoposting.view', 'company-information.view'],
  'autoposting.edit': ['autoposting.view', 'company-information.view'],
  'actor-onboarding.manage': ['actor-onboarding.self'],
  'tasks.self.edit': ['tasks.self.view'],
});
const PRICE_CLIENT_PRESET = Object.freeze({ id: 'client-price', name: 'Клиент — только свой прайс',
  singleCompany: true, permissions: ['sites.view', 'price.view', 'price.edit'] });
const TATYANA_PERMISSIONS = ['sites.view', 'site_editor.view', 'site_editor.edit', 'price.view', 'price.edit'];

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

function now() {
  return new Date().toISOString();
}

function transaction(db, callback) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = callback();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function createAuthStore(db, authUsers = '') {
  require('./auth-password-migration').migratePasswordState(db);
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS auth_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      login TEXT NOT NULL COLLATE NOCASE UNIQUE,
      display_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('owner','editor')),
      password_hash TEXT NOT NULL,
      session_version INTEGER NOT NULL DEFAULT 1,
      must_change_password INTEGER NOT NULL DEFAULT 0 CHECK(must_change_password IN (0,1)),
      temp_password_expires_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS auth_user_companies (
      user_id INTEGER NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
      company_code TEXT NOT NULL,
      PRIMARY KEY (user_id, company_code)
    );
    CREATE TABLE IF NOT EXISTS auth_user_permissions (
      user_id INTEGER NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
      permission TEXT NOT NULL,
      PRIMARY KEY (user_id, permission)
    );
    CREATE TABLE IF NOT EXISTS auth_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS auth_audit (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_user_id INTEGER NOT NULL,
      target_user_id INTEGER,
      action TEXT NOT NULL,
      details_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );
  `);
  if (!db.prepare("SELECT value FROM auth_meta WHERE key = 'auth_users_imported_v1'").get()) {
    transaction(db, () => {
      const entries = String(authUsers).split(';').filter(Boolean).map((item) => {
        const [login, role, ...hashParts] = item.split(':');
        return { login, role, passwordHash: hashParts.join(':') };
      });
      if (!entries.length || !entries.some((entry) => entry.role === 'owner')) {
        fail(500, 'Первичный импорт аккаунтов требует хотя бы одного владельца');
      }
      const insert = db.prepare(`
        INSERT INTO auth_users (login, display_name, role, password_hash, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      for (const entry of entries) {
        if (!/^[a-z0-9_-]{1,64}$/.test(entry.login || '') ||
            !['owner', 'editor'].includes(entry.role) || !isPasswordHash(entry.passwordHash)) {
          fail(500, 'Первичный импорт аккаунтов содержит некорректную запись');
        }
        const stamp = now();
        const displayName = entry.login === 'tatyana' ? 'Татьяна' : entry.login;
        const result = insert.run(entry.login, displayName, entry.role, entry.passwordHash, stamp, stamp);
        const userId = Number(result.lastInsertRowid);
        if (entry.login === 'tatyana') {
          for (const code of ['alvi', 'avokado']) {
            db.prepare('INSERT INTO auth_user_companies VALUES (?, ?)').run(userId, code);
          }
          for (const permission of TATYANA_PERMISSIONS) {
            db.prepare('INSERT INTO auth_user_permissions VALUES (?, ?)').run(userId, permission);
          }
        }
      }
      db.prepare("INSERT INTO auth_meta VALUES ('auth_users_imported_v1', ?)").run(now());
    });
  }

  const catalog = createCompanyCatalog(db);
  const getUser = (id) => db.prepare('SELECT * FROM auth_users WHERE id = ?').get(id);
  const decorate = (row) => {
    if (!row) return null;
    const owner = row.role === 'owner';
    const companyCodes = owner
      ? Object.keys(COMPANIES)
      : db.prepare('SELECT company_code FROM auth_user_companies WHERE user_id = ? ORDER BY company_code')
        .all(row.id).map((item) => item.company_code);
    const permissions = owner
      ? [...PERMISSIONS]
      : db.prepare('SELECT permission FROM auth_user_permissions WHERE user_id = ? ORDER BY permission')
        .all(row.id).map((item) => item.permission);
    return {
      id: row.id,
      login: row.login,
      displayName: row.display_name,
      role: row.role,
      passwordHash: row.password_hash,
      sessionVersion: row.session_version,
      mustChangePassword: row.must_change_password === 1,
      tempPasswordExpiresAt: row.temp_password_expires_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      companyCodes,
      companies: companyCodes.map((code) => ({ id: code, ...COMPANIES[code] })),
      permissions,
    };
  };
  const audit = (actorId, targetId, action, details = {}) => {
    db.prepare(`INSERT INTO auth_audit (actor_user_id, target_user_id, action, details_json, created_at)
      VALUES (?, ?, ?, ?, ?)`).run(actorId, targetId || null, action, JSON.stringify(details), now());
  };
  const validateAccess = (companies, permissions) => {
    if (!Array.isArray(companies) || !Array.isArray(permissions) ||
        new Set(companies).size !== companies.length || new Set(permissions).size !== permissions.length) {
      fail(400, 'Компании и права должны быть списками без повторов');
    }
    if (companies.some((code) => typeof code !== 'string' || !Object.hasOwn(COMPANIES, code))) fail(400, 'Неизвестная компания');
    if (permissions.some((code) => !PERMISSIONS.includes(code))) fail(400, 'Неизвестное право');
  };
  const normalizePermissions = (permissions) => {
    if (!Array.isArray(permissions)) fail(400, 'Компании и права должны быть списками без повторов');
    const normalized = [...permissions];
    for (let index = 0; index < normalized.length; index += 1) {
      for (const dependency of DEPENDENCIES[normalized[index]] || []) {
        if (!normalized.includes(dependency)) normalized.push(dependency);
      }
    }
    return normalized;
  };
  return {
    db,
    getById(id) { return decorate(getUser(id)); },
    getByLogin(login) {
      return decorate(db.prepare('SELECT * FROM auth_users WHERE login = ? COLLATE NOCASE').get(login));
    },
    list() { return db.prepare('SELECT * FROM auth_users ORDER BY login').all().map(decorate); },
    public(user) {
      const { passwordHash, sessionVersion, companyCodes, ...safe } = user;
      return safe;
    },
    /* options.within(userId) выполняется в той же транзакции после вставки (specs/085, приглашения):
       исключение в нём откатывает создание целиком — частичной учётной записи не остаётся. */
    create(actorId, input, passwordHash, options = {}) {
      const keys = Object.keys(input).sort().join(',');
      if (!['displayName,login,password', 'companies,displayName,login,password,permissions'].includes(keys)) fail(400, 'Переданы лишние или отсутствуют обязательные поля');
      const companies = input.companies ?? [];
      const permissions = normalizePermissions(input.permissions ?? []);
      validateAccess(companies, permissions);
      if (typeof input.login === 'string' && this.getByLogin(input.login)) fail(409, 'Этот login уже занят');
      if (!/^[a-z0-9_-]{1,64}$/.test(input.login)) fail(400, 'Некорректный login');
      if (typeof input.displayName !== 'string' || !input.displayName.trim() || input.displayName.length > 120) {
        fail(400, 'Некорректное имя');
      }
      try {
        return transaction(db, () => {
          const stamp = now();
          const result = db.prepare(`INSERT INTO auth_users
            (login, display_name, role, password_hash, created_at, updated_at) VALUES (?, ?, 'editor', ?, ?, ?)`)
            .run(input.login, input.displayName.trim(), passwordHash, stamp, stamp);
          const id = Number(result.lastInsertRowid);
          for (const code of companies) db.prepare('INSERT INTO auth_user_companies VALUES (?,?)').run(id, code);
          for (const permission of permissions) db.prepare('INSERT INTO auth_user_permissions VALUES (?,?)').run(id, permission);
          audit(actorId, id, 'ACCOUNT_CREATED', { login: input.login, companies, permissions, ...(options.auditSource ? { source: options.auditSource } : {}) });
          if (typeof options.within === 'function') options.within(id);
          return decorate(getUser(id));
        });
      } catch (error) {
        if (String(error.message).includes('UNIQUE')) fail(409, 'Этот login уже занят');
        throw error;
      }
    },
    updateProfile(actorId, id, input) {
      if (Object.keys(input).sort().join(',') !== 'displayName,login') fail(400, 'Переданы лишние поля');
      const current = decorate(getUser(id));
      if (!current) fail(404, 'Пользователь не найден');
      if (current.role === 'owner') fail(400, 'Учётную запись владельца нельзя изменять здесь');
      if (!/^[a-z0-9_-]{1,64}$/.test(input.login)) fail(400, 'Некорректный login');
      if (typeof input.displayName !== 'string' || !input.displayName.trim() || input.displayName.length > 120) {
        fail(400, 'Некорректное имя');
      }
      try {
        return transaction(db, () => {
          const loginChanged = current.login !== input.login;
          db.prepare(`UPDATE auth_users SET login=?, display_name=?, updated_at=?,
            session_version=session_version + ? WHERE id=?`)
            .run(input.login, input.displayName.trim(), now(), loginChanged ? 1 : 0, id);
          if (loginChanged) audit(actorId, id, 'LOGIN_CHANGED', { login: input.login });
          if (current.displayName !== input.displayName.trim()) {
            audit(actorId, id, 'DISPLAY_NAME_CHANGED');
          }
          return decorate(getUser(id));
        });
      } catch (error) {
        if (String(error.message).includes('UNIQUE')) fail(409, 'Этот login уже занят');
        throw error;
      }
    },
    issueTemporary(actorId, id) {
      const current = decorate(getUser(id));
      if (getUser(actorId)?.role !== 'owner' || !current || current.role !== 'editor') fail(403, 'Временный пароль выдаёт владелец редактору');
      const temporaryPassword = crypto.randomBytes(18).toString('base64url');
      const expiresAt = new Date(Date.now() + 72 * 3600000).toISOString();
      return transaction(db, () => {
        db.prepare(`UPDATE auth_users SET password_hash=?,must_change_password=1,temp_password_expires_at=?,
          session_version=session_version+1,updated_at=? WHERE id=?`).run(hashPassword(temporaryPassword), expiresAt, now(), id);
        audit(actorId, id, 'TEMP_PASSWORD_ISSUED');
        return { temporaryPassword, expiresAt };
      });
    },
    setOwnPassword(id, sessionVersion, password) {
      return transaction(db, () => {
        const current = decorate(getUser(id));
        if (!current || current.sessionVersion !== sessionVersion) fail(401, 'Сессия изменилась. Войдите заново');
        if (!current.mustChangePassword) fail(409, 'Личный пароль уже установлен');
        if (!(Date.parse(current.tempPasswordExpiresAt) > Date.now())) fail(401, 'Срок временного пароля истёк');
        if (verifyPassword(password, current.passwordHash)) fail(400, 'Придумайте пароль, отличный от временного');
        db.prepare(`UPDATE auth_users SET password_hash=?,must_change_password=0,temp_password_expires_at=NULL,
          session_version=session_version+1,updated_at=? WHERE id=?`).run(hashPassword(password, 10), now(), id);
        audit(id, id, 'PASSWORD_SET_BY_USER');
        return decorate(getUser(id));
      });
    },
    updatePassword(actorId, id, passwordHash) {
      const current = decorate(getUser(id));
      if (!current) fail(404, 'Пользователь не найден');
      if (current.role === 'owner' && actorId !== id) fail(400, 'Пароль другого владельца нельзя менять');
      db.prepare(`UPDATE auth_users SET password_hash=?, session_version=session_version+1, updated_at=? WHERE id=?`)
        .run(passwordHash, now(), id);
      audit(actorId, id, 'PASSWORD_CHANGED');
      return decorate(getUser(id));
    },
    updateAccess(actorId, id, companies, permissions) {
      permissions = normalizePermissions(permissions);
      validateAccess(companies, permissions);
      const current = decorate(getUser(id));
      if (!current) fail(404, 'Пользователь не найден');
      if (current.role === 'owner') fail(400, 'Доступ владельца нельзя уменьшить');
      return transaction(db, () => {
        db.prepare('DELETE FROM auth_user_companies WHERE user_id=?').run(id);
        db.prepare('DELETE FROM auth_user_permissions WHERE user_id=?').run(id);
        for (const code of companies) db.prepare('INSERT INTO auth_user_companies VALUES (?,?)').run(id, code);
        for (const permission of permissions) {
          db.prepare('INSERT INTO auth_user_permissions VALUES (?,?)').run(id, permission);
        }
        db.prepare('UPDATE auth_users SET updated_at=? WHERE id=?').run(now(), id);
        audit(actorId, id, 'ACCESS_CHANGED', { companies, permissions });
        return decorate(getUser(id));
      });
    },
    updateAccount(actorId, id, input) {
      if (Object.keys(input).sort().join(',') !== 'companies,displayName,permissions,role') {
        fail(400, 'Переданы лишние или отсутствуют обязательные поля');
      }
      if (typeof input.displayName !== 'string' || !input.displayName.trim() || input.displayName.length > 120) {
        fail(400, 'Некорректное имя');
      }
      if (!['owner', 'editor'].includes(input.role)) fail(400, 'Некорректная роль');
      const permissions = normalizePermissions(input.permissions);
      validateAccess(input.companies, permissions);
      const current = decorate(getUser(id));
      if (!current) fail(404, 'Пользователь не найден');
      if (current.role === 'owner' && input.role !== 'owner' &&
          db.prepare("SELECT count(*) AS count FROM auth_users WHERE role='owner'").get().count === 1) {
        fail(409, 'Нельзя снять роль owner с последней учётной записи владельца');
      }
      return transaction(db, () => {
        db.prepare('UPDATE auth_users SET display_name=?, role=?, updated_at=? WHERE id=?')
          .run(input.displayName.trim(), input.role, now(), id);
        db.prepare('DELETE FROM auth_user_companies WHERE user_id=?').run(id);
        db.prepare('DELETE FROM auth_user_permissions WHERE user_id=?').run(id);
        for (const code of input.companies) db.prepare('INSERT INTO auth_user_companies VALUES (?,?)').run(id, code);
        for (const permission of permissions) db.prepare('INSERT INTO auth_user_permissions VALUES (?,?)').run(id, permission);
        const updated = decorate(getUser(id));
        audit(actorId, id, 'ACCOUNT_CHANGED', {
          old: { displayName: current.displayName, role: current.role,
            companies: current.companyCodes, permissions: current.permissions },
          new: { displayName: updated.displayName, role: updated.role,
            companies: updated.companyCodes, permissions: updated.permissions },
        });
        return updated;
      });
    },
    remove(actorId, id) {
      const current = decorate(getUser(id));
      if (!current) fail(404, 'Пользователь не найден');
      if (actorId === id) fail(409, 'Нельзя удалить собственную учётную запись');
      if (current.role === 'owner' &&
          db.prepare("SELECT count(*) AS count FROM auth_users WHERE role='owner'").get().count === 1) {
        fail(409, 'Нельзя удалить последнюю учётную запись с ролью owner');
      }
      return transaction(db, () => {
        audit(actorId, id, 'ACCOUNT_DELETED', {
          login: current.login,
          old: { role: current.role, companies: current.companyCodes, permissions: current.permissions },
          new: { companies: [], permissions: [] },
        });
        db.prepare('DELETE FROM auth_users WHERE id=?').run(id);
        return current;
      });
    },
    catalog,
    /* specs/226: новая рабочая компания. Право companies.create (у владельца — всегда).
       Создатель-редактор получает компанию и только права ведения Контент-завода
       (CONTENT_FACTORY_GRANT и их обязательные зависимости). Каталог, доступ и журнал — одна транзакция. */
    createCompany(actorId, input) {
      const actor = decorate(getUser(actorId));
      if (!actor) fail(401, 'Требуется вход');
      if (actor.role !== 'owner' && !actor.permissions.includes('companies.create')) fail(403, 'Нет права создавать компании');
      const company = catalog.normalizeInput(input);
      const result = transaction(db, () => {
        catalog.insert(actorId, company);
        let addedPermissions = [];
        if (actor.role !== 'owner') {
          db.prepare('INSERT OR IGNORE INTO auth_user_companies VALUES (?, ?)').run(actorId, company.code);
          addedPermissions = normalizePermissions([...CONTENT_FACTORY_GRANT]).filter((permission) => !actor.permissions.includes(permission));
          for (const permission of addedPermissions) db.prepare('INSERT OR IGNORE INTO auth_user_permissions VALUES (?, ?)').run(actorId, permission);
          db.prepare('UPDATE auth_users SET updated_at=? WHERE id=?').run(now(), actorId);
        }
        audit(actorId, actorId, 'COMPANY_CREATED', { company: company.code, name: company.name, city: company.city,
          timezone: company.timezone, modules: company.modules, addedCompany: actor.role !== 'owner', addedPermissions });
        return { addedPermissions };
      });
      catalog.sync();
      return { company: catalog.get(company.code), addedPermissions: result.addedPermissions };
    },
    audit,
  };
}

module.exports = { COMPANIES, CONTENT_FACTORY_GRANT, DEPENDENCIES, PERMISSIONS, PRICE_CLIENT_PRESET, TATYANA_PERMISSIONS, createAuthStore, transaction };
