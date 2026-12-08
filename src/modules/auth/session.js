import { jwtVerify, SignJWT } from 'jose';
import { HttpError } from '../../utils/http-error.js';

const issuer = 'veriq';
const audience = 'veriq-workspace';
const ttl = 3600;
const algorithm = 'HS256';

export function createSession({ secret, secure = true } = {}) {
  const key = /^[a-f0-9]{64}$/i.test(secret ?? '') ? Buffer.from(secret, 'hex') : null;
  const name = secure ? '__Host-veriq_session' : 'veriq_session';
  const cookie = { httpOnly: true, secure, sameSite: 'strict', path: '/' };

  function requireConfig(req, res, next) {
    res.set('Cache-Control', 'no-store');
    if (!key) throw new HttpError(503, 'AUTH_UNAVAILABLE', 'La autenticación no está configurada.');
    next();
  }

  async function issue(res, user) {
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: algorithm, typ: 'JWT' })
      .setIssuer(issuer)
      .setAudience(audience)
      .setSubject(user.id)
      .setIssuedAt()
      .setExpirationTime(`${ttl}s`)
      .sign(key);
    res.cookie(name, token, { ...cookie, maxAge: ttl * 1000 });
  }

  async function requireUser(req, res, next) {
    const token = req.get('Cookie')?.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`))?.[1];
    try {
      const { payload } = await jwtVerify(token, key, {
        algorithms: [algorithm], issuer, audience, typ: 'JWT',
        requiredClaims: ['sub', 'iat', 'exp'], maxTokenAge: ttl,
      });
      if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(payload.sub)) {
        throw new Error('Invalid subject');
      }
      req.userId = payload.sub;
    } catch {
      throw new HttpError(401, 'AUTH_REQUIRED', 'Inicia sesión para acceder.');
    }
    next();
  }

  return { requireConfig, requireUser, issue, clear: (res) => res.clearCookie(name, cookie) };
}

// Cross-origin forms cannot send this header and VeriQ does not enable CORS.
export function requireSameOriginWrite(req, res, next) {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('X-VeriQ-Request') !== '1') {
    throw new HttpError(403, 'REQUEST_REJECTED', 'La solicitud requiere X-VeriQ-Request: 1.');
  }
  next();
}
