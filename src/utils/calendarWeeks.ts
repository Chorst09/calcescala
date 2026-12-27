import {
  getMonthCalendarSlots,
  type CalendarSlot,
} from '../constants/brazilHolidays';
import type { ActivityType, Employee, ShiftCell } from '../types/wfm';

export interface CalendarWeek {
  /** Dias do mês que pertencem a esta semana de segunda a domingo. */
  slots: CalendarSlot[];
  label: string;
}

/** Número sequencial do dia (independe de fuso), usado para dar continuidade entre meses. */
export function getAbsoluteDay(
  year: number,
  month: number,
  dayOfMonth: number
): number {
  return Math.round(Date.UTC(year, month - 1, dayOfMonth) / 86400000);
}

/** Número sequencial da semana de segunda a domingo (01/01/1970 foi quinta-feira). */
export function getAbsoluteWeek(absoluteDay: number): number {
  return Math.floor((absoluteDay + 3) / 7);
}

/** Agrupa os dias do mês em semanas reais, de segunda a domingo. */
export function getCalendarWeeks(year: number, month: number): CalendarWeek[] {
  const groups: CalendarSlot[][] = [];
  getMonthCalendarSlots(year, month).forEach((slot) => {
    if (slot.dowIdx === 0 || groups.length === 0) groups.push([]);
    groups[groups.length - 1].push(slot);
  });
  return groups.map((slots) => ({
    slots,
    label: `${slots[0].dateBr} a ${slots[slots.length - 1].dateBr}`,
  }));
}

export function getCellForSlot(
  emp: Employee,
  slot: CalendarSlot
): ShiftCell | undefined {
  return slot.extraIdx !== undefined
    ? emp.monthExtraDays?.[slot.extraIdx]
    : emp.weeks[slot.weekIdx]?.[slot.dayKey];
}

/** A cada quantos domingos um deve ser de folga: 2 (Art. 386), 3 (comércio) ou 4 (demais). */
export function getSundayFrequency(
  emp: Pick<Employee, 'art386'>,
  activityType: ActivityType
): number {
  if (emp.art386) return 2;
  return activityType === 'commerce' ? 3 : 4;
}

/**
 * Para cada colaborador, diz se o domingo da semana informada é a folga do revezamento.
 * Usa a semana absoluta para que o rodízio continue corretamente na virada do mês.
 */
export function buildSundayRotation(
  employees: Employee[],
  activityType: ActivityType
): (empIdx: number, absoluteWeek: number) => boolean {
  const countByFrequency = new Map<number, number>();
  const plan = employees.map((emp) => {
    const frequency = getSundayFrequency(emp, activityType);
    const rank = countByFrequency.get(frequency) ?? 0;
    countByFrequency.set(frequency, rank + 1);
    return { frequency, rank };
  });
  return (empIdx, absoluteWeek) =>
    (absoluteWeek + plan[empIdx].rank) % plan[empIdx].frequency === 0;
}
