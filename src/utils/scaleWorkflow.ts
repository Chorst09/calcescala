import {
  getBrazilianNationalHolidays,
  getMonthCalendarSlots,
  type CalendarSlot,
} from '../constants/brazilHolidays';
import {
  createDefaultScaleRecord,
  createEmptyMonthExtraDays,
  createEmptyWeek,
} from '../constants/wfmRules';
import type {
  DiagnosticAlert,
  Employee,
  EmployeeAbsence,
  LegalStageId,
  ScaleRecord,
  ShiftCell,
} from '../types/wfm';
import { getCellForSlot } from './calendarWeeks';
import { generateFullCycleEmployees } from './scheduleGenerator';
import { getScaleCalendarPeriod } from './wfmEngine';

export type GenerationStatus = 'empty' | 'outdated' | 'current';

export function getScaleSlots(scale: ScaleRecord): CalendarSlot[] {
  const { year, month } = getScaleCalendarPeriod(scale);
  return getMonthCalendarSlots(year, month);
}

/** Tudo que muda o resultado do gerador. Nomes e salários ficam de fora. */
function getInputsKey(scale: ScaleRecord): string {
  const { year, month } = getScaleCalendarPeriod(scale);
  const slots = getScaleSlots(scale);
  const first = slots[0].dateIso;
  const last = slots[slots.length - 1].dateIso;
  return JSON.stringify([
    year,
    month,
    scale.scaleModel,
    scale.legalStage,
    scale.activityType,
    scale.breakMinutes,
    scale.operation.map((o) =>
      o.active ? [o.open, o.close, Number(o.minStaff)] : null
    ),
    (scale.roleRequirements ?? []).map((r) => [r.role, r.minStaffPerDay]),
    (scale.absences ?? [])
      .filter((a) => a.startDate <= last && a.endDate >= first)
      .map((a) => [a.employeeId, a.startDate, a.endDate])
      .sort((a, b) => a.join().localeCompare(b.join())),
    scale.employees.map((e) => [
      e.id,
      scale.roleRequirements?.length ? e.role : '',
      e.contractType || 'clt',
      Boolean(e.art386),
      e.preferredRestDay || 'none',
      Boolean(e.restrictNightShift),
      e.shiftMode === 'fixed' ? [e.shiftStart, e.shiftEnd] : 'auto',
    ]),
  ]);
}

function getGridKey(emp: Employee, slots: CalendarSlot[]): string {
  return slots
    .map((slot) => {
      const cell = getCellForSlot(emp, slot);
      return cell?.working ? `${cell.start}-${cell.end}` : '';
    })
    .join('|');
}

/** Gera a grade e registra com quais dados ela foi gerada. */
export function generateScale(scale: ScaleRecord): ScaleRecord {
  const next: ScaleRecord = {
    ...scale,
    employees: generateFullCycleEmployees(scale),
  };
  const slots = getScaleSlots(next);
  return {
    ...next,
    generation: {
      inputs: getInputsKey(next),
      grid: Object.fromEntries(
        next.employees.map((e) => [e.id, getGridKey(e, slots)])
      ),
    },
  };
}

export function hasShifts(scale: ScaleRecord): boolean {
  const slots = getScaleSlots(scale);
  return scale.employees.some((emp) =>
    slots.some((slot) => getCellForSlot(emp, slot)?.working)
  );
}

/** "outdated": a equipe, os horários ou as ausências mudaram depois da geração. */
export function getGenerationStatus(scale: ScaleRecord): GenerationStatus {
  if (!hasShifts(scale)) return 'empty';
  return scale.generation?.inputs === getInputsKey(scale)
    ? 'current'
    : 'outdated';
}

/**
 * Indica se gerar de novo apagaria ajustes feitos à mão. Em escalas antigas,
 * sem registro da geração, não há como saber: assume que sim.
 */
export function hasManualEdits(scale: ScaleRecord): boolean {
  if (!scale.generation) return hasShifts(scale);
  const { grid } = scale.generation;
  const slots = getScaleSlots(scale);
  return scale.employees.some(
    (emp) =>
      grid[emp.id] !== undefined && grid[emp.id] !== getGridKey(emp, slots)
  );
}

