import { getDaysInMonth } from '../constants/brazilHolidays';
import {
  SCALE_MODELS,
  createDefaultScaleRecord,
  createEmptyMonthExtraDays,
  createEmptyWeek,
} from '../constants/wfmRules';
import type { Employee, ScaleRecord } from '../types/wfm';

function normalizeEmployee(emp: Partial<Employee>, idx: number, defaultSalary: number): Employee {
  const weeks = Array.isArray(emp.weeks) && emp.weeks.length === 4
    ? (emp.weeks.map((wk) => ({ ...createEmptyWeek(), ...(wk || {}) })) as Employee['weeks'])
    : ([
        createEmptyWeek(),
        createEmptyWeek(),
        createEmptyWeek(),
        createEmptyWeek(),
      ] as Employee['weeks']);
  const extraRaw = Array.isArray(emp.monthExtraDays)
    ? emp.monthExtraDays
    : createEmptyMonthExtraDays();
  const defExtra = createEmptyMonthExtraDays();
  return {
    id: emp.id || `emp_norm_${idx}_${Date.now()}`,
    name: emp.name || `Colaborador ${idx + 1}`,
    role: emp.role || 'Operacional',
    salary: Math.max(0, Number(emp.salary ?? defaultSalary) || 0),
    art386: Boolean(emp.art386),
    employeeCode: emp.employeeCode || `MAT-${String(idx + 1).padStart(3, '0')}`,
    admissionDate: emp.admissionDate,
    terminationDate: emp.terminationDate,
    contractType: emp.contractType || 'clt',
    costCenter: emp.costCenter,
    preferredRestDay: emp.preferredRestDay || 'none',
    restrictNightShift: Boolean(emp.restrictNightShift),
    shiftMode: emp.shiftMode,
    shiftStart: emp.shiftStart,
    shiftEnd: emp.shiftEnd,
    shiftLabel: emp.shiftLabel,
    weeks,
    monthExtraDays: [
      extraRaw[0] ?? defExtra[0],
      extraRaw[1] ?? defExtra[1],
      extraRaw[2] ?? defExtra[2],
    ],
  };
}

export function normalizeScale(raw: Partial<ScaleRecord>): ScaleRecord {
  const base = createDefaultScaleRecord({
    ...raw,
    companyName: raw.companyName || raw.scaleUnit || 'Empresa Matriz',
    // Registros antigos, sem mês, eram todos de dezembro de 2026.
    calendarYear: raw.calendarYear ?? 2026,
    calendarMonth: raw.calendarMonth ?? 12,
  });
  if (!SCALE_MODELS[base.scaleModel]) {
    base.scaleModel = '5x2';
  }
  const daysInMonth = getDaysInMonth(
    base.calendarYear ?? 2026,
    base.calendarMonth ?? 12
  );
  if (base.activeWeek > 3 && daysInMonth <= 28) {
    base.activeWeek = 0;
  }
  base.employees = (base.employees || []).map((emp, idx) =>
    normalizeEmployee(emp, idx, base.defaultSalary)
  );
  return base;
}
