# biblioteca-API: matriz de permisos (PR #2 `feat/rbac`)

Acordada el 2026-11-15 a partir de la propuesta inicial y del análisis del desarrollador, que corrigió 4 puntos con criterio de negocio.

Roles: `lector` (por defecto, mínimo privilegio) · `bibliotecario` · `admin`

| Acción                                       | Endpoint                                                                 | lector                                                               | bibliotecario               | admin                                            |
| -------------------------------------------- | ------------------------------------------------------------------------ | -------------------------------------------------------------------- | --------------------------- | ------------------------------------------------ |
| Registrarse                                  | `POST /auth/registrar`                                                   | público, **siempre queda como lector** (el `rol` del body se ignora) | —                           | —                                                |
| Ver mi propio usuario                        | `GET /auth/me`                                                           | ✅                                                                   | ✅                          | ✅                                               |
| Ver libros y autores                         | `GET /libros`, `GET /libros/populares`, `GET /autores`                   | ✅ público                                                           | ✅                          | ✅                                               |
| Crear/editar libros y autores, cambiar stock | `POST/PUT /libros`, `PATCH /libros/:id/stock`, `POST/PUT /autores`       | ❌                                                                   | ✅                          | ✅                                               |
| Poner, cambiar o quitar una portada          | `PUT/DELETE /libros/:id/portada`                                         | ❌                                                                   | ✅                          | ✅                                               |
| Borrar libros y autores                      | `DELETE /libros/:id`, `DELETE /autores/:id`                              | ❌                                                                   | ❌                          | ✅ (acción destructiva)                          |
| Ver géneros                                  | `GET /generos`                                                           | ✅ público                                                           | ✅                          | ✅                                               |
| Crear/renombrar géneros                      | `POST /generos`, `PUT /generos/:id`                                      | ❌                                                                   | ✅                          | ✅                                               |
| Borrar un género                             | `DELETE /generos/:id`                                                    | ❌                                                                   | ❌                          | ✅ solo si ningún libro lo usa (`409`)           |
| Pedir un préstamo                            | `POST /prestamos`                                                        | ✅ siempre a su nombre (se ignora `usuarioId`)                       | ✅ puede enviar `usuarioId` | ✅ puede enviar `usuarioId`                      |
| Ver préstamos                                | `GET /prestamos`, `GET /prestamos/:id`                                   | solo los suyos                                                       | todos                       | todos                                            |
| Filtrar préstamos                            | `GET /prestamos?libroId=&usuarioId=`                                     | `libroId` sobre los suyos; `usuarioId` solo el propio (otro: `403`)  | ✅ ambos                    | ✅ ambos                                         |
| Devolver un préstamo                         | `PATCH /prestamos/:id/devolver`                                          | ❌ (se registra en el mostrador)                                     | ✅ cualquiera               | ✅ cualquiera                                    |
| Favoritos (marcar, quitar, listar)           | `GET /favoritos`, `GET /favoritos/ids`, `PUT/DELETE /favoritos/:libroId` | ✅ solo los suyos                                                    | ✅ solo los suyos           | ✅ solo los suyos                                |
| Ver reseñas de un libro                      | `GET /libros/:id/resenas`                                                | ✅ público                                                           | ✅                          | ✅                                               |
| Reseñar un libro (crear o reemplazar la mía) | `GET/PUT /libros/:id/resena`                                             | ✅ solo si lo tuvo prestado (`403 RESENA_REQUIERE_PRESTAMO`)         | ✅ igual                    | ✅ igual                                         |
| Borrar una reseña                            | `DELETE /resenas/:id`                                                    | solo la suya                                                         | solo la suya                | cualquiera (queda en la auditoría si no es suya) |
| Listar usuarios                              | `GET /usuarios`                                                          | ❌                                                                   | ✅ solo lectura             | ✅                                               |
| Buscar y filtrar usuarios                    | `GET /usuarios?q=&rol=`                                                  | ❌                                                                   | ✅                          | ✅                                               |
| Ver un usuario                               | `GET /usuarios/:id`                                                      | solo a sí mismo                                                      | ✅                          | ✅                                               |
| Editar un usuario                            | `PUT /usuarios/:id`                                                      | solo a sí mismo                                                      | solo a sí mismo             | cualquiera                                       |
| Borrar un usuario                            | `DELETE /usuarios/:id`                                                   | solo a sí mismo                                                      | solo a sí mismo             | cualquiera **menos a sí mismo**                  |
| Ver la auditoría                             | `GET /auditoria`                                                         | ❌                                                                   | ❌                          | ✅                                               |
| Cambiar el rol de alguien                    | `PATCH /usuarios/:id/rol` (nuevo)                                        | ❌                                                                   | ❌                          | ✅ pero **no puede quitarse el rol a sí mismo**  |

