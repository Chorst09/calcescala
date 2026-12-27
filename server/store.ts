import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type {
  RecordKind,
  SharedScale,
  StoredScale,
  UserAccount,
  UserRole,
} from '../src/types/api';
import { createToken, hashToken } from './passwords';

const SESSION_DAYS = 7;

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    role TEXT NOT NULL CHECK (role IN ('admin', 'assistant')),
    password_hash TEXT NOT NULL,
    must_change_password INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    last_login_at TEXT
  ) STRICT;

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL
  ) STRICT;

  -- rev cresce a cada gravação no banco; version, a cada gravação da escala.
  CREATE TABLE IF NOT EXISTS scales (
    id TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    version INTEGER NOT NULL,
    rev INTEGER NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    updated_by TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS scales_rev ON scales(rev);

  CREATE TABLE IF NOT EXISTS records (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('generated', 'snapshot')),
    scale_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    summary TEXT NOT NULL,
    scale TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS records_kind ON records(kind, created_at);
`;

interface UserRow {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  password_hash: string;
  must_change_password: number;
  active: number;
  created_at: string;
  last_login_at: string | null;
}

interface ScaleRow {
  id: string;
  data: string;
  version: number;
  rev: number;
  deleted: number;
  updated_by: string;
}

export interface UserWithHash extends UserAccount {
  passwordHash: string;
}

function toUser(row: UserRow): UserWithHash {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    mustChangePassword: row.must_change_password === 1,
    active: row.active === 1,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at,
    passwordHash: row.password_hash,
  };
}

function toScale(row: ScaleRow): StoredScale {
  return {
    id: row.id,
    version: row.version,
    deleted: row.deleted === 1,
    updatedBy: row.updated_by,
    data: JSON.parse(row.data) as SharedScale,
  };
}

export type PutResult =
  | { ok: true; stored: StoredScale }
  | { ok: false; current: StoredScale | null };

export class Store {
  private db: DatabaseSync;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(
      'PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;'
    );
    this.db.exec(SCHEMA);
  }

  close(): void {
    this.db.close();
  }

  private get<T>(sql: string, ...params: (string | number)[]): T | undefined {
    return this.db.prepare(sql).get(...params) as T | undefined;
  }

  private all<T>(sql: string, ...params: (string | number)[]): T[] {
    return this.db.prepare(sql).all(...params) as T[];
  }

  private run(sql: string, ...params: (string | number)[]): number {
    return Number(this.db.prepare(sql).run(...params).changes);
  }

  // ---- Contas ----

  countUsers(): number {
    return this.get<{ n: number }>('SELECT COUNT(*) AS n FROM users')!.n;
  }

  listUsers(): UserWithHash[] {
    return this.all<UserRow>(
      'SELECT * FROM users ORDER BY active DESC, name COLLATE NOCASE'
    ).map(toUser);
  }

  findUser(id: string): UserWithHash | undefined {
    const row = this.get<UserRow>('SELECT * FROM users WHERE id = ?', id);
    return row && toUser(row);
  }

  findUserByEmail(email: string): UserWithHash | undefined {
    const row = this.get<UserRow>('SELECT * FROM users WHERE email = ?', email);
    return row && toUser(row);
  }

  createUser(fields: {
    name: string;
    email: string;
    role: UserRole;
    passwordHash: string;
    mustChangePassword: boolean;
  }): UserWithHash {
    const id = randomUUID();
    this.run(
      `INSERT INTO users (id, name, email, role, password_hash, must_change_password, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      id,
      fields.name,
      fields.email,
      fields.role,
      fields.passwordHash,
      fields.mustChangePassword ? 1 : 0,
      new Date().toISOString()
    );
    return this.findUser(id)!;
  }

  updateUser(
    id: string,
    fields: { name: string; role: UserRole; active: boolean }
  ): void {
    this.run(
      'UPDATE users SET name = ?, role = ?, active = ? WHERE id = ?',
      fields.name,
      fields.role,
      fields.active ? 1 : 0,
      id
    );
    if (!fields.active) this.deleteSessions(id);
  }

  /** Trocar a senha encerra todas as sessões abertas da pessoa. */
  setPassword(id: string, passwordHash: string, mustChange: boolean): void {
    this.run(
      'UPDATE users SET password_hash = ?, must_change_password = ? WHERE id = ?',
      passwordHash,
      mustChange ? 1 : 0,
      id
    );
    this.deleteSessions(id);
  }

  // ---- Sessões ----

  createSession(userId: string): { token: string; expiresAt: Date } {
    const now = new Date();
    const token = createToken();
    const expiresAt = new Date(now.getTime() + SESSION_DAYS * 86_400_000);
    this.run('DELETE FROM sessions WHERE expires_at <= ?', now.toISOString());
    this.run(
      'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)',
      hashToken(token),
      userId,
      expiresAt.toISOString()
    );
    this.run(
      'UPDATE users SET last_login_at = ? WHERE id = ?',
      now.toISOString(),
      userId
    );
    return { token, expiresAt };
  }

  findSessionUser(token: string): UserWithHash | undefined {
    const row = this.get<UserRow>(
      `SELECT users.* FROM sessions JOIN users ON users.id = sessions.user_id
       WHERE sessions.token_hash = ? AND sessions.expires_at > ? AND users.active = 1`,
      hashToken(token),
      new Date().toISOString()
    );
    return row && toUser(row);
  }

  deleteSession(token: string): void {
    this.run('DELETE FROM sessions WHERE token_hash = ?', hashToken(token));
  }

  private deleteSessions(userId: string): void {
    this.run('DELETE FROM sessions WHERE user_id = ?', userId);
  }

  // ---- Escalas ----

  getRev(): number {
    return this.get<{ rev: number }>(
      'SELECT COALESCE(MAX(rev), 0) AS rev FROM scales'
    )!.rev;
  }

  /** A primeira carga (rev 0) não precisa das escalas excluídas. */
  listScalesSince(rev: number): StoredScale[] {
    return this.all<ScaleRow>(
      'SELECT * FROM scales WHERE rev > ? AND (deleted = 0 OR ? > 0) ORDER BY rev',
      rev,
      rev
    ).map(toScale);
  }

  findScale(id: string): StoredScale | undefined {
    const row = this.get<ScaleRow>('SELECT * FROM scales WHERE id = ?', id);
    return row && toScale(row);
  }

  /**
   * Grava só se ninguém gravou depois da versão em que a pessoa se baseou.
   * `baseVersion` nulo cria a escala, ou traz de volta uma que foi excluída.
   */
  putScale(
    scale: SharedScale,
    baseVersion: number | null,
    userName: string
  ): PutResult {
    const current = this.findScale(scale.id);
    const expected = current && !current.deleted ? current.version : null;
    if (baseVersion !== expected) {
      return { ok: false, current: current ?? null };
    }
    return { ok: true, stored: this.writeScale(scale, userName) };
  }

  /** Grava por cima do que houver. Usado só para restaurar backup. */
  writeScale(scale: SharedScale, userName: string): StoredScale {
    const now = new Date().toISOString();
    this.run(
      `INSERT INTO scales (id, data, version, rev, updated_at, updated_by)
       VALUES (?, ?, 1, (SELECT COALESCE(MAX(rev), 0) + 1 FROM scales), ?, ?)
       ON CONFLICT (id) DO UPDATE SET
         data = excluded.data,
         version = scales.version + 1,
         rev = excluded.rev,
         deleted = 0,
         updated_at = excluded.updated_at,
         updated_by = excluded.updated_by`,
      scale.id,
      JSON.stringify({ ...scale, updatedAt: now }),
      now,
      userName
    );
    return this.findScale(scale.id)!;
  }

  /** Mantém o conteúdo no banco, marcado como excluído. */
  deleteScale(id: string, userName: string): void {
    this.run(
      `UPDATE scales SET deleted = 1, version = version + 1,
         rev = (SELECT MAX(rev) + 1 FROM scales), updated_at = ?, updated_by = ?
       WHERE id = ? AND deleted = 0`,
      new Date().toISOString(),
      userName,
      id
    );
  }

  // ---- Escalas geradas e snapshots ----

  addRecord(
    kind: RecordKind,
    record: { id: string; scaleId: string; createdAt: string },
    summary: object,
    scale: SharedScale
  ): boolean {
    return (
      this.run(
        `INSERT INTO records (id, kind, scale_id, created_at, summary, scale)
         VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
        record.id,
        kind,
        record.scaleId,
        record.createdAt,
        JSON.stringify(summary),
        JSON.stringify(scale)
      ) > 0
    );
  }

  listRecords(kind: RecordKind): unknown[] {
    return this.all<{ summary: string }>(
      'SELECT summary FROM records WHERE kind = ? ORDER BY created_at DESC',
      kind
    ).map((row) => JSON.parse(row.summary));
  }

  findRecord(
    kind: RecordKind,
    id: string
  ): { summary: object; scale: unknown } | undefined {
    const row = this.get<{ summary: string; scale: string }>(
      'SELECT summary, scale FROM records WHERE kind = ? AND id = ?',
      kind,
      id
    );
    return (
      row && { summary: JSON.parse(row.summary), scale: JSON.parse(row.scale) }
    );
  }

  deleteRecord(kind: RecordKind, id: string): void {
    this.run('DELETE FROM records WHERE kind = ? AND id = ?', kind, id);
  }

  /** Cópia íntegra do banco, mesmo com o sistema em uso. */
  backupTo(path: string): void {
    this.run('VACUUM INTO ?', path);
  }
}
