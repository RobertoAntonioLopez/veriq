export async function api(path, { method = 'GET', body } = {}) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: {
        ...(method === 'GET' ? {} : { 'X-VeriQ-Request': '1' }),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new Error('No se pudo conectar con VeriQ. Comprueba que el servidor esté disponible.');
  }
  if (response.status === 204) return null;
  const payload = await response.json();
  if (!response.ok) {
    const code = payload.error?.code;
    if (code === 'AUTH_REQUIRED' && path !== '/auth/me') window.dispatchEvent(new Event('veriq:session-ended'));
    throw new Error(payload.error?.message ?? 'No se pudo completar la solicitud.', { cause: code });
  }
  return payload;
}
