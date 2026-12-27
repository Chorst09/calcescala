import type { AuditSnapshot, GeneratedScaleEntry, ScaleRecord } from './wfm';

/** "admin" é o RH. O assistente usa as mesmas telas, menos a de contas de acesso. */
export type UserRole = 'admin' | 'assistant';

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  mustChangePassword: boolean;
}

export interface UserAccount extends SessionUser {
  active: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface SessionInfo {
  user: SessionUser | null;
  needsSetup: boolean;
}

/** As preferências de cada pessoa (tema, semana e dia abertos) não vão ao servidor. */
export type SharedScale = Omit<
  ScaleRecord,
  'darkMode' | 'activeWeek' | 'chartDayIdx'
>;

export interface StoredScale {
  id: string;
  version: number;
  deleted: boolean;
  updatedBy: string;
  data: SharedScale;
}

export interface ScaleChanges {
  rev: number;
  scales: StoredScale[];
}

/** As listas vêm sem a cópia da escala, que só é buscada ao abrir o registro. */
export type GeneratedScaleSummary = Omit<GeneratedScaleEntry, 'scaleData'>;
export type AuditSnapshotSummary = Omit<AuditSnapshot, 'snapshotData'>;

export type RecordKind = 'generated' | 'snapshot';
