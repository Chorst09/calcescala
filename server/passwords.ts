import {
  createHash,
  randomBytes,
  randomInt,
  scrypt,
  timingSafeEqual,
} from 'node:crypto';

const KEY_LENGTH = 64;
const PARAMS = { N: 2 ** 16, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };

export const MIN_PASSWORD_LENGTH = 10;

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize('NFKC'), salt, KEY_LENGTH, PARAMS, (err, key) =>
      err ? reject(err) : resolve(key)
    );
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt);
  return `${salt.toString('base64')}.${key.toString('base64')}`;
}

/** Sem usuário, compara com um hash vazio para o tempo de resposta ser o mesmo. */
export async function verifyPassword(
  password: string,
  stored: string | undefined
): Promise<boolean> {
  const [salt, key] = (stored ?? '.').split('.');
  const expected = Buffer.from(key, 'base64');
  const actual = await derive(password, Buffer.from(salt, 'base64'));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

// Sem caracteres que se confundem ao ditar ou copiar (0/o, 1/l/i).
const READABLE = 'abcdefghjkmnpqrstuvwxyz23456789';

export function createReadableSecret(): string {
  const pick = () => READABLE[randomInt(READABLE.length)];
  return Array.from({ length: 3 }, () =>
    Array.from({ length: 4 }, pick).join('')
  ).join('-');
}

export function createToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
