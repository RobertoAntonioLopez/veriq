import { pbkdf2, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(pbkdf2);
const iterations = 600_000;
const algorithm = 'sha256';
const keyLength = 32;
const dummyHash = 'pbkdf2-sha256$600000$' + '0'.repeat(32) + '$' + '0'.repeat(64);

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await derive(password, salt, iterations, keyLength, algorithm);
  return `pbkdf2-sha256$${iterations}$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export async function verifyPassword(password, storedHash = dummyHash) {
  const fields = /^pbkdf2-sha256\$600000\$([a-f0-9]{32})\$([a-f0-9]{64})$/.exec(storedHash);
  if (!fields) return false;
  const [, salt, hash] = fields;
  const candidate = await derive(password, Buffer.from(salt, 'hex'), iterations, keyLength, algorithm);
  return timingSafeEqual(candidate, Buffer.from(hash, 'hex'));
}