/** Altera um único dia de um colaborador, sem mexer no horário padrão dele. */
export function setDayCell(
  scale: ScaleRecord,
  employeeId: string,
  slot: CalendarSlot,
  cell: ShiftCell
): ScaleRecord {
  return {
    ...scale,
    employees: scale.employees.map((emp) => {
      if (emp.id !== employeeId) return emp;
      if (slot.extraIdx !== undefined) {
        const base = emp.monthExtraDays ?? createEmptyMonthExtraDays();
        const extra = createEmptyMonthExtraDays().map(
          (empty, idx) => base[idx] ?? empty
        );
        extra[slot.extraIdx] = cell;
        return { ...emp, monthExtraDays: extra as Employee['monthExtraDays'] };
      }
      const weeks = emp.weeks.map((week, idx) =>
        idx === slot.weekIdx ? { ...week, [slot.dayKey]: cell } : week
      ) as Employee['weeks'];
      return { ...emp, weeks };
    }),
  };
}

export function clearGrid(employees: Employee[]): Employee[] {
  return employees.map((emp) => ({
    ...emp,
    weeks: [
      createEmptyWeek(),
      createEmptyWeek(),
      createEmptyWeek(),
      createEmptyWeek(),
    ],
    monthExtraDays: createEmptyMonthExtraDays(),
  }));
}

/** Os meses da mesma escala são registros separados, ligados por este id. */
export function getSeriesId(scale: ScaleRecord): string {
  return scale.seriesId ?? scale.id;
}

/** A regra de 40h vale a partir de 16/12/2027; o mês da virada já usa a mais restrita. */
export function getLegalStageForMonth(
  current: LegalStageId,
  year: number,
  month: number
): LegalStageId {
  return year * 12 + month >= 2027 * 12 + 12 ? 'stage2' : current;
}

function moveToMonth(
  scale: ScaleRecord,
  year: number,
  month: number
): ScaleRecord {
  const regional = (scale.holidays ?? []).filter((h) => h.scope === 'regional');
  return {
    ...scale,
    calendarYear: year,
    calendarMonth: month,
    activeWeek: 0,
    legalStage: getLegalStageForMonth(scale.legalStage, year, month),
    holidays:
      scale.calendarYear === year && scale.holidays?.length
        ? scale.holidays
        : [...getBrazilianNationalHolidays(year), ...regional].sort((a, b) =>
            a.date.localeCompare(b.date)
          ),
  };
}

/**
 * Troca o mês sem perder nada: abre a escala desse mês se ela já existe; senão,
 * cria uma com a mesma equipe e os mesmos horários. Só reaproveita o registro
 * atual quando ele ainda não tem nenhum turno.
 */
export function openMonth(
  scale: ScaleRecord,
  allScales: ScaleRecord[],
  year: number,
  month: number
): ScaleRecord {
  const seriesId = getSeriesId(scale);
  const isTarget = (s: ScaleRecord) =>
    getSeriesId(s) === seriesId &&
    s.calendarYear === year &&
    s.calendarMonth === month;
  if (isTarget(scale)) return scale;
  const existing = allScales.find((s) => s.id !== scale.id && isTarget(s));
  if (existing) return existing;
  if (!hasShifts(scale)) return moveToMonth(scale, year, month);

  const now = new Date().toISOString();
  return moveToMonth(
    {
      ...scale,
      id: `scale_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      seriesId,
      createdAt: now,
      updatedAt: now,
      generation: undefined,
      shiftSwaps: [],
      employees: clearGrid(scale.employees),
    },
    year,
    month
  );
}

export function createBlankScale(params: {
  companyName: string;
  scaleName: string;
  scaleUnit: string;
  darkMode: boolean;
  defaultSalary: number;
  today?: Date;
}): ScaleRecord {
  const { today = new Date(), ...fields } = params;
  // A escala normalmente é montada antes de o mês começar.
  const target = new Date(today.getFullYear(), today.getMonth() + 1, 1);
  const year = target.getFullYear();
  const month = target.getMonth() + 1;
  return createDefaultScaleRecord({
    ...fields,
    calendarYear: year,
    calendarMonth: month,
    legalStage: getLegalStageForMonth('stage1_standard', year, month),
    employees: [],
  });
}

export function addAbsence(
  scale: ScaleRecord,
  absence: EmployeeAbsence
): ScaleRecord {
  return { ...scale, absences: [...(scale.absences ?? []), absence] };
}

export function removeAbsence(
  scale: ScaleRecord,
  absenceId: string
): ScaleRecord {
  return {
    ...scale,
    absences: (scale.absences ?? []).filter((a) => a.id !== absenceId),
  };
}

/** Só o que o assistente pode resolver na grade; o restante fica no modo avançado. */
export function getScheduleAlerts(alerts: DiagnosticAlert[]): DiagnosticAlert[] {
  return alerts.filter(
    (a) =>
      a.severity !== 'info' &&
      !a.id.startsWith('vacation-') &&
      a.id !== 'absences-relief-impact' &&
      a.id !== 'cycle-deficit'
  );
}
