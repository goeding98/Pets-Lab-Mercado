// Plazos de crédito (sin base de datos: se usa también en componentes de cliente). Ver lib/credit.ts.
// 0 = QUINCENAL: lo pedido del 1 al 15 se paga el 16; lo del 16 a fin de mes, el 1 del mes siguiente.
// 7 = SEMANAL: lo de lunes a domingo se paga el lunes siguiente (IYAPI, desde el 7/12/2026).
export const QUINCENAL = 0
export const SEMANAL = 7
export const CREDIT_TERMS = [SEMANAL, QUINCENAL, 15, 30] as const
// Plazos por corte (se acumula y se factura una vez por corte, no por factura)
export const isCorte = (d: number | null | undefined) => d === QUINCENAL || d === SEMANAL
export const CREDIT_LIMITS = Array.from({ length: 20 }, (_, i) => (i + 1) * 500_000)
export const termLabel = (d: number) => (d === QUINCENAL ? "quincenal" : d === SEMANAL ? "semanal" : `${d} días`)
