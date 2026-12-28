import { CONTRACT_TYPE_META } from '../constants/wfmRules';
import type {
  AbsenceType,
  Employee,
  ScaleCalculationResult,
  ScaleRecord,
} from '../types/wfm';
import { buildMonthGrid } from './monthGrid';
import {
  getEmployeeAbsenceOnDate,
  getScaleCalendarPeriod,
} from './wfmEngine';

export interface MonthSummaryRow {
  employee: Employee;
  workedDays: number;
  restDays: number;
  absences: Record<AbsenceType, number>;
  workedMins: number;
  overtimeMins: number;
  nightMins: number;
  sundays: number;
  /** Feriados trabalhados, separados pela forma de compensar. */
  holidaysPaid: string[];
  holidaysCompensated: string[];
}

/** Totais previstos do mês por pessoa, para conferir com o ponto e fechar a folha. */
export function buildMonthSummary(
  scale: ScaleRecord,
  calc: ScaleCalculationResult
): MonthSummaryRow[] {
  const { slots, rows } = buildMonthGrid(scale);
  const { holidayMap } = getScaleCalendarPeriod(scale);
  return rows.map(({ employee, cells, workedDays }, idx) => {
    const row: MonthSummaryRow = {
      employee,
      workedDays,
      restDays: 0,
      absences: { vacation: 0, medical: 0, bank_hours: 0, license: 0 },
      workedMins: calc.employeeRows[idx].monthWorkedMins,
      overtimeMins: calc.employeeRows[idx].monthOvertimeMins,
      nightMins: calc.employeeRows[idx].monthNightMins,
      sundays: calc.employeeRows[idx].monthSundaysWorked,
      holidaysPaid: [],
      holidaysCompensated: [],
    };
    cells.forEach((cell, d) => {
      const slot = slots[d];
      if (cell.kind === 'rest' || cell.kind === 'closed') row.restDays++;
      if (cell.kind === 'absence') {
        const absence = getEmployeeAbsenceOnDate(scale, employee.id, slot.dateIso);
        if (absence) row.absences[absence.type]++;
      }
      const holiday = holidayMap.get(slot.dateIso);
      if (cell.kind === 'work' && holiday) {
        (holiday.compensation === 'pay_100'
          ? row.holidaysPaid
          : row.holidaysCompensated
        ).push(slot.dateBr);
      }
    });
    return row;
  });
}

function csvText(value: string): string {
  // Planilhas executam textos que começam com estes sinais como fórmula.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

const csvHours = (mins: number) => (mins / 60).toFixed(2).replace('.', ',');

/** Planilha do resumo, no formato que o Excel em português abre direto. */
export function buildMonthSummaryCsv(
  scale: ScaleRecord,
  calc: ScaleCalculationResult
): string {
  const header = [
    'Matrícula',
    'Nome',
    'Cargo',
    'Contrato',
    'Dias trabalhados',
    'Folgas',
    'Férias (dias)',
    'Atestado (dias)',
    'Banco de horas (dias)',
    'Licença (dias)',
    'Horas previstas',
    'Horas extras previstas',
    'Horas noturnas (relógio)',
    'Domingos trabalhados',
    'Feriados a pagar em dobro',
    'Feriados a compensar com folga',
  ];
  const lines = buildMonthSummary(scale, calc).map((r) =>
    [
      csvText(r.employee.employeeCode ?? ''),
      csvText(r.employee.name),
      csvText(r.employee.role),
      csvText(CONTRACT_TYPE_META[r.employee.contractType || 'clt'].shortLabel),
      r.workedDays,
      r.restDays,
      r.absences.vacation,
      r.absences.medical,
      r.absences.bank_hours,
      r.absences.license,
      csvHours(r.workedMins),
      csvHours(r.overtimeMins),
      csvHours(r.nightMins),
      r.sundays,
      csvText(r.holidaysPaid.join(', ')),
      csvText(r.holidaysCompensated.join(', ')),
    ].join(';')
  );
  return `\uFEFF${[header.map(csvText).join(';'), ...lines].join('\r\n')}\r\n`;
}
