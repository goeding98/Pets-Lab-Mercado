// Permisos por rol del personal del laboratorio. Se usa tanto en middleware (edge) como en
// páginas y server actions, así que este archivo no debe importar nada de servidor.

export type Permission =
  | "panel"             // /dashboard
  | "muestras.ver"      // listado y detalle de muestras, descargar PDFs
  | "muestras.crear"    // registrar una muestra nueva
  | "muestras.eliminar" // borrar una muestra (con motivo; queda registro en DeletedOrder): solo ADMIN
  | "resultados.editar" // capturar resultados, subir/quitar PDF, cambiar estado de la orden
  | "clientes.ver"
  | "clientes.editar"   // crear/editar clínicas (y su usuario del portal)
  | "clientes.logo"     // subir/cambiar el logo y los colores de la clínica en sus reportes: ADMIN y COMERCIAL
  | "caja"
  | "facturacion"       // /facturacion: órdenes por facturar (sin Pets & Pets), marcar facturadas — ADMIN y CONTADOR
  | "pagos"             // marcar una orden como pagada (libera el resultado a la clínica): todo el personal
  | "inventario"
  | "usuarios"
  | "promociones"       // crear/eliminar promociones (exámenes combinados)
  | "personalizados"    // exámenes personalizados por cliente (/personalizados): médicos, microbiólogos y comercial
  | "descuentos"        // descuentos por cliente, área de examen y fechas (/descuentos): ADMIN y COMERCIAL
  | "rangos"            // rangos de referencia de los exámenes maestros (solo ADMIN: jefe médico y administradores)
  | "mensajeros"        // plan de rutas de mensajeros (/clientes/mensajeros) y su PDF: todo el personal interno (no Contador)
  | "diaadia"           // "Día a día" del mensajero (/dia-a-dia): su ruta con registro de cada parada — ADMIN y DOMICILIARIO
  | "rutas.editar"      // "Armar mapa": rutas de los mensajeros a mano (/clientes/mensajeros/armar) — ADMIN y COMERCIAL
  | "clientes.dinero" // ver deuda, crédito y saldo a favor del cliente (listado y ficha) — todos menos LABORATORIO
  | "clientes.plataforma" // activar la "plataforma de promoción" (recogidas con garantía) de una clínica — ADMIN y COMERCIAL

const ALL: Permission[] = [
  "panel", "muestras.ver", "muestras.crear", "muestras.eliminar", "resultados.editar",
  "clientes.ver", "clientes.editar", "clientes.logo", "caja", "facturacion", "pagos", "inventario", "usuarios", "promociones", "personalizados", "descuentos", "rangos",
  "mensajeros", "diaadia", "rutas.editar", "clientes.plataforma", "clientes.dinero",
]

export const ROLE_PERMISSIONS: Record<string, Permission[]> = {
  ADMIN: ALL,
  STAFF: ALL.filter(p => p !== "usuarios" && p !== "promociones" && p !== "rangos" && p !== "muestras.eliminar" && p !== "facturacion" && p !== "descuentos" && p !== "clientes.logo" && p !== "diaadia" && p !== "rutas.editar" && p !== "clientes.plataforma"),
  COMERCIAL: ["panel", "muestras.ver", "muestras.crear", "clientes.ver", "clientes.editar", "clientes.dinero", "clientes.logo", "promociones", "personalizados", "descuentos", "pagos", "mensajeros", "rutas.editar", "clientes.plataforma"],
  // Laboratorio sin plata (Dra. Steffany, Natalia): procesar, resultados, rangos, inventario/recetas, clientes sin cartera y
  // marcar "Pagado" en la muestra. Sin Caja, Facturación, Cuentas por cobrar, Descuentos, Lealtad, Promociones, Pipeline ni Usuarios.
  LABORATORIO: ["panel", "muestras.ver", "muestras.crear", "muestras.eliminar", "resultados.editar", "clientes.ver", "clientes.editar", "pagos", "inventario", "rangos"],
  DOMICILIARIO: ["muestras.ver", "muestras.crear", "pagos", "mensajeros", "diaadia"],
  CONTADOR: ["facturacion"], // la contadora: solo Facturación
  CLINIC: [],
  INACTIVO: [], // usuario cerrado: no entra ni con una sesión ya abierta (lib/auth.ts); conserva su historial
}

export const ROLE_LABELS: Record<string, string> = {
  ADMIN: "Admin",
  STAFF: "Staff (microbiólogo)",
  LABORATORIO: "Laboratorio",
  COMERCIAL: "Comercial",
  DOMICILIARIO: "Domiciliario",
  CONTADOR: "Contador(a)",
  CLINIC: "Clínica",
  INACTIVO: "Inactivo (sin acceso)",
}

