import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getMonthCalendarSlots } from '../src/constants/brazilHolidays';
import {
  createDefaultScaleRecord,
  createEmployeeObject,
  getPresetOperation,
} from '../src/constants/wfmRules';
import type { Employee, ScaleRecord } from '../src/types/wfm';
import { getCalendarWeeks, getCellForSlot } from '../src/utils/calendarWeeks';
import { generateFullCycleEmployees } from '../src/utils/scheduleGenerator';
import {
  balanceSundaysForScale,
  calculateScaleMetrics,
  getEmployeeAbsenceOnDate,
  timeToMinutes,
} from '../src/utils/wfmEngine';

function build(
  count: number,
  overrides: Partial<ScaleRecord> = {},
  tweak?: (emp: Employee, idx: number) => void
): ScaleRecord {
  const employees = Array.from({ length: count }, (_, i) => {
    // Admissão recente, para não misturar alertas de férias vencidas.
    const emp = {
      ...createEmployeeObject(i, 2200),
      id: `e${i}`,
      admissionDate: `${(overrides.calendarYear ?? 2027) - 1}-12-01`,
    };
    tweak?.(emp, i);
    return emp;
  });
  const scale = createDefaultScaleRecord({
    calendarYear: 2027,
    calendarMonth: 1,
    ...overrides,
    employees,
  });
  return { ...scale, employees: generateFullCycleEmployees(scale) };
}

const slotsOf = (s: ScaleRecord) =>
  getMonthCalendarSlots(s.calendarYear!, s.calendarMonth!);

const worksOn = (s: ScaleRecord, emp: Employee) =>
  slotsOf(s).map((slot) => Boolean(getCellForSlot(emp, slot)?.working));

const staffPerDay = (s: ScaleRecord) =>
  slotsOf(s).map(
    (slot) => s.employees.filter((e) => getCellForSlot(e, slot)?.working).length
  );

/** Datas do mês com alguma meia hora de operação sem ninguém (ignora o dia 1º). */
function daysWithEmptyHours(s: ScaleRecord): string[] {
  const slots = slotsOf(s);
  const covers = (emp: Employee, dayIdx: number, minute: number) => {
    const cell = dayIdx >= 0 ? getCellForSlot(emp, slots[dayIdx]) : undefined;
    if (!cell?.working) return false;
    const start = timeToMinutes(cell.start);
    let end = timeToMinutes(cell.end);
    if (end <= start) end += 1440;
    return minute >= start && minute < end;
  };
  return slots
    .filter((slot, d) => {
      const op = s.operation[slot.dowIdx];
      if (!op.active || d === 0) return false;
      const open = timeToMinutes(op.open);
      let close = timeToMinutes(op.close);
      if (close <= open) close += 1440;
      for (let m = open; m < close; m += 30) {
        const covered = s.employees.some(
          (e) => covers(e, d, m) || covers(e, d - 1, m + 1440)
        );
        if (!covered) return true;
      }
      return false;
    })
    .map((slot) => slot.dateBr);
}

const alertIds = (s: ScaleRecord) =>
  calculateScaleMetrics(s)
    .alerts.filter((a) => a.severity !== 'info')
    .map((a) => `${a.id}: ${a.detail}`);

test('5x2: 2 folgas em toda semana de segunda a domingo, em 24 meses', () => {
  for (const year of [2027, 2028]) {
    for (let month = 1; month <= 12; month++) {
      for (const activityType of ['commerce', 'general'] as const) {
        const s = build(6, { calendarYear: year, calendarMonth: month, activityType });
        s.employees.forEach((emp) => {
          getCalendarWeeks(year, month).forEach(({ slots, label }) => {
            const worked = slots.filter((x) => getCellForSlot(emp, x)?.working);
            assert.ok(worked.length <= 5, `${emp.name} ${year} ${label}`);
          });
        });
        assert.deepEqual(alertIds(s), [], `${month}/${year} ${activityType}`);
      }
    }
  }
});

