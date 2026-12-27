import compression from 'compression';
import express, {
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import fs from 'node:fs';
import path from 'node:path';
import type {
  RecordKind,
  ScaleChanges,
  SessionInfo,
  SessionUser,
  SharedScale,
  UserAccount,
  UserRole,
} from '../src/types/api';
import {
  MIN_PASSWORD_LENGTH,
  createReadableSecret,
  hashPassword,
  verifyPassword,
} from './passwords';
import type { Store, UserWithHash } from './store';

const SESSION_COOKIE = 'calcescala_session';
const FAILURE_WINDOW_MS = 15 * 60_000;
const MAX_FAILURES_PER_ACCOUNT = 10;
const MAX_FAILURES_PER_IP = 50;

export interface AppOptions {
  store: Store;
  /** Pasta com o build do site. Ausente em desenvolvimento e nos testes. */
  staticDir?: string;
  /** Código exigido para criar a primeira conta. */
  setupCode: string;
  onSetupDone?: () => void;
  secureCookie: boolean;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
  }
}

/** Conta tentativas erradas por chave, numa janela de 15 minutos. */
class FailureCounter {
  private failures = new Map<string, { count: number; since: number }>();

  count(key: string): number {
    const entry = this.failures.get(key);
    if (!entry || Date.now() - entry.since > FAILURE_WINDOW_MS) return 0;
    return entry.count;
  }

  add(key: string): void {
    const now = Date.now();
    for (const [k, entry] of this.failures) {
      if (now - entry.since > FAILURE_WINDOW_MS) this.failures.delete(k);
    }
    const entry = this.failures.get(key);
    if (entry) entry.count++;
    else this.failures.set(key, { count: 1, since: now });
  }

  clear(key: string): void {
    this.failures.delete(key);
  }
}

function toSessionUser(user: UserWithHash): SessionUser {
  const { id, name, email, role, mustChangePassword } = user;
  return { id, name, email, role, mustChangePassword };
}

function toAccount({ passwordHash: _, ...account }: UserWithHash): UserAccount {
  return account;
}

function readCookie(req: Request): string {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [name, value] = part.trim().split('=');
    if (name === SESSION_COOKIE) return value ?? '';
  }
  return '';
}

function readText(value: unknown, message: string): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 200) {
    throw new HttpError(400, message);
  }
  return value.trim();
}

function readEmail(value: unknown): string {
  const email = readText(value, 'Informe o e-mail.').toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpError(400, 'Este e-mail não parece válido.');
  }
  return email;
}

function readNewPassword(value: unknown): string {
  if (typeof value !== 'string' || value.length < MIN_PASSWORD_LENGTH) {
    throw new HttpError(
      400,
      `A senha precisa ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`
    );
  }
  if (value.length > 200) throw new HttpError(400, 'A senha é longa demais.');
  return value;
}

function readRole(value: unknown): UserRole {
  if (value !== 'admin' && value !== 'assistant') {
    throw new HttpError(400, 'Perfil inválido.');
  }
  return value;
}

function readScale(value: unknown): SharedScale {
  const scale = value as Partial<SharedScale> | null | undefined;
  if (
    typeof scale?.id !== 'string' ||
    !scale.id ||
    !Array.isArray(scale.employees) ||
    !Array.isArray(scale.operation)
  ) {
    throw new HttpError(400, 'Escala inválida.');
  }
  return scale as SharedScale;
}

function readKind(req: Request): RecordKind {
  const { kind } = req.params;
  if (kind !== 'generated' && kind !== 'snapshot') {
    throw new HttpError(404, 'Registro não encontrado.');
  }
  return kind;
}

