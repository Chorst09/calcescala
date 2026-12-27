import { ApiError, api } from '../api/client';
import { createDefaultScaleRecord } from '../constants/wfmRules';
import type {
  AuditSnapshotSummary,
  GeneratedScaleSummary,
  RecordKind,
  ScaleChanges,
  SharedScale,
  StoredScale,
} from '../types/api';
import type {
  AuditSnapshot,
  GeneratedScaleEntry,
  ScaleRecord,
} from '../types/wfm';
import { generateScale } from '../utils/scaleWorkflow';
import { calculateScaleMetrics } from '../utils/wfmEngine';
import type { LocalData } from './localScales';
import { normalizeScale } from './normalizeScale';

const ACTIVE_KEY_PREFIX = 'calcescala_escala_aberta_';
const THEME_KEY = 'calcescala_tema';

export interface DatabaseBackupPayload {
  schemaVersion: number;
  exportedAt: string;
  activeScaleId: string | null;
  scales: ScaleRecord[];
  auditSnapshots: AuditSnapshot[];
  generatedScales?: GeneratedScaleEntry[];
}

export interface SaveOutcome {
  scale: ScaleRecord;
  /** Verdadeiro quando a pessoa preferiu a versão de outra e descartou a sua. */
  replaced: boolean;
}

export interface ScaleConflict {
  mine: ScaleRecord;
  updatedBy: string;
  deleted: boolean;
}

export type ConflictChoice = 'mine' | 'theirs';

interface DatabaseHooks {
  /** Escala com alterações na tela que ainda não foram gravadas. */
  isDirty: (scaleId: string) => boolean;
  resolveConflict: (conflict: ScaleConflict) => Promise<ConflictChoice>;
}

interface CachedScale {
  scale: ScaleRecord;
  version: number;
}

interface SaveJob {
  next: ScaleRecord | null;
  waiters: {
    resolve: (outcome: SaveOutcome) => void;
    reject: (err: unknown) => void;
  }[];
}

function readPreference(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writePreference(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Sem localStorage, a escolha vale só até recarregar a página.
  }
}

export function readDarkMode(): boolean {
  return readPreference(THEME_KEY) === 'escuro';
}

function toShared(scale: ScaleRecord): SharedScale {
  const { darkMode, activeWeek, chartDayIdx, ...shared } = scale;
  return shared;
}

function fromShared(shared: Partial<ScaleRecord>): ScaleRecord {
  return normalizeScale({
    ...shared,
    darkMode: readDarkMode(),
    activeWeek: 0,
    chartDayIdx: 0,
  });
}

function contentKey(scale: ScaleRecord): string {
  return JSON.stringify({ ...toShared(scale), updatedAt: undefined });
}

/** Traz o conteúdo gravado por outra pessoa sem mexer no que está aberto na tela. */
export function keepViewState(
  next: ScaleRecord,
  current: ScaleRecord
): ScaleRecord {
  const { darkMode, activeWeek, chartDayIdx } = current;
  return { ...next, darkMode, activeWeek, chartDayIdx };
}

function createId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

function summarizeShifts(scale: ScaleRecord): string {
  const buckets = new Map<string, number>();
  scale.employees.forEach((emp) => {
    const key =
      emp.shiftMode === 'fixed' && emp.shiftStart && emp.shiftEnd
        ? `${emp.shiftStart}–${emp.shiftEnd}`
        : 'Automático';
    buckets.set(key, (buckets.get(key) || 0) + 1);
  });
  return (
    Array.from(buckets.entries())
      .map(([slot, count]) => `${count}× ${slot}`)
      .join(' · ') || 'Sem equipe'
  );
}

/**
 * Cópia em memória das escalas do banco central. Cada escala tem uma versão:
 * o servidor só aceita a gravação de quem partiu da versão mais recente.
 */
export class WfmDatabaseService {
  private cache = new Map<string, CachedScale>();
  private jobs = new Map<string, SaveJob>();
  private rev = 0;
  private activeKey = ACTIVE_KEY_PREFIX;
  private hooks: DatabaseHooks = {
    isDirty: () => false,
    resolveConflict: async () => 'theirs',
  };