Códigos de error: sin token o con token inválido → `401`; rol no permitido o recurso ajeno → `403 PERMISO_DENEGADO`; admin que intenta borrarse o degradarse → `400`.

## Decisiones y su justificación

- **El lector no devuelve préstamos:** si pudiera, marcaría como devuelto un libro que sigue en su casa, el stock subiría y el sistema prestaría un ejemplar inexistente.
- **El bibliotecario lista usuarios (solo lectura):** lo necesita para atender en el mostrador. El riesgo es bajo porque la API nunca devuelve el password.
- **Un lector que filtra por otro usuario recibe `403`:** es preferible rechazarlo de forma explícita a responder una lista vacía o ignorar el filtro y devolver sus propios préstamos. En `POST /prestamos`, en cambio, `usuarioId` se ignora.
- **El bibliotecario presta a nombre de otros:** refleja el flujo real del mostrador. Si el lector envía un `usuarioId`, se ignora (protección contra mass assignment/IDOR).
- **Borrar es solo de admin:** es destructivo y poco frecuente. `ON DELETE RESTRICT` ya protege los libros que tienen préstamos.
- **Primer admin:** se crea con un `UPDATE` directo en la base de datos, nunca desde la API.
- **Prevención de auto-bloqueo:** un admin no puede quitarse el rol ni borrarse a sí mismo. Quien borra o degrada a otro sigue siendo admin, así que siempre queda al menos uno. Se eligió en lugar de contar admins (consulta extra y condición de carrera) y de aceptar el riesgo (evitarlo cuesta una línea).
- **Dónde se aplica cada regla:** la ruta (`authorize`) decide qué roles pueden llamar al endpoint; el servicio decide "solo a sí mismo / solo los suyos", porque depende del registro que se pide.

## Limitaciones conocidas

- **El rol vive en el JWT:** un cambio de rol se aplica cuando el access token se renueva (`POST /auth/refresh`) o el usuario vuelve a iniciar sesión: como máximo `JWT_EXPIRES_IN` después. Hasta entonces conserva los permisos anteriores.
- **Casos que pueden dejar el sistema sin admins:** un admin degradado que usa un token todavía vigente, o dos admins que se degradan al mismo tiempo. Se recupera con el mismo `UPDATE` directo que crea el primer admin.

## Estado

1. ✅ Migración `001_agregar_rol_usuarios.sql` + `schema.sql` actualizado
2. ✅ `rol` en el JWT (`sub`, `rol`) + middleware `authorize(...roles)` en las rutas restringidas por rol (las públicas y las de `/auth` no lo usan)
3. ✅ Reglas de propiedad (préstamos, usuarios) + `PATCH /usuarios/:id/rol` + prevención de auto-bloqueo
4. ✅ `GET /auditoria`, solo para admin
5. ✅ Filtros de préstamos y usuarios con las restricciones por rol de la matriz
6. ✅ Tests de permisos por rol incluidos en la suite (309 tests en verde en total al 2026-11-30)
