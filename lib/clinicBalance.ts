import { prisma } from "@/lib/db"
import { computeNetPrice } from "@/lib/billing"

// Saldo a favor de un cliente (modelo ClinicBalanceMove): plata que dejó de más o abonada por adelantado.
// Saldo = suma de los movimientos (ABONO +, USO −, DEVOLUCION −). "Usar saldo a favor" en una muestra sube
// OrderExam.amountPaid igual que un pago normal (con el medio del último abono) y guarda en allocations cuánto puso en
// cada examen; si se quita el pago de la muestra o se elimina la muestra, ese USO se borra y la plata vuelve al saldo.

export type BalanceKind = "ABONO" | "USO" | "DEVOLUCION"
export const KIND_LABEL: Record<string, string> = { ABONO: "Saldo a favor", USO: "Usado en muestra", DEVOLUCION: "Devuelto al cliente" }

export async function clinicBalance(clinicId: string): Promise<number> {
  const r = await prisma.clinicBalanceMove.aggregate({ where: { clinicId }, _sum: { amount: true } })
  return Math.round(r._sum.amount ?? 0)
}

// Saldo a favor de varios clientes (solo los que tienen > 0)
export async function clinicBalances(clinicIds?: string[]): Promise<Map<string, number>> {
  const rows = await prisma.clinicBalanceMove.groupBy({
    by: ["clinicId"],
    where: clinicIds ? { clinicId: { in: clinicIds } } : undefined,
    _sum: { amount: true },
  })
  const m = new Map<string, number>()
  for (const r of rows) {
    const v = Math.round(r._sum.amount ?? 0)
    if (v > 0) m.set(r.clinicId, v)
  }
  return m
}

// Medio de pago con el que entró el saldo (el del último abono); se copia a los exámenes que se pagan con él
export async function balanceMethod(clinicId: string): Promise<"EFECTIVO" | "TRANSFERENCIA"> {
  const last = await prisma.clinicBalanceMove.findFirst({ where: { clinicId, kind: "ABONO" }, orderBy: { createdAt: "desc" }, select: { method: true } })
  return last?.method === "TRANSFERENCIA" ? "TRANSFERENCIA" : "EFECTIVO"
}

// Paga lo que falta de la orden con el saldo a favor de su cliente (hasta donde alcance). Devuelve cuánto se usó.
export async function applyBalanceToOrder(orderId: string, by: string): Promise<{ used: number; method: "EFECTIVO" | "TRANSFERENCIA"; error?: string }> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      orderNumber: true, clinicId: true,
      exams: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, price: true, discountType: true, discountValue: true, amountPaid: true } },
    },
  })
  if (!order?.clinicId) return { used: 0, method: "EFECTIVO", error: "La muestra no es de un cliente con saldo." }
  const clinicId = order.clinicId
  const method = await balanceMethod(clinicId)
  const used = await prisma.$transaction(async tx => {
    const sum = await tx.clinicBalanceMove.aggregate({ where: { clinicId }, _sum: { amount: true } })
    let left = Math.round(sum._sum.amount ?? 0)
    if (left <= 0) return 0
    const allocations: { examId: string; amount: number }[] = []
    for (const e of order.exams) {
      const owed = Math.max(0, Math.round(computeNetPrice(e.price, e.discountType, e.discountValue) - e.amountPaid))
      const pay = Math.min(owed, left)
      if (pay <= 0) continue
      await tx.orderExam.update({ where: { id: e.id }, data: { amountPaid: e.amountPaid + pay, paymentMethod: method } })
      allocations.push({ examId: e.id, amount: pay })
      left -= pay
      if (left <= 0) break
    }
    const total = allocations.reduce((s, a) => s + a.amount, 0)
    if (total > 0) {
      await tx.clinicBalanceMove.create({
        data: { clinicId, amount: -total, kind: "USO", method, orderId, allocations, note: `Muestra ${order.orderNumber}`, createdByName: by },
      })
    }
    return total
  })
  return { used, method }
}

// Devuelve al saldo lo que se había usado en la orden. resetPaid = false cuando el pago de los exámenes ya se quitó por
// otro lado (casilla "Pagado" desmarcada) o la orden se va a borrar: solo se borran los USO.
export async function undoBalanceUses(orderId: string, resetPaid: boolean): Promise<number> {
  const uses = await prisma.clinicBalanceMove.findMany({ where: { orderId, kind: "USO" } })
  if (uses.length === 0) return 0
  await prisma.$transaction(async tx => {
    if (resetPaid) {
      for (const u of uses) {
        for (const a of (u.allocations as { examId: string; amount: number }[] | null) ?? []) {
          const e = await tx.orderExam.findUnique({ where: { id: a.examId }, select: { amountPaid: true } })
          if (e) await tx.orderExam.update({ where: { id: a.examId }, data: { amountPaid: Math.max(0, e.amountPaid - a.amount) } })
        }
      }
    }
    await tx.clinicBalanceMove.deleteMany({ where: { id: { in: uses.map(u => u.id) } } })
  })
  return -uses.reduce((s, u) => s + u.amount, 0)
}
