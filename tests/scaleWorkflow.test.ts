import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createDefaultScaleRecord,
  createEmployeeObject,
} from '../src/constants/wfmRules';
import type { ScaleRecord } from '../src/types/wfm';
import { buildMonthGrid } from '../src/utils/monthGrid';
import { buildMonthlyPdf } from '../src/utils/monthlyPdf';
import {
  addAbsence,
  createBlankScale,
  generateScale,
  getGenerationStatus,
  getScaleSlots,
  getSeriesId,
  hasManualEdits,
  hasShifts,
  openMonth,
  setDayCell,
} from '../src/utils/scaleWorkflow';

function january(count = 6): ScaleRecord {
  return createDefaultScaleRecord({
    calendarYear: 2027,
    calendarMonth: 1,
    employees: Array.from({ length: count }, (_, i) => ({
      ...createEmployeeObject(i, 2200),
      id: `e${i}`,
    })),
  });
}

const vacation = (startDate: string, endDate: string) => ({
  id: 'a1',
  employeeId: 'e0',
  type: 'vacation' as const,
  startDate,
  endDate,
});

test('avisa quando a escala ficou desatualizada', () => {
  assert.equal(getGenerationStatus(january()), 'empty');
  const scale = generateScale(january());
  assert.equal(getGenerationStatus(scale), 'current');

  const renamed = {
    ...scale,
    employees: scale.employees.map((e) => ({ ...e, name: 'Outro nome' })),
  };
  assert.equal(getGenerationStatus(renamed), 'current');
  assert.equal(
    getGenerationStatus(addAbsence(scale, vacation('2027-01-10', '2027-01-20'))),
    'outdated'
  );
  // Ausência de outro mês não afeta esta grade.
  assert.equal(
    getGenerationStatus(addAbsence(scale, vacation('2027-03-01', '2027-03-20'))),
    'current'
  );
  assert.equal(
    getGenerationStatus({ ...scale, generation: undefined }),
    'outdated'
  );
});

test('ajuste manual muda só aquele dia e é detectado', () => {
  const scale = generateScale(january());
  assert.equal(hasManualEdits(scale), false);
  for (const slot of getScaleSlots(scale)) {
    const edited = setDayCell(scale, 'e1', slot, {
      working: true,
      start: '10:10',
      end: '11:11',
    });
    const before = buildMonthGrid(scale).rows;
    const after = buildMonthGrid(edited).rows;
    after.forEach((row, r) =>
      row.cells.forEach((cell, d) => {
        if (r === 1 && d === slot.dayOfMonth - 1) {
          assert.deepEqual(cell, { kind: 'work', start: '10:10', end: '11:11' });
        } else assert.deepEqual(cell, before[r].cells[d]);
      })
    );
    assert.equal(hasManualEdits(edited), true);
    assert.equal(getGenerationStatus(edited), 'current');
  }
  // Tirar alguém da equipe não conta como ajuste manual.
  const smaller = { ...scale, employees: scale.employees.slice(1) };
  assert.equal(hasManualEdits(smaller), false);
});

test('trocar o mês preserva a escala e os ajustes do mês anterior', () => {
  const jan = generateScale(january());
  const feb = openMonth(jan, [jan], 2027, 2);
  assert.notEqual(feb.id, jan.id);
  assert.equal(getSeriesId(feb), getSeriesId(jan));
  assert.equal(hasShifts(feb), false);
  assert.deepEqual(
    feb.employees.map((e) => e.id),
    jan.employees.map((e) => e.id)
  );
  assert.equal(hasShifts(jan), true);

  // Ida e volta abre os mesmos registros, sem criar cópias.
  const all = [jan, generateScale(feb)];
  assert.equal(openMonth(all[1], all, 2027, 1), jan);
  assert.equal(openMonth(jan, all, 2027, 2), all[1]);
  // Um mês ainda vazio é só movido.
  assert.equal(openMonth(feb, [jan, feb], 2027, 3).id, feb.id);
});

test('a partir de dezembro de 2027 usa o limite de 40 horas', () => {
  const scale = january();
  assert.equal(openMonth(scale, [], 2027, 11).legalStage, 'stage1_standard');
  const dec = openMonth(scale, [], 2027, 12);
  assert.equal(dec.legalStage, 'stage2');
  const jan = openMonth(dec, [], 2028, 1);
  assert.ok(jan.holidays?.some((h) => h.date === '2028-01-01'));
});

test('escala nova começa vazia e no mês seguinte', () => {
  const scale = createBlankScale({
    companyName: 'Empresa',
    scaleName: 'Atendimento',
    scaleUnit: '',
    darkMode: false,
    defaultSalary: 2200,
    today: new Date(2026, 11, 27),
  });
  assert.equal(scale.employees.length, 0);
  assert.equal(scale.calendarYear, 2027);
  assert.equal(scale.calendarMonth, 1);
});

test('PDF do mês não mostra salários', () => {
  const scale = generateScale(
    addAbsence(january(40), vacation('2027-01-10', '2027-01-20'))
  );
  const { doc, fileName } = buildMonthlyPdf(scale);
  const content = doc.output();
  assert.equal(fileName, 'escala_escala_principal_5x2_2027_01.pdf');
  assert.ok(content.includes('Colaborador 40'));
  assert.ok(!content.includes('R$') && !content.includes('2.200'));
});