test('5x2: folgas, domingos e dias seguidos continuam certos na virada do mês', () => {
  for (const activityType of ['commerce', 'general'] as const) {
    const days: { works: boolean; dow: number }[][] = Array.from({ length: 6 }, () => []);
    for (let i = 0; i < 24; i++) {
      const s = build(
        6,
        { calendarYear: 2027 + Math.floor(i / 12), calendarMonth: (i % 12) + 1, activityType },
        (emp, idx) => {
          emp.art386 = idx % 2 === 1;
        }
      );
      const slots = slotsOf(s);
      s.employees.forEach((emp, e) =>
        worksOn(s, emp).forEach((works, d) => days[e].push({ works, dow: slots[d].dowIdx }))
      );
    }
    days.forEach((list, e) => {
      let streak = 0;
      let sundayStreak = 0;
      let worked = 0;
      const frequency = e % 2 === 1 ? 2 : activityType === 'commerce' ? 3 : 4;
      list.forEach(({ works, dow }) => {
        if (dow === 0) worked = 0;
        if (works) worked++;
        streak = works ? streak + 1 : 0;
        assert.ok(streak <= 6, `${streak} dias seguidos`);
        assert.ok(worked <= 5, `${worked} dias na semana`);
        if (dow === 6) {
          sundayStreak = works ? sundayStreak + 1 : 0;
          assert.ok(sundayStreak < frequency, `${sundayStreak} domingos seguidos`);
        }
      });
    });
  }
});

test('férias: não escala o ausente e a equipe cobre o mínimo', () => {
  const s = build(5, {
    absences: [
      { id: 'a', employeeId: 'e0', startDate: '2027-01-01', endDate: '2027-01-31', type: 'vacation' },
      { id: 'b', employeeId: 'e1', startDate: '2027-01-13', endDate: '2027-01-14', type: 'medical' },
    ],
  });
  s.employees.forEach((emp) =>
    slotsOf(s).forEach((slot) => {
      if (getEmployeeAbsenceOnDate(s, emp.id, slot.dateIso)) {
        assert.equal(getCellForSlot(emp, slot)?.working, false);
      }
    })
  );
  slotsOf(s).forEach((slot, d) =>
    assert.ok(staffPerDay(s)[d] >= s.operation[slot.dowIdx].minStaff, slot.dateBr)
  );
  assert.deepEqual(daysWithEmptyHours(s), []);
  const calc = calculateScaleMetrics(s);
  assert.equal(calc.employeeRows[0].absentDaysInMonth, 31);
  assert.equal(calc.employeeRows[0].monthlyRestOk, true);
});

test('mínimo por dia vale mais que a folga preferida', () => {
  const s = build(4, {}, (emp) => {
    emp.preferredRestDay = 'mon';
  });
  const staff = staffPerDay(s);
  slotsOf(s).forEach((slot, d) =>
    assert.ok(staff[d] >= s.operation[slot.dowIdx].minStaff, slot.dateBr)
  );
});

test('folga preferida é atendida quando a equipe permite', () => {
  const s = build(6, {}, (emp, i) => {
    if (i === 0) emp.preferredRestDay = 'wed';
  });
  slotsOf(s)
    .filter((slot) => slot.dayKey === 'wed')
    .forEach((slot) =>
      assert.equal(getCellForSlot(s.employees[0], slot)?.working, false)
    );
});

test('mínimo por cargo é respeitado', () => {
  const s = build(
    8,
    { roleRequirements: [{ id: 'r', role: 'Caixa', minStaffPerDay: 1 }] },
    (emp, i) => {
      emp.role = i >= 6 ? 'Caixa' : 'Operacional';
    }
  );
  slotsOf(s).forEach((slot) =>
    assert.ok(
      s.employees.some((e) => e.role === 'Caixa' && getCellForSlot(e, slot)?.working),
      slot.dateBr
    )
  );
});

test('equipe insuficiente gera alerta com as datas', () => {
  const operation = getPresetOperation('mon_sun').map((o) => ({ ...o, minStaff: 5 }));
  const calc = calculateScaleMetrics(build(4, { operation }));
  assert.ok(calc.alerts.some((a) => a.id === 'min-staff-days'));
});