  public setUser(userId: string): void {
    this.activeKey = `${ACTIVE_KEY_PREFIX}${userId}`;
  }

  public setHooks(hooks: DatabaseHooks): void {
    this.hooks = hooks;
  }

  public async initializeAndLoad(): Promise<{
    scales: ScaleRecord[];
    activeScaleId: string;
    snapshots: AuditSnapshotSummary[];
    generatedScales: GeneratedScaleSummary[];
  }> {
    const [snapshots, generatedScales] = await Promise.all([
      this.listAllSnapshots(),
      this.listGeneratedScales(),
      this.sync(),
    ]);
    await this.ensureNotEmpty();
    const scales = await this.listScales();
    let activeScaleId = await this.getActiveScaleId();
    if (!activeScaleId || !this.cache.has(activeScaleId)) {
      activeScaleId = scales[0].id;
      await this.setActiveScaleId(activeScaleId);
    }
    return { scales, activeScaleId, snapshots, generatedScales };
  }

  /** Sem nenhuma escala no banco, cria uma de exemplo. */
  public async ensureNotEmpty(): Promise<void> {
    if (this.cache.size > 0) return;
    await this.saveScale(generateScale(createDefaultScaleRecord()));
  }

  /** Busca o que mudou no banco. Devolve se alguma escala daqui mudou. */
  public async sync(): Promise<boolean> {
    const changes = await api<ScaleChanges>('GET', `/scales?since=${this.rev}`);
    let changed = false;
    let held = false;
    for (const stored of changes.scales) {
      const known = this.cache.get(stored.id);
      if (known ? stored.version <= known.version : stored.deleted) continue;
      if (this.jobs.has(stored.id) || this.hooks.isDirty(stored.id)) {
        // Atualizar agora esconderia o conflito com o que está sendo editado.
        held = true;
        continue;
      }
      this.remember(stored);
      changed = true;
    }
    if (!held) this.rev = Math.max(this.rev, changes.rev);
    return changed;
  }

  private remember(stored: StoredScale): void {
    if (stored.deleted) {
      this.cache.delete(stored.id);
      return;
    }
    this.cache.set(stored.id, {
      scale: fromShared(stored.data),
      version: stored.version,
    });
  }

  /** O tema é uma escolha de cada navegador, não da escala. */
  public setDarkMode(darkMode: boolean): void {
    writePreference(THEME_KEY, darkMode ? 'escuro' : 'claro');
    for (const entry of this.cache.values()) {
      entry.scale = { ...entry.scale, darkMode };
    }
  }

  public getScale(scaleId: string): ScaleRecord | undefined {
    return this.cache.get(scaleId)?.scale;
  }

