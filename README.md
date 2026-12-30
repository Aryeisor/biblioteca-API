# Biblioteca API

API REST para gestionar una biblioteca: libros con portada y géneros, autores, usuarios, préstamos, favoritos y reseñas. Hecha con Node.js, TypeScript, Express 5 y PostgreSQL.

[![CI](https://github.com/Aryeisor/biblioteca-API/actions/workflows/ci.yml/badge.svg)](https://github.com/Aryeisor/biblioteca-API/actions/workflows/ci.yml)

**Frontend:** [biblioteca-web](https://github.com/Aryeisor/biblioteca-web) ("Nexo Literario", Next.js 16 + React 19), que consume esta API y la prueba de punta a punta en su CI.

**Demo:** [nexo-literario.vercel.app](https://nexo-literario.vercel.app). La API está en Render, y la base y las portadas en Neon. Son planes gratuitos: si nadie la visitó en los últimos minutos, la primera carga puede tardar cerca de un minuto.

### En resumen

- **Sesiones como en producción:** access token JWT de 15 minutos más refresh token **rotativo** en cookie `httpOnly`, con detección de reuso (si un token robado se usa dos veces, se cierra toda la familia de sesiones).
- **Préstamos sin condiciones de carrera:** transacciones con `SELECT ... FOR UPDATE`, `CHECK` de stock e índice único parcial de "un préstamo activo por libro y persona". Hay una prueba de concurrencia que lo demuestra.
- **Seguridad en capas:** RBAC en cada ruta y reglas de propiedad (anti-IDOR) en los services, rate limiting por IP y por email en Redis, login de tiempo constante contra la enumeración de usuarios, helmet y CORS con lista cerrada.
- **Auditoría** de solo escritura (logins, cambios de rol, borrados) escrita en la misma transacción que el cambio.
- **Base de datos construida solo con migraciones versionadas** (ejecutor propio con huella y bloqueo) y SQL parametrizado; Drizzle solo donde simplifica.
- **Contrato OpenAPI** (46 operaciones) del que el frontend genera sus tipos, con un test que comprueba que cada ruta documentada existe.
- **Más de 300 pruebas** con `node:test` y Supertest contra PostgreSQL real, en CI con PostgreSQL y Redis, más una base `biblioteca_e2e` con datos fijos para las pruebas del frontend.

```mermaid
flowchart LR
    W[biblioteca-web<br/>Next.js] -- HTTPS + Bearer --> R
    subgraph API [biblioteca-API · Express 5]
        R[routes<br/>authenticate · authorize · rate limit] --> C[controllers]
        C --> S[services<br/>reglas de negocio y propiedad]
        S --> Rp[repositories<br/>SQL parametrizado · Drizzle]
    end
    Rp --> PG[(PostgreSQL 17)]
    R --> RD[(Redis 7<br/>contadores y caché)]
    S --> F[(Portadas<br/>WebP en dos tamaños)]
```

## Tecnologías

Node.js 22 · TypeScript (strict) · Express 5 · PostgreSQL 17 · ES Modules

| Área          | Qué se usa                                                                                  |
| ------------- | ------------------------------------------------------------------------------------------- |
| Lenguaje      | TypeScript estricto: `tsx` en desarrollo y pruebas, `tsc` para compilar a `dist/`           |
| Validación    | `zod`: los esquemas de `src/schemas/` validan la entrada y de ellos salen los tipos         |
| Base de datos | `pg` (pool y transacciones), SQL a mano en `src/repositories/` (consultas simples: Drizzle) |
| Autenticación | `jsonwebtoken` (HS256) · `bcryptjs` · RBAC propio (`authorize`)                             |
| Seguridad     | `helmet` · `cors` con lista de orígenes · rate limiting propio (Redis o memoria)            |
| Imágenes      | `sharp`: portadas a WebP en dos tamaños                                                     |
| Configuración | `dotenv` + validación propia de variables en `src/config/env.ts`                            |
| Logs          | `pino` + `pino-http` (`pino-pretty` en desarrollo)                                          |
| Pruebas       | `node:test` + `node:assert/strict` + `supertest`                                            |
| Calidad       | ESLint 10 (`typescript-eslint`) + Prettier + `tsc --noEmit`                                 |
| CI            | GitHub Actions: lint, formato, tipos, build, imagen Docker y pruebas                        |
| Contenedores  | Docker + Docker Compose (API + PostgreSQL 17 + Redis 7)                                     |

## Requisitos

- Node.js 22 o superior
- PostgreSQL

## Instalación

1. Clonar el repositorio:

   ```bash
   git clone https://github.com/Aryeisor/biblioteca-API.git
   cd biblioteca-API
   ```

2. Instalar las dependencias:

   ```bash
   npm install
   ```

3. Copiar `.env.example` a `.env` y poner los datos de tu PostgreSQL:

   ```env
   PORT=3000

   # Proxies tuyos delante de la app: 0 en local, 1 detrás de Nginx/balanceador
   TRUST_PROXY=0

   # Frontends que pueden llamar a la API, separados por comas (vacío = ninguno)
   CORS_ORIGINS=

   # Nivel de logs: fatal, error, warn, info (por defecto), debug, trace o silent
   LOG_LEVEL=info

   # Redis para el rate limiting y la caché de populares (opcional; sin ella: memoria del proceso y sin caché)
   # REDIS_URL=redis://localhost:6379

   # Portadas (opcionales): carpeta donde se guardan y dirección pública desde la que se piden
   # ARCHIVOS_DIR=archivos
   # ARCHIVOS_URL=http://localhost:3000/archivos

   DB_HOST=localhost
   DB_PORT=5432
   DB_USER=postgres
   DB_PASSWORD=tu_contraseña
   DB_NAME=biblioteca

   JWT_SECRET=cambia_esto_por_un_secreto_largo_y_aleatorio
   # Access token corto: la sesión se renueva sola con el refresh token
   JWT_EXPIRES_IN=15m

   # Días que dura una sesión sin volver a pedir la contraseña (entero entre 1 y 90)
   REFRESH_TOKEN_DIAS=7

   # Política de préstamos: días para devolver (1 a 365) y máximo de préstamos activos por usuario (1 a 100)
   PRESTAMO_DIAS=14
   PRESTAMOS_MAX_ACTIVOS=3
   ```

   Para generar un `JWT_SECRET` seguro:

   ```bash
   node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
   ```

   Nunca subas el `.env` real al repositorio (contiene la contraseña de la BD y el secreto del JWT); solo se sube `.env.example`.

   Al arrancar, `src/config/env.ts` valida la configuración y la app se detiene con un mensaje claro si algo está mal:

   - Todas las variables de arriba son obligatorias, salvo `TRUST_PROXY`, `CORS_ORIGINS`, `LOG_LEVEL`, `REDIS_URL`, `REFRESH_TOKEN_DIAS`, `PRESTAMO_DIAS`, `PRESTAMOS_MAX_ACTIVOS`, `ARCHIVOS_DIR`, `ARCHIVOS_URL` y `S3_BUCKET`; si falta alguna, indica cuáles.
   - `PORT` y `DB_PORT` deben ser enteros entre 1 y 65535.
   - `JWT_SECRET` debe tener al menos 32 caracteres.
   - `TRUST_PROXY` es opcional (por defecto `0`) y debe ser un entero ≥ 0. Ver [IP real detrás de un proxy](#ip-real-detrás-de-un-proxy-trust_proxy).
   - `CORS_ORIGINS` es opcional (por defecto ninguno). Ver [CORS y headers de seguridad](#cors-y-headers-de-seguridad-cors_origins).
   - `LOG_LEVEL` es opcional (por defecto `info`) y debe ser uno de los niveles de arriba. Ver [Logs](#logs-log_level-y-x-request-id).
   - `REFRESH_TOKEN_DIAS` es opcional (por defecto `7`) y debe ser un entero entre 1 y 90. Ver [Sesiones](#sesiones-access-token-y-refresh-token).
   - `PRESTAMO_DIAS` (por defecto `14`) y `PRESTAMOS_MAX_ACTIVOS` (por defecto `3`) son opcionales. Ver [Préstamos](#préstamos--prestamos).
   - `REDIS_URL` es opcional y, si se define, debe ser una URL `redis://` o `rediss://`. Ver [Rate limiting](#rate-limiting).
   - `ARCHIVOS_DIR` (por defecto `archivos`) y `ARCHIVOS_URL` (por defecto `http://localhost:PORT/archivos`) son opcionales. Ver [Portadas](#portadas-librosidportada).
   - `S3_BUCKET` es opcional: con ella las portadas van a un almacén compatible con S3, y pasan a ser obligatorias `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` y `ARCHIVOS_URL`. `AWS_ENDPOINT_URL_S3` solo hace falta si no es Amazon. No aplica con docker compose, que usa su propio volumen.
   - `PGSSLMODE=require` cifra la conexión con PostgreSQL y comprueba su certificado. Hace falta con bases publicadas que exigen SSL, como Neon; en local sobra. La lee `pg` directamente, también en `npm run db:migrar`.

4. Crear la base de datos en PostgreSQL (desde psql o pgAdmin):

   ```sql
   CREATE DATABASE biblioteca;
   ```

5. Crear las tablas (aplica las migraciones de `db/migrations/`):

   ```bash
   npm run db:migrar
   ```

   Se puede ejecutar las veces que quieras: solo aplica las migraciones que faltan y anota cada una en la tabla `schema_migrations`. `npm run db:estado` muestra cuáles están aplicadas y cuáles pendientes. Si tu base ya tenía las tablas (se creó antes de existir el registro), ejecuta una vez `npm run db:migrar -- baseline 003` para anotar como aplicadas las migraciones existentes sin volver a ejecutarlas.

## Uso

```bash
npm run dev   # desarrollo con tsx, se reinicia al guardar cambios y muestra los logs legibles (pino-pretty)
npm run build # compila src/ a JavaScript en dist/
npm start     # producción: ejecuta dist/server.js (primero hay que hacer build)

npm test             # pruebas (ver Pruebas)
npm run lint         # ESLint sobre todo el proyecto
npm run typecheck    # tsc --noEmit: revisa los tipos de src, tests y db sin generar archivos
npm run format       # Prettier: formatea los archivos
npm run format:check # Prettier: solo revisa, no escribe (útil en CI)
```

La API queda en `http://localhost:3000`.

## Ejecución con Docker

Levanta la API, un PostgreSQL 17 y un Redis 7 en contenedores, sin instalar Node ni PostgreSQL en tu equipo.

Requisito: [Docker Desktop](https://www.docker.com/products/docker-desktop/).

1. Copiar `.env.example` a `.env` y completar los datos (el mismo archivo de la [instalación](#instalación)). Compose usa `DB_USER`, `DB_PASSWORD` y `DB_NAME` para crear la base del contenedor, y `PORT`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `REFRESH_TOKEN_DIAS`, `PRESTAMO_DIAS`, `PRESTAMOS_MAX_ACTIVOS`, `CORS_ORIGINS`, `TRUST_PROXY`, `LOG_LEVEL` y `ARCHIVOS_URL` para la API (los que son opcionales tienen valor por defecto si no están en el `.env`).

2. Construir y levantar los contenedores:

   ```bash
   docker compose up --build
   ```

   La API queda en `http://localhost:3000`. Compose espera a que PostgreSQL esté listo (healthcheck con `pg_isready`) antes de arrancar la API.

   La API también tiene su healthcheck: cada 10 s consulta `GET /health` con `wget`, y `docker compose ps` la muestra como `(healthy)`. Usa `/health` y no `/health/ready` a propósito: si la base se cae, reiniciar la API no lo arregla. Ver [Health checks](#health-checks--health).

- **Las migraciones se aplican solas en cada arranque.** El servicio `migrar` ejecuta las migraciones pendientes y termina; la API no arranca hasta que termina bien. Si ya tenías un volumen creado con la versión anterior (sin registro de migraciones), o borras los datos con `docker compose down -v`, o anotas el estado actual con `docker compose run --rm migrar node dist/migraciones/cli.js baseline 003`.
- **Redis guarda los contadores del rate limiting y la caché de libros populares.** Compose lo levanta, le fija `REDIS_URL=redis://redis:6379` a la API y espera a que esté sano antes de arrancarla. No tiene persistencia a propósito: si se reinicia, los contadores empiezan en 0. Su puerto solo se publica en `127.0.0.1:6379` (no en la red) para poder usarlo desde tu equipo: `docker compose up -d redis` basta para correr `npm run dev` o los tests con Redis.
- **Las portadas viven en su propio volumen (`archivos`).** Respáldalo junto con el de la base: uno sin el otro deja libros sin imagen. `docker compose down -v` borra los dos.
- **La base del contenedor es independiente de tu PostgreSQL local.** Tienen datos distintos aunque se llamen igual. Compose fija `DB_HOST=db` (el nombre del servicio) y `DB_PORT=5432`, así que los valores de `DB_HOST` y `DB_PORT` de tu `.env` solo se usan al correr la API sin Docker.

| Comando                      | Qué hace                                                                      |
| ---------------------------- | ----------------------------------------------------------------------------- |
| `docker compose up -d`       | Levanta los contenedores en segundo plano                                     |
| `docker compose logs -f api` | Muestra los logs de la API en vivo                                            |
| `docker compose down`        | Detiene y elimina los contenedores (conserva los datos)                       |
| `docker compose down -v`     | Igual, pero también **borra el volumen con los datos**                        |
| `docker compose stop api`    | Detiene la API con un [apagado ordenado](#apagado-ordenado-graceful-shutdown) |

No ejecutes `npm run dev` y Docker a la vez: los dos usan el puerto 3000 y el segundo en arrancar falla.

El puerto de PostgreSQL no se publica en el equipo: la API se conecta por la red interna de Compose. Si quieres conectarte a la base del contenedor con psql o DBeaver, agrega esto al servicio `db` en `docker-compose.yml` y conéctate a `localhost:5433` (se usa 5433 para no chocar con un PostgreSQL local en 5432):

```yaml
ports:
  - '5433:5432'
```

## Pruebas

Los tests usan el test runner nativo de Node (`node:test` con `node:assert/strict`) y [Supertest](https://github.com/ladjs/supertest) para hacer peticiones HTTP a la app sin levantar el servidor. Corren contra una base de datos aparte, `biblioteca_test`, así que nunca tocan la base real `biblioteca`.

1. Copiar `.env.test.example` a `.env.test` y poner los datos de tu PostgreSQL:

   ```env
   PORT=3001
   DB_HOST=localhost
   DB_PORT=5432
   DB_USER=postgres
   DB_PASSWORD=tu_contraseña
   DB_NAME=biblioteca_test
   JWT_SECRET=secreto_de_prueba_solo_para_tests
   JWT_EXPIRES_IN=1h
   CORS_ORIGINS=http://localhost:5173
   LOG_LEVEL=silent
   REDIS_URL=redis://localhost:6379
   ARCHIVOS_DIR=archivos-test
   ```

   `LOG_LEVEL=silent` evita que los logs llenen la salida de `npm test`. `REDIS_URL` es para los tests de Redis (almacén de límites y caché) (`docker compose up -d redis` lo levanta); si no la defines, esos tests se omiten y el resto corre igual, porque la app en los tests siempre usa el almacén en memoria.

   Igual que el `.env`, el `.env.test` real no se sube al repositorio.

2. Crear la base de prueba y sus tablas:

   ```bash
   npm run db:init:test
   ```

   Crea `biblioteca_test` si no existe y aplica las migraciones. Ojo: cada vez que se ejecuta **borra y recrea el esquema** de la base de prueba (así siempre refleja las migraciones), por lo que se pierden sus datos.

3. Ejecutar los tests:

   ```bash
   npm test
   ```

   Los archivos de `tests/` se ejecutan uno a uno (`--test-concurrency=1`) porque comparten la misma base; cada archivo vacía las tablas al empezar.

Como protección, tanto `npm run db:init:test` como los tests se niegan a correr si `DB_NAME` no termina en `_test`.

Supertest hace todas las peticiones desde la misma IP, así que los tests chocarían con el [rate limiting](#rate-limiting). En vez de desactivarlo, `tests/helpers.ts` llama a `reiniciarLimites()` en un `beforeEach`: cada test empieza con los contadores en 0 y se prueba con los límites reales.

Los tests cubren:

- **Autenticación**: registro (email en minúsculas, sin password en la respuesta, email repetido, contraseña corta, email inválido), login correcto e incorrecto (mismo mensaje 401), rutas protegidas sin token o con token inválido, token vencido (`TOKEN_EXPIRADO`) y token con la firma alterada (`TOKEN_INVALIDO`).
- **Rate limiting**: el 6.º intento con el mismo email (aunque cambien mayúsculas o espacios) da 429 con `Retry-After`, bloquear un email no afecta a otro, el límite por IP, y un `X-Forwarded-For` inventado no esquiva el límite.
- **Autores**: validación del body, búsqueda `?q=` y paginación (`{ data, paginacion }`).
- **Libros**: rutas públicas y protegidas, autor inexistente, stock negativo, ISBN repetido, JSON mal formado (400), `PATCH /libros/:id/stock`, filtros (`q`, `titulo`, `isbn`, `autorId`, `disponible`), orden con lista cerrada, comodines `%`/`_` como texto, valores inválidos (400), parámetros vacíos de los listados (equivalen a omitirlos) y paginación (páginas distintas, total con filtro, límite inválido y página fuera de rango).
- **Usuarios**: todas las rutas requieren token, nunca se devuelve el password, y `PUT`/`DELETE` sobre otro usuario responden 403; paginación por offset (páginas distintas, página fuera de rango con el total real y parámetros inválidos) y filtros `q` y `rol`.
- **Contrato para el frontend**: `GET /auth/me` (401 sin token; devuelve el usuario con `rol` y sin password), las respuestas de usuarios incluyen `rol`, y los errores `VALIDACION_FALLIDA` traen `errores` con `campo` nunca vacío.
- **Préstamos**: el usuario se toma del token, fecha de vencimiento y marca `vencido`, `?vencidos=true`, máximo de préstamos activos (409 `LIMITE_PRESTAMOS`, también con 4 peticiones en paralelo), el stock baja al prestar y sube al devolver, sin stock responde 409, un préstamo solo se puede devolver una vez (409 y el stock no vuelve a subir) y solo bibliotecario o admin pueden devolver (un lector recibe 403); paginación con cursor (recorrer todas las páginas sin repetidos ni faltantes, combinada con `activos=true` y con el filtro del lector, cursor inválido) y filtros `libroId`/`usuarioId` (incluido el 403 de un lector que pide otro usuario), y validación de `activos`.
- **Cambio de contraseña**: sin token 401, la vieja deja de servir y la nueva entra, contraseña actual incorrecta (400 `PASSWORD_ACTUAL_INCORRECTA`), nueva igual o corta, cierre de las demás sesiones conservando la actual (y todas si no hay cookie o ya se usó), cookie de otro usuario, renovación simultánea, auditoría y límite de 5 intentos.
- **Concurrencia**: con un libro de stock 1, dos préstamos simultáneos de usuarios distintos no pueden ocurrir a la vez: uno responde 201, el otro 409 y el stock queda en 0.
- **Roles (RBAC)**: cada endpoint rechaza con 403 `PERMISO_DENEGADO` a los roles que no le corresponden; un lector no puede devolver préstamos ni listar usuarios; un admin no puede quitarse el rol ni borrarse a sí mismo; el `rol` enviado en `POST /auth/registrar` se ignora.
- **Portadas**: conversión a dos tamaños, formatos y tamaños rechazados, permisos, subidas simultáneas y archivos que no quedan sueltos si algo falla.
- **Géneros**: listado público, nombre único sin distinguir mayúsculas, tildes ni espacios repetidos, permisos por rol, y géneros de un libro (conservar, reemplazar, quitar y filtrar con `?genero=`).
- **Favoritos**: marcar y quitar son idempotentes, nadie ve ni toca los de otro usuario, orden, paginación y máximo de 1000.
- **Reseñas**: solo reseña quien tuvo el libro prestado, una por persona y libro, moderación del admin con auditoría, y resumen (total, promedio y distribución) en el detalle del libro.
- **Libros populares**: orden, ventana de 30 días, caché en Redis y respuesta desde la base si la caché falla o se cuelga.
- **Sesiones**: rotación del refresh token, detección de reuso, renovaciones simultáneas y cierre de sesión.
- **Auditoría**: qué se registra, que no se guarden contraseñas ni emails, la misma transacción que el cambio y la tabla de solo escritura.
- **Configuración**: `REFRESH_TOKEN_DIAS`, `PRESTAMO_DIAS`, `PRESTAMOS_MAX_ACTIVOS` y `ARCHIVOS_URL` impiden arrancar con valores inválidos o fuera de rango.
- **Health checks**: `/health` responde siempre y `/health/ready` responde 503 cuando la base no está disponible.
- **Seguridad**: headers de helmet, ausencia de `X-Powered-By`, CORS según `CORS_ORIGINS` (y headers expuestos al navegador) y `X-Request-Id` (se reutiliza el del cliente solo si es válido).
- **Peticiones sin body**: responden 400 en vez de 500.

## Autenticación

La API usa JWT. Las contraseñas se guardan como hash con bcrypt y nunca se devuelven en las respuestas.

### Auth — `/auth`

| Método | Ruta                     | Descripción                                      | Body                                                                                             |
| ------ | ------------------------ | ------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| POST   | `/auth/registrar`        | Registra un usuario                              | `{ "nombre": "Ana Pérez", "email": "ana@correo.com", "password": "unaClaveSegura" }`             |
| POST   | `/auth/login`            | Inicia sesión y devuelve un token                | `{ "email": "ana@correo.com", "password": "unaClaveSegura" }`                                    |
| POST   | `/auth/refresh`          | Renueva la sesión (cookie)                       | — (usa la cookie `refresh_token`)                                                                |
| POST   | `/auth/logout`           | Cierra la sesión de este equipo                  | — (usa la cookie `refresh_token`)                                                                |
| POST   | `/auth/logout-todo`      | Cierra todas tus sesiones                        | — (requiere `Authorization: Bearer <token>`)                                                     |
| GET    | `/auth/me`               | Devuelve tu usuario (con `rol`)                  | — (requiere `Authorization: Bearer <token>`)                                                     |
| POST   | `/auth/cambiar-password` | Cambia tu contraseña y cierra tus otras sesiones | `{ "passwordActual": "...", "passwordNueva": "..." }` (requiere `Authorization: Bearer <token>`) |

- `POST /auth/registrar` responde `201` con el usuario creado, sin password (`id`, `nombre`, `email`, `rol`, `created_at`). Reglas: `nombre` y `email` igual que en usuarios; `password` obligatorio, mínimo 8 caracteres y máximo 72 **bytes** (límite de bcrypt: una "ñ" ocupa 2 bytes y un emoji 4, así que con emojis el tope real son menos caracteres); email único (si se repite responde 409).
- `POST /auth/login` responde `200` con `{ "token": "..." }` (el access token) y además guarda el refresh token en una cookie `httpOnly` (ver [Sesiones](#sesiones-access-token-y-refresh-token)). Si falta el email o la contraseña responde 400. Si el email no existe o la contraseña no coincide responde `401` con `{ "message": "Credenciales invalidas" }`: es el mismo mensaje en ambos casos a propósito, para no revelar qué emails están registrados. Por la misma razón, ambos casos **tardan lo mismo**: si el email no existe, se ejecuta igual un `bcrypt.compare` contra un hash ficticio (calculado una sola vez al cargar el módulo, con el mismo costo que los hashes reales). Sin esto, la respuesta rápida delataría qué emails no existen.
- `POST /auth/cambiar-password` (requiere token) responde `204` sin cuerpo. `passwordNueva` sigue las mismas reglas que al registrarse y debe ser distinta de la actual (si no, `400 VALIDACION_FALLIDA` con el campo en `errores`). Si `passwordActual` no es correcta responde `400` con `code: "PASSWORD_ACTUAL_INCORRECTA"` y `errores: [{ campo: "passwordActual", ... }]`: es 400 y no 401 a propósito, porque un 401 haría que el frontend intente renovar o cerrar la sesión. Al cambiarla se **cierran todas las demás sesiones** del usuario; la de este dispositivo (la del refresh token de la cookie) se conserva, y sin cookie válida (o con una ya usada fuera del plazo de gracia) se cierran todas. Los access tokens ya emitidos siguen valiendo hasta que venzan (`JWT_EXPIRES_IN`, 15 min). El cambio, el cierre de sesiones y la auditoría ocurren en una sola transacción.

### Rate limiting

Las rutas de `/auth` tienen límite de intentos para frenar la fuerza bruta ([src/middlewares/rateLimit.ts](src/middlewares/rateLimit.ts), ventana fija):

| Ruta                          | Clave                                | Límite         | `code` al superarlo           |
| ----------------------------- | ------------------------------------ | -------------- | ----------------------------- |
| `POST /auth/login`            | IP                                   | 20 cada 15 min | `DEMASIADAS_PETICIONES`       |
| `POST /auth/login`            | email (sin espacios y en minúsculas) | 5 cada 15 min  | `DEMASIADOS_INTENTOS`         |
| `POST /auth/registrar`        | IP                                   | 10 cada hora   | `DEMASIADOS_REGISTROS`        |
| `POST /auth/refresh`          | IP                                   | 60 cada 15 min | `DEMASIADOS_REFRESCOS`        |
| `POST /auth/cambiar-password` | usuario del token                    | 5 cada 15 min  | `DEMASIADOS_CAMBIOS_PASSWORD` |

Fuera de `/auth`, las escrituras de favoritos (60 por minuto), reseñas (20 por minuto) y portadas (30 por minuto) tienen su propio límite por usuario, con `code: "DEMASIADAS_PETICIONES"`.

Al superar el límite responde `429` con el header `Retry-After` (segundos que faltan para que se reinicie la ventana).

**Dónde se guardan los contadores.** El middleware solo conoce la forma de un almacén (`src/limites/almacen.ts`) y hay dos implementaciones:

- **Redis** (si defines `REDIS_URL`): todas las instancias de la API comparten los mismos contadores, así que el límite es el mismo con 1 o con 10 instancias, y sobreviven a reiniciar la API. Cada petición ejecuta un script Lua que hace `INCR` y `PEXPIRE` de forma atómica: si fueran dos comandos y el proceso muriera entre ellos, la clave quedaría sin expiración y bloquearía a su dueño para siempre.
- **Memoria** (sin `REDIS_URL`): un `Map` en el proceso. Sirve en desarrollo y con una sola instancia; se pierde al reiniciar y no se comparte (con 3 instancias, el límite real se triplica). La API lo avisa con un `warn` al arrancar.

Las claves se guardan como `rl:<code>:<huella SHA-256>`: la huella acota el tamaño de la clave (el email viene del body) y evita guardar emails en Redis.

**Si Redis falla** (caído, o tarda más de 500 ms) la petición **se deja pasar** y se registra un error en el log ("fail open"). La alternativa, rechazar todo, dejaría a todos los usuarios sin poder entrar porque se cayó un servicio auxiliar. El costo: mientras Redis esté caído no hay protección contra fuerza bruta. Al arrancar, en cambio, si `REDIS_URL` está definida y no se puede conectar, la API no arranca (misma lógica que con la base de datos). El readiness `/health/ready` no depende de Redis a propósito: con "fail open" la API puede atender sin él.

### CORS y headers de seguridad (`CORS_ORIGINS`)

- **helmet** agrega headers de seguridad a cada respuesta (por ejemplo `X-Content-Type-Options: nosniff`) y quita `X-Powered-By`, que delataba que la API usa Express.
- **cors** expone `Retry-After` y `X-Request-Id` al JavaScript del navegador (`Access-Control-Expose-Headers`); sin eso el frontend no podría leerlos de un 429 ni de un error. Además solo agrega `Access-Control-Allow-Origin` cuando el `Origin` de la petición está en `CORS_ORIGINS`. Con otro origen no responde error: no pone el header y es el **navegador** el que bloquea la respuesta. Por eso CORS no protege contra curl ni Postman; solo controla qué páginas web pueden leer la API desde el navegador.
- Va antes de las rutas y de la autenticación: el preflight `OPTIONS` del navegador no trae el token, así que si llegara al middleware de auth recibiría 401 y el navegador cancelaría la petición real.

### Logs (`LOG_LEVEL` y `X-Request-Id`)

La API usa [pino](https://github.com/pinojs/pino) con `pino-http`: escribe una línea JSON por petición (método, ruta, status, duración) y por cada error.

- **Health checks:** `/health` y `/health/ready` no generan la línea automática por petición (el healthcheck de Docker las llama cada 10 s); si `/health/ready` falla, el error sí queda en el log.
- **Formato:** en producción (`npm start`, Docker) sale en JSON, listo para un sistema de logs. `npm run dev` lo pasa por `pino-pretty` para leerlo en la terminal.
- **Nivel:** `LOG_LEVEL` (por defecto `info`). En los tests es `silent`.
- **Datos ocultos:** el header `Authorization` y cualquier campo `password` se reemplazan por `[OCULTO]` antes de escribir el log.
- **`X-Request-Id`:** cada respuesta trae este header con el id de la petición, y el mismo id aparece en sus logs (`reqId`). Si el cliente envía su propio `X-Request-Id`, se reutiliza solo si tiene de 1 a 64 caracteres entre letras, números, `.`, `_` y `-`; si no, se genera un UUID nuevo. Así un cliente no puede meter textos enormes ni caracteres raros en los logs.
- **Errores 500:** la respuesta incluye el `requestId`. El cliente puede reportarlo y con él se busca el error completo en los logs, sin mostrarle detalles internos:

  ```json
  { "code": "ERROR_INTERNO", "message": "Error interno del servidor", "requestId": "3f2b8c1e-..." }
  ```

### IP real detrás de un proxy (`TRUST_PROXY`)

El límite por IP usa `req.ip`. Detrás de un Nginx o balanceador, todas las peticiones llegarían con la IP del proxy y todos los usuarios compartirían el mismo contador. `app.set('trust proxy', config.trustProxy)` le dice a Express cuántos proxies debe creer al leer `X-Forwarded-For`:

- `0` (por defecto): sin proxy, como en local. Ignora `X-Forwarded-For`.
- `1`: detrás de un Nginx o balanceador que tú controlas.
- Nunca `true`: Express le creería a cualquier `X-Forwarded-For`, incluso al que inventa el cliente, y el límite por IP dejaría de servir.

**Con la web y la API en dominios distintos**, `/auth` llega a través de la web, que es un proxy más. Si el número se queda corto, todos los usuarios comparten la IP de la web y agotan juntos el límite. Para comprobarlo, inicia sesión y compara tu IP pública con la `ip` que devuelve `GET /auditoria`. El costo: quien llame directo a la API pasa por un proxy menos y puede falsear su IP. El límite por correo (5 intentos cada 15 minutos) no depende de la IP y sigue protegiendo cada cuenta.

### Sesiones: access token y refresh token

Un solo token largo es un riesgo: si lo roban, sirve hasta que venza. Por eso hay dos:

|                | Access token                                                                                | Refresh token                                                |
| -------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Qué es         | JWT firmado con HS256                                                                       | 32 bytes aleatorios, opaco                                   |
| Dura           | `JWT_EXPIRES_IN` (recomendado `15m`)                                                        | `REFRESH_TOKEN_DIAS` (por defecto 7 días)                    |
| Dónde viaja    | Header `Authorization: Bearer` (el frontend lo guarda **en memoria**, no en `localStorage`) | Cookie `refresh_token`                                       |
| Para qué sirve | Llamar a la API                                                                             | Solo para pedir un access token nuevo (`POST /auth/refresh`) |

La cookie es `HttpOnly` (el JavaScript de la página no puede leerla, así que un XSS no se la lleva), `SameSite=Strict` y `Path=/auth` (el navegador solo la envía a `/auth/*` y desde el mismo sitio, lo que frena el CSRF), y `Secure` cuando la petición llega por HTTPS (detrás de un proxy hay que configurar bien [`TRUST_PROXY`](#ip-real-detrás-de-un-proxy-trust_proxy)). Para que el navegador la envíe desde el frontend, `fetch` debe usar `credentials: 'include'` y el origen del frontend debe estar en `CORS_ORIGINS`. Se asume que frontend y API son del mismo _sitio_ (por ejemplo `localhost:5173` y `localhost:3000`, o `app.midominio.com` y `api.midominio.com`); con dominios distintos, la web debe reenviar `/auth/*` a la API desde su propia dirección, para que la cookie sea de su sitio. La alternativa, `SameSite=None`, quita la protección contra CSRF y varios navegadores bloquean esas cookies.

**Rotación.** Cada `POST /auth/refresh` marca el refresh token como usado y entrega uno nuevo (la cookie se reemplaza sola). Los tokens se guardan en la tabla `refresh_tokens` **solo como huella SHA-256**: quien lea la base no puede usarlos. Cada login abre una "familia" de tokens.

**Detección de robo.** Si llega un token que ya fue usado, alguien lo copió (el dueño ya lo cambió por uno nuevo). La API revoca la familia completa y responde `401`; el dueño legítimo también tiene que iniciar sesión otra vez, que es el precio de cortar al ladrón. Excepción: dentro de los 10 segundos siguientes al uso, se responde `409 REFRESH_EN_CURSO` sin revocar nada, porque lo normal es una carrera legítima (dos pestañas renovando a la vez); el cliente debe reintentar.

**Rol al día.** Cada refresh vuelve a leer el rol del usuario en la base, así que un cambio de rol llega como máximo al renovar el access token (≤ `JWT_EXPIRES_IN`), no al cabo de días.

**Cerrar sesión.** `POST /auth/logout` revoca la familia del navegador actual y borra la cookie (responde 204 aunque no hubiera sesión). `POST /auth/logout-todo` (con access token) revoca todas las sesiones del usuario.

Los tokens vencidos de un usuario se borran al iniciar sesión.

### Cómo usar el token

Envía el token en el header de cada petición protegida:

```text
Authorization: Bearer <token>
```

En Insomnia: pestaña **Auth** → **Bearer Token** → pega el token en el campo _Token_.

El token se firma y se verifica solo con el algoritmo `HS256` (se rechaza cualquier token firmado con otro algoritmo). Expira según `JWT_EXPIRES_IN` (por ejemplo `15m`); cuando expira, la API responde 401 con el código `TOKEN_EXPIRADO` y el cliente pide uno nuevo con `POST /auth/refresh` (o vuelve a hacer login si la sesión también venció).

### Rutas protegidas y roles (RBAC)

Cada usuario tiene un rol: `lector` (por defecto), `bibliotecario` o `admin`. El rol se guarda en la columna `usuarios.rol`, viaja dentro del JWT y lo verifica el middleware [authorize.ts](src/middlewares/authorize.ts) en cada ruta. Si el rol no alcanza, la respuesta es `403` con `code: "PERMISO_DENEGADO"`.

| Módulo    | Públicas (sin token)                                                                  | lector                                                             | bibliotecario                                                                | admin                            |
| --------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------- | -------------------------------- |
| Auth      | `POST /auth/registrar`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout` | —                                                                  | —                                                                            | —                                |
| Autores   | `GET /autores`, `GET /autores/:id`                                                    | no puede escribir                                                  | `POST`, `PUT`                                                                | `POST`, `PUT`, `DELETE`          |
| Géneros   | `GET /generos`                                                                        | no puede escribir                                                  | `POST`, `PUT`                                                                | `POST`, `PUT`, `DELETE`          |
| Libros    | `GET /libros`, `GET /libros/populares`, `GET /libros/:id`                             | no puede escribir                                                  | `POST`, `PUT`, `PATCH /libros/:id/stock`, `PUT`/`DELETE /libros/:id/portada` | lo anterior + `DELETE`           |
| Usuarios  | —                                                                                     | solo su propio usuario (`GET /usuarios/:id`, `PUT`, `DELETE`)      | `GET /usuarios` + su propio usuario                                          | todo + `PATCH /usuarios/:id/rol` |
| Préstamos | —                                                                                     | `GET` (solo los suyos) y `POST` (a su nombre); no puede devolver   | `GET` todos, `POST`, `PATCH /prestamos/:id/devolver`                         | igual que bibliotecario          |
| Favoritos | —                                                                                     | `/favoritos` (solo los suyos)                                      | igual                                                                        | igual                            |
| Reseñas   | `GET /libros/:id/resenas` (público)                                                   | `GET/PUT /libros/:id/resena` si lo tuvo prestado; `DELETE` la suya | igual                                                                        | igual + `DELETE` de cualquiera   |
| Auditoría | —                                                                                     | —                                                                  | —                                                                            | `GET /auditoria`                 |

Reglas que no dependen solo del rol (las aplica el service, porque dependen del registro pedido):

- El `rol` que venga en `POST /auth/registrar` se ignora: todo registro nuevo queda como `lector`. El primer `admin` se crea con un `UPDATE` directo en la base, nunca desde la API.
- Un lector solo ve y modifica su propio usuario y sus propios préstamos; un admin puede sobre cualquiera.
- `POST /prestamos`: el lector siempre presta a su nombre (se ignora el `usuarioId` del body); bibliotecario y admin pueden prestar a nombre de otro.
- Un admin no puede borrarse ni quitarse el rol a sí mismo (`400`), así el sistema nunca queda sin admins.
- **Limitación:** el rol viaja en el JWT, así que un cambio de rol surte efecto cuando el access token se renueva (`POST /auth/refresh`) o el usuario vuelve a iniciar sesión: como máximo `JWT_EXPIRES_IN` después.

La matriz completa, con la justificación de cada decisión, está en [docs/rbac-matriz-permisos.md](docs/rbac-matriz-permisos.md).

Errores de token (todos con estado `401`):

| Caso                                               | Respuesta                                                     |
| -------------------------------------------------- | ------------------------------------------------------------- |
| Sin header `Authorization`                         | `{ "code": "TOKEN_REQUERIDO", "message": "Token requerido" }` |
| Token expirado                                     | `{ "code": "TOKEN_EXPIRADO", "message": "El token expiró" }`  |
| Token mal formado, firma alterada u otro algoritmo | `{ "code": "TOKEN_INVALIDO", "message": "Token inválido" }`   |

## Documentación de la API (OpenAPI)

El contrato completo de la API está en [`docs/openapi.yaml`](docs/openapi.yaml) (OpenAPI 3.0.3): todas las rutas, sus parámetros, cuerpos, respuestas y códigos de error, quién puede usar cada una y, en la descripción inicial, el **flujo de autenticación del frontend** (login, access token en memoria, renovación con `POST /auth/refresh` ante `TOKEN_EXPIRADO`, `REFRESH_EN_CURSO`, `SESION_INVALIDA` y la carga de la página con `GET /auth/me`). Es el documento que debe leer quien construya el cliente.

Para verlo (la API no lo sirve; es un archivo):

- **VS Code:** con la extensión _OpenAPI (Swagger) Editor_, abrir el archivo y usar la vista previa. La extensión es opcional: solo es una comodidad del editor.
- **Sin instalar nada en el proyecto:** pegar el contenido en [editor.swagger.io](https://editor.swagger.io), o ejecutar `npx @redocly/cli build-docs docs/openapi.yaml`, que genera `redoc-static.html` para abrirlo en el navegador (necesita conexión; no se sube al repositorio).
- **Tipos para el frontend:** `npx openapi-typescript ../biblioteca-API/docs/openapi.yaml -o src/lib/api-types.ts` genera los tipos TypeScript de todas las respuestas y cuerpos.

Un test (`tests/openapi.test.ts`) comprueba que cada ruta documentada existe en la API, que los `operationId` no se repiten y que no hay `$ref` rotos. No comprueba que los campos de cada respuesta coincidan con el documento: ante un cambio en la API hay que actualizar `docs/openapi.yaml` en el mismo PR.

## Endpoints

### Configuración — `/config`

`GET /config` es público (sin token ni rate limiting) y devuelve la política de préstamos que aplica la API, para que un cliente no copie los valores a mano:

```json
{ "prestamo_dias": 14, "prestamos_max_activos": 3 }
```

Son `PRESTAMO_DIAS` y `PRESTAMOS_MAX_ACTIVOS`, leídos en cada petición. Cambiarlos en el `.env` requiere reiniciar la API.

### Health checks — `/health`

Públicos: sin token y sin rate limiting. No muestran detalles internos; el error real queda en los logs.

| Método | Ruta            | Pregunta                                     | Respuesta                                                                                                                                   |
| ------ | --------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/health`       | ¿El proceso está vivo? (liveness)            | `200 { "status": "ok" }` siempre que responda; no toca la base                                                                              |
| GET    | `/health/ready` | ¿Puede atender peticiones ahora? (readiness) | `200 { "status": "ok" }` si la base responde a `SELECT 1`; `503 APAGANDO` durante el apagado; `503 BD_NO_DISPONIBLE` si la base no responde |

Un balanceador debe usar `/health/ready` para decidir si envía tráfico, y `/health` para decidir si reinicia el proceso.

### Apagado ordenado (graceful shutdown)

Al recibir `SIGTERM` (lo que envía `docker stop`) o `SIGINT` (Ctrl+C), `src/server.ts` apaga la API sin cortar las peticiones en curso:

1. Marca el proceso como "apagando": `/health/ready` empieza a responder 503 para que el balanceador deje de enviar tráfico.
2. `server.close()`: deja de aceptar conexiones nuevas y espera a que terminen las peticiones en curso.
   Además cierra de inmediato las conexiones keep-alive inactivas (`server.closeIdleConnections()`), que si no retrasarían el cierre.
3. Cierra el pool de PostgreSQL (después del servidor, porque esas últimas peticiones aún lo usan).
4. Sale con código 0.

Si algo se cuelga, un temporizador de seguridad fuerza la salida con código 1 a los 10 s. En `docker-compose.yml`, `stop_grace_period: 15s` le da tiempo a ese temporizador antes de que Docker mande `SIGKILL`. Una segunda señal no repite el apagado. Cada paso queda en los logs; para comprobarlo:

```bash
docker compose up -d --build
docker compose stop api
docker compose logs api   # señal recibida → servidor HTTP cerrado → pool cerrado → apagado completo
```

En Windows, fuera de Docker, solo llega `SIGINT` (Ctrl+C).

### Autores — `/autores`

| Método | Ruta           | Descripción                                          | Body                                     |
| ------ | -------------- | ---------------------------------------------------- | ---------------------------------------- |
| GET    | `/autores`     | Lista los autores paginados (`?q=` busca por nombre) | —                                        |
| GET    | `/autores/:id` | Obtiene un autor                                     | —                                        |
| POST   | `/autores`     | Crea un autor                                        | `{ "nombre": "Gabriel García Márquez" }` |
| PUT    | `/autores/:id` | Actualiza un autor                                   | `{ "nombre": "..." }`                    |
| DELETE | `/autores/:id` | Elimina un autor                                     | —                                        |

Reglas: `nombre` obligatorio (máx. 100 caracteres).

`GET /autores` se pagina por offset igual que `GET /libros` (`pagina`, `limite`, respuesta `{ data, paginacion }`) y acepta `?q=` para buscar dentro del nombre sin distinguir mayúsculas ni tildes (ver [filtros de libros](#filtros-búsqueda-y-orden-de-get-libros)). Ordena por `id`. Cada autor trae `libros_count` (cuántos libros tiene registrados). Antes devolvía un arreglo con todos los autores: **el frontend debe leer `data`**; para un selector de autores conviene buscar con `?q=` en vez de cargarlos todos.

### Géneros — `/generos`

| Método | Ruta           | Descripción                                     | Body                     |
| ------ | -------------- | ----------------------------------------------- | ------------------------ |
| GET    | `/generos`     | Lista todos los géneros por nombre, sin paginar | —                        |
| POST   | `/generos`     | Crea un género                                  | `{ "nombre": "Terror" }` |
| PUT    | `/generos/:id` | Renombra un género                              | `{ "nombre": "..." }`    |
| DELETE | `/generos/:id` | Elimina un género sin libros                    | —                        |

Reglas: `nombre` obligatorio (máx. 50 caracteres) y único sin distinguir mayúsculas, tildes ni espacios repetidos: si ya existe, `409 REGISTRO_DUPLICADO`. Un género con libros no se borra (`409 REGISTRO_RELACIONADO`); `libros_count`, en cada género del listado, permite avisarlo antes. Renombrar borra la caché de `GET /libros/populares`; quien ya la tenía guarda la respuesta hasta 1 minuto.

### Libros — `/libros`

| Método | Ruta                         | Descripción                                                              | Body                                                                                       |
| ------ | ---------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| GET    | `/libros`                    | Lista los libros paginados (con nombre del autor)                        | —                                                                                          |
| GET    | `/libros?q=borges`           | Busca en título, autor e ISBN (ver filtros)                              | —                                                                                          |
| GET    | `/libros?pagina=2&limite=10` | Página concreta (se combina con los filtros)                             | —                                                                                          |
| GET    | `/libros/populares`          | Los más prestados en los últimos 30 días (`limite` 1-20, por defecto 10) | —                                                                                          |
| GET    | `/libros/:id`                | Obtiene un libro (con su `descripcion`)                                  | —                                                                                          |
| POST   | `/libros`                    | Crea un libro                                                            | `{ "titulo": "Cien años de soledad", "isbn": "978-0307474728", "autorId": 1, "stock": 3 }` |
| PUT    | `/libros/:id`                | Actualiza un libro                                                       | Igual que POST                                                                             |
| PATCH  | `/libros/:id/stock`          | Cambia solo el stock del libro                                           | `{ "stock": 5 }`                                                                           |
| DELETE | `/libros/:id`                | Elimina un libro                                                         | —                                                                                          |
| PUT    | `/libros/:id/portada`        | Pone o cambia la portada                                                 | La imagen (JPEG, PNG o WebP, máx. 5 MB)                                                    |
| DELETE | `/libros/:id/portada`        | Quita la portada (`204` aunque no tuviera)                               | —                                                                                          |

Reglas: `titulo` obligatorio (máx. 200 caracteres); `isbn` opcional y único (máx. 20); `autorId` debe existir (si no, 404); `stock` entero entre 0 y 2147483647, `null` o `""` dan 400 (ausente: en el `POST` queda en 0 y en el `PUT` conserva el actual, para no pisar los préstamos hechos mientras se editaba; en el `PATCH` es obligatorio); `descripcion` opcional, texto plano de máx. 2000 caracteres. La devuelven `GET /libros/:id`, `POST`, `PUT` y `PATCH /libros/:id/stock`, pero no el listado `GET /libros`. Ausente no la toca (en el `PUT` conserva la actual; en el `POST` queda `null`); `null` o `""` la borra.

Géneros (ver [`/generos`](#géneros--generos)): `POST` y `PUT /libros` aceptan `generoIds: [1, 3]` (máx. 10, repetidos se ignoran, un id inexistente da 404): ausente conserva los géneros (en el `POST`, queda sin ninguno), `[]` los quita todos y un arreglo reemplaza el conjunto. Todo libro, en el listado y en el detalle, trae `generos: [{ id, nombre }]` (siempre un arreglo, `[]` si no tiene).

#### Portadas (`/libros/:id/portada`)

Solo bibliotecario y admin. El cuerpo es el archivo tal cual, sin formulario: `curl -X PUT -H "Authorization: Bearer $TOKEN" -H "Content-Type: image/jpeg" --data-binary @portada.jpg http://localhost:3000/libros/1/portada`.

Acepta de 300 x 450 px a 40 megapíxeles, la gira según sus metadatos, la recorta por el centro a 2:3 y guarda dos WebP. Todo libro, en cualquier listado, y todo préstamo traen `portada: { mini, grande }` con las direcciones completas, o `null`. Errores: `400` (`PORTADA_INVALIDA`, `PORTADA_PEQUENA`, `PORTADA_DEMASIADO_GRANDE`), `413 CUERPO_DEMASIADO_GRANDE` y `415 TIPO_NO_SOPORTADO`. Límite: 30 cambios por minuto por usuario.

La base guarda una clave (`portadas/12/3f9c...`), no la dirección: así se puede cambiar de almacén sin tocar la base. Cada portada estrena clave, y por eso se entrega con un año de caché. Hay dos almacenes:

- **Disco** (por defecto): los archivos están en `ARCHIVOS_DIR` y los entrega `GET /archivos/...`. Sirve con **una sola instancia** y un disco que sobreviva a los despliegues.
- **S3** (con `S3_BUCKET`): cualquier servicio compatible, con lectura pública. El navegador pide las imágenes directo al almacén, en `ARCHIVOS_URL`, que incluye el bucket si el servicio lo lleva en la ruta. Al arrancar se comprueba que la credencial pueda escribir en el bucket; si no, la API no arranca.

Cambiar de uno a otro no copia los archivos ya guardados.

#### Libros populares (`GET /libros/populares`)

Pública. Responde `{ "data": [...] }`: libros como en el listado, más `prestamos_recientes` (préstamos hechos en los últimos 30 días, devueltos o no), de más a menos prestado y desempatando por `id`. Sin préstamos en esos días, `data` es `[]`.

El Top 20 se guarda en Redis 5 minutos (una sola clave; `limite` solo recorta) y la respuesta lleva `Cache-Control: public, max-age=60`. Cambiar una portada o renombrar un género borra la clave; **los demás datos** de la lista (título, stock, conteos, orden) no se invalidan y pueden ir hasta unos 6 minutos atrasados. Sin `REDIS_URL`, o si Redis falla o tarda más de 500 ms, se consulta la base directamente. Como con el rate limiting, si `REDIS_URL` está definida y Redis no responde **al arrancar**, la API no arranca.

#### Filtros, búsqueda y orden de `GET /libros`

Todos son opcionales, se combinan con **AND** y el `total` de la paginación cuenta solo lo que cumple los filtros.

| Parámetro    | Ejemplo           | Qué hace                                                                                   |
| ------------ | ----------------- | ------------------------------------------------------------------------------------------ |
| `q`          | `q=borges`        | Busca el texto en el título, en el nombre del autor **o** en el ISBN (la caja de búsqueda) |
| `titulo`     | `titulo=cien`     | Solo en el título                                                                          |
| `isbn`       | `isbn=978`        | Solo en el ISBN (contiene el texto)                                                        |
| `autorId`    | `autorId=3`       | Solo los libros de ese autor                                                               |
| `genero`     | `genero=3`        | Solo los libros de ese género (id de `GET /generos`); un libro con varios sale una vez     |
| `disponible` | `disponible=true` | `true`: con stock (> 0). `false`: agotados (stock 0)                                       |
| `ordenar`    | `ordenar=titulo`  | `id` (por defecto), `titulo`, `autor` o `stock`                                            |
| `direccion`  | `direccion=desc`  | `asc` (por defecto) o `desc`                                                               |

- Las búsquedas de texto no distinguen mayúsculas y encuentran el texto en cualquier parte. En título, autor, nombre y email tampoco distinguen tildes (`cortazar` encuentra "Cortázar"; la `ñ` equivale a `n`). Los comodines `%` y `_` se buscan **como texto** (`titulo=%` no devuelve todo).
- Un valor inválido (`ordenar=password`, `disponible=quizas`, `autorId=abc`) o un filtro repetido (`?q=a&q=b`) responde **400** `VALIDACION_FALLIDA`. El orden se elige de una lista cerrada: lo que escribe el cliente nunca llega al SQL.
- Con cualquier orden, los libros que empatan se desempatan por `id`, así que una página nunca repite ni se salta libros.

#### Paginación de `GET /libros`

| Parámetro | Tipo   | Por defecto | Reglas        |
| --------- | ------ | ----------- | ------------- |
| `pagina`  | entero | `1`         | ≥ 1           |
| `limite`  | entero | `20`        | entre 1 y 100 |

En todos los listados, un parámetro vacío de la URL (`?autorId=&limite=`) equivale a no enviarlo: no filtra o usa el valor por defecto, y un `cursor` vacío pide la primera página. Esto no aplica a los bodies ni a los `:id` de la ruta.

Un valor fuera de rango o que no sea entero (ej. `limite=5000`, `pagina=abc`) responde **400**; no se recorta en silencio, para que el cliente sepa que pidió algo inválido.

La respuesta es un objeto con los datos de la página y la información para navegar:

```json
{
  "data": [
    {
      "id": 1,
      "titulo": "Cien años de soledad",
      "isbn": "111",
      "stock": 3,
      "autor_id": 1,
      "autor": "Gabriel García Márquez",
      "generos": [{ "id": 6, "nombre": "Realismo mágico" }],
      "portada": {
        "mini": "http://localhost:3000/archivos/portadas/1/3f9c2a10-7b4e-4d1a-9c55-0e8f6b21d7a3-300.webp",
        "grande": "http://localhost:3000/archivos/portadas/1/3f9c2a10-7b4e-4d1a-9c55-0e8f6b21d7a3-600.webp"
      }
    }
  ],
  "paginacion": { "pagina": 1, "limite": 20, "total": 13, "totalPaginas": 1 }
}
```

- `total` cuenta los libros que cumplen los filtros, no solo los de la página.
- Pedir una página que no existe (ej. `pagina=99`) responde 200 con `data: []` y el `total` real.

### Usuarios — `/usuarios`

| Método | Ruta                | Descripción                                                               | Body                                                   |
| ------ | ------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------ |
| GET    | `/usuarios`         | Lista los usuarios paginados (`?pagina=2&limite=10`; filtros `q` y `rol`) | —                                                      |
| GET    | `/usuarios/:id`     | Obtiene un usuario                                                        | —                                                      |
| PUT    | `/usuarios/:id`     | Actualiza un usuario (el propio; admin: cualquiera)                       | `{ "nombre": "Ana Pérez", "email": "ana@correo.com" }` |
| DELETE | `/usuarios/:id`     | Elimina un usuario (ver reglas abajo)                                     | —                                                      |
| PATCH  | `/usuarios/:id/rol` | Cambia el rol de un usuario (solo admin)                                  | `{ "rol": "bibliotecario" }`                           |

El alta de usuarios se hace con `POST /auth/registrar`. Todas las rutas requieren token; para un lector, `GET /usuarios/:id`, `PUT` y `DELETE` sobre otro usuario responden 403. `GET /usuarios` es solo para bibliotecario y admin. `PATCH /usuarios/:id/rol` es solo de admin: el `rol` debe ser `lector`, `bibliotecario` o `admin` (si no, 400) y un admin no puede quitarse el rol a sí mismo ni borrarse (400). Ver [rutas protegidas y roles](#rutas-protegidas-y-roles-rbac).

`PUT` y `DELETE` solo permiten actuar sobre el propio usuario, salvo al admin: puede actualizar a cualquiera y borrar a cualquiera menos a sí mismo.

`GET /usuarios`, `GET /usuarios/:id`, `PUT /usuarios/:id` y `PATCH /usuarios/:id/rol` devuelven cada usuario con `id`, `nombre`, `email`, `rol` y `created_at` (nunca el password).

Reglas: `nombre` obligatorio (máx. 100 caracteres); `email` obligatorio, con formato válido, único (máx. 150) y se guarda en minúsculas.

`GET /usuarios` se pagina por offset igual que `GET /libros`: mismos parámetros (`pagina`, `limite`), mismas reglas y misma respuesta `{ data, paginacion }` (ver [paginación de libros](#paginación-de-get-libros)). Ordena por `id`. Filtros opcionales: `q` (texto dentro del nombre o del email, sin distinguir mayúsculas ni tildes) y `rol` (`lector`, `bibliotecario` o `admin`; otro valor da 400). Se combinan con AND.

### Favoritos — `/favoritos`

| Método | Ruta                  | Descripción                                                                                                  |
| ------ | --------------------- | ------------------------------------------------------------------------------------------------------------ |
| GET    | `/favoritos`          | Mis libros favoritos, paginados (`pagina`, `limite`), el más reciente primero; misma forma que `GET /libros` |
| GET    | `/favoritos/ids`      | Solo los ids: `{ "data": [3, 7] }` (para pintar el corazón en el catálogo)                                   |
| PUT    | `/favoritos/:libroId` | Marca un libro. Idempotente, `204`                                                                           |
| DELETE | `/favoritos/:libroId` | Lo quita. Idempotente, `204` aunque no fuera favorito                                                        |

Todas requieren token y sirven a cualquier rol. El usuario sale siempre del token: ninguna ruta recibe un `usuarioId`, así que no se pueden ver ni tocar los favoritos de otro. Libro inexistente al marcar: `404`. Máximo 1000 por usuario (`409 LIMITE_FAVORITOS`), por lo que `/favoritos/ids` nunca se trunca. Las respuestas llevan `Cache-Control: private, no-store` y `PUT`/`DELETE` tienen límite de 60 por minuto por usuario. No se audita (son acciones triviales y frecuentes). Un usuario con el token aún vigente tras ser borrado recibe `409 REGISTRO_RELACIONADO` al marcar.

### Reseñas

| Método | Ruta                  | Descripción                                                                                                    |
| ------ | --------------------- | -------------------------------------------------------------------------------------------------------------- |
| GET    | `/libros/:id/resenas` | Público. Paginado (`pagina`, `limite`), la más reciente primero. Con `autor_nombre`, sin email ni `usuario_id` |
| GET    | `/libros/:id/resena`  | Mi reseña (token). `404 RESENA_NO_ENCONTRADA` si aún no reseñé                                                 |
| PUT    | `/libros/:id/resena`  | Crea o reemplaza la mía: `{ "puntuacion": 1-5, "texto"?: "...máx. 1000" }`. Sin `texto` queda en null          |
| DELETE | `/resenas/:id`        | La mía, o cualquiera si soy admin. `204`                                                                       |

El detalle del libro (`GET /libros/:id` y las respuestas de `POST`/`PUT`/`PATCH stock`) trae `resenas_resumen`: `total`, `promedio` (un decimal; `null` sin reseñas) y `distribucion` por estrellas. Los listados no lo traen.

Reseñar exige haber tenido el libro prestado (devuelto o activo), sin importar el rol: si no, `403 RESENA_REQUIERE_PRESTAMO`. Orden de comprobaciones: libro (`404`), cuerpo (`400`), préstamo (`403`). El usuario sale del token; un `usuarioId` en el body se ignora. `puntuacion` debe ser un entero (`"5"` o `2.5` dan `400`). Solo el autor edita; el admin puede borrar (moderación) y, si la reseña no es suya, queda en la auditoría como `resena_eliminada`. `PUT`/`DELETE` limitan a 20 por minuto por usuario y las respuestas con token llevan `Cache-Control: private, no-store`. El texto es plano: el frontend lo muestra como texto, nunca como HTML.

### Préstamos — `/prestamos`

| Método | Ruta                              | Descripción                                                                         | Body               |
| ------ | --------------------------------- | ----------------------------------------------------------------------------------- | ------------------ |
| GET    | `/prestamos`                      | Lista los préstamos paginados, del más reciente al más viejo (con título y usuario) | —                  |
| GET    | `/prestamos?activos=true`         | Lista solo los préstamos no devueltos                                               | —                  |
| GET    | `/prestamos?cursor=...&limite=10` | Página siguiente (se combina con `activos`)                                         | —                  |
| GET    | `/prestamos?libroId=3`            | Préstamos de un libro (bibliotecario/admin; también `usuarioId`)                    | —                  |
| GET    | `/prestamos/:id`                  | Obtiene un préstamo                                                                 | —                  |
| POST   | `/prestamos`                      | Presta un libro al usuario autenticado (descuenta 1 de stock)                       | `{ "libroId": 1 }` |
| PATCH  | `/prestamos/:id/devolver`         | Marca un préstamo como devuelto (bibliotecario/admin; suma 1 al stock)              | —                  |

Reglas: todas las rutas requieren token. Para un lector, el usuario del préstamo se toma del token y no del body (bibliotecario y admin sí pueden enviar `usuarioId`), solo ve sus propios préstamos y no puede devolver: `PATCH /prestamos/:id/devolver` es de bibliotecario o admin. Un mismo usuario no puede tener dos préstamos activos del mismo libro (409 `PRESTAMO_DUPLICADO`, garantizado por un índice único parcial en la base). El libro y el usuario deben existir (si no, 404); si el libro no tiene stock responde 409; que un lector intente devolver un préstamo, aunque sea suyo, responde 403; devolver un préstamo ya devuelto responde 409. Prestar y devolver se hacen en una transacción (`BEGIN`/`COMMIT`, con `SELECT ... FOR UPDATE`), así el stock y el préstamo nunca quedan desincronizados aunque lleguen peticiones a la vez.

Ejemplo de respuesta de `POST /prestamos` (`201 Created`):

```json
{
  "id": 1,
  "fecha_prestamo": "2026-10-29T20:51:08.908Z",
  "fecha_devolucion": null,
  "fecha_vencimiento": "2026-11-12T20:51:08.908Z",
  "vencido": false,
  "libro_id": 3,
  "libro": "Don Quijote de la Mancha",
  "portada": {
    "mini": "http://localhost:3000/archivos/portadas/3/3f9c2a10-7b4e-4d1a-9c55-0e8f6b21d7a3-300.webp",
    "grande": "http://localhost:3000/archivos/portadas/3/3f9c2a10-7b4e-4d1a-9c55-0e8f6b21d7a3-600.webp"
  },
  "usuario_id": 1,
  "usuario": "Miguel Ángel"
}
```

`fecha_devolucion: null` significa que el préstamo sigue activo (el libro no se ha devuelto).

#### Vencimiento y máximo de préstamos activos

- **Plazo.** Cada préstamo nuevo trae `fecha_vencimiento`: la fecha del préstamo más `PRESTAMO_DIAS` días (por defecto 14). `vencido` es `true` solo si el préstamo **sigue activo** y la fecha límite ya pasó; al devolverlo vuelve a `false`. Los préstamos que ya existían al aplicar la migración `011` reciben `fecha_prestamo + 14 días`, así que algunos antiguos aparecerán como vencidos.
- **Listar vencidos.** `GET /prestamos?vencidos=true` devuelve solo los activos con la fecha límite pasada (un lector ve solo los suyos). Se combina con `usuarioId`, `libroId` y el cursor.
- **Máximo.** Un usuario no puede tener más de `PRESTAMOS_MAX_ACTIVOS` préstamos activos (por defecto 3): el siguiente responde **409** con `code: "LIMITE_PRESTAMOS"` y no toca el stock. Si lo que pide es un libro que ya tiene prestado, responde `PRESTAMO_DUPLICADO`. Aplica igual si un bibliotecario presta a nombre de otro usuario. Devolver un libro libera un cupo. La comprobación va dentro de la transacción del préstamo y bloquea la fila del usuario, así que varias peticiones simultáneas del mismo usuario no pueden pasarse del tope.
- **Para el frontend.** El plazo y el máximo se leen de [`GET /config`](#configuración--config), sin copiarlos a mano. Si se quiere mostrar "te quedan N cupos", se cuenta con `GET /prestamos?activos=true`.

#### Paginación de `GET /prestamos` (cursor)

El historial de préstamos crece todos los días, así que se pagina con **cursor** en vez de `pagina`: cada respuesta dice dónde seguir y los préstamos nuevos no desplazan las páginas que ya se leyeron.

| Parámetro | Tipo   | Por defecto        | Reglas                                                                                                |
| --------- | ------ | ------------------ | ----------------------------------------------------------------------------------------------------- |
| `limite`  | entero | `20`               | entre 1 y 100; si no, **400**                                                                         |
| `cursor`  | texto  | — (primera página) | el `siguienteCursor` de la respuesta anterior; si no es válido, **400** con `code: "CURSOR_INVALIDO"` |

```json
{
  "data": [
    {
      "id": 42,
      "fecha_prestamo": "2026-11-17T15:02:11.000Z",
      "fecha_devolucion": null,
      "fecha_vencimiento": "2026-12-01T15:02:11.000Z",
      "vencido": false,
      "libro_id": 3,
      "libro": "Ficciones",
      "portada": null,
      "usuario_id": 1,
      "usuario": "Ana"
    }
  ],
  "paginacion": { "limite": 20, "siguienteCursor": "eyJpZCI6NDJ9" }
}
```

- Para la página siguiente se repite la misma petición (con los mismos filtros) agregando `cursor=<siguienteCursor>`. Cuando `siguienteCursor` es `null`, no hay más páginas.
- El cursor es **opaco**: hay que usarlo tal cual, sin construirlo ni interpretarlo. Su contenido puede cambiar (por ejemplo, si el orden pasa a ser por fecha).
- No hay `total` ni `totalPaginas`: contar todo el historial en cada petición sería caro, y un historial no se navega saltando a "la página 7".
- Un lector solo pagina sus propios préstamos; el filtro por usuario se aplica junto con el cursor.
- `activos` solo admite `true` o `false`: `true` deja los préstamos sin devolver; `false` u omitido no filtra (no significa "solo devueltos"). Otro valor (`abc`, `1`) responde **400** `VALIDACION_FALLIDA`.
- Filtros `usuarioId` y `libroId` (opcionales, se combinan entre sí y con `activos`). Bibliotecario y admin pueden usar ambos; un lector puede usar `libroId` (sobre sus propios préstamos) y `usuarioId` solo con su propio id: el de otro usuario responde **403** `PERMISO_DENEGADO`. Un id inválido responde **400** `VALIDACION_FALLIDA`.

### Auditoría — `/auditoria`

Registro de lo que ocurre en torno a la seguridad. Solo lo ve el `admin`.

| Método | Ruta         | Descripción                                        |
| ------ | ------------ | -------------------------------------------------- |
| GET    | `/auditoria` | Lista las entradas, de la más nueva a la más vieja |

Parámetros opcionales (en la URL): `accion` (una de las de la tabla de abajo), `actorId` (quién lo hizo), `limite` (1 a 200, por defecto 50) y `cursor` (el `siguienteCursor` de la respuesta anterior). La respuesta es `{ "data": [...], "paginacion": { "limite": 50, "siguienteCursor": "..." } }`. Un filtro inválido responde `400`.

Cada entrada trae `id`, `creado_en`, `accion`, `actor_id`, `actor_nombre`, `objetivo_id`, `objetivo_nombre` (los nombres actuales, con `LEFT JOIN` a `usuarios`: son `null` si no hay actor/objetivo o el usuario ya fue eliminado), `ip`, `request_id` (el `X-Request-Id` de la petición: sirve para encontrar los logs de esa misma petición) y `detalle`.

**Qué se audita:**

| `accion`                  | Cuándo                                    | `detalle`                                 |
| ------------------------- | ----------------------------------------- | ----------------------------------------- |
| `registro`                | Alguien se registra                       | —                                         |
| `login_exitoso`           | Login correcto                            | —                                         |
| `login_fallido`           | Email inexistente o contraseña incorrecta | `motivo` y `email_huella` (16 caracteres) |
| `refresh_reuso_detectado` | Se reutiliza un refresh token ya usado    | `familia_id`                              |
| `logout`, `logout_todo`   | Cierre de sesión                          | —                                         |
| `rol_cambiado`            | Un admin cambia el rol de alguien         | `de` y `a`                                |
| `password_cambiada`       | Un usuario cambia su contraseña           | `sesiones_cerradas` y `sesion_conservada` |
| `usuario_eliminado`       | Se borra un usuario                       | `autoeliminado`                           |
| `resena_eliminada`        | Un admin borra la reseña de otra persona  | `resenaId` y `libroId`                    |

**Qué NO se guarda, a propósito:** contraseñas, tokens, ni el email completo. En un login fallido el email se guarda solo como huella (un SHA-256 recortado): sirve para ver que el mismo correo se intentó varias veces, pero no se recupera. Tampoco se guarda el email de un usuario eliminado: la auditoría no debe conservar datos personales de alguien que ya no existe. Las lecturas (GET) no se auditan.

**Cómo se escribe:**

- Los cambios sensibles (`rol_cambiado`, `password_cambiada`, `usuario_eliminado`, `resena_eliminada`, `logout`, `logout_todo`, `refresh_reuso_detectado`) se registran **en la misma transacción** que el cambio: o ocurren los dos o ninguno. No puede existir un cambio de rol sin su rastro.
- Los eventos de login y registro se escriben **sin bloquear**: si la tabla de auditoría falla, se deja un error en el log, pero el usuario puede entrar igual. Se prefiere que el login funcione a que una falla de la auditoría deje a todos fuera.
- La tabla `audit_log` es de **solo escritura**: un trigger rechaza `UPDATE` y `DELETE`. No protege contra quien sea dueño de la tabla (puede desactivar el trigger); en producción la API debería conectarse con un rol que solo tenga `INSERT` y `SELECT`.
- `actor_id` y `objetivo_id` no tienen clave foránea: el registro sobrevive aunque el usuario se elimine.
- No hay política de retención todavía: la tabla crece sin límite. Borrar entradas viejas requeriría un rol de mantenimiento (el trigger se lo impide al rol de la API).

### Respuestas exitosas

| Código | Cuándo                                                                                   |
| ------ | ---------------------------------------------------------------------------------------- |
| 200    | Consultas (GET) y actualizaciones (PUT, PATCH, incluido `PATCH /prestamos/:id/devolver`) |
| 201    | Creación (POST), devuelve el registro creado                                             |
| 204    | Eliminación (DELETE), sin cuerpo en la respuesta                                         |

### Respuestas de error

Todos los errores responden con `{ "message": "..." }`, y algunos incluyen además un `code` estable para que el frontend no dependa del texto del mensaje:

```json
{ "code": "TOKEN_EXPIRADO", "message": "El token expiró" }
```

| Código | Cuándo                                                                                                                                                   |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400    | ID inválido, datos incorrectos (ej. nombre vacío, título de más de 200 caracteres o stock negativo) o cuerpo que no es un JSON válido                    |
| 401    | Token ausente, inválido o expirado; o credenciales inválidas en el login                                                                                 |
| 403    | Rol sin permiso para el endpoint, o acción sobre recursos de otro usuario (modificar/eliminar otro usuario o ver un préstamo ajeno)                      |
| 404    | El registro o la ruta no existe                                                                                                                          |
| 409    | Valor duplicado (ej. ISBN o email repetido), se intenta borrar un registro relacionado (ej. un autor con libros), libro sin stock o préstamo ya devuelto |
| 413    | El cuerpo pasa de 100 kB (5 MB en las portadas)                                                                                                          |
| 415    | La portada no es JPEG, PNG ni WebP                                                                                                                       |
| 429    | Demasiadas peticiones en `/auth`, favoritos, reseñas o portadas (ver [rate limiting](#rate-limiting)); incluye el header `Retry-After`                   |
| 500    | Error interno del servidor; incluye `requestId` para buscarlo en los [logs](#logs-log_level-y-x-request-id)                                              |
| 503    | `/health/ready`: la API se está apagando o la base no responde (ver [health checks](#health-checks--health))                                             |

**Errores de validación.** Cuando los datos no cumplen las reglas, la respuesta trae en `errores` los problemas detectados con su campo, para que el frontend los muestre junto a cada input. `message` conserva el primer mensaje, así que quien solo lea `message` sigue funcionando.

- `campo` nunca llega vacío: es el nombre del dato del body, la query o la URL (`nombre`, `stock`, `libroId`, `limite`...). Un `:id` de la URL se reporta como `id`, y `body` significa que el cuerpo no llegó o no es un objeto JSON.
- Un mismo campo puede aparecer más de una vez.
- Cuando los datos se validan por separado (por ejemplo, el `:id` y el body, o `libroId` y `usuarioId`), solo se informa el primero que falla.

```json
{
  "code": "VALIDACION_FALLIDA",
  "message": "El nombre es obligatorio",
  "errores": [
    { "campo": "nombre", "mensaje": "El nombre es obligatorio" },
    { "campo": "email", "mensaje": "El formato del email no es válido" }
  ]
}
```

Valores de `code`:

| `code`                        | Estado | Cuándo                                                                                                          |
| ----------------------------- | ------ | --------------------------------------------------------------------------------------------------------------- |
| `TOKEN_REQUERIDO`             | 401    | No se envió el token                                                                                            |
| `RUTA_NO_ENCONTRADA`          | 404    | La ruta no existe                                                                                               |
| `APAGANDO`                    | 503    | `/health/ready` durante el apagado                                                                              |
| `BD_NO_DISPONIBLE`            | 503    | `/health/ready` cuando la base no responde                                                                      |
| `TOKEN_EXPIRADO`              | 401    | El token venció                                                                                                 |
| `TOKEN_INVALIDO`              | 401    | El token es inválido                                                                                            |
| `JSON_INVALIDO`               | 400    | El cuerpo de la petición no es un JSON válido                                                                   |
| `VALIDACION_FALLIDA`          | 400    | Datos incorrectos; trae `errores: [{ campo, mensaje }]` (ver abajo)                                             |
| `CURSOR_INVALIDO`             | 400    | El `cursor` de `/prestamos` o `/auditoria` no es válido (no salió de la API)                                    |
| `CUERPO_DEMASIADO_GRANDE`     | 413    | El cuerpo pasa de 100 kB (5 MB en las portadas)                                                                 |
| `TIPO_NO_SOPORTADO`           | 415    | La portada no es JPEG, PNG ni WebP                                                                              |
| `PETICION_INVALIDA`           | 4xx    | Otros errores de la petición detectados por Express                                                             |
| `PERMISO_DENEGADO`            | 403    | El rol del token no puede usar ese endpoint (ver [roles](#rutas-protegidas-y-roles-rbac))                       |
| `REGISTRO_DUPLICADO`          | 409    | Valor único repetido (ISBN, email, nombre de género)                                                            |
| `LIMITE_PRESTAMOS`            | 409    | El usuario ya tiene `PRESTAMOS_MAX_ACTIVOS` préstamos activos                                                   |
| `PRESTAMO_DUPLICADO`          | 409    | El usuario ya tiene un préstamo activo de ese libro                                                             |
| `LIMITE_FAVORITOS`            | 409    | El usuario ya tiene 1000 favoritos                                                                              |
| `RESENA_REQUIERE_PRESTAMO`    | 403    | Se intenta reseñar un libro que nunca se tuvo prestado                                                          |
| `RESENA_NO_ENCONTRADA`        | 404    | `GET /libros/:id/resena` cuando aún no se ha reseñado el libro                                                  |
| `PORTADA_INVALIDA`            | 400    | Falta la imagen, está dañada o no es JPEG, PNG ni WebP                                                          |
| `PORTADA_PEQUENA`             | 400    | La imagen mide menos de 300 x 450 px                                                                            |
| `PORTADA_DEMASIADO_GRANDE`    | 400    | La imagen pasa de 40 megapíxeles                                                                                |
| `ARCHIVO_NO_ENCONTRADO`       | 404    | El archivo pedido en `/archivos` no existe                                                                      |
| `REGISTRO_RELACIONADO`        | 409    | El registro está relacionado con otros datos (ej. borrar un autor con libros)                                   |
| `DEMASIADAS_PETICIONES`       | 429    | Más de 20 logins desde la misma IP en 15 min, o demasiadas escrituras de favoritos, reseñas o portadas en 1 min |
| `DEMASIADOS_INTENTOS`         | 429    | Más de 5 logins con el mismo email en 15 min                                                                    |
| `DEMASIADOS_REGISTROS`        | 429    | Más de 10 registros desde la misma IP en 1 hora                                                                 |
| `DEMASIADOS_REFRESCOS`        | 429    | Más de 60 renovaciones de sesión desde la misma IP en 15 min                                                    |
| `DEMASIADOS_CAMBIOS_PASSWORD` | 429    | Más de 5 intentos de cambiar la contraseña en 15 min (por usuario)                                              |
| `PASSWORD_ACTUAL_INCORRECTA`  | 400    | La contraseña actual de `POST /auth/cambiar-password` no coincide                                               |
| `SESION_INVALIDA`             | 401    | El refresh token falta, no existe, venció, fue revocado o se reutilizó                                          |
| `REFRESH_EN_CURSO`            | 409    | Otra petición acaba de renovar esa misma sesión; reintenta con la cookie nueva                                  |
| `ERROR_INTERNO`               | 500    | Error no controlado del servidor (la respuesta trae `requestId`)                                                |

Internamente, los services lanzan `AppError(status, message, code)` ([src/utils/AppError.ts](src/utils/AppError.ts)) y el middleware [errorHandler.ts](src/middlewares/errorHandler.ts) lo convierte en la respuesta HTTP.

## Base de datos

| Tabla            | Descripción                                                                                                                                   |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `autores`        | Autores de los libros                                                                                                                         |
| `libros`         | Libros con ISBN único y stock; cada uno pertenece a un autor                                                                                  |
| `generos`        | Géneros literarios; la migración `013` siembra los 10 iniciales                                                                               |
| `libro_generos`  | Tabla puente libro ↔ género (clave primaria compuesta; se borra con el libro)                                                                 |
| `favoritos`      | Libros favoritos de cada usuario (clave primaria compuesta; se borran con el libro o el usuario)                                              |
| `resenas`        | Reseñas: puntuación de 1 a 5 y texto opcional, una por usuario y libro                                                                        |
| `usuarios`       | Usuarios de la biblioteca, con email único, columna `password` (hash bcrypt, nunca se devuelve) y `rol` (`lector`, `bibliotecario` o `admin`) |
| `prestamos`      | Préstamos de libros a usuarios; `fecha_devolucion` vacía = no devuelto; `fecha_vencimiento` = fecha límite                                    |
| `audit_log`      | Auditoría: quién hizo qué, cuándo y desde dónde; solo escritura (ver [Auditoría](#auditoría--auditoria))                                      |
| `refresh_tokens` | Sesiones: huella SHA-256 del token, familia, vencimiento y marcas de uso/revocación (ver [Sesiones](#sesiones-access-token-y-refresh-token))  |

El esquema se construye **solo con migraciones** ([db/migrations/](db/migrations/)): `000` es el esquema inicial y cada archivo posterior es un cambio (`001` rol, `002` índice compuesto `(usuario_id, id)` de préstamos, `003` índice único parcial que impide dos préstamos activos del mismo libro por usuario, `004` email único sin distinguir mayúsculas, `005` columna `updated_at` mantenida por trigger en autores/libros/usuarios, `006` `password` obligatoria, `007` tabla `refresh_tokens`, `008` tabla `audit_log`, `009` índice `(libro_id, id)` de préstamos para filtrar por libro, `010` extensión `unaccent` para buscar sin distinguir tildes, `011` fecha de vencimiento de los préstamos, `012` descripción de los libros, `013` géneros y tabla `libro_generos`, `014` favoritos, `015` reseñas, `016` nombre de género único sin distinguir tildes, `017` portada de los libros). Las migraciones 004 y 006 fallan con un mensaje claro si tu base ya tiene datos que las incumplen (emails repetidos por mayúsculas o usuarios sin contraseña): arréglalos a mano y vuelve a ejecutar. No hay un `schema.sql` aparte que pueda quedar desactualizado.

Cómo funciona el ejecutor ([src/migraciones/](src/migraciones/)):

- Aplica en orden los archivos que faltan, cada uno dentro de una transacción junto con su registro en `schema_migrations`: o se aplica completo o no queda rastro.
- Guarda una huella (SHA-256) de cada archivo. Si una migración ya aplicada se edita, se niega a continuar: el cambio va en una migración **nueva**.
- Un bloqueo de PostgreSQL (`pg_advisory_lock`) evita que dos ejecuciones corran a la vez.
- Para crear una migración nueva, agrega `db/migrations/018_descripcion.sql` con un número mayor al último. Si necesita `CREATE INDEX CONCURRENTLY` (no admite transacción), empieza el archivo con la línea `-- migrar:sin-transaccion`.

## Estructura del proyecto

```
db/
  init-test.ts        # crea la base de prueba (DB_NAME de .env.test) y recrea sus tablas
  e2e.ts              # recrea la base biblioteca_e2e con datos fijos para las pruebas del frontend
  migrations/         # el esquema, versionado: 000 inicial, 001 rol, 002 índice, 003 préstamo único, 004 email, 005 updated_at, 006 password, 007 refresh_tokens, 008 audit_log, 009 índice por libro, 010 unaccent, 011 vencimiento, 012 descripción, 013 géneros, 014 favoritos, 015 reseñas, 016 géneros editables, 017 portada
  scripts/            # seed-rendimiento.sql: datos de prueba para medir consultas
docs/
  openapi.yaml             # contrato de la API (OpenAPI 3.0.3) y flujo de autenticación del frontend
  rbac-matriz-permisos.md  # matriz de permisos por rol y las decisiones detrás
  evaluacion-orm.md        # experimento con Drizzle en un repositorio: hallazgos y decisión
src/
  server.ts           # punto de entrada: conecta a la BD, levanta el servidor y maneja el apagado ordenado
  app.ts              # configuración de Express y rutas
  orm/
    esquema.ts        # tablas del catálogo, favoritos y reseñas descritas en TypeScript, solo para tipos (Drizzle)
    cliente.ts        # drizzle() sobre el Pool existente
  config/
    env.ts            # carga y valida las variables de entorno (se detiene si faltan o son inválidas)
    db.ts             # conexión (pool) a PostgreSQL
    logger.ts         # logger pino (nivel desde LOG_LEVEL, oculta Authorization y password)
    estado.ts         # estado "apagando": lo cambia server.ts y lo lee /health/ready
    redis.ts          # cliente de Redis (opcional, solo si hay REDIS_URL)
  routes/             # define las rutas
    archivos.router.ts, auditoria.router.ts, auth.router.ts, autores.router.ts, config.router.ts, favoritos.router.ts, generos.router.ts, health.router.ts, libros.router.ts, prestamos.router.ts, resenas.router.ts, usuarios.router.ts
  controllers/        # traduce la petición HTTP a llamadas al service
    auditoria_controller.ts, auth_controller.ts, autores_controller.ts, favoritos_controller.ts, generos_controller.ts, libros_controller.ts, portadas_controller.ts, prestamos_controller.ts, resenas_controller.ts, usuarios_controller.ts
  services/           # reglas de negocio; validan la entrada con los esquemas
    auditoria_services.ts, auth_services.ts, autores_services.ts, favoritos_services.ts, generos_services.ts, libros_services.ts, portadas_services.ts, prestamos_services.ts, resenas_services.ts, sesiones_services.ts, usuarios_services.ts
  cache/              # caché opcional (Redis o nada) de GET /libros/populares
    cache.ts, cacheRedis.ts
  limites/            # almacenes de contadores del rate limiting: memoria y Redis
    almacen.ts, almacenMemoria.ts, almacenRedis.ts
  archivos/           # dónde se guardan los archivos subidos: carpeta en disco o almacén S3
    almacen.ts, almacenDisco.ts, almacenS3.ts
  portadas/           # imagen subida -> dos WebP 2:3 (sharp) y sus nombres de archivo
    procesar.ts, archivos.ts, publica.ts (clave -> direcciones)
  migraciones/        # ejecutor de migraciones: ejecutor.ts (lógica) y cli.ts (npm run db:migrar)
  schemas/            # esquemas de Zod: validan la entrada y de ellos salen los tipos (z.infer)
    comunes.ts        # parsear(), validarId, paginación y texto obligatorio
    auditoria.ts, autores.ts, generos.ts, libros.ts, prestamos.ts, resenas.ts, usuarios.ts
  repositories/       # consultas SQL tipadas
    auditoria_repositories.ts, prestamos_repositories.ts, refresh_tokens_repositories.ts, usuarios_repositories.ts (SQL)
    autores_repositories.ts, favoritos_repositories.ts, generos_repositories.ts, libros_repositories.ts, resenas_repositories.ts (Drizzle, con SQL donde hace falta)
    sql_libro.ts      # fragmentos SQL compartidos: géneros del libro y resumen de reseñas
  middlewares/        # token JWT, roles, rate limiting y manejo de errores
    auth.ts, authorize.ts, rateLimit.ts, leerImagen.ts, errorHandler.ts
  types/
    dominio.ts        # tipos de las entidades (Autor, Libro, Usuario, Prestamo) y de los roles
    express.d.ts      # añade req.user (id y rol) al Request de Express
  utils/              # código compartido
    AppError.ts       # error con status HTTP y code
    paginacion.ts     # paginación por offset compartida por libros, autores, usuarios, favoritos y reseñas
    busqueda.ts       # patronContiene: escapa % y _ para los filtros ILIKE
    filas.ts          # primeraFila: una fila garantizada de un INSERT ... RETURNING
    concurrencia.ts   # limitarConcurrencia: máximo de tareas pesadas a la vez
    tope.ts           # conTope: deja de esperar una promesa que tarda demasiado (Redis)
    transaccion.ts    # enTransaccion: BEGIN/COMMIT/ROLLBACK y liberar la conexión
    cookies.ts        # leerCookie: lee una cookie del header (sin cookie-parser)
    contexto.ts       # contextoDe: IP y X-Request-Id de la petición, para la auditoría
    cursor.ts         # cursor opaco y paginarPorCursor (préstamos y auditoría)
tests/                # tests con node:test y Supertest contra la base de prueba
  helpers.ts, almacen-limites.test.ts, auth.test.ts, autores.test.ts, config.test.ts, health.test.ts, libros.test.ts,
  prestamos.test.ts, seguridad.test.ts, sesiones.test.ts, usuarios.test.ts, auditoria.test.ts, esquema.test.ts, migraciones.test.ts,
  openapi.test.ts, portadas-archivos.test.ts, portadas.test.ts, env.test.ts, favoritos.test.ts, generos.test.ts, populares.test.ts,
  resenas.test.ts, resumen_resenas.test.ts
.github/workflows/ci.yml  # integración continua (GitHub Actions) con PostgreSQL y Redis
tsconfig.json         # TypeScript estricto para revisar tipos (npm run typecheck)
tsconfig.build.json   # build: compila solo src/ a dist/ (npm run build)
eslint.config.js      # reglas de ESLint con typescript-eslint (npm run lint)
.prettierrc           # formato de Prettier (npm run format)
Dockerfile            # imagen en dos etapas: compila con tsc y publica solo dist/ y las dependencias de producción (usuario no root)
docker-compose.yml    # servicios api, db (PostgreSQL 17), migrar y redis (Redis 7)
.dockerignore         # archivos que no entran en la imagen (.env, node_modules, tests...)
```

## Lo que está aplicado

Resumen de todo lo que ya tiene el proyecto, con el enlace a su explicación:

| Área                 | Qué está hecho                                                                                                                                                                                                                 |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Arquitectura         | Capas separadas: router → controller → service → repository; errores con `AppError` y un único `errorHandler`                                                                                                                  |
| Autenticación        | Access token JWT (HS256) corto + refresh token con rotación y detección de robo en cookie `httpOnly`, contraseñas con bcrypt, login de tiempo constante ([ver](#sesiones-access-token-y-refresh-token))                        |
| Autorización (RBAC)  | Roles `lector`, `bibliotecario` y `admin`; `authorize` en cada ruta y reglas de propiedad en los services ([ver](#rutas-protegidas-y-roles-rbac))                                                                              |
| Auditoría            | Tabla `audit_log` de solo escritura: logins, sesiones, cambios de rol y borrados, escritos en la misma transacción que el cambio ([ver](#auditoría--auditoria))                                                                |
| Rate limiting        | Límite por IP y por email en `/auth`, y por usuario al escribir favoritos, reseñas y portadas, con `Retry-After`; contadores compartidos en Redis (o en memoria si no hay `REDIS_URL`) ([ver](#rate-limiting))                 |
| Headers y CORS       | helmet + lista de orígenes permitidos ([ver](#cors-y-headers-de-seguridad-cors_origins))                                                                                                                                       |
| IP real              | `trust proxy` configurable para que el límite por IP funcione detrás de un proxy ([ver](#ip-real-detrás-de-un-proxy-trust_proxy))                                                                                              |
| Configuración        | Todas las variables se validan al arrancar; la app no sube con una configuración inválida ([ver](#instalación))                                                                                                                |
| Logs                 | pino en JSON, `X-Request-Id` en cada respuesta, `Authorization` y `password` ocultos ([ver](#logs-log_level-y-x-request-id))                                                                                                   |
| Health y apagado     | `/health` y `/health/ready`, apagado ordenado con SIGTERM/SIGINT ([ver](#health-checks--health))                                                                                                                               |
| Paginación           | Por offset en libros, autores, usuarios, favoritos y reseñas; por cursor en préstamos y auditoría ([ver](#paginación-de-get-libros))                                                                                           |
| Integridad de datos  | Transacciones con `SELECT ... FOR UPDATE` al prestar y devolver, `CHECK` de stock, índice único parcial de préstamo activo, email único sin distinguir mayúsculas, `password` obligatoria y `updated_at` mantenido por trigger |
| Rendimiento          | Índices en las llaves foráneas e índices compuestos `(usuario_id, id)` y `(libro_id, id)` para la paginación por cursor                                                                                                        |
| Catálogo             | Descripción, géneros editables y portada por libro; filtro por género ([ver](#libros--libros))                                                                                                                                 |
| Portadas             | Conversión a WebP en dos tamaños con `sharp`, almacén de archivos intercambiable y claves que nunca cambian de contenido ([ver](#portadas-librosidportada))                                                                    |
| Favoritos y reseñas  | Favoritos privados de cada usuario; reseñas solo de quien tuvo el libro prestado, con moderación auditada ([ver](#reseñas))                                                                                                    |
| Caché                | Libros más prestados en Redis durante 5 minutos; si Redis falla, responde la base ([ver](#libros-populares-get-librospopulares))                                                                                               |
| Migraciones          | Esquema construido solo con migraciones versionadas; el ejecutor guarda la huella de cada archivo, usa un bloqueo y aplica cada una en su transacción ([ver](#base-de-datos))                                                  |
| Acceso a datos       | SQL parametrizado a mano en los repositorios; Drizzle en las consultas simples de autores, libros, géneros, favoritos y reseñas ([ver](docs/evaluacion-orm.md))                                                                |
| Pruebas              | `node:test` + Supertest contra una base aparte, incluida una prueba de concurrencia ([ver](#pruebas))                                                                                                                          |
| TypeScript           | Modo estricto, entidades y roles tipados, `req.user` tipado, `tsc` en el build y en CI                                                                                                                                         |
| Validación           | Esquemas de Zod en `src/schemas/`; los tipos de entrada se infieren del esquema                                                                                                                                                |
| Integración continua | GitHub Actions en cada PR (lint, formato, tipos, build, imagen Docker y pruebas con PostgreSQL) y rama `main` protegida                                                                                                        |
| Contenedores         | Dockerfile en dos etapas (compila y publica solo `dist/`), sin dependencias de desarrollo y con usuario no root, Compose con PostgreSQL 17, Redis 7 y healthchecks ([ver](#ejecución-con-docker))                              |
| Calidad de código    | ESLint con `typescript-eslint`, Prettier y `npm run typecheck`                                                                                                                                                                 |

## Historial de cambios por fase

Qué se aplicó en cada fase del proyecto y dónde verlo en este README.

### Etapas 1 a 6: base y endurecimiento de la API ✅

- **Autenticación:** JWT con bcrypt ([ver](#autenticación))
- **Pruebas:** tests con Supertest contra una base aparte ([ver](#pruebas))
- **Contenedores:** Docker Compose para levantar la API y PostgreSQL ([ver](#ejecución-con-docker))
- **Rate limiting:** límite en `/auth` y protección contra enumeración de usuarios ([ver](#rate-limiting))
- **Roles y permisos:** RBAC con `lector`, `bibliotecario` y `admin` ([ver](#rutas-protegidas-y-roles-rbac))
- **Paginación:** por offset en libros, autores y usuarios, por cursor en préstamos ([ver](#paginación-de-get-libros))
- **Seguridad y operación:** helmet, CORS, logs con pino, health checks y apagado ordenado
- **Calidad de código:** ESLint y Prettier

### Fase 1: TypeScript y CI ✅

- **Integración continua:** GitHub Actions con lint, formato, tipos, build, imagen Docker y pruebas con PostgreSQL en cada PR, con `main` protegida
- **TypeScript estricto:** `tsconfig.json`, build con `tsc` y `npm run dev` con `tsx`; ESLint con `typescript-eslint`
- **Migración por capas,** de abajo hacia arriba: `utils` y `config` → `repositories` → `services` → `controllers` y `routes`
- **Tipos del dominio:** `Autor`, `Libro`, `Usuario`, `Prestamo`, los roles y los resultados de las consultas de `pg`
- **`req.user` tipado** (id y rol), para que el RBAC no dependa de `any`
- **Dockerfile en dos etapas:** compila y publica solo el resultado
- **Validación con Zod,** con los tipos inferidos de los esquemas
- **Tests y scripts de `db/`** migrados a TypeScript

### Fase 2: backend y base de datos ✅

- **Registro de migraciones:** un ejecutor propio aplica las migraciones en orden, guarda la huella de cada archivo, usa un bloqueo para que no corran dos a la vez y ejecuta cada una en su transacción. El esquema se construye solo con migraciones, sin `schema.sql` aparte ([ver](#base-de-datos))
- **Esquema endurecido:** email único sin distinguir mayúsculas (`004`), `updated_at` mantenido por trigger (`005`), `password` obligatoria (`006`) y límite de contraseña de 72 **bytes**, el de bcrypt
- **Rate limiting en Redis:** los contadores se comparten entre instancias; si Redis falla, la petición pasa y queda en el log. Redis está en Docker Compose y en el CI ([ver](#rate-limiting))
- **Sesiones:** access token corto más refresh token con rotación, detección de reuso y cookie `httpOnly`; cambio de contraseña que cierra las demás sesiones; el rol se vuelve a leer en cada renovación ([ver](#sesiones-access-token-y-refresh-token))
- **Auditoría:** tabla `audit_log` de solo escritura, con las acciones críticas escritas en la misma transacción que el cambio y `GET /auditoria` solo para admin ([ver](#auditoría--auditoria))
- **Evaluación de un ORM:** experimento con Drizzle en el repositorio de autores, sobre el `Pool` de `pg` existente. Decisión: adoptarlo en las consultas simples y dejar en SQL a mano las de préstamos, usuarios, sesiones y auditoría, que usan CTE con bloqueo, window functions o transacciones explícitas ([ver](docs/evaluacion-orm.md))
- **Drizzle en libros:** `buscarPorId`, `crear`, `actualizar`, `eliminar` y `actualizarStock` usan Drizzle; `listar` (`COUNT(*) OVER()`) y los bloqueos de stock con `FOR UPDATE` siguen en SQL. Pruebas nuevas de PUT y DELETE

### Fase 3: contrato para el frontend ✅

- **Errores por campo** (`errores[]` en los 400), `GET /auth/me`, autores paginados con búsqueda, filtros y orden en libros, búsqueda de usuarios sin tildes
- **Vencimiento de préstamos** (`fecha_vencimiento`, `vencido`), límite de préstamos activos por persona y `GET /config` público con la política
- **OpenAPI** en `docs/openapi.yaml` con un test que comprueba que cada ruta documentada existe
- **Base E2E:** `npm run db:e2e` recrea `biblioteca_e2e` con datos fijos para las pruebas de punta a punta del frontend (cuentas, autores, libros, favoritos, préstamos devueltos y reseñas) y vacía la caché de populares y la carpeta de portadas `archivos-e2e`; se niega a correr si la base no termina en `_e2e`

### Fase 4: ampliación del producto ✅

- **Catálogo:** descripción de los libros (`012`), géneros (`013`) que el personal crea y renombra (`016`), filtro `?genero=` y `libros_count` en autores y géneros ([ver](#géneros--generos))
- **Favoritos:** lista privada de cada usuario (`014`), con marcar y quitar idempotentes ([ver](#favoritos--favoritos))
- **Libros populares:** los más prestados en los últimos 30 días, con caché en Redis ([ver](#libros-populares-get-librospopulares))
- **Reseñas:** puntuación y comentario de quien tuvo el libro prestado (`015`), resumen en el detalle del libro y moderación auditada ([ver](#reseñas))
- **Portadas:** subida, conversión a WebP en dos tamaños y almacén de archivos intercambiable (`017`); también vienen en los préstamos ([ver](#portadas-librosidportada))
- **Auditoría con nombres:** `actor_nombre` y `objetivo_nombre` en `GET /auditoria`, sin una petición por persona ([ver](#auditoría--auditoria))
- **Corrección de stock:** `PUT /libros/:id` sin `stock` conserva los ejemplares y no pisa los préstamos hechos mientras se editaba
- **CI y repositorio:** saltos de línea LF con `.gitattributes`, descargas autenticadas de Docker Hub y comprobación de que `sharp` carga en la imagen

## Próximos pasos

- [ ] Que `Autor` y `Libro` pasen a ser los tipos inferidos del esquema, para tener una sola definición
- [x] Despliegue continuo: cada cambio que entra a `main`, siempre con el CI en verde, se publica solo en Render. Las migraciones se aplican a mano antes del merge
- [x] Frontend con React y Next.js que consuma la API: [biblioteca-web](https://github.com/Aryeisor/biblioteca-web)
- [x] Portadas en un almacén compatible con S3, para no depender del disco de una sola instancia
