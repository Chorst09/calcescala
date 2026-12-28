import type { CalendarSlot } from '../constants/brazilHolidays';
import type { AbsenceType, Employee, ScaleRecord } from '../types/wfm';
import { getCellForSlot } from './calendarWeeks';
import { getScaleSlots } from './scaleWorkflow';
import {
  getEmployeeAbsenceOnDate,
  isEmployedOnDate,
  isOpenOnDate,
} from './wfmEngine';

export type DayCell =
  | { kind: 'work'; start: string; end: string }
  | { kind: 'absence'; label: string }
  | { kind: 'rest' }
  | { kind: 'closed' }
  | { kind: 'inactive' };

export interface MonthRow {
  employee: Employee;
  cells: DayCell[];
  workedDays: number;
}

export interface MonthGridData {
  slots: CalendarSlot[];
  rows: MonthRow[];
  /** Pessoas trabalhando em cada dia e o mínimo pedido (0 quando fechado). */
  staff: { count: number; min: number }[];
}

const ABSENCE_CODE: Record<AbsenceType, string> = {
  vacation: 'FÉR',
  medical: 'ATE',
  bank_hours: 'BH',
  license: 'LIC',
};

export const GRID_LEGEND =
  'F = folga · FÉR = férias · ATE = atestado · BH = banco de horas · LIC = licença · – = fechado';

function getDayCell(
  scale: ScaleRecord,
  employee: Employee,
  slot: CalendarSlot
): DayCell {
  const absence = getEmployeeAbsenceOnDate(scale, employee.id, slot.dateIso);
  if (absence) return { kind: 'absence', label: ABSENCE_CODE[absence.type] };
  const cell = getCellForSlot(employee, slot);
  if (cell?.working) return { kind: 'work', start: cell.start, end: cell.end };
  if (!isEmployedOnDate(employee, slot.dateIso)) return { kind: 'inactive' };
  return isOpenOnDate(scale, slot)
    ? { kind: 'rest' }
    : { kind: 'closed' };
}

export function buildMonthGrid(scale: ScaleRecord): MonthGridData {
  const slots = getScaleSlots(scale);
  const rows = scale.employees.map((employee) => {
    const cells = slots.map((slot) => getDayCell(scale, employee, slot));
    return {
      employee,
      cells,
      workedDays: cells.filter((c) => c.kind === 'work').length,
    };
  });
  const staff = slots.map((slot, idx) => {
    const op = scale.operation[slot.dowIdx];
    return {
      count: rows.filter((r) => r.cells[idx].kind === 'work').length,
      min: isOpenOnDate(scale, slot) ? Number(op.minStaff) || 0 : 0,
    };
  });
  return { slots, rows, staff };
}

export function getCellText(cell: DayCell): string {
  switch (cell.kind) {
    case 'work':
      return `${cell.start}\n${cell.end}`;
    case 'absence':
      return cell.label;
    case 'rest':
      return 'F';
    case 'closed':
      return '–';
    case 'inactive':
      return '';
  }
}
