import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { Store } from '../server/store';
import { createDefaultScaleRecord } from '../src/constants/wfmRules';
import {
  type ConflictChoice,
  type ScaleConflict,
  WfmDatabaseService,
} from '../src/db/wfmDatabase';
import type { SharedScale } from '../src/types/api';
import type { ScaleRecord } from '../src/types/wfm';

let store: Store;
let puts: SharedScale[];
let offline: boolean;

// O banco é o de verdade; só a camada HTTP é trocada por chamadas diretas.
beforeEach(() => {
  store = new Store(':memory:');
  puts = [];
  offline = false;
  globalThis.fetch = (async (input: string, init: RequestInit) => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    if (offline) throw new TypeError('fetch failed');
    const url = new URL(input, 'http://teste');
    if (init.method === 'GET') {
      return Response.json({
        rev: store.getRev(),
        scales: store.listScalesSince(Number(url.searchParams.get('since'))),
      });
    }
    const { scale, baseVersion } = JSON.parse(String(init.body));
    const result = store.putScale(scale, baseVersion, 'Ana');
    if (!result.ok) {
      return Response.json({ current: result.current }, { status: 409 });
    }
    puts.push(scale);
    return Response.json(result.stored);
  }) as typeof fetch;
});

function connect(answer: ConflictChoice = 'theirs') {
  const db = new WfmDatabaseService();
  const conflicts: ScaleConflict[] = [];
  let dirtyId = '';
  db.setHooks({
    isDirty: (id) => id === dirtyId,
    resolveConflict: async (conflict) => {
      conflicts.push(conflict);
      return answer;
    },
  });
  return { db, conflicts, setDirty: (id: string) => (dirtyId = id) };
}

const recepcao = (): ScaleRecord =>
  createDefaultScaleRecord({ id: 'r', scaleName: 'Recepção' });

test('alterações rápidas não geram conflito consigo mesmas e a última vale', async () => {
  const { db, conflicts } = connect();
  const scale = recepcao();
  await Promise.all(
    ['R', 'Re', 'Rec', 'Rece'].map((scaleName) =>
      db.saveScale({ ...scale, scaleName })
    )
  );
  assert.equal(conflicts.length, 0);
  assert.equal(store.findScale('r')?.data.scaleName, 'Rece');
  assert.equal(puts.length, 2);
});

test('gravar sem mudança, ou só com o tema trocado, não cria versão nova', async () => {
  const { db } = connect();
  const saved = await db.saveScale(recepcao());
  await db.saveScale({ ...saved, darkMode: true, activeWeek: 2 });
  assert.equal(store.findScale('r')?.version, 1);
  assert.ok(!('darkMode' in puts[0]));
});

test('uma pessoa recebe o que a outra gravou', async () => {
  const ana = connect();
  const rita = connect();
  const saved = await ana.db.saveScale(recepcao());
  assert.equal(await rita.db.sync(), true);
  assert.equal(rita.db.getScale('r')?.scaleName, 'Recepção');
  await ana.db.saveScale({ ...saved, scaleName: 'Portaria' });
  await rita.db.sync();
  assert.equal(rita.db.getScale('r')?.scaleName, 'Portaria');
  await rita.db.saveScale({ ...rita.db.getScale('r')!, scaleName: 'Hall' });
  assert.equal(rita.conflicts.length, 0);
});

for (const answer of ['mine', 'theirs'] as const) {
  test(`conflito: a escolha "${answer}" decide o que fica no banco`, async () => {
    const ana = connect();
    const rita = connect(answer);
    const saved = await ana.db.saveScale(recepcao());
    await rita.db.sync();
    const editing = { ...rita.db.getScale('r')!, scaleName: 'Da Rita' };
    rita.setDirty('r');
    await ana.db.saveScale({ ...saved, scaleName: 'Da Ana' });

    // A sincronização não pode esconder o conflito de quem está editando.
    assert.equal(await rita.db.sync(), false);
    const outcome = await rita.db.saveScaleWithOutcome(editing);
    assert.equal(rita.conflicts.length, 1);
    assert.equal(rita.conflicts[0].updatedBy, 'Ana');
    const expected = answer === 'mine' ? 'Da Rita' : 'Da Ana';
    assert.equal(outcome.replaced, answer === 'theirs');
    assert.equal(outcome.scale.scaleName, expected);
    assert.equal(store.findScale('r')?.data.scaleName, expected);
  });
}

test('sem conexão a gravação falha, e tentar de novo grava', async () => {
  const { db } = connect();
  const scale = recepcao();
  offline = true;
  await assert.rejects(db.saveScale(scale), /Sem conexão/);
  offline = false;
  await db.saveScale(scale);
  assert.equal(store.findScale('r')?.version, 1);
});

test('editar uma escala excluída por outra pessoa pergunta antes de recriar', async () => {
  const { db, conflicts } = connect('mine');
  const saved = await db.saveScale(recepcao());
  store.deleteScale('r', 'Ana');
  await db.saveScale({ ...saved, scaleName: 'Continua' });
  assert.equal(conflicts[0].deleted, true);
  assert.equal(store.findScale('r')?.deleted, false);
});
