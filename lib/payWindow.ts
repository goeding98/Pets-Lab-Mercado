// Ventana de 1 día para clientes SIN crédito (pedido de gerencia, 10/12/2026): si el resultado sale y no han pagado, el
// laboratorio o el comercial pueden "Liberar resultado sin pago" (Order.releasedUnpaidAt). Eso queda como deuda del día.
// Al día siguiente, si esa deuda sigue sin pagar, el cliente queda BLOQUEADO: sus resultados nuevos no se liberan sin
// pago y ya no se puede usar el botón, hasta que pague (se marca "Pagado" en cada muestra). Lo del sábado tiene hasta
// el domingo. La deuda sale en la ficha del cliente, en Muestras, al registrar una muestra (Nueva muestra y Día a día),
// en la muestra y en el Portal Vet de la clínica. Los clientes con línea de crédito (lib/credit.ts) no usan esto.
import { prisma } from "./db"
import { addDays, dayKey, todayKey } from "./credit"
import { orderPayment } from "./payment"
import { can } from "./permissions"

// Quién puede "Liberar resultado sin pago": el laboratorio y el comercial (no los mensajeros)
export function canReleaseUnpaid(role?: string | null) {
  return !!role && role !== "DOMICILIARIO" && (can(role, "resultados.editar") || role === "COMERCIAL")
}

// Último día en que una deuda de `day` todavía no bloquea: el mismo día; la del sábado, el domingo
export function graceEnd(day: string) {
  return new Date(`${day}T12:00:00Z`).getUTCDay() === 6 ? addDays(day, 1) : day
}

export type DebtOrder = { id: string; orderNumber: string; patientName: string; day: string; balance: number }
export type ClinicDebt = {
  clinicId: string
  total: number
  orders: DebtOrder[]   // la más antigua primero
  since: string         // día de la deuda más antigua (AAAA-MM-DD)
  blocked: boolean      // ya se pasó la ventana: no se libera nada sin pago
}

// Deuda "liberada sin pago" de uno o varios clientes (todos si no se pasa la lista)
export async function clinicDebts(clinicIds?: (string | null | undefined)[]): Promise<Map<string, ClinicDebt>> {
  const ids = clinicIds ? Array.from(new Set(clinicIds.filter((x): x is string => !!x))) : undefined
  const map = new Map<string, ClinicDebt>()
  if (ids && ids.length === 0) return map
  const orders = await prisma.order.findMany({
    where: { releasedUnpaidAt: { not: null }, creditDays: null, clinicId: ids ? { in: ids } : { not: null }, clinic: { noCharge: false } },
    orderBy: { releasedUnpaidAt: "asc" },
    select: {
      id: true, orderNumber: true, patientName: true, clinicId: true, releasedUnpaidAt: true,
      exams: { select: { price: true, discountType: true, discountValue: true, amountPaid: true } },
    },
  })
  const today = todayKey()
  for (const o of orders) {
    const balance = orderPayment(o.exams).balance
    if (balance <= 0) continue
    const day = dayKey(o.releasedUnpaidAt!)
    let d = map.get(o.clinicId!)
    if (!d) map.set(o.clinicId!, (d = { clinicId: o.clinicId!, total: 0, orders: [], since: day, blocked: false }))
    d.orders.push({ id: o.id, orderNumber: o.orderNumber, patientName: o.patientName, day, balance })
    d.total += balance
    if (today > graceEnd(day)) d.blocked = true
  }
  return map
}

export async function clinicDebt(clinicId: string | null | undefined): Promise<ClinicDebt | null> {
  if (!clinicId) return null
  return (await clinicDebts([clinicId])).get(clinicId) ?? null
}

export const fmtDebtDay = (d: string) => d.split("-").reverse().slice(0, 2).join("/")
