// Plazos de crédito (sin base de datos: se usa también en componentes de cliente). Ver lib/credit.ts.
// 0 = QUINCENAL: lo pedido del 1 al 15 se paga el 16; lo del 16 a fin de mes, el 1 del mes siguiente.
export const QUINCENAL = 0
export const CREDIT_TERMS = [QUINCENAL, 15, 30] as const
export const CREDIT_LIMITS = Array.from({ length: 20 }, (_, i) => (i + 1) * 500_000)
export const termLabel = (d: number) => (d === QUINCENAL ? "quincenal" : `${d} días`)
