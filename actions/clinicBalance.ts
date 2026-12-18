"use server"
import { revalidatePath } from "next/cache"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { can } from "@/lib/permissions"
import { PAYMENT_METHODS, formatCOP } from "@/lib/payment"
import { applyBalanceToOrder, clinicBalance, undoBalanceUses } from "@/lib/clinicBalance"
import { syncOrdersReceipts } from "@/lib/siigoReceipts"

// Saldo a favor de los clientes (lib/clinicBalance.ts). Todo el personal con permiso "pagos" lo maneja.

async function staff() {
  const session = await getServerSession(authOptions)
  if (!session || !can(session.user.role, "pagos")) return null
  return session.user.name ?? session.user.email ?? "—"
}

function refresh(clinicId?: string | null, orderId?: string | null) {
  if (clinicId) revalidatePath(`/clientes/${clinicId}`)
  if (orderId) revalidatePath(`/muestras/${orderId}`)
  for (const p of ["/muestras", "/cobros", "/caja", "/portal-vet/dashboard"]) revalidatePath(p)
}

const okMethod = (m: string) => PAYMENT_METHODS.some(x => x.value === m)
const okAmount = (n: number) => Number.isFinite(n) && n > 0 && n <= 100_000_000

// Registrar saldo a favor (pagó de más o dejó plata abonada)
export async function addClinicBalance(clinicId: string, amount: number, method: string, note: string): Promise<{ error?: string }> {
  try {
    const by = await staff()
    if (!by) return { error: "No autorizado" }
    amount = Math.round(amount)
    if (!okAmount(amount)) return { error: "Escribe un valor mayor que 0." }
    if (!okMethod(method)) return { error: "Selecciona cómo pagó (efectivo o transferencia)." }
    if (note.trim().length < 3) return { error: "Escribe el motivo (ej. pagó de más en la muestra 2026-01234)." }
    const clinic = await prisma.clinic.findUnique({ where: { id: clinicId }, select: { id: true } })
    if (!clinic) return { error: "El cliente no existe." }
    await prisma.clinicBalanceMove.create({ data: { clinicId, amount, kind: "ABONO", method, note: note.trim().slice(0, 300), createdByName: by } })
    refresh(clinicId)
    return {}
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo guardar." }
  }
}

// Devolverle la plata al cliente (baja el saldo)
export async function refundClinicBalance(clinicId: string, amount: number, method: string, note: string): Promise<{ error?: string }> {
  try {
    const by = await staff()
    if (!by) return { error: "No autorizado" }
    amount = Math.round(amount)
    if (!okAmount(amount)) return { error: "Escribe un valor mayor que 0." }
    if (!okMethod(method)) return { error: "Selecciona cómo se le devolvió." }
    const bal = await clinicBalance(clinicId)
    if (amount > bal) return { error: `El saldo a favor es ${formatCOP(bal)}: no se puede devolver más.` }
    await prisma.clinicBalanceMove.create({ data: { clinicId, amount: -amount, kind: "DEVOLUCION", method, note: note.trim().slice(0, 300) || null, createdByName: by } })
    refresh(clinicId)
    return {}
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo guardar." }
  }
}

// Borrar un movimiento mal registrado (abono o devolución). Los "usado en muestra" se deshacen desde la muestra.
export async function deleteBalanceMove(id: string): Promise<{ error?: string }> {
  try {
    const by = await staff()
    if (!by) return { error: "No autorizado" }
    const m = await prisma.clinicBalanceMove.findUnique({ where: { id } })
    if (!m) return {}
    if (m.kind === "USO") return { error: "Este saldo se usó en una muestra: quítalo desde la muestra (\"Devolver al saldo\")." }
    if (m.kind === "ABONO") {
      const bal = await clinicBalance(m.clinicId)
      if (bal - m.amount < 0) return { error: `Ya se usó parte de este saldo (queda ${formatCOP(bal)}). Primero devuelve al saldo lo usado en las muestras.` }
    }
    await prisma.clinicBalanceMove.delete({ where: { id } })
    refresh(m.clinicId)
    return {}
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo borrar." }
  }
}

// "Pagar con saldo a favor" en una muestra
export async function payOrderWithBalance(orderId: string): Promise<{ error?: string; used?: number; warning?: string }> {
  try {
    const by = await staff()
    if (!by) return { error: "No autorizado" }
    const r = await applyBalanceToOrder(orderId, by)
    if (r.error) return { error: r.error }
    if (r.used <= 0) return { error: "No hay saldo a favor o la muestra ya está pagada." }
    // Si la orden ya estaba facturada por cobrar, el pago pasa a Siigo como recibo de caja
    const sync = await syncOrdersReceipts([orderId], r.method, by)
    const order = await prisma.order.findUnique({ where: { id: orderId }, select: { clinicId: true } })
    refresh(order?.clinicId, orderId)
    return { used: r.used, warning: sync.warning }
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo usar el saldo." }
  }
}

// Deshacer: lo usado en esta muestra vuelve al saldo a favor y se quita ese pago de sus exámenes
export async function returnBalanceFromOrder(orderId: string): Promise<{ error?: string; warning?: string }> {
  try {
    const by = await staff()
    if (!by) return { error: "No autorizado" }
    const back = await undoBalanceUses(orderId, true)
    if (back <= 0) return {}
    const sync = await syncOrdersReceipts([orderId], "EFECTIVO", by)
    const order = await prisma.order.findUnique({ where: { id: orderId }, select: { clinicId: true } })
    refresh(order?.clinicId, orderId)
    return { warning: sync.warning }
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo devolver al saldo." }
  }
}

// "Aplicar a lo que debe": usa el saldo a favor en las muestras con saldo del cliente, de la más antigua a la más nueva
export async function applyBalanceToClinic(clinicId: string): Promise<{ error?: string; used?: number; orders?: number; warning?: string }> {
  try {
    const by = await staff()
    if (!by) return { error: "No autorizado" }
    const { getReceivables } = await import("@/lib/receivables")
    const [c] = await getReceivables([clinicId])
    if (!c || c.orders.length === 0) return { error: "El cliente no debe nada." }
    let used = 0
    const touched: string[] = []
    const byMethod = new Map<string, string[]>()
    for (const o of [...c.orders].sort((a, b) => a.day.localeCompare(b.day))) {
      const r = await applyBalanceToOrder(o.id, by)
      if (r.used <= 0) break
      used += r.used
      touched.push(o.id)
      byMethod.set(r.method, [...(byMethod.get(r.method) ?? []), o.id])
    }
    if (used <= 0) return { error: "No hay saldo a favor para aplicar." }
    const warnings: string[] = []
    for (const [method, ids] of Array.from(byMethod.entries())) {
      const s = await syncOrdersReceipts(ids, method === "TRANSFERENCIA" ? "TRANSFERENCIA" : "EFECTIVO", by)
      if (s.warning) warnings.push(s.warning)
    }
    refresh(clinicId)
    for (const id of touched) revalidatePath(`/muestras/${id}`)
    return { used, orders: touched.length, warning: warnings.join(" ") || undefined }
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo aplicar el saldo." }
  }
}
