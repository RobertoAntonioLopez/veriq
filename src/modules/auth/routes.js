import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { requireDatabase } from '../../middleware/require-database.js';
import { HttpError } from '../../utils/http-error.js';
import { hashPassword, verifyPassword } from './passwords.js';
import { requireSameOriginWrite } from './session.js';

function readCredentials(body) {
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = body?.password;
  if (email.length > 254 || !/^[\x21-\x7e]+$/.test(email) || !/^[^@]+@[^@]+\.[^@]+$/.test(email) ||
      typeof password !== 'string' || password.length < 12 || Buffer.byteLength(password) > 256) {
    throw new HttpError(400, 'INVALID_CREDENTIALS', 'Introduce un correo válido y una contraseña de al menos 12 caracteres (máximo 256 bytes).');
  }
  return { email, password };
}

function digest(value) {
  return createHash('sha256').update(value).digest();
}

export function createAuthRouter(database, session, { inviteCode, allowAttempt } = {}) {
  const router = Router();
  const inviteDigest = /^[a-f0-9]{32,128}$/i.test(inviteCode ?? '') ? digest(inviteCode) : null;
  router.use(session.requireConfig, requireSameOriginWrite);

  async function limitAttempts(req, res, next) {
    if (allowAttempt && !await allowAttempt(req)) {
      res.set('Retry-After', '60');
      throw new HttpError(429, 'AUTH_RATE_LIMITED', 'Demasiados intentos. Vuelve a intentarlo en un minuto.');
    }
    next();
  }

  router.post('/register', limitAttempts, requireDatabase(database), async (req, res) => {
    if (!inviteDigest) throw new HttpError(403, 'REGISTRATION_CLOSED', 'El registro está cerrado.');
    const invite = req.body?.inviteCode;
    if (typeof invite !== 'string' || invite.length > 128 || !timingSafeEqual(digest(invite), inviteDigest)) {
      throw new HttpError(403, 'INVITE_REQUIRED', 'Introduce un código de invitación válido.');
    }
    const { email, password } = readCredentials(req.body);
    const { rows: [user] } = await database.query(
      `INSERT INTO users (id, email, password_hash) VALUES ($1, $2, $3)
       ON CONFLICT (email) DO NOTHING RETURNING id, email`,
      [randomUUID(), email, await hashPassword(password)],
    );
    if (!user) throw new HttpError(409, 'EMAIL_IN_USE', 'Ya existe una cuenta con ese correo.');
    await session.issue(res, user);
    res.status(201).json({ data: user });
  });

  router.post('/login', limitAttempts, requireDatabase(database), async (req, res) => {
    const { email, password } = readCredentials(req.body);
    const { rows: [user] } = await database.query(
      'SELECT id, email, password_hash FROM users WHERE email = $1', [email],
    );
    const valid = await verifyPassword(password, user?.password_hash);
    if (!valid || !user) throw new HttpError(401, 'LOGIN_FAILED', 'El correo o la contraseña son incorrectos.');
    await session.issue(res, user);
    res.json({ data: { id: user.id, email: user.email } });
  });

  router.get('/me', session.requireUser, requireDatabase(database), async (req, res) => {
    const { rows: [user] } = await database.query('SELECT id, email FROM users WHERE id = $1', [req.userId]);
    if (!user) throw new HttpError(401, 'AUTH_REQUIRED', 'Inicia sesión para acceder.');
    res.json({ data: user });
  });

  router.post('/logout', (req, res) => {
    session.clear(res);
    res.status(204).end();
  });

  return router;
}
