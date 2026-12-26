// Tipos del dominio: la forma exacta de lo que devuelve cada consulta SQL.
//
// Los campos se llaman igual que las columnas (snake_case) porque así los devuelve la API:
// renombrarlos cambiaría el contrato con el frontend.
//
// Son "type" y no "interface" a propósito: los alias tienen una firma de índice implícita y por eso
// encajan en QueryResultRow, el tipo que exige pool.query<T>().

// Una sola fuente de verdad: la lista de roles genera el tipo Rol.
export const ROLES = ['lector', 'bibliotecario', 'admin'] as const;
export type Rol = (typeof ROLES)[number];

// Type guard: si devuelve true, TypeScript trata el valor como Rol a partir de ahí.
export const esRol = (valor: unknown): valor is Rol =>
    (ROLES as readonly unknown[]).includes(valor);

// Quién hace la petición (lo pone el middleware de autenticación a partir del JWT)
export type UsuarioAutenticado = { id: number; rol: Rol };

// RETURNING id
export type Id = { id: number };

// COUNT(*) OVER() es un bigint y pg devuelve los bigint como string.
export type FilaConTotal<T> = T & { total: string };

export type Autor = { id: number; nombre: string; created_at: Date };

export type GeneroLibro = { id: number; nombre: string };
// Solo lo devuelve GET /generos
export type GeneroConLibros = GeneroLibro & { libros_count: number };

// Direcciones de los dos tamaños (300 px y hasta 600 px de ancho)
export type Portada = { mini: string; grande: string };

export type Libro = {
    id: number;
    titulo: string;
    isbn: string | null; // la columna admite NULL
    stock: number;
    autor_id: number;
    autor: string; // nombre del autor (JOIN)
    generos: GeneroLibro[]; // siempre un arreglo: [] si el libro no tiene géneros
    portada: Portada | null;
};
// Lo mismo tal como sale de la base: ahí portada es la clave del archivo (ver portadas/publica.ts)
export type ConClave<T extends { portada: Portada | null }> = Omit<T, 'portada'> & {
    portada: string | null;
};

// Resumen de reseñas: sin reseñas, total 0, promedio null (0 no existe en la escala 1-5) y distribución en ceros.
export type ResumenResenas = {
    total: number;
    promedio: number | null; // un decimal
    distribucion: Record<'1' | '2' | '3' | '4' | '5', number>;
};

export type LibroDetalle = Libro & { descripcion: string | null; resenas_resumen: ResumenResenas };

// Solo lo devuelve GET /libros/populares
export type LibroPopular = Libro & { prestamos_recientes: number };

export type Resena = {
    id: number;
    libro_id: number;
    usuario_id: number;
    autor_nombre: string; // nombre de quien reseñó (JOIN); nunca el email
    puntuacion: number; // 1 a 5
    texto: string | null;
    creado_en: Date;
    actualizado_en: Date;
};
// El listado es público: no expone ids de usuario
export type ResenaPublica = Omit<Resena, 'usuario_id'>;

export type AutorConLibros = Autor & { libros_count: number };
export type LibroBloqueado = { id: number; stock: number };
// DatosLibro (lo que el servicio ya validó y entrega al repositorio) ahora sale del esquema:
// ver src/schemas/libros.ts

// Usuario público: nunca incluye password
export type Usuario = { id: number; nombre: string; email: string; rol: Rol; created_at: Date };
export type UsuarioConRol = Usuario;
// Solo para el login: trae el hash. password es null en usuarios antiguos sin contraseña.
export type UsuarioConCredenciales = {
    id: number;
    nombre: string;
    email: string;
    password: string | null;
    rol: Rol;
};

// Lo que lee la rotación de refresh tokens. Las fechas ya vienen comparadas por la base (booleanos).
export type FilaRefreshToken = {
    id: number;
    usuario_id: number;
    familia_id: string;
    vencido: boolean;
    revocado: boolean;
    usado: boolean;
    en_gracia: boolean; // se usó hace muy poco: probablemente una carrera legítima, no un robo
};

// Auditoría: qué acciones se registran (una sola fuente: de aquí sale el tipo y el filtro de la API)
export const ACCIONES_AUDITORIA = [
    'registro',
    'login_exitoso',
    'login_fallido',
    'refresh_reuso_detectado',
    'logout',
    'logout_todo',
    'rol_cambiado',
    'password_cambiada',
    'usuario_eliminado',
    'resena_eliminada',
] as const;
export type AccionAuditoria = (typeof ACCIONES_AUDITORIA)[number];

// De dónde viene la petición. Lo arma el controlador a partir del Request (ver utils/contexto.ts)
export type ContextoAuditoria = { ip: string | null; requestId: string | null };

// Solo valores simples: así nadie mete por error un objeto grande (un body entero, un usuario con password)
export type DetalleAuditoria = Record<string, string | number | boolean | null>;

export type EventoAuditoria = {
    accion: AccionAuditoria;
    actorId?: number | null;
    objetivoId?: number | null;
    detalle?: DetalleAuditoria;
    contexto: ContextoAuditoria;
};

export type EntradaAuditoria = {
    id: number;
    creado_en: Date;
    accion: AccionAuditoria;
    actor_id: number | null;
    actor_nombre: string | null;
    objetivo_id: number | null;
    objetivo_nombre: string | null;
    ip: string | null;
    request_id: string | null;
    detalle: DetalleAuditoria;
};

export type Prestamo = {
    id: number;
    fecha_prestamo: Date;
    fecha_devolucion: Date | null; // null = aún no devuelto
    fecha_vencimiento: Date; // fecha límite para devolver
    vencido: boolean; // sin devolver y con la fecha límite ya pasada
    libro_id: number;
    libro: string; // título (JOIN)
    portada: Portada | null; // la del libro (JOIN)
    usuario_id: number;
    usuario: string; // nombre (JOIN)
};
export type PrestamoBloqueado = {
    id: number;
    libro_id: number;
    usuario_id: number;
    fecha_devolucion: Date | null;
};