test('12x36: plantões de 12h, dia sim dia não, cobrindo 24h inclusive na virada', () => {
  let previous: boolean[] | null = null;
  for (let month = 1; month <= 12; month++) {
    const s = build(8, {
      calendarMonth: month,
      scaleModel: '12x36',
      operation: getPresetOperation('regime_24x7'),
    });
    s.employees.forEach((emp) => {
      slotsOf(s).forEach((slot) => {
        const cell = getCellForSlot(emp, slot);
        if (!cell?.working) return;
        const length =
          (timeToMinutes(cell.end) - timeToMinutes(cell.start) + 1440) % 1440;
        assert.equal(length, 720);
      });
    });
    assert.deepEqual(daysWithEmptyHours(s), []);
    assert.ok(staffPerDay(s).every((n) => n === 4));
    s.employees.forEach((emp, e) => {
      const row = worksOn(s, emp);
      row.forEach((works, d) => d > 0 && assert.notEqual(works, row[d - 1]));
      if (previous) assert.notEqual(row[0], previous[e]);
    });
    previous = s.employees.map((emp) => worksOn(s, emp).at(-1)!);
  }
});

test('12x36: horas são apuradas pela média do mês', () => {
  const s = build(4, {
    scaleModel: '12x36',
    operation: getPresetOperation('regime_24x7'),
  });
  const overtime = calculateScaleMetrics(s).alerts.filter((a) => a.id.startsWith('he-'));
  // Em 31 dias: 16 plantões (192h) passam do teto de 186h; 15 plantões (180h) não.
  assert.equal(overtime.length, 2);
  assert.match(overtime[0].detail, /\+6h00/);
});

test('24x48 gera plantões de 24h com 3 equipes', () => {
  const s = build(6, {
    scaleModel: '24x48',
    operation: getPresetOperation('regime_24x7'),
  });
  assert.ok(staffPerDay(s).every((n) => n === 2));
  assert.deepEqual(daysWithEmptyHours(s), []);
});

test('estagiário e restrição noturna: até 6h por dia e nada entre 22h e 5h', () => {
  const s = build(
    8,
    { operation: getPresetOperation('regime_24x7') },
    (emp, i) => {
      if (i === 0) emp.contractType = 'intern';
      if (i === 1) emp.restrictNightShift = true;
    }
  );
  assert.deepEqual(
    calculateScaleMetrics(s).alerts.filter((a) => a.id.startsWith('contract')),
    []
  );
});

test('todos os modelos: sem interjornada menor que 11h nem mais de 6 dias seguidos', () => {
  const models = ['5x2', '4x3', '4x2', '5x1', '6x2', '6x1'] as const;
  const presets = ['mon_sun', 'mon_sat', 'regime_8x5', 'regime_24x7', 'night_ops'] as const;
  for (const scaleModel of models) {
    for (const preset of presets) {
      for (const n of [1, 3, 7, 12]) {
        for (let month = 1; month <= 12; month++) {
          const s = build(n, {
            scaleModel,
            calendarMonth: month,
            operation: getPresetOperation(preset),
          });
          const bad = calculateScaleMetrics(s).alerts.filter((a) =>
            /^(inter|streak|days|sun|rest30)-/.test(a.id)
          );
          assert.deepEqual(bad, [], `${scaleModel} ${preset} ${n} ${month}`);
        }
      }
    }
  }
});

test('alerta quando um ajuste manual tira uma folga da semana', () => {
  const s = build(4);
  const week = getCalendarWeeks(2027, 1)[1];
  week.slots.forEach((slot) => {
    s.employees[0].weeks[slot.weekIdx][slot.dayKey].working = slot.dowIdx !== 6;
  });
  assert.ok(calculateScaleMetrics(s).alerts.some((a) => a.id === 'days-e0-1'));
});

test('Revezar Domingos não cria semana com folga a menos', () => {
  const s = build(4);
  const balanced = { ...s, employees: balanceSundaysForScale(s)! };
  assert.deepEqual(
    calculateScaleMetrics(balanced).alerts.filter((a) => /^(days|sun)-/.test(a.id)),
    []
  );
});
