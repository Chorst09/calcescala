import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createDefaultScaleRecord,
  createEmployeeObject,
} from '../src/constants/wfmRules';
import { normalizeScale } from '../src/db/normalizeScale';
import type { ScaleRecord } from '../src/types/wfm';
import { getCellForSlot } from '../src/utils/calendarWeeks';
import { buildMonthGrid } from '../src/utils/monthGrid';
import { buildMonthSummary, buildMonthSummaryCsv } from '../src/utils/monthSummary';
import { buildIndividualSchedulesPdf } from '../src/utils/pdfExporter';
import {
  applyDayChanges,
  findPreviousMonth,
  generateScale,
  getGenerationStatus,
  getManualEdits,
  getMonthBoundaryAlerts,
  getNewProblems,
  getScaleSlots,
  getScheduleAlerts,
  openMonth,
  setDayCell,
  suggestCover,
} from '../src/utils/scaleWorkflow';
import { calculateScaleMetrics } from '../src/utils/wfmEngine';

function team(
  count: number,
  year: number,
  month: number,
  overrides: Partial<ScaleRecord> = {}
): ScaleRecord {
  return createDefaultScaleRecord({
    calendarYear: year,
    calendarMonth: month,
    employees: Array.from({ length: count }, (_, i) => ({
      ...createEmployeeObject(i, 2200),
      id: `e${i}`,
      name: `Pessoa ${i}`,
    })),
    ...overrides,
  });
}

const works = (s: ScaleRecord, e: number, day: number) =>
  Boolean(getCellForSlot(s.employees[e], getScaleSlots(s)[day - 1])?.working);

const closeHoliday = (s: ScaleRecord, date: string): ScaleRecord => ({
  ...s,
  holidays: s.holidays!.map((h) => (h.date === date ? { ...h, closed: true } : h)),
});

test('feriado sem expediente: ninguém trabalha e as folgas da semana continuam', () => {
  const open = generateScale(team(6, 2026, 12));
  const s = generateScale(closeHoliday(team(6, 2026, 12), '2026-12-25'));
  const day = buildMonthGrid(s).staff[24];
  assert.deepEqual(day, { count: 0, min: 0 });
  assert.equal(buildMonthGrid(s).rows[0].cells[24].kind, 'closed');
  s.employees.forEach((_, e) => {
    // Semana de 21 a 27/12: 2 folgas além do feriado.
    const worked = [21, 22, 23, 24, 25, 26, 27].filter((d) => works(s, e, d));
    assert.ok(worked.length <= 4, `${worked}`);
  });
  assert.deepEqual(getScheduleAlerts(calculateScaleMetrics(s).alerts), []);
  assert.equal(getGenerationStatus(s), 'current');
  assert.equal(getGenerationStatus(closeHoliday(open, '2026-12-25')), 'outdated');
});

test('virada do mês: respeita o que foi trabalhado no mês anterior', () => {
  for (let start = 1; start <= 11; start++) {
    let previous = generateScale(team(6, 2027, start, { id: 'a' }));
    // Ajustes à mão no fim do mês: a pessoa 0 trabalhou os últimos 5 dias, até tarde.
    getScaleSlots(previous)
      .slice(-5)
      .forEach((slot) => {
        previous = setDayCell(previous, 'e0', slot, {
          working: true,
          start: '13:36',
          end: '23:00',
        });
      });
    const blank = openMonth(previous, [previous], 2027, start + 1);
    assert.equal(findPreviousMonth(blank, [previous, blank])?.id, 'a');
    const next = generateScale(blank, { previous });
    // Só sobra problema que já estava todo dentro do mês anterior.
    const alerts = getMonthBoundaryAlerts(next, previous).filter(
      (a) => a.id !== 'boundary-week-e0'
    );
    assert.deepEqual(alerts, [], `virada ${start}/2027`);
    assert.deepEqual(
      getScheduleAlerts(calculateScaleMetrics(next).alerts),
      [],
      `mês ${start + 1}/2027`
    );
  }
});

test('gerar de novo mantendo ajustes: dias mexidos ficam, o resto se reorganiza', () => {
  let s = generateScale(team(6, 2027, 1));
  const slots = getScaleSlots(s);
  const workDay = slots.find((x) => works(s, 0, x.dayOfMonth) && x.dowIdx === 2)!;
  const restDay = slots.find((x) => !works(s, 1, x.dayOfMonth) && x.dowIdx < 5)!;
  s = setDayCell(s, 'e0', workDay, { working: false, start: '08:00', end: '17:24' });
  s = setDayCell(s, 'e1', restDay, { working: true, start: '10:00', end: '19:24' });
  assert.equal(getManualEdits(s).size, 2);

  const kept = generateScale(
    { ...s, employees: s.employees.map((e, i) => (i === 3 ? { ...e, preferredRestDay: 'wed' as const } : e)) },
    { keepEdits: true }
  );
  assert.equal(works(kept, 0, workDay.dayOfMonth), false);
  const cell = getCellForSlot(kept.employees[1], restDay)!;
  assert.deepEqual([cell.working, cell.start, cell.end], [true, '10:00', '19:24']);
  assert.deepEqual(getScheduleAlerts(calculateScaleMetrics(kept).alerts), []);
  // Continuam reconhecidos como ajustes na geração seguinte.
  assert.equal(getManualEdits(kept).get('e0')?.has(workDay.dateIso), true);
  assert.equal(getManualEdits(generateScale(kept, { keepEdits: true })).size, 2);
  assert.equal(getManualEdits(generateScale(kept)).size, 0);
});

