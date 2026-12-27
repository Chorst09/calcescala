import fs from 'node:fs';
import path from 'node:path';
import { createApp } from './app';
import { createReadableSecret, hashPassword } from './passwords';
import { Store } from './store';

const BACKUPS_TO_KEEP = 14;

const dataDir = path.resolve(process.env.DATA_DIR ?? 'data');
const backupDir = path.join(dataDir, 'backups');
const setupCodeFile = path.join(dataDir, 'codigo-de-instalacao.txt');

// Salários e senhas: só o usuário que roda o sistema pode ler os arquivos.
process.umask(0o077);
fs.mkdirSync(backupDir, { recursive: true });

const store = new Store(path.join(dataDir, 'calcescala.db'));

function backupDaily(): void {
  const file = path.join(
    backupDir,
    `calcescala-${new Date().toISOString().slice(0, 10)}.db`
  );
  try {
    if (!fs.existsSync(file)) {
      const partial = `${file}.tmp`;
      fs.rmSync(partial, { force: true });
      store.backupTo(partial);
      fs.renameSync(partial, file);
    }
    const old = fs
      .readdirSync(backupDir)
      .filter((name) => /^calcescala-[\d-]+\.db$/.test(name))
      .sort()
      .slice(0, -BACKUPS_TO_KEEP);
    old.forEach((name) => fs.rmSync(path.join(backupDir, name)));
  } catch (err) {
    console.error('Falha no backup diário:', err);
  }
}

function readSetupCode(): string {
  if (store.countUsers() > 0) return '';
  if (!fs.existsSync(setupCodeFile)) {
    fs.writeFileSync(setupCodeFile, `${createReadableSecret()}\n`);
  }
  console.log(`Código para criar a primeira conta: ${setupCodeFile}`);
  return fs.readFileSync(setupCodeFile, 'utf8').trim();
}

/** Saída de emergência para quando ninguém do RH consegue mais entrar. */
async function resetPassword(email: string): Promise<void> {
  const user = store.findUserByEmail(email.trim().toLowerCase());
  if (!user) {
    console.error('Não existe conta com este e-mail.');
    process.exitCode = 1;
    return;
  }
  const password = createReadableSecret();
  store.updateUser(user.id, { name: user.name, role: user.role, active: true });
  store.setPassword(user.id, await hashPassword(password), true);
  console.log(`Senha provisória de ${user.email}: ${password}`);
}

function serve(): void {
  const staticDir = process.env.STATIC_DIR;
  const port = Number(process.env.PORT ?? 3001);
  const app = createApp({
    store,
    staticDir: staticDir ? path.resolve(staticDir) : undefined,
    setupCode: readSetupCode(),
    onSetupDone: () => fs.rmSync(setupCodeFile, { force: true }),
    secureCookie: process.env.NODE_ENV === 'production',
  });
  const server = app.listen(port, '127.0.0.1', (err) => {
    if (err) throw err;
    console.log(`CalcEscala na porta ${port}`);
  });

  backupDaily();
  setInterval(backupDaily, 60 * 60_000).unref();

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      server.close(() => {
        store.close();
        process.exit(0);
      });
      server.closeIdleConnections();
    });
  }
}

const [command, argument] = process.argv.slice(2);
if (command === 'redefinir-senha') {
  await resetPassword(argument ?? '');
  store.close();
} else {
  serve();
}
