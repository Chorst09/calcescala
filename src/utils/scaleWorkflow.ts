import {
  formatDateIso,
  getBrazilianNationalHolidays,
  getMonthCalendarSlots,
  type CalendarSlot,
} from '../constants/brazilHolidays';
import {
  SCALE_MODELS,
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
import {
  MAX_CONSECUTIVE_WORK_DAYS,
  generateFullCycleEmployees,
} from './scheduleGenerator';
import {
  calculateScaleMetrics,
  formatDuration,
  getEmployeeAbsenceOnDate,
  getScaleCalendarPeriod,
  isEmployedOnDate,
  isOpenOnDate,
  timeToMinutes,
} from './wfmEngine';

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
  // Campos opcionais só entram quando usados, para não marcar como
  // desatualizadas as escalas geradas antes de eles existirem.
  const closedHolidays = (scale.holidays ?? [])
    .filter((h) => h.closed && h.date >= first && h.date <= last)
    .map((h) => h.date)
    .sort();
  const partialMonth = scale.employees.flatMap((e) => {
    const joined = (e.admissionDate ?? '') > first ? e.admissionDate : '';
    const left =
      e.terminationDate && e.terminationDate < last ? e.terminationDate : '';
    return joined || left ? [[e.id, joined, left]] : [];
  });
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
    ...(closedHolidays.length > 0 ? [{ closedHolidays }] : []),
    ...(partialMonth.length > 0 ? [{ partialMonth }] : []),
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

/** Dias ajustados à mão desde a geração, por colaborador e data. */
export function getManualEdits(
  scale: ScaleRecord
): Map<string, Map<string, ShiftCell>> {
  const edits = new Map<string, Map<string, ShiftCell>>();
  if (!scale.generation) return edits;
  const { grid, keptEdits } = scale.generation;
  const slots = getScaleSlots(scale);
  scale.employees.forEach((emp) => {
    if (grid[emp.id] === undefined) return;
    const generated = grid[emp.id].split('|');
    const current = getGridKey(emp, slots).split('|');
    const kept = new Set(keptEdits?.[emp.id]);
    const days = new Map<string, ShiftCell>();
    slots.forEach((slot, i) => {
      const cell = getCellForSlot(emp, slot);
      if (cell && (generated[i] !== current[i] || kept.has(slot.dateIso))) {
        days.set(slot.dateIso, cell);
      }
    });
    if (days.size > 0) edits.set(emp.id, days);
  });
  return edits;
}

/**
 * Gera a grade e registra com quais dados ela foi gerada. Com `keepEdits`, os
 * dias ajustados à mão ficam como estão e o resto se organiza em volta deles.
 */
export function generateScale(
  scale: ScaleRecord,
  options: { previous?: ScaleRecord; keepEdits?: boolean } = {}
): ScaleRecord {
  const pinned = options.keepEdits ? getManualEdits(scale) : undefined;
  const next: ScaleRecord = {
    ...scale,
    employees: generateFullCycleEmployees(scale, {
      previous: options.previous,
      pinned,
    }),
  };
  const slots = getScaleSlots(next);
  return {
    ...next,
    generation: {
      inputs: getInputsKey(next),
      grid: Object.fromEntries(
        next.employees.map((e) => [e.id, getGridKey(e, slots)])
      ),
      ...(pinned?.size
        ? {
            keptEdits: Object.fromEntries(
              [...pinned].map(([id, days]) => [
                id,
                [...days.keys()].filter(
                  (date) => !getEmployeeAbsenceOnDate(next, id, date)
                ),
              ])
            ),
          }
        : {}),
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
  return getManualEdits(scale).size > 0;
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
      employees: clearGrid(
        scale.employees.filter(
          (e) =>
            !e.terminationDate || e.terminationDate >= formatDateIso(year, month, 1)
        )
      ),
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

/** O mês anterior da mesma escala, se já tiver turnos. */
export function findPreviousMonth(
  scale: ScaleRecord,
  allScales: ScaleRecord[]
): ScaleRecord | undefined {
  const { year, month } = getScaleCalendarPeriod(scale);
  const target = year * 12 + month - 1;
  return allScales.find((s) => {
    if (s.id === scale.id || getSeriesId(s) !== getSeriesId(scale)) return false;
    const period = getScaleCalendarPeriod(s);
    return period.year * 12 + period.month === target && hasShifts(s);
  });
}

/** Problemas que só aparecem ao juntar o fim do mês anterior com o começo deste. */
export function getMonthBoundaryAlerts(
  scale: ScaleRecord,
  previous: ScaleRecord | undefined
): DiagnosticAlert[] {
  if (!previous) return [];
  const model = SCALE_MODELS[scale.scaleModel] || SCALE_MODELS['5x2'];
  const before = getScaleSlots(previous);
  const after = getScaleSlots(scale);
  const alerts: DiagnosticAlert[] = [];

  scale.employees.forEach((emp) => {
    const old = previous.employees.find((e) => e.id === emp.id);
    if (!old) return;
    const shiftOn = (record: ScaleRecord, e: Employee, slot: CalendarSlot) => {
      const cell = getCellForSlot(e, slot);
      return cell?.working &&
        !getEmployeeAbsenceOnDate(record, e.id, slot.dateIso)
        ? cell
        : undefined;
    };
    const oldShifts = before.map((slot) => shiftOn(previous, old, slot));
    const newShifts = after.map((slot) => shiftOn(scale, emp, slot));

    let tail = 0;
    while (tail < oldShifts.length && oldShifts[oldShifts.length - 1 - tail]) tail++;
    let head = 0;
    while (head < newShifts.length && newShifts[head]) head++;
    if (tail > 0 && head > 0 && tail + head > MAX_CONSECUTIVE_WORK_DAYS) {
      alerts.push({
        id: `boundary-streak-${emp.id}`,
        severity: 'error',
        title: `${emp.name} (virada do mês)`,
        detail: `${tail + head} dias seguidos de trabalho, contando o fim do mês anterior. O máximo é ${MAX_CONSECUTIVE_WORK_DAYS} dias antes de uma folga.`,
      });
    }

    const last = oldShifts[oldShifts.length - 1];
    const first = newShifts[0];
    if (last && first) {
      const start = timeToMinutes(last.start);
      const end = timeToMinutes(last.end);
      const rest =
        timeToMinutes(first.start) + 1440 - (end <= start ? end + 1440 : end);
      if (rest < 660) {
        alerts.push({
          id: `boundary-inter-${emp.id}`,
          severity: 'error',
          title: `${emp.name} (virada do mês)`,
          detail: `Só ${formatDuration(rest)} de descanso entre o último dia do mês anterior e o dia 1º. O mínimo é 11 horas (CLT, art. 66).`,
        });
      }
    }

    const daysBefore = after[0].dowIdx;
    if (daysBefore > 0) {
      const workDays = [
        ...oldShifts.slice(-daysBefore),
        ...newShifts.slice(0, 7 - daysBefore),
      ].filter(Boolean).length;
      if (workDays > model.maxWorkDaysPerWeek) {
        alerts.push({
          id: `boundary-week-${emp.id}`,
          severity: 'error',
          title: `${emp.name} (virada do mês)`,
          detail: `${workDays} dias de trabalho na semana que começa no mês anterior: só ${7 - workDays} folga(s). O modelo ${model.id} permite até ${model.maxWorkDaysPerWeek} dias.`,
        });
      }
    }
  });
  return alerts;
}

/** Os pontos que uma mudança na grade criaria, sem contar o mínimo de pessoas. */
export function getNewProblems(
  before: ScaleRecord,
  after: ScaleRecord,
  previous?: ScaleRecord
): DiagnosticAlert[] {
  const list = (scale: ScaleRecord) =>
    [
      ...getScheduleAlerts(calculateScaleMetrics(scale).alerts),
      ...getMonthBoundaryAlerts(scale, previous),
    ].filter((a) => a.id !== 'min-staff-days');
  const known = new Set(list(before).map((a) => `${a.id} ${a.detail}`));
  return list(after).filter((a) => !known.has(`${a.id} ${a.detail}`));
}

export interface DayChange {
  employeeId: string;
  slot: CalendarSlot;
  cell: ShiftCell;
}

export function applyDayChanges(
  scale: ScaleRecord,
  changes: DayChange[]
): ScaleRecord {
  return changes.reduce(
    (next, c) => setDayCell(next, c.employeeId, c.slot, c.cell),
    scale
  );
}

export interface CoverOption {
  employee: Employee;
  /** Dia em que as folgas se invertem, para ninguém perder a folga da semana. */
  swapSlot?: CalendarSlot;
  changes: DayChange[];
  problems: DiagnosticAlert[];
}

/**
 * Quem está de folga no dia e pode cobrir quem vai folgar. Se só cobrir tiraria
 * uma folga da semana, procura outro dia da mesma semana para trocar as folgas.
 * Começa por quem não gera problema.
 */
export function suggestCover(
  scale: ScaleRecord,
  slot: CalendarSlot,
  absentee: Employee,
  previous?: ScaleRecord
): CoverOption[] {
  const shift = getCellForSlot(absentee, slot);
  if (!shift?.working || !isOpenOnDate(scale, slot)) return [];
  const isAvailable = (e: Employee, s: CalendarSlot) =>
    isOpenOnDate(scale, s) &&
    !getEmployeeAbsenceOnDate(scale, e.id, s.dateIso) &&
    isEmployedOnDate(e, s.dateIso);
  const isWorking = (e: Employee, s: CalendarSlot) =>
    Boolean(getCellForSlot(e, s)?.working);
  const monday = slot.dayOfMonth - slot.dowIdx;
  const sameWeek = getScaleSlots(scale).filter(
    (s) =>
      s.dayOfMonth !== slot.dayOfMonth &&
      s.dayOfMonth >= monday &&
      s.dayOfMonth < monday + 7
  );
  const evaluate = (changes: DayChange[]) => ({
    changes,
    problems: getNewProblems(scale, applyDayChanges(scale, changes), previous),
  });

  return scale.employees
    .filter(
      (e) => e.id !== absentee.id && isAvailable(e, slot) && !isWorking(e, slot)
    )
    .map((employee): CoverOption => {
      const cover: DayChange[] = [
        { employeeId: absentee.id, slot, cell: { ...shift, working: false } },
        { employeeId: employee.id, slot, cell: { ...shift } },
      ];
      const direct = { employee, ...evaluate(cover) };
      if (direct.problems.length === 0) return direct;
      for (const s of sameWeek) {
        const theirs = getCellForSlot(employee, s);
        if (
          !theirs?.working ||
          !isAvailable(employee, s) ||
          !isAvailable(absentee, s) ||
          isWorking(absentee, s)
        ) {
          continue;
        }
        const swap = evaluate([
          ...cover,
          { employeeId: absentee.id, slot: s, cell: { ...theirs } },
          { employeeId: employee.id, slot: s, cell: { ...theirs, working: false } },
        ]);
        if (swap.problems.length === 0) return { employee, swapSlot: s, ...swap };
      }
      return direct;
    })
    .sort((a, b) => a.problems.length - b.problems.length);
}
