import type {
  AuditSnapshot,
  GeneratedScaleEntry,
  ScaleRecord,
} from '../types/wfm';
import { hasShifts } from '../utils/scaleWorkflow';
import { normalizeScale } from './normalizeScale';

/**
 * Leitura do que ficou salvo neste navegador antes de existir o banco central.
 * Só lê: os dados antigos continuam no navegador depois de copiados.
 */

const DB_NAME = 'WFMProDatabase';
const LEGACY_STORAGE_KEY = 'escalas_wfm_5x2_db_v1';
const FALLBACK_STORAGE_KEY = 'wfm_pro_idb_fallback_v1';
const IMPORTED_KEY = 'calcescala_dados_locais_copiados';

export interface LocalData {
  scales: ScaleRecord[];
  snapshots: AuditSnapshot[];
  generated: GeneratedScaleEntry[];
}

function openExisting(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME);
      // Só acontece quando o banco não existe: desiste em vez de criar um vazio.
      req.onupgradeneeded = () => req.transaction?.abort();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function readStore<T>(db: IDBDatabase, name: string): Promise<T[]> {
  if (!db.objectStoreNames.contains(name)) return Promise.resolve([]);
  return new Promise((resolve, reject) => {
    const req = db.transaction(name, 'readonly').objectStore(name).getAll();
    req.onsuccess = () => resolve(req.result as T[]);
    req.onerror = () => reject(req.error);
  });
}

function readJson(key: string): Record<string, Record<string, unknown>> {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

export async function readLocalData(): Promise<LocalData> {
  const data: LocalData = { scales: [], snapshots: [], generated: [] };
  const db = await openExisting();
  if (db) {
    try {
      data.scales = await readStore(db, 'scales');
      data.snapshots = await readStore(db, 'audit_snapshots');
      data.generated = await readStore(db, 'generated_scales');
    } finally {
      db.close();
    }
  }
  const fallback = readJson(FALLBACK_STORAGE_KEY);
  data.scales.push(...(Object.values(fallback.scales ?? {}) as ScaleRecord[]));
  data.snapshots.push(
    ...(Object.values(fallback.auditSnapshots ?? {}) as AuditSnapshot[])
  );
  data.generated.push(
    ...(Object.values(fallback.generatedScales ?? {}) as GeneratedScaleEntry[])
  );
  if (data.scales.length === 0) {
    const legacy = readJson(LEGACY_STORAGE_KEY);
    data.scales.push(...(Object.values(legacy.scales ?? {}) as ScaleRecord[]));
  }
  data.scales = data.scales
    .map(normalizeScale)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return data;
}

/** A escala de exemplo que o sistema criava sozinho no primeiro acesso. */
export function isExampleScale(scale: ScaleRecord): boolean {
  return (
    scale.scaleName === 'Escala Principal 5x2' &&
    scale.companyName === 'Empresa Matriz' &&
    !scale.absences?.length &&
    scale.employees.every((emp) => /^Colaborador \d+$/.test(emp.name))
  );
}

/** Escalas que valem a pena oferecer: com equipe ou com turnos. */
export function isWorthImporting(scale: ScaleRecord): boolean {
  return scale.employees.length > 0 || hasShifts(scale);
}

export function wasLocalDataImported(): boolean {
  try {
    return localStorage.getItem(IMPORTED_KEY) !== null;
  } catch {
    return true;
  }
}

export function markLocalDataImported(): void {
  try {
    localStorage.setItem(IMPORTED_KEY, new Date().toISOString());
  } catch {
    // Sem localStorage não há o que lembrar.
  }
}
