import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const options = { N: 16_384, r: 8, p: 5, maxmem: 32 * 1024 * 1024 };
const keyLength = 32;
const format = 'scrypt$16384$8$5';
const dummyHash = format + '$' + '0'.repeat(32) + '$' + '0'.repeat(64);

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await derive(password, salt, keyLength, options);
  return `${format}$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export async function verifyPassword(password, storedHash = dummyHash) {
  const fields = /^scrypt\$16384\$8\$5\$([a-f0-9]{32})\$([a-f0-9]{64})$/.exec(storedHash);
  if (!fields) return false;
  const [, salt, hash] = fields;
  const candidate = await derive(password, Buffer.from(salt, 'hex'), keyLength, options);
  return timingSafeEqual(candidate, Buffer.from(hash, 'hex'));
}
