# Despliegue en Cloudflare Workers

Demo: https://veriq.roberto-antonio-lopez.workers.dev

Versión pública anterior, verificada el 11 de octubre de 2026: interfaz y recursos estáticos, disponibilidad de API y PostgreSQL, consultas de dashboard/ejecuciones/bugs, y ciclo de creación, consulta, actualización, validación y eliminación de un caso temporal. La comprobación pública devolvió 201, 200, 400, 204 y 404 según el escenario; el registro temporal fue retirado.

VeriQ conserva Express y PostgreSQL. Workers sirve los archivos de `public/` y ejecuta la API mediante `src/worker.js`; el servidor local sigue usando `src/server.js`.

## Base de datos

Crear una base PostgreSQL exclusiva para la demo, por ejemplo en Neon. Aplicar `database/schema.sql` una sola vez a la base vacía. El esquema no debe ejecutarse sobre una base con datos sin revisar primero sus instrucciones. Los datos de `database/seed.sql` son opcionales. Para una demo existente, comprueba el destino y respalda la base antes de aplicar `database/migrations/001_create_users.sql`. Esta migración agrega la tabla de usuarios sin modificar los registros de QA.

Usar la cadena de conexión proporcionada por el proveedor con TLS. Configurarla como secreto de Cloudflare; nunca guardarla en el repositorio:

```sh
npx wrangler login
npx wrangler secret put DATABASE_URL
npx wrangler secret put JWT_SECRET
npx wrangler secret put REGISTRATION_CODE
npm run deploy
```

Aplica los cambios remotos de esta guía únicamente durante la ventana de despliegue aprobada. Genera `JWT_SECRET` y `REGISTRATION_CODE` por separado con `openssl rand -hex 32`. Compárteles el código solo a los invitados y elimina el secreto de registro para cerrar nuevas altas. Rotar `JWT_SECRET` invalida sesiones existentes. Los comandos de secretos solicitan los valores de forma interactiva. La configuración también admite un binding `HYPERDRIVE`; cuando existe, tiene prioridad sobre `DATABASE_URL`. Si se configura Hyperdrive, desactivar la caché de consultas para que las lecturas reflejen inmediatamente las modificaciones.

## Verificación local

```sh
npm ci
npm run check:worker
npm run dev:worker
```

La demo local de Workers se abre en http://127.0.0.1:8787. Wrangler puede leer `DATABASE_URL`, `JWT_SECRET` y `REGISTRATION_CODE` desde `.env` o `.dev.vars`; ambos archivos están excluidos de Git.

Después de publicar, comprueba la página inicial, salud y disponibilidad. Verifica que la API rechaza a visitantes sin sesión, registra una cuenta de prueba por invitación y comprueba el ciclo de un caso temporal. Cierra sesión y vuelve a verificar el rechazo anónimo. Una respuesta correcta de `/api/health` no sustituye la comprobación de conexión de `/api/ready`.

## Alcance de la demo

Usa una base exclusiva con datos ficticios. Todas las cuentas autorizadas comparten permisos de lectura y escritura. Workers aplica un límite aproximado de 10 solicitudes de registro o inicio de sesión por IP por minuto en cada ubicación. El servidor Express local no aplica ese límite.

La configuración desactiva las URLs públicas de versiones para que los visitantes entren por el dominio de la demo con la versión activa.
