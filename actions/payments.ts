"use server"
import { revalidatePath } from "next/cache"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { can } from "@/lib/permissions"
import { computeNetPrice } from "@/lib/billing"
import { PAYMENT_METHODS, formatCOP, orderPayment } from "@/lib/payment"
import { canReleaseUnpaid, clinicDebt, fmtDebtDay } from "@/lib/payWindow"
import { todayKey } from "@/lib/credit"
import { syncOrdersReceipts } from "@/lib/siigoReceipts"
import { undoBalanceUses } from "@/lib/clinicBalance"

// Casilla "Pagado" de una muestra: registra en Caja el pago completo de todos sus exámenes (o lo
// quita). Al quedar pagada, el resultado se libera solo a la clínica (ver lib/payment.ts).
export async function setOrderPaid(orderId: string, paid: boolean, method?: string): Promise<{ warning?: string }> {
  const session = await getServerSession(authOptions)
  if (!session || !can(session.user.role, "pagos")) throw new Error("No autorizado")
  if (paid && !PAYMENT_METHODS.some(m => m.value === method)) throw new Error("Selecciona el medio de pago")

  const exams = await prisma.orderExam.findMany({
    where: { orderId },
    select: { id: true, price: true, discountType: true, discountValue: true },
  })
  await prisma.$transaction(
    exams.map(e =>
      prisma.orderExam.update({
        where: { id: e.id },
        data: paid
          ? { amountPaid: computeNetPrice(e.price, e.discountType, e.discountValue), paymentMethod: method }
          : { amountPaid: 0 },
      }),
    ),
  )

  // Quitar el pago: si parte se había pagado con saldo a favor, esa plata vuelve al saldo del cliente
  if (!paid) await undoBalanceUses(orderId, false)

  // Si la orden ya estaba facturada por cobrar, el pago pasa a Siigo como recibo de caja (lib/siigoReceipts.ts)
  const sync = await syncOrdersReceipts([orderId], method === "TRANSFERENCIA" ? "TRANSFERENCIA" : "EFECTIVO", session.user.name ?? "Petslab")

  revalidatePath(`/muestras/${orderId}`)
  revalidatePath("/muestras")
  revalidatePath("/caja")
  revalidatePath("/cobros")
  revalidatePath("/portal-vet/dashboard")
  return sync
}

// "Liberar resultado sin pago": la clínica ve el resultado aunque no haya pagado y queda como deuda del día. No se puede
// si el cliente ya tiene deuda de un día anterior sin pagar (ventana vencida).
export async function releaseUnpaid(orderId: string): Promise<{ error?: string }> {
  const session = await getServerSession(authOptions)
  if (!session || !canReleaseUnpaid(session.user.role)) return { error: "Solo el laboratorio o el comercial liberan sin pago." }
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      clinicId: true, creditDays: true, releasedUnpaidAt: true, notes: true,
      clinic: { select: { name: true, noCharge: true } },
      exams: { select: { price: true, discountType: true, discountValue: true, amountPaid: true } },
    },
  })
  if (!order) return { error: "La muestra no existe." }
  if (order.releasedUnpaidAt) return {}
  if (!order.clinicId || order.clinic?.noCharge) return { error: "Este cliente no aplica." }
  if (order.creditDays != null) return { error: "Esta orden va a crédito: no necesita liberarse." }
  if (orderPayment(order.exams).balance <= 0) return { error: "Esta muestra ya está pagada." }
  const debt = await clinicDebt(order.clinicId)
  if (debt?.blocked) {
    return { error: `${order.clinic?.name ?? "El cliente"} debe ${formatCOP(debt.total)} desde el ${fmtDebtDay(debt.since)}. Hasta que pague eso no se libera nada sin pago.` }
  }
  const by = session.user.name ?? "—"
  const line = `[${todayKey()} · ${by}] Resultado liberado sin pago (ventana de 1 día).`
  await prisma.order.update({
    where: { id: orderId },
    data: { releasedUnpaidAt: new Date(), releasedUnpaidBy: by, notes: order.notes ? `${order.notes}\n${line}` : line },
  })
  revalidatePath(`/muestras/${orderId}`)
  revalidatePath("/muestras")
  revalidatePath("/portal-vet/dashboard")
  return {}
}