  public async listScales(): Promise<ScaleRecord[]> {
    return [...this.cache.values()]
      .map((entry) => entry.scale)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  public async saveScale(scale: ScaleRecord): Promise<ScaleRecord> {
    return (await this.saveScaleWithOutcome(scale)).scale;
  }

  /**
   * Grava uma escala por vez, em ordem. Alterações feitas durante uma gravação
   * se juntam: só a mais recente segue para o servidor.
   */
  public saveScaleWithOutcome(scale: ScaleRecord): Promise<SaveOutcome> {
    return new Promise((resolve, reject) => {
      const running = this.jobs.get(scale.id);
      if (running) {
        running.next = scale;
        running.waiters.push({ resolve, reject });
        return;
      }
      const job: SaveJob = { next: scale, waiters: [{ resolve, reject }] };
      this.jobs.set(scale.id, job);
      void this.runJob(scale.id, job);
    });
  }

  private async runJob(id: string, job: SaveJob): Promise<void> {
    while (job.next) {
      const scale = job.next;
      const waiters = job.waiters;
      job.next = null;
      job.waiters = [];
      try {
        const saved = await this.put(scale);
        waiters.forEach((w) => w.resolve({ scale: saved, replaced: false }));
      } catch (err) {
        waiters.push(...job.waiters);
        job.waiters = [];
        const mine = job.next ?? scale;
        job.next = null;
        if (!(err instanceof ApiError && err.status === 409)) {
          waiters.forEach((w) => w.reject(err));
          break;
        }
        const { current } = err.body as { current: StoredScale | null };
        const choice = await this.hooks.resolveConflict({
          mine,
          updatedBy: current?.updatedBy ?? '',
          deleted: !current || current.deleted,
        });
        if (current) this.remember(current);
        else this.cache.delete(id);
        if (choice === 'mine') {
          job.next = mine;
          job.waiters = waiters;
          continue;
        }
        try {
          await this.ensureNotEmpty();
          const theirs = this.getScale(id) ?? (await this.listScales())[0];
          waiters.forEach((w) =>
            w.resolve({ scale: keepViewState(theirs, mine), replaced: true })
          );
        } catch (failure) {
          waiters.forEach((w) => w.reject(failure));
        }
      }
    }
    this.jobs.delete(id);
  }

  private async put(scale: ScaleRecord): Promise<ScaleRecord> {
    const known = this.cache.get(scale.id);
    if (known && contentKey(known.scale) === contentKey(scale)) {
      return { ...scale, updatedAt: known.scale.updatedAt };
    }
    const stored = await api<StoredScale>(
      'PUT',
      `/scales/${encodeURIComponent(scale.id)}`,
      { scale: toShared(scale), baseVersion: known?.version ?? null }
    );
    const saved = { ...scale, updatedAt: stored.data.updatedAt };
    this.cache.set(scale.id, { scale: saved, version: stored.version });
    return saved;
  }

  public async deleteScale(scaleId: string): Promise<void> {
    await api('DELETE', `/scales/${encodeURIComponent(scaleId)}`);
    this.cache.delete(scaleId);
  }

  public async getActiveScaleId(): Promise<string | null> {
    return readPreference(this.activeKey);
  }

  public async setActiveScaleId(scaleId: string): Promise<void> {
    writePreference(this.activeKey, scaleId);
  }

  // ---- Snapshots de auditoria e escalas geradas ----

  private async addRecord(
    kind: RecordKind,
    summary: AuditSnapshotSummary | GeneratedScaleSummary,
    scale: ScaleRecord
  ): Promise<void> {
    await api('POST', `/records/${kind}`, { summary, scale: toShared(scale) });
  }

  private async getRecordScale(
    kind: RecordKind,
    id: string
  ): Promise<ScaleRecord> {
    const record = await api<{ scale: SharedScale }>(
      'GET',
      `/records/${kind}/${encodeURIComponent(id)}`
    );
    return fromShared(record.scale);
  }

  private async deleteRecord(kind: RecordKind, id: string): Promise<void> {
    await api('DELETE', `/records/${kind}/${encodeURIComponent(id)}`);
  }

  public listAllSnapshots(): Promise<AuditSnapshotSummary[]> {
    return api('GET', '/records/snapshot');
  }

  public getSnapshotScale(snapshotId: string): Promise<ScaleRecord> {
    return this.getRecordScale('snapshot', snapshotId);
  }

  public deleteSnapshot(snapshotId: string): Promise<void> {
    return this.deleteRecord('snapshot', snapshotId);
  }

  public async createAuditSnapshot(
    scale: ScaleRecord
  ): Promise<AuditSnapshotSummary> {
    const calc = calculateScaleMetrics(scale);
    const summary: AuditSnapshotSummary = {
      id: createId('snap'),
      scaleId: scale.id,
      scaleName: scale.scaleName,
      scaleUnit: scale.scaleUnit,
      scaleModel: scale.scaleModel,
      legalStage: scale.legalStage,
      createdAt: new Date().toISOString(),
      employeeCount: scale.employees.length,
      demandMinutes: calc.totalCycleDemandMins,
      coveredMinutes: calc.totalCycleCoveredMins,
      coveragePercent: calc.coveragePercent,
      totalPayroll: calc.grandTotalPayroll,
      alertsCount: calc.alerts.length,
      alertsSummary: calc.alerts
        .slice(0, 6)
        .map((a) => `${a.title}: ${a.detail}`),
    };
    await this.addRecord('snapshot', summary, scale);
    return summary;
  }

  public listGeneratedScales(): Promise<GeneratedScaleSummary[]> {
    return api('GET', '/records/generated');
  }

  public getGeneratedScale(generatedId: string): Promise<ScaleRecord> {
    return this.getRecordScale('generated', generatedId);
  }

  public deleteGeneratedScale(generatedId: string): Promise<void> {
    return this.deleteRecord('generated', generatedId);
  }

  public async saveGeneratedScale(scale: ScaleRecord): Promise<void> {
    const calc = calculateScaleMetrics(scale);
    const summary: GeneratedScaleSummary = {
      id: createId('gen'),
      scaleId: scale.id,
      scaleName: scale.scaleName,
      scaleUnit: scale.scaleUnit,
      scaleModel: scale.scaleModel,
      legalStage: scale.legalStage,
      generatedAt: new Date().toISOString(),
      employeeCount: scale.employees.length,
      shiftsSummary: summarizeShifts(scale),
      demandMinutes: calc.totalCycleDemandMins,
      coveredMinutes: calc.totalCycleCoveredMins,
      coveragePercent: calc.coveragePercent,
      totalPayroll: calc.grandTotalPayroll,
      alertsCount: calc.alerts.length,
    };
    await this.addRecord('generated', summary, scale);
  }

  // ---- Backup e cópia dos dados do navegador ----

  public async exportBackup(): Promise<DatabaseBackupPayload> {
    const [snapshots, generated] = await Promise.all([
      this.listAllSnapshots(),
      this.listGeneratedScales(),
      this.sync(),
    ]);
    const auditSnapshots: AuditSnapshot[] = [];
    for (const item of snapshots) {
      const snapshotData = await this.getSnapshotScale(item.id);
      auditSnapshots.push({ ...item, snapshotData });
    }
    const generatedScales: GeneratedScaleEntry[] = [];
    for (const item of generated) {
      const scaleData = await this.getGeneratedScale(item.id);
      generatedScales.push({ ...item, scaleData });
    }
    return {
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      activeScaleId: await this.getActiveScaleId(),
      scales: await this.listScales(),
      auditSnapshots,
      generatedScales,
    };
  }

  /** Restaura um arquivo de backup por cima das escalas de mesmo código. */
  public async importBackup(
    payload: DatabaseBackupPayload
  ): Promise<{ importedScales: number; importedSnapshots: number }> {
    if (!payload || !Array.isArray(payload.scales) || payload.scales.length === 0) {
      throw new Error('Arquivo de backup inválido ou sem escalas registradas.');
    }
    for (const raw of payload.scales) {
      await this.saveScale(normalizeScale(raw));
    }
    const importedSnapshots = await this.addRecords(
      payload.auditSnapshots ?? [],
      payload.generatedScales ?? []
    );
    if (payload.activeScaleId) {
      await this.setActiveScaleId(payload.activeScaleId);
    }
    return { importedScales: payload.scales.length, importedSnapshots };
  }

  /** Copia as escalas do navegador. As que já estão no banco não são tocadas. */
  public async importLocalData(
    { scales, snapshots, generated }: LocalData,
    onProgress: (done: number) => void
  ): Promise<void> {
    const ids = new Set(scales.map((scale) => scale.id));
    let done = 0;
    for (const scale of scales) {
      if (!this.cache.has(scale.id)) await this.saveScale(scale);
      onProgress(++done);
    }
    await this.addRecords(
      snapshots.filter((item) => ids.has(item?.scaleId)),
      generated.filter((item) => ids.has(item?.scaleId))
    );
  }

  private async addRecords(
    snapshots: AuditSnapshot[],
    generated: GeneratedScaleEntry[]
  ): Promise<number> {
    let added = 0;
    for (const item of snapshots) {
      if (!item?.id || !item.scaleId || !item.snapshotData) continue;
      const { snapshotData, ...summary } = item;
      await this.addRecord('snapshot', summary, normalizeScale(snapshotData));
      added++;
    }
    for (const item of generated) {
      if (!item?.id || !item.scaleId || !item.scaleData) continue;
      const { scaleData, ...summary } = item;
      await this.addRecord('generated', summary, normalizeScale(scaleData));
    }
    return added;
  }
}

export const wfmDb = new WfmDatabaseService();
