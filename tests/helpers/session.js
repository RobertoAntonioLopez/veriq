import { randomBytes, randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';

export const auth = {
  secret: randomBytes(32).toString('hex'),
  inviteCode: randomBytes(32).toString('hex'),
  secure: false,
};

export async function signedCookie({ expired = false, secret = auth.secret } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuer('veriq')
    .setAudience('veriq-workspace')
    .setSubject(randomUUID())
    .setIssuedAt(now - 60)
    .setExpirationTime(expired ? now - 1 : now + 3600)
    .sign(Buffer.from(secret, 'hex'));
  return `veriq_session=${token}`;
}
