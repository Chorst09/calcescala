import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { after, test } from 'node:test';
import { createApp } from '../server/app';
import { Store } from '../server/store';
import { createDefaultScaleRecord } from '../src/constants/wfmRules';
import type { ScaleChanges, StoredScale } from '../src/types/api';

const PASSWORD = 'senha-do-rh-123';
const closers: (() => void)[] = [];
after(() => closers.forEach((close) => close()));

/** Um navegador: guarda o cookie entre os pedidos. */
class Client {
  cookie = '';
  constructor(private base: string) {}

  async call<T = Record<string, never>>(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = { 'X-CalcEscala': '1' }
  ): Promise<{ status: number; body: T; setCookie: string }> {
    const res = await fetch(`${this.base}/api${path}`, {
      method,
      headers: {
        ...headers,
        'Content-Type': 'application/json',
        Cookie: this.cookie,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const setCookie = res.headers.get('set-cookie') ?? '';
    if (setCookie) this.cookie = setCookie.split(';')[0];
    return { status: res.status, body: (await res.json()) as T, setCookie };
  }
}

async function start() {
  const store = new Store(':memory:');
  const app = createApp({ store, setupCode: 'abcd-efgh', secureCookie: true });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  closers.push(() => {
    server.closeAllConnections();
    server.close();
    store.close();
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { store, client: () => new Client(base) };
}

async function startWithAdmin() {
  const { store, client } = await start();
  const admin = client();
  const res = await admin.call('POST', '/setup', {
    code: 'ABCD-efgh',
    name: 'Rita do RH',
    email: 'Rita@Empresa.com.br',
    password: PASSWORD,
  });
  assert.equal(res.status, 200);
  return { store, client, admin };
}

/** Cria a conta e faz o primeiro acesso, com a troca da senha provisória. */
async function addAssistant(admin: Client, client: () => Client) {
  const created = await admin.call<{ user: { id: string }; password: string }>(
    'POST',
    '/users',
    { name: 'Ana', email: 'ana@empresa.com.br', role: 'assistant' }
  );
  const ana = client();
  const credentials = {
    email: 'ana@empresa.com.br',
    password: created.body.password,
  };
  assert.equal((await ana.call('POST', '/login', credentials)).status, 200);
  assert.equal((await ana.call('GET', '/scales')).status, 403);
  const changed = await ana.call('POST', '/password', {
    current: created.body.password,
    next: 'senha-da-ana-123',
  });
  assert.equal(changed.status, 200);
  return { ana, id: created.body.user.id };
}

test('sem login, nenhum dado sai do servidor', async () => {
  const { client } = await startWithAdmin();
  const visitor = client();
  for (const path of ['/scales', '/records/generated', '/users']) {
    assert.equal((await visitor.call('GET', path)).status, 401, path);
  }
  const scale = createDefaultScaleRecord();
  const put = await visitor.call('PUT', `/scales/${scale.id}`, {
    scale,
    baseVersion: null,
  });
  assert.equal(put.status, 401);
});

test('a primeira conta exige o código e só pode ser criada uma vez', async () => {
  const { client, store } = await start();
  const fields = { name: 'X', email: 'x@y.com', password: PASSWORD };
  const wrong = await client().call('POST', '/setup', { ...fields, code: 'errado' });
  assert.equal(wrong.status, 401);
  assert.equal(store.countUsers(), 0);
  const right = await client().call('POST', '/setup', {
    ...fields,
    code: 'abcd-efgh',
  });
  assert.equal(right.status, 200);
  assert.match(right.setCookie, /HttpOnly/);
  assert.match(right.setCookie, /Secure/);
  assert.match(right.setCookie, /SameSite=Strict/);
  const again = await client().call('POST', '/setup', {
    ...fields,
    email: 'z@y.com',
    code: 'abcd-efgh',
  });
  assert.equal(again.status, 409);
});

test('login: senha errada é recusada e as tentativas têm limite', async () => {
  const { client } = await startWithAdmin();
  const login = (password: string) =>
    client().call('POST', '/login', { email: 'rita@empresa.com.br', password });
  assert.equal((await login(PASSWORD)).status, 200);
  for (let i = 0; i < 10; i++) assert.equal((await login('errada')).status, 401);
  assert.equal((await login(PASSWORD)).status, 429);
});

test('pedido de outro site, sem o cabeçalho próprio, é recusado', async () => {
  const { admin } = await startWithAdmin();
  assert.equal((await admin.call('POST', '/logout', {}, {})).status, 403);
});

test('assistente usa as escalas, mas não gerencia contas', async () => {
  const { admin, client } = await startWithAdmin();
  const { ana, id } = await addAssistant(admin, client);
  assert.equal((await ana.call('GET', '/scales')).status, 200);
  assert.equal((await ana.call('GET', '/users')).status, 403);
  const promote = await ana.call('PATCH', `/users/${id}`, { role: 'admin' });
  assert.equal(promote.status, 403);
});

test('tirar o acesso encerra a sessão aberta', async () => {
  const { admin, client } = await startWithAdmin();
  const { ana, id } = await addAssistant(admin, client);
  await admin.call('PATCH', `/users/${id}`, { active: false });
  assert.equal((await ana.call('GET', '/scales')).status, 401);
  const login = await client().call('POST', '/login', {
    email: 'ana@empresa.com.br',
    password: 'senha-da-ana-123',
  });
  assert.equal(login.status, 401);
});

test('o RH não consegue tirar o próprio acesso', async () => {
  const { admin, store } = await startWithAdmin();
  const { id } = store.listUsers()[0];
  for (const fields of [{ active: false }, { role: 'assistant' }]) {
    assert.equal((await admin.call('PATCH', `/users/${id}`, fields)).status, 400);
  }
});

test('gravar por cima da versão de outra pessoa é recusado', async () => {
  const { admin, client } = await startWithAdmin();
  const { ana } = await addAssistant(admin, client);
  const scale = createDefaultScaleRecord({ scaleName: 'Recepção' });
  const put = (who: Client, scaleName: string, baseVersion: number | null) =>
    who.call<StoredScale & { current: StoredScale }>(
      'PUT',
      `/scales/${scale.id}`,
      { scale: { ...scale, scaleName }, baseVersion }
    );

  assert.equal((await put(admin, 'Recepção', null)).body.version, 1);
  assert.equal((await put(ana, 'Recepção da Ana', 1)).body.version, 2);
  const late = await put(admin, 'Recepção da Rita', 1);
  assert.equal(late.status, 409);
  assert.equal(late.body.current.updatedBy, 'Ana');
  assert.equal(late.body.current.data.scaleName, 'Recepção da Ana');
  assert.equal((await put(admin, 'Recepção da Rita', 2)).body.version, 3);
});

test('a sincronização traz só o que mudou, inclusive exclusões', async () => {
  const { admin } = await startWithAdmin();
  const a = createDefaultScaleRecord({ id: 'a' });
  const b = createDefaultScaleRecord({ id: 'b' });
  for (const scale of [a, b]) {
    await admin.call('PUT', `/scales/${scale.id}`, { scale, baseVersion: null });
  }
  const since = async (rev: number) =>
    (await admin.call<ScaleChanges>('GET', `/scales?since=${rev}`)).body;

  const first = await since(0);
  assert.deepEqual(first.scales.map((s) => s.id), ['a', 'b']);
  assert.deepEqual((await since(first.rev)).scales, []);
  await admin.call('DELETE', '/scales/a');
  const next = await since(first.rev);
  assert.deepEqual(next.scales.map((s) => [s.id, s.deleted]), [['a', true]]);
  assert.deepEqual((await since(0)).scales.map((s) => s.id), ['b']);

  // Quem editava a escala excluída pode trazê-la de volta.
  const revived = await admin.call<StoredScale>('PUT', '/scales/a', {
    scale: a,
    baseVersion: null,
  });
  assert.equal(revived.body.deleted, false);
});