test('12x36 também mantém os ajustes', () => {
  let s = generateScale(team(4, 2027, 1, { scaleModel: '12x36' }));
  const slot = getScaleSlots(s)[9];
  const was = works(s, 0, 10);
  s = setDayCell(s, 'e0', slot, { working: !was, start: '08:00', end: '20:00' });
  assert.equal(works(generateScale(s, { keepEdits: true }), 0, 10), !was);
});

test('admissão e desligamento no meio do mês', () => {
  const base = team(6, 2027, 1);
  base.employees[0].admissionDate = '2027-01-11';
  base.employees[1].terminationDate = '2027-01-15';
  const s = generateScale(normalizeScale(base));
  for (let d = 1; d <= 31; d++) {
    if (d < 11) assert.equal(works(s, 0, d), false);
    if (d > 15) assert.equal(works(s, 1, d), false);
  }
  assert.ok(works(s, 0, 11) || works(s, 0, 12) || works(s, 0, 13));
  assert.equal(buildMonthGrid(s).rows[0].cells[0].kind, 'inactive');
  const february = openMonth(s, [s], 2027, 2);
  assert.deepEqual(
    february.employees.map((e) => e.id),
    ['e0', 'e2', 'e3', 'e4', 'e5']
  );
});

test('datas de admissão antigas não marcam a escala como desatualizada', () => {
  const s = generateScale(team(4, 2027, 1));
  const without = {
    ...s,
    employees: s.employees.map((e) => ({ ...e, admissionDate: undefined })),
  };
  assert.equal(getGenerationStatus(without), 'current');
});

test('avisa o problema antes de salvar e indica quem pode cobrir', () => {
  const s = generateScale(team(6, 2027, 1));
  const slots = getScaleSlots(s);
  const rest = slots.filter((x) => x.dayOfMonth > 4 && x.dayOfMonth < 11 && !works(s, 0, x.dayOfMonth));
  const extra = setDayCell(s, 'e0', rest[0], { working: true, start: '08:00', end: '17:24' });
  assert.ok(getNewProblems(s, extra).some((a) => a.id.startsWith('days-e0')));
  assert.deepEqual(getNewProblems(s, s), []);

  const slot = slots.find((x) => works(s, 0, x.dayOfMonth) && !works(s, 1, x.dayOfMonth))!;
  const covers = suggestCover(s, slot, s.employees[0]);
  assert.ok(covers.some((c) => c.employee.id === 'e1'));
  assert.ok(covers.every((c) => !works(s, Number(c.employee.id.slice(1)), slot.dayOfMonth)));
  // Na 5x2, cobrir sem trocar tiraria uma folga: a sugestão inverte outro dia.
  const swap = covers.find((c) => c.swapSlot && c.problems.length === 0)!;
  assert.ok(swap);
  const swapped = applyDayChanges(s, swap.changes);
  assert.equal(works(swapped, 0, slot.dayOfMonth), false);
  assert.equal(works(swapped, 0, swap.swapSlot!.dayOfMonth), true);
  assert.deepEqual(getScheduleAlerts(calculateScaleMetrics(swapped).alerts), []);
  assert.deepEqual(buildMonthGrid(swapped).staff, buildMonthGrid(s).staff);
  const counts = covers.map((c) => c.problems.length);
  assert.deepEqual(counts, [...counts].sort((a, b) => a - b));
});

test('resumo do mês soma os dias 29 a 31, feriados e ausências', () => {
  const base = team(4, 2027, 1, {
    scaleModel: '12x36',
    operation: createDefaultScaleRecord().operation.map((o) => ({
      ...o, open: '19:00', close: '07:00', minStaff: 1,
    })),
    absences: [
      { id: 'a', employeeId: 'e3', type: 'vacation', startDate: '2027-01-01', endDate: '2027-01-10' },
    ],
  });
  base.employees[0].name = '=SOMA(A1)';
  const s = generateScale(base);
  const calc = calculateScaleMetrics(s);
  const rows = buildMonthSummary(s, calc);
  rows.forEach((r) => {
    assert.equal(r.workedMins, r.workedDays * 720);
    assert.equal(r.nightMins, r.workedDays * 420);
    assert.equal(r.workedDays + r.restDays + r.absences.vacation, 31);
  });
  const sixteen = rows.find((r) => r.workedDays === 16)!;
  assert.equal(sixteen.overtimeMins, 360);
  assert.equal(rows[3].absences.vacation, 10);
  assert.equal(
    rows.filter((r) => r.holidaysPaid.includes('01/01')).length,
    buildMonthGrid(s).staff[0].count
  );
  const csv = buildMonthSummaryCsv(s, calc);
  assert.ok(csv.startsWith('\uFEFF"Matrícula";"Nome"'));
  assert.ok(csv.includes(`"'=SOMA(A1)"`));
  assert.equal(csv.trim().split('\r\n').length, 5);
});

test('escalas individuais: uma página por pessoa', () => {
  const s = generateScale(team(5, 2027, 1));
  assert.equal(buildIndividualSchedulesPdf(s).doc.getNumberOfPages(), 5);
});