// Dashboard financiero (/finanzas): solo los dueños (Michel y Guillermo), por correo — Marcelo también
// es ADMIN pero no lo ve. Lo revisan el middleware, el menú y la página.
export const FINANCE_EMAILS = ["michel@petspets.co", "guillermo@petspets.co"]
export function canSeeFinance(role: string | undefined | null, email: string | undefined | null): boolean {
  return role === "ADMIN" && !!email && FINANCE_EMAILS.includes(email.trim().toLowerCase())
}

// Líneas de crédito (/credito): Michel, Guillermo y Germán (comercial), por correo.
// Cartera (/cartera, ver deudas y registrar abonos): ellos + Contabilidad (rol CONTADOR).
export const CREDIT_EMAILS = ["michel@petspets.co", "guillermo@petspets.co", "tapiagerman56@gmail.com"]
export function canManageCredit(role: string | undefined | null, email: string | undefined | null): boolean {
  return (role === "ADMIN" || role === "COMERCIAL") && !!email && CREDIT_EMAILS.includes(email.trim().toLowerCase())
}
export function canSeeCartera(role: string | undefined | null, email: string | undefined | null): boolean {
  return role === "CONTADOR" || canManageCredit(role, email)
}

// Cuentas por cobrar (/cobros): los de Cartera + el laboratorio (ADMIN y STAFF). Marcar pagado exige además "pagos".
export function canSeeCobros(role: string | undefined | null, email: string | undefined | null): boolean {
  return role === "ADMIN" || role === "STAFF" || canSeeCartera(role, email)
}

// Precios de lista de todos los exámenes (/precios): solo los administradores dueños, por correo. Juan José se agrega aquí
// cuando tenga usuario.
export const PRICE_EMAILS = ["michel@petspets.co", "guillermo@petspets.co"]
export function canEditPrices(role: string | undefined | null, email: string | undefined | null): boolean {
  return role === "ADMIN" && !!email && PRICE_EMAILS.includes(email.trim().toLowerCase())
}

// Cambiar o quitar un examen de una muestra (el lab terminó haciendo otro), aunque ya tenga resultado, con su precio:
// solo Michel, Guillermo y la Dra. Steffany, por correo (actions/orderExams.ts). Juan José se agrega cuando tenga usuario.
export const EXAM_CHANGE_EMAILS = ["michel@petspets.co", "guillermo@petspets.co", "barrera8steffany@gmail.com", "natsan2501@gmail.com"]
export function canChangeExam(role: string | undefined | null, email: string | undefined | null): boolean {
  return !!role && role !== "CLINIC" && role !== "INACTIVO" && !!email && EXAM_CHANGE_EMAILS.includes(email.trim().toLowerCase())
}

// Pipeline comercial (/pipeline): el comercial y el equipo directivo (ADMIN)
export function canSeePipeline(role: string | undefined | null): boolean {
  return role === "ADMIN" || role === "COMERCIAL"
}

// Beneficio de los mensajeros (/beneficio-mensajeros, pago mensual de los $1.500 por paquete): Michel, Guillermo y Comercial
export function canSeeBonos(role: string | undefined | null, email: string | undefined | null): boolean {
  return role === "COMERCIAL" || canSeeFinance(role, email)
}

export function can(role: string | undefined | null, permission: Permission): boolean {
  if (!role) return false
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false
}

// Permiso requerido para entrar a cada ruta del LIMS (el prefijo más específico primero)
export const ROUTE_PERMISSIONS: [string, Permission][] = [
  ["/muestras/nueva", "muestras.crear"],
  ["/muestras/eliminadas", "muestras.eliminar"],
  ["/muestras", "muestras.ver"],
  ["/pacientes", "muestras.ver"],
  ["/dashboard", "panel"],
  ["/clientes/nueva", "clientes.editar"],
  ["/clientes/mensajeros/armar", "rutas.editar"],
  ["/clientes/mensajeros", "mensajeros"],
  ["/dia-a-dia", "diaadia"],
  ["/clientes", "clientes.ver"],
  ["/caja", "caja"],
  ["/facturacion", "facturacion"],
  ["/inventario", "inventario"],
  ["/usuarios", "usuarios"],
  ["/promociones", "promociones"],
  ["/personalizados", "personalizados"],
  ["/descuentos", "descuentos"],
  ["/lealtad", "descuentos"], // Club Pets & Lab (programa de lealtad)
  ["/rangos", "rangos"],
  ["/a15", "resultados.editar"], // homologación de nombres del equipo de química A15
]

export function routePermission(pathname: string): Permission | null {
  const match = ROUTE_PERMISSIONS.find(([prefix]) => pathname === prefix || pathname.startsWith(prefix + "/"))
  return match ? match[1] : null
}

// Página de inicio de cada rol tras iniciar sesión
export function homeFor(role: string | undefined | null): string {
  if (role === "CLINIC") return "/portal-vet/dashboard"
  if (role === "CONTADOR") return "/facturacion"
  return can(role, "panel") ? "/dashboard" : "/muestras"
}