export function createApp(options: AppOptions): express.Express {
  const { store, staticDir, setupCode, onSetupDone, secureCookie } = options;
  const app = express();
  const failures = new FailureCounter();

  app.disable('x-powered-by');
  // O nginx roda na mesma máquina e informa o IP de quem acessa.
  app.set('trust proxy', 'loopback');
  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'same-origin',
    });
    next();
  });
  app.use(compression());

  const cookieOptions = {
    httpOnly: true,
    sameSite: 'strict',
    secure: secureCookie,
    path: '/',
  } as const;

  const startSession = (res: Response, userId: string) => {
    const { token, expiresAt } = store.createSession(userId);
    res.cookie(SESSION_COOKIE, token, { ...cookieOptions, expires: expiresAt });
  };

  const currentUser = (res: Response) => res.locals.user as UserWithHash;

  const sendSession = (res: Response, userId: string) => {
    const user = store.findUser(userId)!;
    res.json({
      user: toSessionUser(user),
      needsSetup: false,
    } satisfies SessionInfo);
  };

  /** Confere um segredo com limite de tentativas por IP, na conta e no total. */
  const guardAttempts = async (
    req: Request,
    account: string,
    check: () => Promise<boolean> | boolean,
    message: string
  ) => {
    const accountKey = `conta:${account} ${req.ip}`;
    const ipKey = `ip:${req.ip}`;
    if (
      failures.count(accountKey) >= MAX_FAILURES_PER_ACCOUNT ||
      failures.count(ipKey) >= MAX_FAILURES_PER_IP
    ) {
      throw new HttpError(
        429,
        'Muitas tentativas erradas. Espere 15 minutos e tente de novo.'
      );
    }
    // Conta antes de conferir, para tentativas simultâneas não furarem o limite.
    failures.add(accountKey);
    failures.add(ipKey);
    if (!(await check())) throw new HttpError(401, message);
    failures.clear(accountKey);
    failures.clear(ipKey);
  };

  const api = express.Router();
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    // Um formulário de outro site não consegue enviar este cabeçalho.
    if (req.method !== 'GET' && req.get('X-CalcEscala') !== '1') {
      throw new HttpError(403, 'Pedido recusado.');
    }
    next();
  });
  api.use(express.json({ limit: '5mb' }));

  api.get('/health', (_req, res) => {
    res.json({ ok: true, users: store.countUsers() > 0 });
  });

  api.get('/session', (req, res) => {
    const user = store.findSessionUser(readCookie(req));
    res.json({
      user: user ? toSessionUser(user) : null,
      needsSetup: store.countUsers() === 0,
    } satisfies SessionInfo);
  });

  api.post('/setup', async (req, res) => {
    const name = readText(req.body?.name, 'Informe o seu nome.');
    const email = readEmail(req.body?.email);
    const password = readNewPassword(req.body?.password);
    const code = readText(req.body?.code, 'Informe o código de instalação.');
    if (store.countUsers() > 0) {
      throw new HttpError(409, 'A primeira conta já foi criada. Entre com ela.');
    }
    await guardAttempts(
      req,
      'setup',
      () => code.toLowerCase() === setupCode,
      'Código de instalação incorreto.'
    );
    const passwordHash = await hashPassword(password);
    // Outra pessoa pode ter terminado a instalação enquanto a senha era calculada.
    if (store.countUsers() > 0) {
      throw new HttpError(409, 'A primeira conta já foi criada. Entre com ela.');
    }
    const user = store.createUser({
      name,
      email,
      role: 'admin',
      passwordHash,
      mustChangePassword: false,
    });
    onSetupDone?.();
    startSession(res, user.id);
    sendSession(res, user.id);
  });

  api.post('/login', async (req, res) => {
    const email = readEmail(req.body?.email);
    const password = String(req.body?.password ?? '').slice(0, 200);
    const user = store.findUserByEmail(email);
    await guardAttempts(
      req,
      email,
      async () =>
        (await verifyPassword(password, user?.passwordHash)) &&
        Boolean(user?.active),
      'E-mail ou senha incorretos.'
    );
    startSession(res, user!.id);
    sendSession(res, user!.id);
  });

  api.post('/logout', (req, res) => {
    store.deleteSession(readCookie(req));
    res.clearCookie(SESSION_COOKIE, cookieOptions);
    res.json({ ok: true });
  });

  // ---- Daqui em diante, só com login ----

  api.use((req, res, next) => {
    const user = store.findSessionUser(readCookie(req));
    if (!user) throw new HttpError(401, 'Entre de novo para continuar.');
    res.locals.user = user;
    next();
  });

  api.post('/password', async (req, res) => {
    const user = currentUser(res);
    const next = readNewPassword(req.body?.next);
    await guardAttempts(
      req,
      user.email,
      () => verifyPassword(String(req.body?.current ?? ''), user.passwordHash),
      'A senha atual está incorreta.'
    ).catch((err) => {
      // 401 aqui faria o site pedir login de novo.
      throw err instanceof HttpError && err.status === 401
        ? new HttpError(400, err.message)
        : err;
    });
    if (next === req.body?.current) {
      throw new HttpError(400, 'A senha nova precisa ser diferente da atual.');
    }
    store.setPassword(user.id, await hashPassword(next), false);
    startSession(res, user.id);
    sendSession(res, user.id);
  });

  api.use((_req, res, next) => {
    if (currentUser(res).mustChangePassword) {
      throw new HttpError(403, 'Crie a sua senha antes de continuar.');
    }
    next();
  });

  api.get('/scales', (req, res) => {
    const since = Math.max(0, Math.trunc(Number(req.query.since) || 0));
    res.json({
      rev: store.getRev(),
      scales: store.listScalesSince(since),
    } satisfies ScaleChanges);
  });

  api.put('/scales/:id', (req, res) => {
    const scale = readScale(req.body?.scale);
    const { baseVersion } = req.body;
    if (
      scale.id !== req.params.id ||
      (baseVersion !== null && !Number.isInteger(baseVersion))
    ) {
      throw new HttpError(400, 'Escala inválida.');
    }
    const result = store.putScale(scale, baseVersion, currentUser(res).name);
    if (result.ok) res.json(result.stored);
    else res.status(409).json({ current: result.current });
  });

  api.delete('/scales/:id', (req, res) => {
    store.deleteScale(req.params.id, currentUser(res).name);
    res.json({ ok: true });
  });

  api.get('/records/:kind', (req, res) => {
    res.json(store.listRecords(readKind(req)));
  });

  api.get('/records/:kind/:id', (req, res) => {
    const record = store.findRecord(readKind(req), req.params.id);
    if (!record) throw new HttpError(404, 'Registro não encontrado.');
    res.json(record);
  });

  api.post('/records/:kind', (req, res) => {
    const kind = readKind(req);
    const summary = req.body?.summary as Record<string, unknown> | undefined;
    const scale = readScale(req.body?.scale);
    const createdAt = summary?.[kind === 'generated' ? 'generatedAt' : 'createdAt'];
    if (
      typeof summary?.id !== 'string' ||
      typeof summary.scaleId !== 'string' ||
      typeof createdAt !== 'string'
    ) {
      throw new HttpError(400, 'Registro inválido.');
    }
    const added = store.addRecord(
      kind,
      { id: summary.id, scaleId: summary.scaleId, createdAt },
      summary,
      scale
    );
    res.json({ added });
  });

  api.delete('/records/:kind/:id', (req, res) => {
    store.deleteRecord(readKind(req), req.params.id);
    res.json({ ok: true });
  });

  // ---- Contas de acesso, só para o RH ----

  api.use('/users', (_req, res, next) => {
    if (currentUser(res).role !== 'admin') {
      throw new HttpError(403, 'Só o RH pode gerenciar as contas.');
    }
    next();
  });

  const findAccount = (req: Request): UserWithHash => {
    const user = store.findUser(String(req.params.id));
    if (!user) throw new HttpError(404, 'Conta não encontrada.');
    return user;
  };

  api.get('/users', (_req, res) => {
    res.json(store.listUsers().map(toAccount));
  });

  api.post('/users', async (req, res) => {
    const name = readText(req.body?.name, 'Informe o nome.');
    const email = readEmail(req.body?.email);
    const role = readRole(req.body?.role);
    const password = createReadableSecret();
    const passwordHash = await hashPassword(password);
    if (store.findUserByEmail(email)) {
      throw new HttpError(409, 'Já existe uma conta com este e-mail.');
    }
    const user = store.createUser({
      name,
      email,
      role,
      passwordHash,
      mustChangePassword: true,
    });
    res.json({ user: toAccount(user), password });
  });

  api.patch('/users/:id', (req, res) => {
    const user = findAccount(req);
    const role = readRole(req.body?.role ?? user.role);
    const active = Boolean(req.body?.active ?? user.active);
    // Garante que sempre sobre uma conta do RH ativa: a de quem está mexendo.
    if (user.id === currentUser(res).id && (role !== 'admin' || !active)) {
      throw new HttpError(400, 'Você não pode tirar o seu próprio acesso.');
    }
    store.updateUser(user.id, {
      name: readText(req.body?.name ?? user.name, 'Informe o nome.'),
      role,
      active,
    });
    res.json(toAccount(store.findUser(user.id)!));
  });

  api.post('/users/:id/password', async (req, res) => {
    const user = findAccount(req);
    if (user.id === currentUser(res).id) {
      throw new HttpError(400, 'Use "Trocar senha" para a sua própria conta.');
    }
    const password = createReadableSecret();
    store.setPassword(user.id, await hashPassword(password), true);
    res.json({ password });
  });

  api.use(() => {
    throw new HttpError(404, 'Endereço não encontrado.');
  });

  app.use('/api', api);

  if (staticDir) {
    app.use(
      express.static(staticDir, {
        setHeaders: (res, file) => {
          const hashed = path
            .relative(staticDir, file)
            .match(/^assets[\\/][^\\/]+-[\w-]{8}\.\w+$/);
          res.setHeader(
            'Cache-Control',
            hashed ? 'public, max-age=31536000, immutable' : 'no-cache'
          );
        },
      })
    );
    const indexHtml = fs.readFileSync(path.join(staticDir, 'index.html'));
    app.use((_req, res) => {
      res.set('Cache-Control', 'no-cache').type('html').send(indexHtml);
    });
  }

  app.use(
    (err: unknown, _req: Request, res: Response, next: NextFunction): void => {
      if (res.headersSent) return next(err);
      if (err instanceof HttpError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      const status = (err as { status?: number } | null)?.status;
      if (status && status >= 400 && status < 500) {
        res.status(status).json({ error: 'Pedido inválido.' });
        return;
      }
      console.error(err);
      res.status(500).json({ error: 'Erro no servidor. Tente de novo.' });
    }
  );

  return app;
}
