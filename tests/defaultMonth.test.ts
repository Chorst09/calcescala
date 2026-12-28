import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { createDefaultScaleRecord } from '../src/constants/wfmRules';
import { normalizeScale } from '../src/db/normalizeScale';

function onDate(year: number, month: number, day: number, run: () => void) {
  mock.timers.enable({ apis: ['Date'], now: new Date(year, month - 1, day, 12) });
  try {
    run();
  } finally {
    mock.timers.reset();
  }
}

test('escala nova nasce no mês atual, com os feriados do ano', () => {
  onDate(2027, 3, 31, () => {
    const s = createDefaultScaleRecord();
    assert.deepEqual([s.calendarYear, s.calendarMonth], [2027, 3]);
    assert.ok(s.holidays!.every((h) => h.date.startsWith('2027-')));
    assert.equal(s.legalStage, 'stage1_standard');
  });
});

test('escala nova a partir de dezembro de 2027 já usa a regra de 40h', () => {
  onDate(2027, 12, 1, () => {
    const s = createDefaultScaleRecord({ legalStage: 'stage1_standard' });
    assert.equal(s.legalStage, 'stage2');
  });
});

test('mês informado e registros antigos sem mês não mudam com a data', () => {
  onDate(2028, 5, 10, () => {
    const chosen = createDefaultScaleRecord({ calendarYear: 2027, calendarMonth: 1 });
    assert.deepEqual([chosen.calendarYear, chosen.calendarMonth], [2027, 1]);
    const old = normalizeScale({ scaleName: 'Antiga' });
    assert.deepEqual([old.calendarYear, old.calendarMonth], [2026, 12]);
    assert.equal(old.legalStage, 'stage1_standard');
  });
});
